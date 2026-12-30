const PUBLIC_DOCS = [
  "about/",
  "about/index.html",
  "attendee-center/",
  "attendee-center/index.html",
  "event-information/",
  "event-information/index.html",
  "faq/",
  "faq/index.html",
  "get-involved/",
  "get-involved/index.html",
  "hotels/",
  "hotels/index.html",
  "",
  "index.html",
  "media-kit/",
  "media-kit/index.html",
  "merchandise/",
  "merchandise/index.html",
  "offline.html",
  "privacy/",
  "privacy/index.html",
  "resources/",
  "resources/index.html",
  "schedule/",
  "schedule/index.html",
  "speakers/",
  "speakers/index.html",
  "toni-green/",
  "toni-green/index.html",
  "updates/",
  "updates/index.html",
  "worldwide/",
  "worldwide/index.html"
];
const PUBLIC_ASSETS = [
  "assets/app-icons/apple-touch-icon.png",
  "assets/app-icons/brand-144.png",
  "assets/app-icons/icon-192.png",
  "assets/app-icons/icon-512.png",
  "assets/app-icons/maskable-512.png",
  "assets/fonts/cormorant-garamond-italic-latin-ext.woff2",
  "assets/fonts/cormorant-garamond-italic-latin.woff2",
  "assets/fonts/cormorant-garamond-latin-ext.woff2",
  "assets/fonts/cormorant-garamond-latin.woff2",
  "assets/fonts/dm-sans-latin-ext.woff2",
  "assets/fonts/dm-sans-latin.woff2",
  "assets/fonts/inter-latin-ext.woff2",
  "assets/fonts/inter-latin.woff2",
  "assets/fonts/manrope-latin.woff",
  "assets/fonts/montserrat-latin.woff",
  "assets/fonts/quicksand.ttf",
  "assets/namefold.svg",
  "assets/phoenix-tree.png",
  "assets/washington-highsmith.jpg",
  "assets/lgt-pattern-tile.jpg",
  "assets/phoenix-tree-emblem.webp",
  "styles/lgt-luxury-concept.css?v=90",
  "assets/world-languages/availability.css",
  "assets/world-languages/availability.css?v=87",
  "assets/world-languages/browser-help.js",
  "assets/world-languages/browser-help.js?v=87",
  "assets/world-languages/i18n-fonts/gkhn-cjkjp.woff2",
  "assets/world-languages/i18n-fonts/gkhn-cjkkr.woff2",
  "assets/world-languages/i18n-fonts/gkhn-cjksc.woff2",
  "assets/world-languages/i18n-fonts/gkhn-common0.woff2",
  "assets/world-languages/i18n-fonts/gkhn-common1.woff2",
  "assets/world-languages/i18n-fonts/gkhn-common10.woff2",
  "assets/world-languages/i18n-fonts/gkhn-common11.woff2",
  "assets/world-languages/i18n-fonts/gkhn-common12.woff2",
  "assets/world-languages/i18n-fonts/gkhn-common13.woff2",
  "assets/world-languages/i18n-fonts/gkhn-common14.woff2",
  "assets/world-languages/i18n-fonts/gkhn-common16.woff2",
  "assets/world-languages/i18n-fonts/gkhn-common17.woff2",
  "assets/world-languages/i18n-fonts/gkhn-common18.woff2",
  "assets/world-languages/i18n-fonts/gkhn-common19.woff2",
  "assets/world-languages/i18n-fonts/gkhn-common2.woff2",
  "assets/world-languages/i18n-fonts/gkhn-common20.woff2",
  "assets/world-languages/i18n-fonts/gkhn-common21.woff2",
  "assets/world-languages/i18n-fonts/gkhn-common3.woff2",
  "assets/world-languages/i18n-fonts/gkhn-common4.woff2",
  "assets/world-languages/i18n-fonts/gkhn-common5.woff2",
  "assets/world-languages/i18n-fonts/gkhn-common6.woff2",
  "assets/world-languages/i18n-fonts/gkhn-common7.woff2",
  "assets/world-languages/i18n-fonts/gkhn-common8.woff2",
  "assets/world-languages/i18n-fonts/gkhn-common9.woff2",
  "assets/world-languages/locale-fonts.css",
  "assets/world-languages/locale.css?v=87",
  "manifest.webmanifest",
  "styles/brand-tokens.css",
  "styles/brand-tokens.css?v=65",
  "styles/brand-tokens.css?v=83",
  "styles/luxury-neutral.css?v=87",
  "styles/march.css",
  "styles/march.css?v=83"
];
const SEED_ASSETS = [
  "assets/lgt-pattern-tile.jpg",
  "assets/phoenix-tree-emblem.webp",
  "styles/lgt-luxury-concept.css?v=90",
  "assets/fonts/montserrat-latin.woff",
  "assets/app-icons/brand-144.png",
  "assets/app-icons/icon-192.png",
  "assets/fonts/inter-latin.woff2",
  "assets/fonts/manrope-latin.woff",
  "assets/fonts/quicksand.ttf",
  "assets/world-languages/availability.css?v=87",
  "assets/world-languages/browser-help.js",
  "assets/world-languages/browser-help.js?v=87",
  "assets/world-languages/locale-fonts.css",
  "assets/world-languages/locale.css?v=87",
  "manifest.webmanifest",
  "offline.html",
  "styles/brand-tokens.css?v=83",
  "styles/luxury-neutral.css?v=87",
  "styles/march.css?v=83"
];
/* Candidate only: strict public-resource cache scope. No user data, forms,
   registration confirmations, personal information, payments or query-bearing
   documents cached. Fresh public pages come from the network first.
   Deployment and installed-device migration must be independently approved. */
const CACHE = "gkn-march-v90-phoenix-watermark-20261230";
const SCOPE = self.registration.scope;
const DOCS = new Set(PUBLIC_DOCS.map(p=>new URL(p,SCOPE).href));
const ASSETS = new Set(PUBLIC_ASSETS.map(p=>new URL(p,SCOPE).href));
const SEED = SEED_ASSETS.map(p=>new URL(p,SCOPE).href);
function safe(response, url) {
  if (!response.ok || response.redirected || response.type !== "basic" ||
      response.url !== url) return false;
  const cc=(response.headers.get("Cache-Control")||"").toLowerCase();
  if (/\b(?:private|no-store)\b/.test(cc)) return false;
  const type=response.headers.get("Content-Type")||"";
  return DOCS.has(url) ? type.includes("text/html") : !type.includes("text/html");
}
async function publicFetch(url) {
  // Never send credentials when retrieving public cacheable files.
  const response=await fetch(url,{credentials:"omit",redirect:"error"});
  if (safe(response,url)) {
    const cache=await caches.open(CACHE);
    await cache.put(url,response.clone());
  }
  return response;
}
self.addEventListener("install", event=>{
  event.waitUntil((async()=>{
    for (const url of SEED) {
      const response=await publicFetch(url);
      if (!safe(response,url)) throw Error("Could not seed safe offline asset");
    }
    await self.skipWaiting();
  })());
});
self.addEventListener("activate",event=>{
  event.waitUntil((async()=>{
    for(const key of await caches.keys())
      if(key.startsWith("gkn-march-") && key!==CACHE) await caches.delete(key);
    await self.clients.claim();
  })());
});
self.addEventListener("fetch",event=>{
  const req=event.request, url=req.url;
  if(req.method!=="GET" || !url.startsWith(SCOPE) ||
     new URL(url).origin!==self.location.origin) return;
  if (DOCS.has(url)) {
    event.respondWith(publicFetch(url).catch(async()=>{
      const cache=await caches.open(CACHE);
      return await cache.match(url)||await cache.match(new URL("offline.html",SCOPE).href)||Response.error();
    }));
  } else if (ASSETS.has(url)) {
    event.respondWith((async()=>{
      const cache=await caches.open(CACHE);
      return await cache.match(url)||publicFetch(url);
    })());
  } else if(req.mode==="navigate") {
    // Unknown or form-bearing routes: network-only. Offline, offer a neutral
    // offline screen instead of a cached form, ticket, redirect or success state.
    event.respondWith(fetch(req).catch(async()=>{
      const cache=await caches.open(CACHE);
      return await cache.match(new URL("offline.html",SCOPE).href)||Response.error();
    }));
  }
});
