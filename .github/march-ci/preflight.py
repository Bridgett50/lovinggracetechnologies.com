"""Read-only March source inventory and deterministic SDNS technical preflight."""

import argparse
from hashlib import sha256
from html.parser import HTMLParser
import json
from pathlib import Path
import re
import subprocess
from urllib.parse import unquote, urljoin, urlsplit
from xml.etree import ElementTree


MARCH = "god-knew-her-name-march-on-washington"
ORIGIN = "https://lovinggracetechnologies.com"
FORM_HOSTS = {"script.google.com"}
PAGES_HOSTS = {"lovinggracetechnologies.com", "www.lovinggracetechnologies.com"}
CONTROLS = {"input", "textarea", "select"}
TRACK = {"a": "href", "img": "src", "script": "src", "iframe": "src", "source": "src",
         "link": "href", "video": "poster"}
MONTH_EVENT = re.compile(r"\bOctober\b.{0,30}\b202[0-9]\b", re.I)
REVIEW_TOPICS = {
    "permit": r"permit|National Park Service|pending approval",
    "commercial": r"\$[0-9]|paid|sponsor|donat|checkout",
    "history": r"\b(?:17|18|19)\d{2}\b|historic|for generations",
    "privacy": r"privacy|mailing list|information you provide|privacy policy",
    "narrative": r"phoenix|cornerstone|Toni Green|God Knew Her Name",
}


class Page(HTMLParser):
    def __init__(self, html):
        super().__init__(convert_charrefs=True)
        self.ids, self.labels, self.references, self.forms, self.images = [], set(), [], [], []
        self.meta, self.links, self.lang = {}, {}, ""
        self.text, self.h1, self.title, self.schemas, self.nav = [], [], [], [], []
        self.capture = self.form = None
        self.label_depth = self.nav_depth = 0
        self.script_type = None
        self.feed(html)

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if a.get("id"):
            self.ids.append(a["id"])
        if tag == "html":
            self.lang = a.get("lang", "")
        if tag == "meta":
            self.meta[a.get("name") or a.get("property", "")] = a.get("content", "")
        if tag == "link" and a.get("rel"):
            self.links[a["rel"]] = a.get("href")
        if tag in TRACK and a.get(TRACK[tag]):
            self.references.append((tag, a[TRACK[tag]]))
        if tag == "img":
            self.images.append(a)
        if tag == "nav":
            self.nav_depth += 1
        if tag == "a" and self.nav_depth and a.get("href"):
            self.nav.append(a["href"])
        if tag == "label":
            self.label_depth += 1
            if a.get("for"):
                self.labels.add(a["for"])
        if tag == "form":
            self.form = {"method": a.get("method", "get").lower(),
                         "host": urlsplit(a.get("action", "")).hostname or "local",
                         "scheme": urlsplit(a.get("action", "")).scheme,
                         "fields": [], "submit_buttons": 0}
            self.forms.append(self.form)
        if tag in CONTROLS and self.form is not None:
            kind = a.get("type", tag)
            honeypot = (a.get("name") == "_honey" and a.get("aria-hidden") == "true"
                        and a.get("tabindex") == "-1" and "display:none" in a.get("style", "").replace(" ", ""))
            if kind == "submit":
                self.form["submit_buttons"] += 1
            if not honeypot and kind not in {"hidden", "submit", "button", "reset"}:
                self.form["fields"].append({"name": a.get("name"), "id": a.get("id"),
                    "required": "required" in a, "type": kind, "label": bool(self.label_depth or
                    a.get("aria-label") or a.get("aria-labelledby"))})
        if tag == "button" and self.form is not None and a.get("type", "submit") == "submit":
            self.form["submit_buttons"] += 1
        if tag in {"h1", "title"}:
            self.capture = tag
        if tag == "script":
            self.script_type = a.get("type", "js")

    def handle_endtag(self, tag):
        if tag == self.capture:
            self.capture = None
        if tag == "nav":
            self.nav_depth -= 1
        if tag == "label":
            self.label_depth -= 1
        if tag == "form":
            self.form = None
        if tag == "script":
            self.script_type = None

    def handle_data(self, data):
        if self.script_type == "application/ld+json":
            try:
                self.schemas.append(json.loads(data))
            except json.JSONDecodeError:
                self.schemas.append(None)
        elif self.script_type is None:
            self.text.append(data)
            if self.capture:
                getattr(self, self.capture).append(data.strip())


def route_for(file, root):
    relative = file.relative_to(root).as_posix()
    return "/" + (relative[:-10] if relative.endswith("index.html") else relative)


def local_target(root, path):
    target = root / unquote(path.lstrip("/"))
    candidates = [target / "index.html"] if path.endswith("/") else [
        target, target / "index.html", target.with_suffix(".html") if not target.suffix else target]
    return next((p for p in candidates if p.resolve().is_relative_to(root) and p.is_file()), None)


def audit(root):
    site = root / MARCH
    routes = {route_for(f, root): Page(f.read_text(encoding="utf-8-sig"))
              for f in sorted(site.rglob("*.html"))}
    sitemap = {urlsplit(x.text or "").path
               for x in ElementTree.parse(site / "sitemap.xml").getroot().iter()
               if x.tag.split("}")[-1] == "loc"}
    inventory = [{"path": f.relative_to(root).as_posix(),
                  "sha256": sha256(f.read_bytes()).hexdigest(), "bytes": f.stat().st_size}
                 for f in sorted(site.rglob("*")) if f.is_file()]
    external = set()
    rows = []
    for route, page in routes.items():
        findings = []
        def flag(code, detail):
            findings.append({"code": code, "detail": detail})

        if not page.lang or not page.title or not page.h1 or "viewport" not in page.meta:
            flag("page-metadata", "Check language, title, viewport and H1")
        if route in sitemap and page.links.get("canonical") != ORIGIN + route:
            flag("canonical", "Sitemap route and canonical URL differ")
        if route in sitemap and not page.meta.get("description"):
            flag("description", "Missing summary metadata on sitemap route")
        if any(x is None for x in page.schemas):
            flag("invalid-jsonld", "Structured data failed JSON parsing")
        if len(set(page.ids)) != len(page.ids):
            flag("duplicate-id", "Duplicate HTML IDs")
        if route in sitemap and ("content" not in page.ids or ("a", "#content") not in page.references):
            flag("skip", "Expected skip target and link")
        for image in page.images:
            if "alt" not in image:
                flag("image-alt", urlsplit(image.get("src", "")).path)
        for form in page.forms:
            if form["method"] != "post" or form["scheme"] != "https" or form["host"] not in FORM_HOSTS:
                flag("form-boundary", "Unexpected form method, scheme or destination host")
            if not form["submit_buttons"] or not any(f["required"] for f in form["fields"]):
                flag("form-contract", "No submit control or no required fields")
            for field in form["fields"]:
                field["label"] = field["label"] or field["id"] in page.labels
                if not field["label"]:
                    flag("form-label", field["name"] or field["type"])
        for tag, href in page.references:
            if href.startswith(("mailto:", "tel:", "data:")):
                continue
            url = urlsplit(urljoin(ORIGIN + route, href))
            if url.scheme == "http":
                flag("cleartext-link", url.hostname or "unknown host")
            if url.hostname not in PAGES_HOSTS:
                if url.scheme in {"https", "http"}:
                    external.add((tag, url.hostname))
                continue
            target = local_target(root, url.path)
            if target is None:
                flag("broken-local", url.path)
            elif url.fragment and tag == "a" and url.path in routes:
                if unquote(url.fragment) not in routes[url.path].ids:
                    flag("broken-anchor", url.path + "#" + unquote(url.fragment))
        text = " ".join(" ".join(page.text).split())
        rows.append({"route": route, "sitemap": route in sitemap, "title": " ".join(page.title),
                     "h1": " ".join(page.h1), "words": len(text.split()), "forms": page.forms,
                     "nav_links": sorted(set(page.nav)), "image_count": len(page.images),
                     "canonical": page.links.get("canonical"), "jsonld_count": len(page.schemas),
                     "dates": sorted(set(MONTH_EVENT.findall(text))),
                     "review_topics": [k for k, regex in REVIEW_TOPICS.items() if re.search(regex, text, re.I)],
                     "findings": sorted({(f["code"], f["detail"]) for f in findings})})

    orphaned = sorted(sitemap - set(routes))
    sw = (site / "service-worker.js").read_text(encoding="utf-8-sig")
    version = re.search(r'\bCACHE\s*=\s*["\']([^"\']+)', sw)
    return {"disposition": "TECHNICAL_CHECKS_ONLY",
            "service_worker_cache": version[1] if version else None, "pages": rows,
            "missing_sitemap_targets": orphaned, "files": inventory,
            "external_hosts": [dict(tag=t, host=h) for t, h in sorted(external)],
            "findings": sorted((p["route"], code, detail) for p in rows for code, detail in p["findings"])}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=Path.cwd())
    parser.add_argument("--report", type=Path, required=True)
    parser.add_argument("--baseline", type=Path)
    parser.add_argument("--base-ref", help="Reference revision recorded in CI or audit evidence")
    args = parser.parse_args()
    report = audit(args.root.resolve())
    report["base_ref"] = args.base_ref
    report["candidate_commit"] = subprocess.check_output(
        ["git", "-C", str(args.root.resolve()), "rev-parse", "HEAD"], text=True).strip()
    report["public_tree_dirty"] = bool(subprocess.check_output(
        ["git", "-C", str(args.root.resolve()), "status", "--porcelain", "--", MARCH]))
    public_bytes = json.dumps(report["files"], sort_keys=True, separators=(",", ":")).encode()
    report["public_manifest_sha256"] = sha256(public_bytes).hexdigest()
    args.report.parent.mkdir(parents=True, exist_ok=True)
    args.report.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"{len(report['pages'])} HTML routes, {len(report['files'])} files, "
          f"{len(report['findings'])} static findings")
    if args.baseline:
        baseline = json.loads(args.baseline.read_bytes())
        new = set(map(tuple, report["findings"])) - set(map(tuple, baseline["findings"]))
        if new or report["missing_sitemap_targets"]:
            print(json.dumps({"new_findings": sorted(new),
                              "missing_sitemap_targets": report["missing_sitemap_targets"]}))
            return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
