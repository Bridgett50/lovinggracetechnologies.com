"""Add the language availability dropdown to a public March page."""

ROOT = '/god-knew-her-name-march-on-washington/'
ASSETS = ROOT + 'assets/world-languages/'
HEAD = f'''<link rel="stylesheet" href="{ASSETS}availability.css">
<script src="{ASSETS}availability.js" defer></script>
'''
PICKER = f'''
<details class="gkhn-languages" lang="en">
  <summary>Language</summary>
  <div class="gkhn-languages-panel">
    <button class="gkhn-language-close" type="button" hidden>Close</button>
    <p>English is available across the March website and Washington registration. The gatherings directory is also available in Spanish, French, and Portuguese.</p>
    <div class="gkhn-language-search" hidden>
      <label for="gkhn-language-filter">Search languages</label>
      <input id="gkhn-language-filter" type="search" autocomplete="off">
      <label for="gkhn-language-choice">Language availability</label>
      <select id="gkhn-language-choice"></select>
      <p role="status"></p>
      <p><a class="gkhn-language-open" hidden>Open the gatherings directory</a></p>
    </div>
    <noscript><a href="{ROOT}worldwide/">Open the worldwide gatherings directory</a></noscript>
  </div>
</details>
'''


def add_language_dropdown(html):
    if html.count('</head>') != 1 or html.count('</header>') != 1:
        raise ValueError('Expected a March page with one document head and one header.')
    return html.replace('</head>', HEAD + '</head>').replace('</header>', PICKER + '</header>')
