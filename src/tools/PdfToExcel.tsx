import React, { useState } from 'react';
import { FileSpreadsheet, Download, AlertCircle, CheckCircle2, Table } from 'lucide-react';
import { saveAs } from 'file-saver';
import { loadPdfDocument } from '../utils/pdfjsLoader';
import { buildXlsxBlob, rowsToCsvBlob, type ExcelSheetData } from '../utils/xlsxBuilder';
import './tools.css';

interface TextRun {
  str: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

type ExtractionMode = 'table' | 'lines';
type SheetGrouping = 'separate' | 'combined';

function clusterColumnPositions(segments: { x: number; text: string }[][], tolerance = 14): number[] {
  const allX: number[] = [];
  for (const row of segments) {
    for (const seg of row) {
      allX.push(seg.x);
    }
  }
  allX.sort((a, b) => a - b);

  const anchors: number[] = [];
  for (const x of allX) {
    if (anchors.length === 0 || x - anchors[anchors.length - 1] > tolerance) {
      anchors.push(x);
    }
  }
  return anchors;
}

function extractPageRows(items: TextRun[], mode: ExtractionMode): string[][] {
  if (items.length === 0) return [];

  // Group into horizontal lines by Y coordinate
  const sorted = [...items].sort((a, b) => b.y - a.y || a.x - b.x);
  const lines: TextRun[][] = [];

  for (const item of sorted) {
    const lastLine = lines[lines.length - 1];
    if (!lastLine) {
      lines.push([item]);
      continue;
    }
    const avgH = Math.max(8, lastLine[0].height || item.height || 10);
    if (Math.abs(lastLine[0].y - item.y) <= Math.max(3.5, avgH * 0.48)) {
      lastLine.push(item);
    } else {
      lines.push([item]);
    }
  }

  for (const line of lines) {
    line.sort((a, b) => a.x - b.x);
  }

  if (mode === 'lines') {
    return lines
      .map(line => [line.map(t => t.str).join(' ').replace(/\s+/g, ' ').trim()])
      .filter(r => r[0] !== '');
  }

  // Merge adjacent runs on the same line into logical cell segments separated by column gaps
  const lineSegments: { x: number; text: string }[][] = lines.map(line => {
    const segs: { x: number; endX: number; text: string }[] = [];
    for (const run of line) {
      const txt = run.str;
      if (!txt.trim()) continue;
      const charW = Math.max(4, run.width / Math.max(1, txt.length));
      const gapThreshold = Math.max(10, charW * 2.3);
      const prev = segs[segs.length - 1];

      if (prev && run.x - prev.endX <= gapThreshold) {
        const needsSpace = run.x - prev.endX > charW * 0.25 && !prev.text.endsWith(' ') && !txt.startsWith(' ');
        prev.text += (needsSpace ? ' ' : '') + txt;
        prev.endX = Math.max(prev.endX, run.x + run.width);
      } else {
        segs.push({ x: run.x, endX: run.x + run.width, text: txt.trim() });
      }
    }
    return segs.map(s => ({ x: s.x, text: s.text.trim() })).filter(s => s.text !== '');
  }).filter(row => row.length > 0);

  if (lineSegments.length === 0) return [];

  // Align cells into shared column grid when column count looks tabular
  const anchors = clusterColumnPositions(lineSegments, 16);
  const maxCols = Math.min(24, anchors.length);

  if (maxCols <= 1) {
    return lineSegments.map(seg => [seg.map(s => s.text).join(' ')]);
  }

  return lineSegments.map(row => {
    if (anchors.length > 24) {
      return row.map(s => s.text);
    }
    const cells = new Array<string>(anchors.length).fill('');
    for (const seg of row) {
      let bestIdx = 0;
      let bestDist = Infinity;
      for (let i = 0; i < anchors.length; i++) {
        const d = Math.abs(seg.x - anchors[i]);
        if (d < bestDist) {
          bestDist = d;
          bestIdx = i;
        }
      }
      cells[bestIdx] = cells[bestIdx] ? `${cells[bestIdx]} ${seg.text}` : seg.text;
    }
    // Trim trailing empty columns
    let lastNonEmpty = cells.length - 1;
    while (lastNonEmpty > 0 && cells[lastNonEmpty] === '') lastNonEmpty--;
    return cells.slice(0, lastNonEmpty + 1);
  });
}

export default function PdfToExcel() {
  const [file, setFile] = useState<File | null>(null);
  const [pageCount, setPageCount] = useState<number>(0);
  const [mode, setMode] = useState<ExtractionMode>('table');
  const [grouping, setGrouping] = useState<SheetGrouping>('separate');
  const [isProcessing, setIsProcessing] = useState<boolean>(false);
  const [progressText, setProgressText] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [sheets, setSheets] = useState<ExcelSheetData[]>([]);
  const [activeSheetIdx, setActiveSheetIdx] = useState<number>(0);

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;

    setFile(f);
    setSheets([]);
    setErrorMsg('');
    setProgressText('');
    setPageCount(0);
    setActiveSheetIdx(0);

    try {
      const { pdf, dispose } = await loadPdfDocument(f);
      setPageCount(pdf.numPages);
      await dispose();
    } catch (err) {
      setErrorMsg(
        'Could not parse PDF file. Make sure it is a valid, unencrypted PDF. (' +
          ((err as Error)?.message || 'Parse error') +
          ')'
      );
    }
  };

  const handleExtract = async () => {
    if (!file) return;
    setIsProcessing(true);
    setErrorMsg('');
    setSheets([]);
    setActiveSheetIdx(0);

    let disposePdf: (() => Promise<void>) | null = null;
    try {
      const loaded = await loadPdfDocument(file);
      const pdf = loaded.pdf;
      disposePdf = loaded.dispose;
      const total = pdf.numPages;
      const extractedSheets: ExcelSheetData[] = [];
      const combinedRows: string[][] = [];

      for (let i = 1; i <= total; i++) {
        setProgressText(`Extracting page ${i} of ${total}...`);
        const page = await pdf.getPage(i);
        const content = await page.getTextContent();

        const runs: TextRun[] = [];
        for (const item of content.items) {
          if ('str' in item && item.str.trim() !== '') {
            runs.push({
              str: item.str,
              x: item.transform[4] ?? 0,
              y: item.transform[5] ?? 0,
              width: item.width ?? 0,
              height: Math.abs(item.transform[3] ?? item.height ?? 10),
            });
          }
        }

        const pageRows = extractPageRows(runs, mode);
        if (grouping === 'separate') {
          extractedSheets.push({
            name: `Page ${i}`,
            rows: pageRows.length > 0 ? pageRows : [['(No selectable text found on this page)']],
          });
        } else {
          combinedRows.push(...pageRows);
        }

        page.cleanup();
      }

      if (grouping === 'combined') {
        extractedSheets.push({
          name: 'All Pages',
          rows: combinedRows.length > 0 ? combinedRows : [['(No selectable text found in PDF)']],
        });
      }

      setSheets(extractedSheets);
      setProgressText('');
    } catch (err) {
      setErrorMsg('Failed to extract PDF tables: ' + ((err as Error)?.message || 'Unknown error'));
    } finally {
      if (disposePdf) {
        await disposePdf();
      }
      setIsProcessing(false);
    }
  };

  const baseName = file?.name.replace(/\.pdf$/i, '') || 'extracted';

  const handleDownloadXlsx = async () => {
    if (sheets.length === 0) return;
    const blob = await buildXlsxBlob(sheets);
    saveAs(blob, `${baseName}.xlsx`);
  };

  const handleDownloadCsv = () => {
    const active = sheets[activeSheetIdx];
    if (!active) return;
    const blob = rowsToCsvBlob(active.rows);
    saveAs(blob, `${baseName}-${active.name.toLowerCase().replace(/\s+/g, '-')}.csv`);
  };

  const activeSheet = sheets[activeSheetIdx];
  const previewRows = activeSheet ? activeSheet.rows.slice(0, 60) : [];
  const totalRowsCount = sheets.reduce((acc, s) => acc + s.rows.length, 0);

  return (
    <div className="tool-container">
      <div className="tool-card-panel">
        {!file ? (
          <label className="tool-dropzone">
            <input type="file" accept="application/pdf,.pdf" onChange={handleFileUpload} style={{ display: 'none' }} />
            <div className="tool-dropzone-icon">
              <FileSpreadsheet size={24} />
            </div>
            <span className="tool-dropzone-text">Upload PDF Document</span>
            <span className="tool-dropzone-hint">Extract PDF tables &amp; structured rows into an Excel (.xlsx) workbook</span>
          </label>
        ) : (
          <div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px', marginBottom: 'var(--space-lg)' }}>
              <div>
                <strong style={{ fontSize: '1.05rem', display: 'block' }}>{file.name}</strong>
                <span style={{ fontSize: '0.85rem', color: 'var(--color-text-muted)' }}>
                  Total Pages: <strong>{pageCount || 'Loading...'}</strong> &middot; 100% Client-Side Extraction
                </span>
              </div>
              <label className="btn btn-ghost btn-sm" style={{ cursor: 'pointer' }}>
                Change File
                <input type="file" accept="application/pdf,.pdf" onChange={handleFileUpload} style={{ display: 'none' }} />
              </label>
            </div>

            <div className="tool-options-grid" style={{ marginBottom: 'var(--space-lg)' }}>
              <div className="tool-option-field">
                <label className="tool-label" htmlFor="pdf-excel-mode">Extraction Mode</label>
                <select
                  id="pdf-excel-mode"
                  className="tool-input"
                  value={mode}
                  onChange={e => setMode(e.target.value as ExtractionMode)}
                  disabled={isProcessing}
                >
                  <option value="table">Auto Table Columns (Recommended)</option>
                  <option value="lines">One Row Per Line</option>
                </select>
              </div>

              <div className="tool-option-field">
                <label className="tool-label" htmlFor="pdf-excel-grouping">Workbook Sheets</label>
                <select
                  id="pdf-excel-grouping"
                  className="tool-input"
                  value={grouping}
                  onChange={e => setGrouping(e.target.value as SheetGrouping)}
                  disabled={isProcessing}
                >
                  <option value="separate">Separate Sheet Per PDF Page</option>
                  <option value="combined">Combine All Pages Into 1 Sheet</option>
                </select>
              </div>
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', alignItems: 'center' }}>
              <button
                type="button"
                onClick={handleExtract}
                disabled={isProcessing || pageCount === 0}
                className="btn btn-primary"
                style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}
              >
                <Table size={16} />
                {isProcessing ? (progressText || 'Extracting Data...') : 'Convert PDF to Excel (.xlsx)'}
              </button>

              {sheets.length > 0 && (
                <>
                  <button
                    type="button"
                    onClick={handleDownloadXlsx}
                    className="btn btn-secondary"
                    style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}
                  >
                    <Download size={16} /> Download Excel (.xlsx)
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadCsv}
                    className="btn btn-ghost btn-sm"
                    style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
                  >
                    <Download size={14} /> Download CSV
                  </button>
                </>
              )}
            </div>
          </div>
        )}

        {errorMsg && (
          <div style={{ marginTop: 'var(--space-md)', padding: '12px 14px', borderRadius: '10px', background: 'rgba(239, 68, 68, 0.08)', border: '1px solid rgba(239, 68, 68, 0.28)', color: '#b91c1c', display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.9rem' }}>
            <AlertCircle size={16} />
            <span>{errorMsg}</span>
          </div>
        )}
      </div>

      {sheets.length > 0 && activeSheet && (
        <div className="tool-card-panel">
          <div className="tool-result-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', marginBottom: 'var(--space-md)' }}>
            <span className="tool-result-title" style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
              <CheckCircle2 size={18} style={{ color: '#10b981' }} />
              Extracted {totalRowsCount} rows across {sheets.length} {sheets.length === 1 ? 'sheet' : 'sheets'}
            </span>
            <button
              type="button"
              onClick={handleDownloadXlsx}
              className="btn btn-primary btn-sm"
              style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
            >
              <Download size={14} /> Download .XLSX
            </button>
          </div>

          {sheets.length > 1 && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginBottom: 'var(--space-md)' }}>
              {sheets.map((s, idx) => (
                <button
                  key={s.name}
                  type="button"
                  onClick={() => setActiveSheetIdx(idx)}
                  className={`btn btn-sm ${idx === activeSheetIdx ? 'btn-primary' : 'btn-ghost'}`}
                >
                  {s.name} ({s.rows.length})
                </button>
              ))}
            </div>
          )}

          <div style={{ overflowX: 'auto', border: '1px solid var(--color-border)', borderRadius: '8px', background: '#ffffff' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.84rem' }}>
              <tbody>
                {previewRows.map((row, rIdx) => (
                  <tr
                    key={rIdx}
                    style={{
                      background: rIdx === 0 ? '#eef2ff' : rIdx % 2 === 1 ? '#f8fafc' : '#ffffff',
                      fontWeight: rIdx === 0 ? 700 : 400,
                    }}
                  >
                    <td style={{ padding: '7px 10px', borderBottom: '1px solid #e2e8f0', borderRight: '1px solid #e2e8f0', color: '#64748b', width: '42px', textAlign: 'right', fontSize: '0.76rem' }}>
                      {rIdx + 1}
                    </td>
                    {row.map((cell, cIdx) => (
                      <td
                        key={cIdx}
                        style={{
                          padding: '7px 10px',
                          borderBottom: '1px solid #e2e8f0',
                          borderRight: '1px solid #e2e8f0',
                          color: '#0f172a',
                          whiteSpace: 'pre-wrap',
                          minWidth: '90px',
                        }}
                      >
                        {cell}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {activeSheet.rows.length > 60 && (
            <p style={{ marginTop: '8px', fontSize: '0.8rem', color: 'var(--color-text-muted)' }}>
              Showing first 60 of {activeSheet.rows.length} rows in preview. All {activeSheet.rows.length} rows are included in the downloaded Excel file.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
