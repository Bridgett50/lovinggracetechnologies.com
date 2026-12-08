(() => {
  const picker = document.querySelector('.gkhn-languages');
  if (!picker) return;

  const header = picker.closest('header');
  const menu = header.querySelector('.nav-menu-button');
  const asset = new URL('wikimedia-language-data.json', document.currentScript.src);
  const root = '/god-knew-her-name-march-on-washington/';
  const published = new Map([
    ['en', {name: 'English', path: '', status: 'Website and registration'}],
    ['es', {name: 'Español', path: 'worldwide/es/', status: 'Gatherings directory only'}],
    ['fr', {name: 'Français', path: 'worldwide/fr/', status: 'Gatherings directory only'}],
    ['pt', {name: 'Português', path: 'worldwide/pt/', status: 'Gatherings directory only'}],
  ]);
  const closeButton = picker.querySelector('.gkhn-language-close');
  const form = picker.querySelector('.gkhn-language-search');
  const filter = picker.querySelector('input');
  const choice = picker.querySelector('select');
  const status = picker.querySelector('[role="status"]');
  const link = picker.querySelector('.gkhn-language-open');
  const localLanguage = document.documentElement.lang || 'en';
  const displayNames = typeof Intl.DisplayNames === 'function'
    ? new Intl.DisplayNames('en', {type: 'language', fallback: 'none'})
    : null;
  const normalize = (value) => value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  let languages = new Map(published);
  let catalog;

  function details() {
    const language = languages.get(choice.value);
    link.hidden = typeof language?.path !== 'string';
    if (!language) {
      status.textContent = 'No matching languages.';
    } else if (choice.value === 'en') {
      link.href = root;
      link.textContent = 'Open the March homepage';
      status.textContent = 'English is available for the full March website and Washington registration.';
    } else if (language.path) {
      link.href = root + language.path;
      link.textContent = 'Open the gatherings directory';
      status.textContent = language.name + ' is available for the gatherings directory. Washington registration is in English.';
    } else {
      status.textContent = 'March website translation is not available in ' + language.name + '.';
    }
  }

  function render(selected = choice.value || localLanguage) {
    const query = normalize(filter.value.trim());
    const options = Array.from(languages, ([code, language]) => {
      const name = displayNames?.of(code) || '';
      if (query && !normalize(language.name + ' ' + name + ' ' + code).includes(query)) return null;
      const option = new Option(language.name + ' (' + code + ') · ' + (language.status || 'Unavailable'), code, false, code === selected);
      option.dir = 'auto';
      return option;
    }).filter(Boolean);
    choice.replaceChildren(...options);
    if (options.length && choice.selectedIndex === -1) choice.selectedIndex = 0;
    choice.disabled = options.length === 0;
    details();
  }

  async function loadCatalog() {
    const response = await fetch(asset);
    if (!response.ok) throw new Error('Language catalog unavailable');
    const data = await response.json();
    const entries = new Map();
    for (const [key, entry] of Object.entries(data.languages)) {
      if (entry.length < 3 || typeof entry[2] !== 'string') continue;
      try {
        const [code] = Intl.getCanonicalLocales(key);
        if (code) entries.set(code, {name: entry[2]});
      } catch {
        // The source also contains legacy identifiers outside BCP 47.
      }
    }
    for (const code of published.keys()) entries.delete(code);
    const alphabetical = [...entries].sort(([, a], [, b]) => a.name.localeCompare(b.name));
    languages = new Map([...published, ...alphabetical]);
    render();
  }

  function onOpen() {
    if (!picker.open) return;
    if (menu?.getAttribute('aria-expanded') === 'true') menu.click();
    catalog ??= loadCatalog().catch(() => {
      status.textContent = 'The full language list could not load. The published languages are still listed here.';
      catalog = null;
    });
  }

  menu?.addEventListener('click', () => {
    if (menu.getAttribute('aria-expanded') === 'true') picker.open = false;
  });
  picker.addEventListener('toggle', onOpen);
  function close() {
    picker.open = false;
    picker.querySelector('summary').focus();
  }

  closeButton.addEventListener('click', close);
  picker.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && picker.open) close();
  });
  filter.addEventListener('input', () => render());
  choice.addEventListener('change', details);
  closeButton.hidden = false;
  picker.classList.add('gkhn-languages-enhanced');
  form.hidden = false;
  render();
  onOpen();

  function updateScrollPadding() {
    const height = Math.ceil(header.getBoundingClientRect().height);
    document.documentElement.style.setProperty('--gkhn-header-height', height + 'px');
    document.documentElement.style.scrollPaddingTop = (height + 12) + 'px';
  }

  updateScrollPadding();
  if (typeof ResizeObserver === 'function') {
    new ResizeObserver(updateScrollPadding).observe(header);
  } else {
    window.addEventListener('resize', updateScrollPadding);
  }
})();
