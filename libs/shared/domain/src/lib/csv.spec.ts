import { describe, expect, it } from 'vitest';
import { toCsv } from './csv';

const body = (...rows: Parameters<typeof toCsv>[0]) => toCsv(rows).slice(1);

describe('toCsv (FR-06-006)', () => {
  it('starts with the byte order mark and ends every row with CRLF', () => {
    expect(
      toCsv([
        ['Año', 2],
        [null, 'x'],
      ]),
    ).toBe('\uFEFFAño,2\r\n,x\r\n');
  });

  it('quotes commas, quotes and line breaks', () => {
    expect(body(['a,b', 'di "sí" ya', 'uno\ndos'])).toBe('"a,b","di ""sí"" ya","uno\ndos"\r\n');
  });

  it('never lets a cell run as a formula', () => {
    expect(body(['=1+1', '+507', '-2', '@SUM(A1)', ' =1', '\t=1'])).toBe(
      "'=1+1,'+507,'-2,'@SUM(A1),' =1,'\t=1\r\n",
    );
    expect(body(['=HYPERLINK("http://x")'])).toBe('"\'=HYPERLINK(""http://x"")"\r\n');
    expect(body(['a=b', -2])).toBe('a=b,-2\r\n');
  });
});
