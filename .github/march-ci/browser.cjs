/* Read-only local March visual, navigation and accessibility baseline. */
const fs = require("node:fs/promises");
const path = require("node:path");
const http = require("node:http");
const { createHash } = require("node:crypto");
const assert = require("node:assert/strict");
const { chromium } = require("playwright");

const [rootArg, sourceArg, outputArg] = process.argv.slice(2);
const root = path.resolve(rootArg);
const mime = {".html":"text/html; charset=utf-8", ".css":"text/css",
  ".js":"text/javascript", ".svg":"image/svg+xml", ".webmanifest":"application/manifest+json",
  ".woff2":"font/woff2", ".png":"image/png", ".json":"application/json"};
const BASE = "/god-knew-her-name-march-on-washington/";
const widths = { desktop: {width:1440,height:900}, mobile: {width:390,height:844} };

async function serve(req, res) {
  try {
    const url = new URL(req.url, "http://127.0.0.1");
    let file = path.resolve(root, "." + decodeURIComponent(url.pathname));
    const relative = path.relative(root, file);
    if (req.method !== "GET" || relative.startsWith("..") || path.isAbsolute(relative) ||
        relative.split(path.sep).some(part => part.startsWith(".")) ||
        !(url.pathname.startsWith(BASE) || url.pathname.startsWith("/assets/"))) {
      res.writeHead(404); return res.end();
    }
    if ((await fs.stat(file)).isDirectory()) file = path.join(file, "index.html");
    const bytes = await fs.readFile(file);
    res.writeHead(200, {"Content-Type":mime[path.extname(file)] || "application/octet-stream"});
    return res.end(bytes);
  } catch {
    res.writeHead(404); return res.end();
  }
}

async function pageMetrics(page) {
  return page.evaluate(() => {
    const styles = getComputedStyle(document.querySelector("h1") || document.body);
    const button = [...document.querySelectorAll("main a")].find(link =>
      link.textContent.trim() === "Register for the free March");
    return {
      title: document.title, h1: document.querySelectorAll("h1").length,
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      chapters: [...document.querySelectorAll('main [id^="story-chapter-"]')].map(n => ({
        id:n.id, text:(n.closest("section") || n).innerText.replace(/\s+/g, " ").trim()
      })),
      forms:document.querySelectorAll("form").length,
      font:styles.fontFamily, color:styles.color,
      registerY:button ? Math.round(button.getBoundingClientRect().top + scrollY) : null,
      registerBottom:button ? Math.round(button.getBoundingClientRect().bottom + scrollY) : null,
      domContentLoadedMs:Math.round(performance.getEntriesByType("navigation")[0]?.domContentLoadedEventEnd || 0)
    };
  });
}

async function run() {
  const input = JSON.parse(await fs.readFile(sourceArg, "utf8"));
  const axe = await fs.readFile(require.resolve("axe-core/axe.min.js"), "utf8");
  const browser = await chromium.launch(process.env.MARCH_CHROMIUM ?
    {executablePath:process.env.MARCH_CHROMIUM} : {});
  const server = http.createServer(serve);
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const origin = "http://127.0.0.1:" + server.address().port;
  const rows = [];
  const violations = [];
  try {
    for (const [profile, viewport] of Object.entries(widths)) {
      const context = await browser.newContext({ viewport, reducedMotion:"reduce", serviceWorkers:"block" });
      await context.route("**/*", route => {
        const request = route.request();
        return request.method() === "GET" && new URL(request.url()).origin === origin ?
          route.continue() : route.abort();
      });
      const page = await context.newPage();
      for (const {route} of input.pages) {
        const errors = [];
        const trackError = e => errors.push(e.name);
        page.on("pageerror", trackError);
        const response = await page.goto(origin + route, {waitUntil:"load"});
        assert.equal(response.status(), 200, route);
        const metrics = await pageMetrics(page);
        rows.push({profile, route, ...metrics, errors});
        if (process.env.MARCH_SCREENSHOTS && [BASE, BASE + "attend/", BASE + "special-events/"].includes(route)) {
          const label = route.slice(BASE.length).split("/")[0] || "home";
          await fs.mkdir(process.env.MARCH_SCREENSHOTS, {recursive:true});
          await page.screenshot({path:path.join(process.env.MARCH_SCREENSHOTS, label+"-"+profile+".png")});
        }
        if (profile === "desktop") {
          await page.addScriptTag({content:axe});
          const result = await page.evaluate(async () => window.axe.run(document, {
            runOnly:{type:"tag",values:["wcag2a","wcag2aa","wcag21a","wcag21aa"]}}));
          for (const row of result.violations) {
            violations.push({route, id:row.id, impact:row.impact, nodes:row.nodes.length});
          }
        }
        page.off("pageerror", trackError);
      }
      await context.close();
    }
  } finally {
    await browser.close();
    server.close();
  }
  const issues = rows.flatMap(row => [
    ...(row.overflow > 1 ? [[row.route,row.profile,"viewport-overflow"]] : []),
    ...(row.h1 !== 1 ? [[row.route,row.profile,"heading-count"]] : []),
    ...[...new Set(row.errors)].map(e => [row.route,row.profile,"script-" + e])
  ]);
  const output = {rows, violations, issues};
  await fs.writeFile(outputArg, JSON.stringify(output, null, 2) + "\n");
  console.log(`${rows.length} route/viewport checks, ${violations.length} route-level axe findings, ${issues.length} layout/script issues`);
  if (process.env.MARCH_BROWSER_BASELINE) {
    const base = JSON.parse(await fs.readFile(process.env.MARCH_BROWSER_BASELINE, "utf8"));
    const old = new Set(base.browser.map(row => JSON.stringify(row)));
    const oldAxe = new Map(base.axe.map(row => [row.route+" "+row.id, row.nodes]));
    const fresh = issues.filter(row => !old.has(JSON.stringify(row)));
    const newAxe = violations.filter(v => v.nodes > (oldAxe.get(v.route+" "+v.id) || 0));
    const chapterHash = chapters => createHash("sha256").update(JSON.stringify(chapters)).digest("hex");
    const story = rows.filter(row => row.route === BASE);
    if (fresh.length || newAxe.length || story.length !== 2 ||
        story.some(row => chapterHash(row.chapters) !== base.chapterSha256 ||
                 row.registerY === null || row.registerY < 0 || row.registerBottom > widths[row.profile].height)) {
      console.error(JSON.stringify({new_layout_issues:fresh,new_axe_findings:newAxe,
        story_or_registration_regression:story.some(row => chapterHash(row.chapters) !== base.chapterSha256 ||
          row.registerY === null || row.registerY < 0 || row.registerBottom > widths[row.profile].height)}));
      process.exitCode = 1;
    }
  }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
