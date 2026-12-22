/** RFC 4180 cell, with spreadsheet formula injection neutralised. */
export function csvCell(v: unknown): string {
  let s = v === null || v === undefined ? '' : Array.isArray(v) ? v.join(' | ') : typeof v === 'object' ? JSON.stringify(v) : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export const csvLine = (cells: unknown[]) => cells.map(csvCell).join(',');

export const toCsv = (header: string[], rows: unknown[][]) => [csvLine(header), ...rows.map(csvLine)].join('\r\n') + '\r\n';
