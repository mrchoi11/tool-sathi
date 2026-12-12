import React, { useState } from 'react';
import { FileImage, Download, Archive, AlertCircle, CheckCircle2 } from 'lucide-react';
import JSZip from 'jszip';
import { saveAs } from 'file-saver';
import { loadPdfDocument } from '../utils/pdfjsLoader';
import './tools.css';

type OutputFormat = 'jpg' | 'png' | 'webp';

interface RenderedPage {
  pageNum: number;
  dataUrl: string;
  width: number;
  height: number;
}

const MIME_MAP: Record<OutputFormat, string> = {
  jpg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
};

function dataUrlToBlob(dataUrl: string): Blob {
  const [header, base64] = dataUrl.split(',');
  const mimeMatch = header.match(/data:(.*?);/);
  const mime = mimeMatch ? mimeMatch[1] : 'image/jpeg';
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
}

export default function PdfToJpg() {
  const [file, setFile] = useState<File | null>(null);
  const [pageCount, setPageCount] = useState<number>(0);
  const [format, setFormat] = useState<OutputFormat>('jpg');
  const [scale, setScale] = useState<number>(2);
  const [isProcessing, setIsProcessing] = useState<boolean>(false);
  const [isZipping, setIsZipping] = useState<boolean>(false);
  const [progressText, setProgressText] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [extractedPages, setExtractedPages] = useState<RenderedPage[]>([]);

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;

    setFile(f);
    setExtractedPages([]);
    setErrorMsg('');
    setProgressText('');
    setPageCount(0);

    try {
      const { pdf, dispose } = await loadPdfDocument(f);
      setPageCount(pdf.numPages);
      await dispose();
    } catch (err) {
      setErrorMsg(
        'Could not read this PDF file. Please verify it is a valid, non-password-protected PDF. (' +
          ((err as Error)?.message || 'Parse error') +
          ')'
      );
    }
  };

  const handleConvert = async () => {
    if (!file) return;
    setIsProcessing(true);
    setErrorMsg('');
    setExtractedPages([]);

    let disposePdf: (() => Promise<void>) | null = null;
    try {
      const loaded = await loadPdfDocument(file);
      const pdf = loaded.pdf;
      disposePdf = loaded.dispose;
      const count = pdf.numPages;
      setPageCount(count);
      const results: RenderedPage[] = [];
      const mime = MIME_MAP[format];

      for (let i = 1; i <= count; i++) {
        setProgressText(`Rendering page ${i} of ${count}...`);
        const page = await pdf.getPage(i);
        const viewport = page.getViewport({ scale });

        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.floor(viewport.width));
        canvas.height = Math.max(1, Math.floor(viewport.height));

        const ctx = canvas.getContext('2d');
        if (!ctx) {
          throw new Error('Browser canvas 2D context is unavailable.');
        }

        // Paint crisp solid white background so transparent PDFs render cleanly without black backdrops
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        await page.render({
          canvas,
          canvasContext: ctx,
          viewport,
        }).promise;

        const dataUrl = format === 'png'
          ? canvas.toDataURL(mime)
          : canvas.toDataURL(mime, 0.94);

        results.push({
          pageNum: i,
          dataUrl,
          width: canvas.width,
          height: canvas.height,
        });

        page.cleanup();
      }

      setExtractedPages(results);
      setProgressText('');
    } catch (err) {
      setErrorMsg('Failed to render PDF pages: ' + ((err as Error)?.message || 'Unknown error'));
    } finally {
      if (disposePdf) {
        await disposePdf();
      }
      setIsProcessing(false);
    }
  };

  const baseName = file?.name.replace(/\.pdf$/i, '') || 'document';

  const downloadSinglePage = (page: RenderedPage) => {
    const blob = dataUrlToBlob(page.dataUrl);
    saveAs(blob, `${baseName}-page-${String(page.pageNum).padStart(2, '0')}.${format}`);
  };

  const downloadAllAsZip = async () => {
    if (extractedPages.length === 0) return;
    setIsZipping(true);
    setErrorMsg('');

    try {
      const zip = new JSZip();
      for (const page of extractedPages) {
        const fileName = `${baseName}-page-${String(page.pageNum).padStart(2, '0')}.${format}`;
        zip.file(fileName, dataUrlToBlob(page.dataUrl));
      }
      const zipBlob = await zip.generateAsync({ type: 'blob' });
      saveAs(zipBlob, `${baseName}-images.zip`);
    } catch (err) {
      setErrorMsg('Failed to create ZIP archive: ' + ((err as Error)?.message || 'Unknown error'));
    } finally {
      setIsZipping(false);
    }
  };

  return (
    <div className="tool-container">
      <div className="tool-card-panel">
        {!file ? (
          <label className="tool-dropzone">
            <input type="file" accept="application/pdf,.pdf" onChange={handleFileUpload} style={{ display: 'none' }} />
            <div className="tool-dropzone-icon">
              <FileImage size={24} />
            </div>
            <span className="tool-dropzone-text">Upload PDF Document</span>
            <span className="tool-dropzone-hint">Convert every PDF page to clean HD images with zero watermark</span>
          </label>
        ) : (
          <div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px', marginBottom: 'var(--space-lg)' }}>
              <div>
                <strong style={{ fontSize: '1.05rem', display: 'block' }}>{file.name}</strong>
                <span style={{ fontSize: '0.85rem', color: 'var(--color-text-muted)' }}>
                  Total Pages: <strong>{pageCount || 'Loading...'}</strong> &middot; 100% Clean Export (No Watermark)
                </span>
              </div>
              <label className="btn btn-ghost btn-sm" style={{ cursor: 'pointer' }}>
                Change File
                <input type="file" accept="application/pdf,.pdf" onChange={handleFileUpload} style={{ display: 'none' }} />
              </label>
            </div>

            <div className="tool-options-grid" style={{ marginBottom: 'var(--space-lg)' }}>
              <div className="tool-option-field">
                <label className="tool-label" htmlFor="pdf-img-format">Image Format</label>
                <select
                  id="pdf-img-format"
                  className="tool-input"
                  value={format}
                  onChange={e => setFormat(e.target.value as OutputFormat)}
                  disabled={isProcessing}
                >
                  <option value="jpg">JPG (Recommended)</option>
                  <option value="png">PNG (Lossless)</option>
                  <option value="webp">WebP (Compact)</option>
                </select>
              </div>

              <div className="tool-option-field">
                <label className="tool-label" htmlFor="pdf-img-scale">Resolution Quality</label>
                <select
                  id="pdf-img-scale"
                  className="tool-input"
                  value={scale}
                  onChange={e => setScale(Number(e.target.value))}
                  disabled={isProcessing}
                >
                  <option value={1.5}>Standard (1.5x)</option>
                  <option value={2}>High Definition (2x)</option>
                  <option value={3}>Ultra HD Print (3x)</option>
                </select>
              </div>
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', alignItems: 'center' }}>
              <button
                type="button"
                onClick={handleConvert}
                disabled={isProcessing || pageCount === 0}
                className="btn btn-primary"
                style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}
              >
                <FileImage size={16} />
                {isProcessing ? (progressText || 'Converting Pages...') : `Convert ${pageCount} Pages to ${format.toUpperCase()}`}
              </button>

              {extractedPages.length > 0 && (
                <button
                  type="button"
                  onClick={downloadAllAsZip}
                  disabled={isZipping}
                  className="btn btn-secondary"
                  style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}
                >
                  <Archive size={16} />
                  {isZipping ? 'Creating ZIP...' : `Download All (${extractedPages.length}) as ZIP`}
                </button>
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

      {extractedPages.length > 0 && (
        <div className="tool-card-panel">
          <div className="tool-result-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px', marginBottom: 'var(--space-lg)' }}>
            <span className="tool-result-title" style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
              <CheckCircle2 size={18} style={{ color: '#10b981' }} />
              Converted Pages ({extractedPages.length}) &middot; No Watermark
            </span>
            <button
              type="button"
              onClick={downloadAllAsZip}
              disabled={isZipping}
              className="btn btn-primary btn-sm"
              style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
            >
              <Archive size={14} /> {isZipping ? 'Zipping...' : 'Bulk Download ZIP'}
            </button>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 'var(--space-md)' }}>
            {extractedPages.map(page => (
              <div key={page.pageNum} className="card" style={{ padding: '10px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <div style={{ background: '#f8fafc', borderRadius: '6px', border: '1px solid var(--color-border)', padding: '6px', display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '220px' }}>
                  <img
                    src={page.dataUrl}
                    alt={`Page ${page.pageNum}`}
                    style={{ maxWidth: '100%', maxHeight: '280px', objectFit: 'contain', borderRadius: '4px', display: 'block', background: '#ffffff' }}
                  />
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                  <div>
                    <span style={{ fontSize: '0.86rem', fontWeight: 700, display: 'block' }}>Page {page.pageNum}</span>
                    <span style={{ fontSize: '0.74rem', color: 'var(--color-text-muted)' }}>
                      {page.width} &times; {page.height}px
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => downloadSinglePage(page)}
                    className="btn btn-primary btn-sm"
                    style={{ padding: '6px 10px', fontSize: '0.78rem', display: 'inline-flex', alignItems: 'center', gap: '5px' }}
                  >
                    <Download size={13} /> {format.toUpperCase()}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
