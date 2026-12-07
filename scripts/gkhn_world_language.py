"""Attach the shared worldwide selector to each public March HTML source."""
from pathlib import Path

SITE = Path(__file__).resolve().parents[1] / "god-knew-her-name-march-on-washington"
ASSETS = "/god-knew-her-name-march-on-washington/assets/world-languages/"
MARKER = '<!-- gkhn-world-language -->'
TAGS = (
    MARKER + "\n"
    f'<link rel="stylesheet" href="{ASSETS}selector.css">\n'
    f'<script src="{ASSETS}selector.js" defer></script>\n'
)


def inject(html):
    if MARKER in html:
        return html
    if html.count("</head>") != 1:
        raise ValueError("Expected one closing head tag.")
    return html.replace("</head>", TAGS + "</head>", 1)


def build():
    pages = sorted(SITE.rglob("*.html"))
    if not pages:
        raise ValueError("No public March HTML found.")
    for path in pages:
        source = path.read_bytes().decode("utf-8")
        newline = "\r\n" if "\r\n" in source else "\n"
        localized = inject(source.replace("\r\n", "\n")).replace("\n", newline)
        if localized != source:
            path.write_bytes(localized.encode("utf-8"))
    return len(pages)


if __name__ == "__main__":
    print(f"Worldwide selector attached to {build()} public March pages.")
