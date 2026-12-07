(() => {
  const search = document.querySelector('#gathering-search');
  const rows = [...document.querySelectorAll('[data-listing]')];
  const empty = document.querySelector('#no-results');
  const normalize = (text) => text.toLocaleLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
  const labels = rows.map((row) => normalize(row.textContent));

  search.addEventListener('input', () => {
    const query = normalize(search.value.trim());
    let matches = 0;

    rows.forEach((row, index) => {
      row.hidden = !labels[index].includes(query);
      if (!row.hidden) matches += 1;
    });
    empty.hidden = matches > 0;
  });
})();
