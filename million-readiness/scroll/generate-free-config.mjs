import { pathToFileURL } from 'node:url';

export function freeConfig(ids, worker = 'gkhn-scroll-free-staging') {
  if (![1, 2, 4, 8].includes(ids.length)) throw new Error('Supply 1, 2, 4 or 8 Scroll database IDs.');
  if (!ids.every((id) => /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id)) ||
      new Set(ids.map((id) => id.toLowerCase())).size !== ids.length) {
    throw new Error('Supply distinct D1 database IDs.');
  }
  if (!/^gkhn-scroll-[a-z0-9-]+$/.test(worker)) throw new Error('Choose a valid Scroll Worker name.');
  const bindings = ids.map((id, index) => `[[d1_databases]]
binding = "SCROLL_${index}"
database_id = "${id}"`).join('\n\n');
  return `name = "${worker}"
main = "worker.mjs"
compatibility_date = "2026-07-30"

[vars]
SCROLL_OPEN = "false"
SCROLL_DATABASE_COUNT = "${ids.length}"
TURNSTILE_SITE_KEY = ""

${bindings}
`;
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  try { process.stdout.write(freeConfig(process.argv.slice(2), process.env.GKHN_SCROLL_WORKER)); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
