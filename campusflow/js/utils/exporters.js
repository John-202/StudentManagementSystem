// Report exporters. Excel/PDF libraries are loaded on demand from /vendor (CSP script-src 'self', SRI-verified).
import { VENDOR } from '../config/vendor.js';
import { appUrl } from '../config/constants.js';
import { saveBlob, toCsv, downloadCsv } from './csv.js';

const READY = { exceljs: () => Boolean(window.ExcelJS), jspdf: () => Boolean(window.jspdf?.jsPDF), autotable: () => typeof window.jspdf?.jsPDF?.API?.autoTable === 'function' };
const pending = new Map();
export function loadLib(name) {
  if (READY[name]()) return Promise.resolve();
  if (!pending.has(name)) {
    pending.set(name, new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = appUrl(`vendor/${VENDOR[name].file}`); s.integrity = VENDOR[name].integrity;
      s.onload = resolve; s.onerror = () => { pending.delete(name); reject(new Error('Could not load the export library.')); };
      document.head.append(s);
    }));
  }
  return pending.get(name);
}
export const safeFilename = (s) => String(s).replace(/[^\w.-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 80) || 'report';
const sheetName = (s) => String(s).replace(/[\[\]:*?/\\]/g, ' ').trim().slice(0, 31) || 'Report';
const stamp = () => new Date().toISOString().slice(0, 10);

export const exportCsv = ({ filename, headers, rows }) => downloadCsv(`${safeFilename(filename)}-${stamp()}.csv`, toCsv(headers, rows));

export async function exportXlsx({ filename, title, subtitle, headers, rows }) {
  await loadLib('exceljs');
  const wb = new window.ExcelJS.Workbook(); wb.created = new Date();
  const ws = wb.addWorksheet(sheetName(title));
  ws.addRow([title]).font = { bold: true, size: 14 }; ws.addRow([subtitle]); ws.addRow([]);
  const head = ws.addRow(headers); head.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  head.eachCell((c) => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF102B46' } }; });
  for (const r of rows) ws.addRow(r);             // plain values: strings stay strings, so "=1+1" is never evaluated as a formula
  headers.forEach((h, i) => { ws.getColumn(i + 1).width = Math.min(48, Math.max(String(h).length, ...rows.slice(0, 200).map((r) => String(r[i] ?? '').length)) + 2); });
  saveBlob(new Blob([await wb.xlsx.writeBuffer()], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), `${safeFilename(filename)}-${stamp()}.xlsx`);
}

export async function exportPdf({ filename, title, subtitle, headers, rows }) {
  await loadLib('jspdf'); await loadLib('autotable');
  const doc = new window.jspdf.jsPDF({ orientation: headers.length > 6 ? 'landscape' : 'portrait', unit: 'pt', format: 'a4' });
  doc.setFontSize(15); doc.text(title, 40, 44); doc.setFontSize(9); doc.setTextColor(113, 128, 150); doc.text(doc.splitTextToSize(subtitle, doc.internal.pageSize.getWidth() - 80), 40, 62);
  doc.autoTable({ head: [headers], body: rows.map((r) => r.map((c) => (c == null ? '' : String(c)))), startY: 84, styles: { fontSize: 8, cellPadding: 4 }, headStyles: { fillColor: [16, 43, 70] }, margin: { left: 40, right: 40 },
    didDrawPage: () => { doc.setFontSize(8); doc.text(`CampusFlow · page ${doc.internal.getNumberOfPages()}`, 40, doc.internal.pageSize.getHeight() - 20); } });
  doc.save(`${safeFilename(filename)}-${stamp()}.pdf`);
}
