export const scrollClient = `'use strict';
const form = document.getElementById('scroll'), status = document.getElementById('status');
const button = document.getElementById('submit'), nameInput = document.getElementById('name');
let attempt, lastName, token, widget, working = false;
const update = () => { button.disabled = working || !token; };
form.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (working || !token) return;
  working = true;
  update();
  const name = document.getElementById('name').value.trim().normalize('NFC');
  if (lastName !== name) { lastName = name; attempt = crypto.randomUUID(); }
  status.textContent = 'Saving your name…';
  try {
    const response = await fetch('/api/scroll', { method:'POST', headers:{'Content-Type':'application/json'},
      body:JSON.stringify({ name, attempt, challenge:token }) });
    const result = await response.json();
    status.textContent = result.saved ? 'Your name was added to the Scroll.' : result.error;
    if(result.saved) form.hidden = true;
  } catch { status.textContent = 'Could not confirm the entry. Try again on this page.'; }
  finally { working = false; token = ''; update(); if(!form.hidden) turnstile.reset(widget); }
});
(async () => {
  try {
    const config = await (await fetch('/api/config')).json();
    if (!config.open) return;
    const script = document.createElement('script');
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    script.onload = () => {
      widget = turnstile.render('#verify', { sitekey:config.siteKey, action:'gkhn-scroll',
        callback(value) { token = value; update(); }, 'expired-callback'() { token = ''; update(); },
        'error-callback'() { token = ''; update(); status.textContent = 'Verification is unavailable.'; } });
      form.hidden = false;
      status.textContent = '';
      nameInput.focus();
    };
    script.onerror = () => { status.textContent = 'Verification could not load.'; };
    document.head.append(script);
  } catch { status.textContent = 'The Scroll could not be loaded.'; }
})();`;
