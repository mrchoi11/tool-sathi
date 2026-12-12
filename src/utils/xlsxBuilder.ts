import JSZip from 'jszip';

export interface ExcelSheetData {
  name: string;
  rows: string[][];
}

function escapeXml(str: string): string {
  // Strip invalid XML 1.0 control characters (keep tab, LF, CR)
  const cleaned = Array.from(str)
    .filter(ch => {
      const c = ch.charCodeAt(0);
      return c >= 0x20 || c === 9 || c === 10 || c === 13;
    })
    .join('');
  return cleaned
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function colIndexToLetters(idx: number): string {
  let n = idx + 1;
  let result = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    result = String.fromCharCode(65 + rem) + result;
    n = Math.floor((n - 1) / 26);
  }
  return result;
}

function sanitizeSheetName(raw: string, fallbackIndex: number): string {
  const cleaned = raw.replace(/[\\/*?:[\]]/g, ' ').trim();
  const safe = cleaned || `Sheet ${fallbackIndex}`;
  return safe.slice(0, 31);
}

function isNumericCell(val: string): boolean {
  const trimmed = val.trim();
  if (trimmed === '' || trimmed.length > 15) return false;
  // Keep leading-zero strings (zip codes, phone/invoice IDs like 00123) as text
  if (/^0\d+$/.test(trimmed)) return false;
  return /^-?\d+(?:\.\d+)?$/.test(trimmed);
}

function buildWorksheetXml(rows: string[][]): string {
  const colWidths: number[] = [];
  for (const row of rows) {
    row.forEach((cell, cIdx) => {
      const len = Math.min(55, Math.max(10, (cell || '').length + 3));
      if (!colWidths[cIdx] || len > colWidths[cIdx]) {
        colWidths[cIdx] = len;
      }
    });
  }

  const colsXml =
    colWidths.length > 0
      ? '<cols>' +
        colWidths
          .map((w, idx) => `<col min="${idx + 1}" max="${idx + 1}" width="${w}" customWidth="1"/>`)
          .join('') +
        '</cols>'
      : '';

  const rowsXml = rows
    .map((row, rIdx) => {
      const rowNum = rIdx + 1;
      const cellsXml = row
        .map((val, cIdx) => {
          const ref = `${colIndexToLetters(cIdx)}${rowNum}`;
          const styleAttr = rIdx === 0 ? ' s="1"' : '';
          const text = val ?? '';
          if (isNumericCell(text)) {
            return `<c r="${ref}"${styleAttr}><v>${text.trim()}</v></c>`;
          }
          return `<c r="${ref}" t="inlineStr"${styleAttr}><is><t xml:space="preserve">${escapeXml(text)}</t></is></c>`;
        })
        .join('');
      return `<row r="${rowNum}">${cellsXml}</row>`;
    })
    .join('');

  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    colsXml +
    `<sheetData>${rowsXml}</sheetData>` +
    '</worksheet>'
  );
}

export async function buildXlsxBlob(sheets: ExcelSheetData[]): Promise<Blob> {
  const safeSheets = sheets.length > 0 ? sheets : [{ name: 'Sheet1', rows: [['No data extracted']] }];
  const usedNames = new Set<string>();
  const normalized = safeSheets.map((s, idx) => {
    let name = sanitizeSheetName(s.name, idx + 1);
    while (usedNames.has(name.toLowerCase())) {
      const suffix = `_${idx + 1}`;
      name = name.slice(0, 31 - suffix.length) + suffix;
    }
    usedNames.add(name.toLowerCase());
    return { name, rows: s.rows };
  });

  const zip = new JSZip();

  const contentTypes =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
    '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
    normalized
      .map(
        (_, i) =>
          `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`
      )
      .join('') +
    '</Types>';
  zip.file('[Content_Types].xml', contentTypes);

  zip.file(
    '_rels/.rels',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
      '</Relationships>'
  );

  const stylesXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    '<fonts count="2">' +
    '<font><sz val="11"/><name val="Calibri"/></font>' +
    '<font><b/><sz val="11"/><color rgb="FF1E1B4B"/><name val="Calibri"/></font>' +
    '</fonts>' +
    '<fills count="3">' +
    '<fill><patternFill patternType="none"/></fill>' +
    '<fill><patternFill patternType="gray125"/></fill>' +
    '<fill><patternFill patternType="solid"><fgColor rgb="FFEEF2FF"/><bgColor indexed="64"/></patternFill></fill>' +
    '</fills>' +
    '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
    '<cellXfs count="2">' +
    '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
    '<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>' +
    '</cellXfs>' +
    '</styleSheet>';
  zip.file('xl/styles.xml', stylesXml);

  const workbookXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
    '<sheets>' +
    normalized
      .map(
        (s, i) => `<sheet name="${escapeXml(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`
      )
      .join('') +
    '</sheets>' +
    '</workbook>';
  zip.file('xl/workbook.xml', workbookXml);

  const workbookRels =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    normalized
      .map(
        (_, i) =>
          `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`
      )
      .join('') +
    `<Relationship Id="rId${normalized.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
    '</Relationships>';
  zip.file('xl/_rels/workbook.xml.rels', workbookRels);

  normalized.forEach((s, i) => {
    zip.file(`xl/worksheets/sheet${i + 1}.xml`, buildWorksheetXml(s.rows));
  });

  return zip.generateAsync({
    type: 'blob',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}

export function rowsToCsvBlob(rows: string[][]): Blob {
  const csv = rows
    .map(row =>
      row
        .map(cell => {
          const s = (cell ?? '').replace(/"/g, '""');
          return /[",\r\n]/.test(s) ? `"${s}"` : s;
        })
        .join(',')
    )
    .join('\r\n');
  return new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' });
}
