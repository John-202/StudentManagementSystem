// CSV export with spreadsheet formula-injection protection (cells starting with = + - @ are prefixed with ').
const DANGEROUS = /^[=+\-@\t\r]/;
export function csvCell(v) {
  if (v == null) return '';
  let s = String(v);
  if (typeof v !== 'number' && DANGEROUS.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
export const toCsv = (headers, rows) => [headers, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n');
export function saveBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement('a'), { href: url, download: filename }); document.body.append(a); a.click(); a.remove(); URL.revokeObjectURL(url);
}
export const downloadCsv = (filename, csv) => saveBlob(new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' }), filename);
