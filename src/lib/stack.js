// use:stack on a <table>: below tablet width (see .stack in app.css) each row becomes a card, so wide
// tables never scroll sideways. This labels every cell with its column's heading (from the last header
// row; a grouped heading above it, like "Dialling", goes in front) and keeps the labels right as rows change.
export function stack(table) {
  const label = () => {
    const rows = table.tHead?.rows;
    if (!rows?.length) return;
    const last = rows[rows.length - 1];
    const heads = [];
    for (const th of last.cells) for (let i = 0; i < (th.colSpan || 1); i++) heads.push(th.textContent.trim());
    // a group row above (colspans): its name in front, e.g. "Closing: Calls"
    const groups = [];
    if (rows.length > 1) for (const th of rows[0].cells) for (let i = 0; i < (th.colSpan || 1); i++) groups.push(th.textContent.trim());
    for (const body of [...table.tBodies, ...(table.tFoot ? [table.tFoot] : [])])
      for (const tr of body.rows) {
        let col = 0;
        for (const td of tr.cells) {
          const h = heads[col] || '';
          const g = groups[col] && groups[col] !== h ? groups[col] : '';
          const want = g && h ? `${g}: ${h}` : h;
          if (td.dataset.label !== want) td.dataset.label = want;
          col += td.colSpan || 1;
        }
      }
  };
  table.classList.add('stack');
  label();
  const watch = new MutationObserver(() => label());
  watch.observe(table, { childList: true, subtree: true, characterData: true });
  return { destroy: () => watch.disconnect() };
}
