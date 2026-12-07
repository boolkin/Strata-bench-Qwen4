
document.querySelectorAll('table.sortable').forEach((table) => {
  const tbody = table.tBodies[0];
  if (!tbody) return;
  table.querySelectorAll('th').forEach((th, idx) => {
    th.addEventListener('click', () => {
      const dir = th.dataset.dir === 'asc' ? 'desc' : 'asc';
      table.querySelectorAll('th').forEach((h) => h.removeAttribute('data-dir'));
      th.dataset.dir = dir;
      const rows = Array.from(tbody.rows);
      rows.sort((a, b) => {
        const ca = a.cells[idx], cb = b.cells[idx];
        const va = ca?.dataset.sort ?? ca?.textContent.trim() ?? '';
        const vb = cb?.dataset.sort ?? cb?.textContent.trim() ?? '';
        const na = Number(va), nb = Number(vb);
        const numeric = va !== '' && vb !== '' && Number.isFinite(na) && Number.isFinite(nb);
        let cmp = numeric ? na - nb : String(va).localeCompare(String(vb), 'ru', {numeric:true, sensitivity:'base'});
        return dir === 'asc' ? cmp : -cmp;
      });
      rows.forEach((r) => tbody.appendChild(r));
    });
  });
});
