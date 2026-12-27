/** Excel only reads accents in a CSV that starts with the UTF-8 byte order mark. */
const BYTE_ORDER_MARK = '\uFEFF';

/**
 * One cell. Text a spreadsheet would run as a formula gets a leading
 * apostrophe: names, reasons and browser strings come from outside the
 * organization. Quoted when it holds a comma, a quote or a line break.
 */
function csvCell(value: string): string {
  const safe = /^\s*[=+\-@]|^[\t\r]/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** A CSV file (RFC 4180) that opens as columns in Excel, Google Sheets and Numbers. */
export function toCsv(rows: readonly (readonly (string | number | null)[])[]): string {
  const lines = rows.map((row) =>
    row.map((cell) => (typeof cell === 'number' ? String(cell) : csvCell(cell ?? ''))).join(','),
  );
  return `${BYTE_ORDER_MARK}${lines.join('\r\n')}\r\n`;
}
