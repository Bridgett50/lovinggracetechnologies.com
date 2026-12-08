(() => {
  'use strict';

  const scriptUrl = document.currentScript.src;
  document.addEventListener('DOMContentLoaded', initialize, {once: true});

  function initialize() {

    const marchRoot = '/god-knew-her-name-march-on-washington/';
    const assets = new URL('.', scriptUrl);
    const header = document.querySelector('header');
    if (!header) return;

    const messages = {
      en: ['Language', 'Search languages', 'Choose your language', 'Apply language'],
      es: ['Idioma', 'Buscar idiomas', 'Elige tu idioma', 'Aplicar idioma'],
      fr: ['Langue', 'Rechercher des langues', 'Choisir votre langue', 'Appliquer la langue'],
      pt: ['Idioma', 'Buscar idiomas', 'Escolha seu idioma', 'Aplicar idioma'],
    };
    const originalLanguage = document.documentElement.lang || 'en';
    const originalDirection = document.documentElement.getAttribute('dir');
    const labels = messages[originalLanguage] || messages.en;
    const directory = new Map([['en', ''], ['es', 'es/'], ['fr', 'fr/'], ['pt', 'pt/']]);
    const storedLanguage = 'gkhn-visitor-language';
    const blocked = 'script,style,textarea,noscript,code,pre,kbd,samp,svg,math,[contenteditable],[translate="no"],[data-private]';

    const widget = document.createElement('div');
    widget.className = 'gkhn-language';
    widget.setAttribute('translate', 'no');
    widget.innerHTML = '<details><summary></summary><div class="gkhn-language-panel">'
      + '<label for="gkhn-language-search"></label><input id="gkhn-language-search" type="search" autocomplete="off">'
      + '<label for="gkhn-language-options"></label><select id="gkhn-language-options"></select>'
      + '<button type="button"></button></div></details>'
      + '<p class="gkhn-language-status" role="status" aria-live="polite"></p>';
    header.append(widget);
    if (location.pathname.startsWith(marchRoot + 'worldwide/')) {
      const fallbackNav = header.querySelector('nav');
      if (fallbackNav) {
        fallbackNav.hidden = true;
        fallbackNav.classList.add('gkhn-language-fallback');
        fallbackNav.setAttribute('aria-hidden', 'true');
      }
    }
    const details = widget.querySelector('details');
    const summary = widget.querySelector('summary');
    const search = widget.querySelector('input');
    const select = widget.querySelector('select');
    const apply = widget.querySelector('button');
    const status = widget.querySelector('[role="status"]');
    summary.textContent = labels[0];
    widget.querySelector('[for="gkhn-language-search"]').textContent = labels[1];
    widget.querySelector('[for="gkhn-language-options"]').textContent = labels[2];
    apply.textContent = labels[3];

    const canonical = (code) => {
      try { return Intl.getCanonicalLocales(code)[0] || null; }
      catch { return null; }
    };
    const displayNames = new Intl.DisplayNames(['en'], {type: 'language', fallback: 'none'});
    const englishName = (code) => {
      try { return displayNames.of(code) || ''; }
      catch { return ''; }
    };
    const normalize = (name) => name.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase();
    let languages = Array.from(directory, ([code]) => ({code, name: {en:'English', es:'Español', fr:'Français', pt:'Português'}[code]}));
    let requested = null;
    let active = originalLanguage;
    let task = 0;
    let originals;
    let catalog;
    const originalLinks = new WeakMap();
    const urlLanguage = new URL(location.href).searchParams.get('lang');
    try { requested = canonical(urlLanguage || localStorage.getItem(storedLanguage)); }
    catch { requested = canonical(urlLanguage); }

    function showActiveLanguage() {
      const language = languages.find((item) => item.code === active);
      summary.textContent = labels[0] + ' · ' + (language?.name || active);
    }

    function persist(code) {
      try { localStorage.setItem(storedLanguage, code); } catch { /* URL links still preserve language. */ }
    }

    function setLanguageLinks(code) {
      if (!code) return;
      for (const anchor of document.querySelectorAll('a[href]:not([download])')) {
        const href = originalLinks.get(anchor) ?? anchor.getAttribute('href');
        if (!href || href.startsWith('#')) continue;
        const path = new URL(href, document.baseURI);
        if (path.origin !== location.origin) continue;
        if (/^\/march\/?$/.test(path.pathname)) path.pathname = marchRoot;
        if (!path.pathname.startsWith(marchRoot) ||
            (/\.[a-z0-9]+$/i.test(path.pathname) && !path.pathname.endsWith('.html'))) continue;
        originalLinks.set(anchor, href);
        path.searchParams.set('lang', code);
        anchor.href = path.href;
      }
    }

    function showOptions() {
      const needle = normalize(search.value.trim());
      const selected = select.value || requested || active;
      const fragment = document.createDocumentFragment();
      let count = 0;
      for (const item of languages) {
        if (needle && !normalize(item.name + ' ' + englishName(item.code) + ' ' + item.code).includes(needle)) continue;
        const option = new Option(item.name + ' (' + item.code + ')', item.code, false, selected === item.code);
        option.lang = item.code;
        option.dir = 'auto';
        fragment.append(option);
        count += 1;
      }
      select.replaceChildren(fragment);
      select.disabled = !count;
      apply.disabled = !count;
      if (count && select.selectedIndex === -1) select.selectedIndex = 0;
    }

    function loadCatalog() {
      if (catalog) return catalog;
      catalog = fetch(new URL('wikimedia-language-data.json', assets), {credentials:'same-origin'})
        .then((res) => { if (!res.ok) throw new Error(); return res.json(); })
        .then((data) => {
          const byCode = new Map();
          for (const [key, entry] of Object.entries(data.languages)) {
            const code = canonical(key);
            if (code && entry.length >= 3 && typeof entry[2] === 'string') {
              byCode.set(code, {code, name:entry[2], rtl:data.rtlscripts.includes(entry[0])});
            }
          }
          languages = [...byCode.values()].sort((a, b) => a.name.localeCompare(b.name) || a.code.localeCompare(b.code));
          showOptions();
        }).catch(() => { status.textContent = 'The worldwide language list could not load. Try reopening the selector.'; catalog = null; });
      return catalog;
    }

    function collect() {
      const points = [];
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        if (!n.nodeValue.trim() || n.parentElement.closest(blocked)) continue;
        const parent = n.parentElement;
        const before = n.nodeValue;
        // Freeze submitted values before changing visible option or button text.
        if (parent instanceof HTMLOptionElement && !parent.hasAttribute('value')) parent.value = parent.value;
        points.push({before, read: () => n.nodeValue, write: (value) => { n.nodeValue = value; }});
      }
      for (const element of document.body.querySelectorAll('[aria-label], [title], [placeholder], img[alt], input[type="submit"]')) {
        if (element.closest(blocked)) continue;
        for (const attribute of ['aria-label', 'title', 'placeholder', 'alt', 'value']) {
          if (attribute === 'value' && !(element instanceof HTMLInputElement && element.type === 'submit')) continue;
          const before = element.getAttribute(attribute);
          if (before?.trim()) points.push({before, read: () => element.getAttribute(attribute), write: (value) => element.setAttribute(attribute, value)});
        }
      }
      points.push({before:document.title, read:() => document.title, write:(value) => { document.title = value; }});
      return points;
    }

    function directoryRoute(code) {
      if (!location.pathname.startsWith(marchRoot + 'worldwide/') || !directory.has(code)) return false;
      if (!/^worldwide\/(?:(?:es|fr|pt)\/)?(?:index\.html)?$/.test(location.pathname.slice(marchRoot.length))) return false;
      const path = marchRoot + 'worldwide/' + directory.get(code);
      if (location.pathname === path) return false;
      persist(code);
      window.location.assign(path);
      return true;
    }

    function restoreOriginal() {
      originals?.forEach((p) => p.write(p.before));
      document.documentElement.lang = originalLanguage;
      if (originalDirection) document.documentElement.dir = originalDirection;
      else document.documentElement.removeAttribute('dir');
      active = originalLanguage;
      showActiveLanguage();
    }

    function withTimeout(operation, limit) {
      let timer;
      const deadline = new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('Translation timed out')), limit);
      });
      return Promise.race([operation, deadline]).finally(() => clearTimeout(timer));
    }

    async function translate(code, explicit) {
      if (!code) return;
      requested = code;
      if (explicit) {
        const url = new URL(location.href);
        url.searchParams.set('lang', code);
        history.replaceState(history.state, '', url);
        persist(code);
      }
      setLanguageLinks(code);
      const job = ++task;
      const native = languages.find((item) => item.code === code);
      if (explicit && directoryRoute(code)) return;
      if (code === originalLanguage || code === active) {
        if (code === originalLanguage) restoreOriginal();
        status.textContent = '';
        persist(code);
        return;
      }
      if (!globalThis.Translator?.availability) {
        restoreOriginal();
        status.textContent = 'Page translation to ' + (native?.name || code) + ' is unavailable in this browser. The original text is shown.';
        if (explicit) persist(code);
        return;
      }

      const settings = {sourceLanguage:originalLanguage, targetLanguage:code};
      let translator;
      try {
        status.textContent = 'Checking on-device language availability…';
        const availability = await withTimeout(Translator.availability(settings), 8000);
        if (job !== task) return;
        if (availability === 'unavailable') {
          restoreOriginal();
          status.textContent = 'Page translation to ' + (native?.name || code) + ' is unavailable. The original text is shown.';
          if (explicit) persist(code);
          return;
        }
        if (availability !== 'available' && !explicit) {
          restoreOriginal();
          status.textContent = 'Open Language and select Apply language to load ' + (native?.name || code) + ' on this device.';
          return;
        }
        status.textContent = 'Translating this page on your device…';
        translator = await withTimeout(Translator.create(settings), 45000);
        if (job !== task) return;
        originals ??= collect();
        const unique = [...new Set(originals.map((p) => p.before.trim()))];
        const results = new Map();
        let counter = 0;
        await Promise.all(Array.from({length: Math.min(unique.length, 4)}, async () => {
          while (counter < unique.length && job === task) {
            const source = unique[counter++];
            const result = await translator.translate(source);
            results.set(source, result);
          }
        }));
        if (job !== task) return;
        for (const p of originals) {
          if (p.read() === p.before || active !== originalLanguage) {
            p.write(p.before.replace(/\S(?:[\s\S]*\S)?/, () => results.get(p.before.trim()) || p.before.trim()));
          }
        }
        document.documentElement.lang = code;
        document.documentElement.dir = native?.rtl ? 'rtl' : 'ltr';
        active = code;
        showActiveLanguage();
        persist(code);
        status.textContent = 'Machine translation shown. Select the original language to verify official information.';
        if (explicit) details.open = false;
      } catch {
        if (job === task) {
          restoreOriginal();
          status.textContent = 'The translation did not load. Please try again or select the original language.';
        }
      } finally {
        translator?.destroy?.();
      }
    }

    search.addEventListener('input', showOptions);
    apply.addEventListener('click', () => translate(select.value, true));
    const mobileNavButton = header.querySelector('.nav-menu-button');
    details.addEventListener('toggle', () => {
      if (!details.open) return;
      if (mobileNavButton?.getAttribute('aria-expanded') === 'true') mobileNavButton.click();
      loadCatalog();
    });
    mobileNavButton?.addEventListener('click', () => {
      if (mobileNavButton.getAttribute('aria-expanded') === 'true') details.open = false;
    });
    showOptions();
    if (requested && requested !== originalLanguage) {
      loadCatalog().then(() => translate(requested, false));
    } else if (directory.has(originalLanguage) && originalLanguage !== 'en') {
      requested = originalLanguage;
      persist(originalLanguage);
      showOptions();
      showActiveLanguage();
    }
    setLanguageLinks(requested);
  }
})();
