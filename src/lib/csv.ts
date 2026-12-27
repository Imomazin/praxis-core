/** CSV cells for spreadsheet-bound exports. */
export const csvCell = (v: unknown) => {
  // Finite numbers are written bare so negative values stay numeric.
  if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  const s = v === null || v === undefined ? '' : String(v);
  // Neutralise spreadsheet formula injection and quote.
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
};
export const csvLine = (cells: unknown[]) => cells.map(csvCell).join(',');
