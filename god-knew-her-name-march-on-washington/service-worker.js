/* God Knew Her Name March on Washington — service worker.
   Registered from march pages; its scope is this directory only.
   Caches public march pages and assets for offline reading.
   Form submissions (POST) and private data are never cached.
   v2 (Nov 27, 2026): new cache name so browsers install this worker and
   drop the v1 cache; documents are network-first (fresh copy wins,
   cache is the offline fallback); static assets stay cache-first
   under the current cache name.
   v3 (Nov 27, 2026): cache bumped in the same commit as the Toni Green
   page, the four-day schedule and the donation wiring, per the standing
   rule that every design publish bumps the cache version.
   v4 (Nov 27, 2026): cache bumped in the same commit as the About page
   band reorder (The Song opens the page; the 30th Anniversary moves to
   its background position before Event Status).
   v5 (Nov 27, 2026): cache bumped in the same commit as the Event
   Leadership listing update.
   v6 (Nov 27, 2026): cache bumped in the same build as the Attend page
   ticket rebuild, the new For Artists page, the homepage master-message
   block and the Transportation form's two new fields.
   v7 (Nov 27, 2026): cache bumped in the same commit as the homepage
   lead-magnet subscribe block and the new guide page (the guide page
   itself stays out of the CORE precache list below).
   v10 (Nov 28, 2026): cache bumped after restoring the site to its
   state from this morning, so browsers drop later caches.
   v12 (Nov 28, 2026): cache bumped in the same commit as the banner
   and navigation rebuild — the Phoenix Tree replaces the Namefold mark
   in the banner, the favicon and the app icons, and the flat nav list
   becomes dropdown groups (all 20 pages kept, tucked away).
   v13 (Nov 28, 2026): cache bumped in the same commit as the mobile
   navigation correction — on phones the whole nav list tucks behind
   one Menu button in the header instead of showing seven group rows.
   v14 (Nov 28, 2026): cache bumped in the same commit as the free /
   paid page separation — the paid special events move to their own
   Special Events page (nav: Plan Your Visit), Attend becomes
   free-only, and Schedule, FAQ and the guide keep pointer lines.
   v15 (Nov 28, 2026): cache bumped in the same commit as the phone
   Menu button correction — the standard three-line hamburger icon
   replaces the word "Menu" (the owner's correction); the button's
   aria-label, behavior and desktop presentation are unchanged.
   v18 (Nov 28, 2026): cache bumped in the same commit as the Grok
   batch — WHY sentence, About framing, Invited Guests rename,
   Register / Claim Your Free Ticket wording, the Toni Green page
   (TikTok link out, From Memphis block, Song Download Help form),
   Merchandise and Donate updates, and the revised privacy notice.
   v19 (Nov 28, 2026): cache bumped in the same commit as the Donate
   tax sentence narrowing (owner decision: "not tax-deductible as
   charitable contributions").
   v20 (Nov 28, 2026): cache bumped in the same commit as the Donate
   refund block (owner policy: no refunds), the Schedule page Register
   button, the Attend meta description opening, and the restored About
   participation paragraph.
   v21 (Nov 28, 2026): cache bumped in the same commit as the Song
   Download Help autoresponse wording — the owner's decision: the
   confirmation says the message has been received for review, with
   no promise that the team will reply.
   v22 (Nov 28, 2026): cache bumped in the same commit as the privacy
   notice move — off every form and into the site footer as fine
   print (wording unchanged) — and the footer organizer lines gaining
   "Event Organizer: Green Bridge" beside the organizing entity. */
/* v25 (Nov 29, 2026): cache bumped in the same commit as build-out
   Package D — new Hotels and Speakers pages, the Sponsorship Levels
   section on the Sponsors page, and the March Store preview on the
   Merchandise page (ChatGPT check READY WITH REVISIONS, corrections
   applied; every placeholder states possibilities, not commitments). */
/* v34 (Nov 29, 2026): cache bumped in the same commit as the One
   Human Family gatherings package (Release 1) — new One Human
   Family, Host a Gathering and Find a Gathering pages, a homepage
   participation bar, and the Watch and Gather cross-pointer
   (ChatGPT check READY WITH REVISIONS, corrections adopted). */
/* v49: Home and About editorial layout. */
/* v50: visitor planning and registration layout. */
/* v51: heading colors and shorter Home planning copy. */
/* v52: make the invitation explicit on Home and About. */
/* v53: show all four days on Home and About. */
/* v54: Prayer Brunch on the Sunday schedule. */
/* v55: group the schedule by date. */
/* v56: shared headings and navigation for the whole March site. */
/* v57: geographic clarity and integrated travel planning. */
/* v58: editorial, registration and visitor readability improvements. */
/* v59: attendee resource center and printable planning tools. */
/* v60: Phase 1 public event-policy consistency. */
/* v63: flyer downloads moved to the Media page only. */
/* v70: worldwide language availability dropdown. */
/* v71: account for wrapped headers at intermediate viewport heights. */
/* v75 (Dec 12, 2026): corrective package from the full-site Gate 1 +
   quantum review (founder Go Dec 12, 2026): master message verbatim on
   Resources, Guide and the kit PDFs; permit wording out of the homepage
   structured data; ruled leadership footer completed on all pages;
   em dashes removed from copy; Get Involved, Guide and the worldwide
   pages added to the sitemap and to this CORE precache list. */
/* v76 (Dec 25, 2026): Sunday, October 24, 2027 is the Prayer Brunch,
   not Attendees Travel Home (founder ruling; Gate 2 PASS; PR #20). */
/* v77 (Dec 28, 2026): dignity map build — 7-door navigation, Donate retired,
   gathering and Plan Your Visit pages merged, permit-status lines removed. */
var CACHE = "gkn-march-v80";
var CORE = [
  "./",
  "./index.html",
  "./offline.html",
  "./manifest.webmanifest",
  "./styles/brand-tokens.css",
  "./styles/brand-tokens.css?v=65",
  "./styles/march.css",
  "./styles/march.css?v=65",
  "./assets/world-languages/availability.css",
  "./assets/world-languages/availability.css?v=65",
  "./worldwide/worldwide.css?v=65",
  "./assets/world-languages/availability.js",
  "./assets/fonts/cormorant-garamond-latin.woff2",
  "./assets/fonts/cormorant-garamond-italic-latin.woff2",
  "./assets/fonts/quicksand.ttf",
  "./assets/fonts/manrope-latin.woff",
  "./assets/fonts/montserrat-latin.woff",
  "./assets/washington-highsmith.jpg",
  "./downloads/attendee-handbook.pdf",
  "./downloads/attendee-travel-checklist.pdf",
  "./assets/fonts/inter-latin.woff2",
  "./assets/phoenix-tree.png",
  "./about/",
  "./toni-green/",
  "./speakers/",
  "./for-artists/",
  "./schedule/",
  "./special-events/",
  "./attend/",
  "./one-human-family/",
  "./churches/",
  "./organizations/",
  "./states/",
  "./transportation/",
  "./hotels/",
  "./volunteer/",
  "./marshals/",
  "./sponsors/",
  "./media/",
  "./media-kit/",
  "./privacy/",
  "./accessibility/",
  "./updates/",
  "./faq/",
  "./contact/",
  "./merchandise/",
  "./stories/",
  "./resources/",
  "./attendee-center/",
  "./event-information/",
  "./get-involved/",
  "./worldwide/",
  "./worldwide/es/",
  "./worldwide/fr/",
  "./worldwide/pt/"
];

self.addEventListener("install", function (event) {
  event.waitUntil(
    caches.open(CACHE).then(function (cache) {
      return cache.addAll(CORE);
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener("activate", function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (key) {
        if (key.indexOf("gkn-march-") === 0 && key !== CACHE) {
          return caches.delete(key);
        }
        return null;
      }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener("fetch", function (event) {
  var request = event.request;
  if (request.method !== "GET") { return; }
  var sameOrigin = new URL(request.url).origin === self.location.origin;
  if (!sameOrigin || request.url.indexOf(self.registration.scope) !== 0) { return; }
  if (new URL(request.url).search) { return; }
  if (request.mode === "navigate" || request.destination === "document" || request.destination === "style" || request.url.indexOf(".css") !== -1) {
    event.respondWith(
      fetch(request).then(function (response) {
        if (!response.ok) return response;
        var copy = response.clone();
        caches.open(CACHE).then(function (cache) { cache.put(request, copy); });
        return response;
      }).catch(function () {
        return caches.match(request).then(function (hit) {
          return hit || caches.match("./offline.html");
        });
      })
    );
    return;
  }
  event.respondWith(
    caches.match(request).then(function (hit) {
      if (hit) { return hit; }
      return fetch(request).then(function (response) {
        if (sameOrigin && response.ok) {
          var copy = response.clone();
          caches.open(CACHE).then(function (cache) { cache.put(request, copy); });
        }
        return response;
      });
    })
  );
});
