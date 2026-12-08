export const reply = (data, status = 200) => Response.json(data, {
  status, headers: { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff' }
});

export async function requestData(request) {
  if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) throw new Error('invalid');
  const reader = request.body?.getReader();
  if (!reader) throw new Error('invalid');
  const chunks = new Uint8Array(4096);
  let length = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    if (length + value.length > chunks.length) {
      await reader.cancel();
      throw new Error('invalid');
    }
    chunks.set(value, length);
    length += value.length;
  }
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(chunks.subarray(0, length)));
}

export function page(title, contents) {
  return new Response(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>${title}</title><style>:root{color-scheme:light;background:#fbf7ef;color:#292018;font:100% system-ui,sans-serif}main{max-width:42rem;margin:2rem auto;padding:1rem}h1,h2{font-family:Georgia,serif;color:#701d32}section{background:white;border:1px solid #bfa884;border-radius:.5rem;padding:1rem;margin:1rem 0}input,button{font:inherit;padding:.6rem;max-width:100%;box-sizing:border-box}a{color:#701d32}button{color:white;background:#701d32;border:0;border-radius:.25rem}button:disabled{opacity:.65}:focus-visible{outline:3px solid #215e50;outline-offset:3px}</style><main><p>God Knew Her Name March on Washington</p>${contents}</main></html>`, {
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'self'; style-src 'unsafe-inline'; script-src 'self' https://challenges.cloudflare.com; frame-src https://challenges.cloudflare.com; object-src 'none'; base-uri 'none'; frame-ancestors 'none'" }
  });
}

export const escapeHtml = (text) => String(text).replace(/[&<>"']/g, (c) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
})[c]);
