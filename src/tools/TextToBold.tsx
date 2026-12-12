import React, { useState, useMemo } from 'react';
import { Bold, Copy, Check, ClipboardPaste, Trash2, Sparkles } from 'lucide-react';
import { UNICODE_FONT_STYLES, type UnicodeFontStyle } from '../utils/unicodeFonts';
import './tools.css';

const SAMPLE_TEXT = `Limited Time Offer: Save 50% Today!
Boost your workflow with faster tools.`;

type FilterTab = 'all' | UnicodeFontStyle['category'];

async function copyPlainUnicodeText(value: string): Promise<boolean> {
  if (!value) return false;
  try {
    await navigator.clipboard.writeText(value);
    return true;
  } catch {
    try {
      const ta = document.createElement('textarea');
      ta.value = value;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch {
      return false;
    }
  }
}

export default function TextToBold() {
  const [inputText, setInputText] = useState<string>(SAMPLE_TEXT);
  const [filter, setFilter] = useState<FilterTab>('all');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const sourceText = inputText;

  const generatedFonts = useMemo(() => {
    const visible =
      filter === 'all'
        ? UNICODE_FONT_STYLES
        : UNICODE_FONT_STYLES.filter(f => f.category === filter);

    return visible.map(style => ({
      ...style,
      output: sourceText ? style.transform(sourceText) : '',
    }));
  }, [sourceText, filter]);

  const handleCopy = async (id: string, value: string) => {
    if (!value) return;
    const ok = await copyPlainUnicodeText(value);
    if (ok) {
      setCopiedId(id);
      window.setTimeout(() => {
        setCopiedId(prev => (prev === id ? null : prev));
      }, 1800);
    }
  };

  const handlePaste = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) setInputText(text);
    } catch {
      // Clipboard read permission denied in some browsers; user can paste manually via Ctrl+V
    }
  };

  const wordCount = inputText.trim() ? inputText.trim().split(/\s+/).length : 0;

  return (
    <div className="tool-container">
      <div className="bold-fonts-workspace">
        {/* Left Panel: Paste Heading or Content */}
        <div className="tool-card-panel bold-fonts-input-panel">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', marginBottom: '10px', flexWrap: 'wrap' }}>
            <label htmlFor="bold-source-input" className="tool-label" style={{ margin: 0, display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
              <Bold size={15} /> Paste Your Heading or Content
            </label>
            <div style={{ display: 'flex', gap: '6px' }}>
              <button type="button" onClick={handlePaste} className="btn btn-ghost btn-sm" style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                <ClipboardPaste size={13} /> Paste
              </button>
              <button type="button" onClick={() => setInputText(SAMPLE_TEXT)} className="btn btn-ghost btn-sm" style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                <Sparkles size={13} /> Sample
              </button>
              <button type="button" onClick={() => setInputText('')} className="btn btn-ghost btn-sm" style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                <Trash2 size={13} /> Clear
              </button>
            </div>
          </div>

          <textarea
            id="bold-source-input"
            className="tool-textarea"
            rows={8}
            value={inputText}
            onChange={e => setInputText(e.target.value)}
            placeholder="Type or paste your Instagram caption, Meta Ads headline, LinkedIn post, or heading here..."
            style={{ minHeight: '220px', fontSize: '0.96rem', lineHeight: 1.55 }}
          />

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '10px', fontSize: '0.8rem', color: 'var(--color-text-muted)', flexWrap: 'wrap', gap: '8px' }}>
            <span>{inputText.length} characters &middot; {wordCount} words</span>
            <span>Works in Meta Ads, Instagram, Facebook, LinkedIn &amp; WhatsApp</span>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginTop: '14px' }}>
            {(
              [
                { id: 'all', label: 'All Font Families' },
                { id: 'bold', label: 'Classic Bold' },
                { id: 'social', label: 'Social & Cursive' },
                { id: 'decorative', label: 'Badges & Display' },
              ] as { id: FilterTab; label: string }[]
            ).map(tab => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={`btn btn-sm ${filter === tab.id ? 'btn-primary' : 'btn-ghost'}`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* Right Panel: Side-by-Side Live Bold Fonts */}
        <div className="tool-card-panel bold-fonts-results-panel">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px', gap: '8px', flexWrap: 'wrap' }}>
            <span className="tool-result-title">Bold Font Outputs ({generatedFonts.length})</span>
            <span style={{ fontSize: '0.78rem', color: 'var(--color-text-muted)' }}>
              Click Copy to paste exact bold text anywhere
            </span>
          </div>

          {!sourceText.trim() ? (
            <div style={{ padding: '2rem 1rem', textAlign: 'center', color: 'var(--color-text-muted)', fontSize: '0.92rem' }}>
              Start typing or paste text on the left to see instant bold styles across all font families.
            </div>
          ) : (
            <div className="bold-fonts-list">
              {generatedFonts.map(item => {
                const isCopied = copiedId === item.id;
                return (
                  <div key={item.id} className="bold-font-card">
                    <div className="bold-font-card-head">
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                        <strong style={{ fontSize: '0.86rem', color: '#0f172a' }}>{item.name}</strong>
                        <span style={{ fontSize: '0.72rem', color: '#4f46e5', background: '#eef2ff', padding: '2px 8px', borderRadius: '999px', fontWeight: 600 }}>
                          {item.tag}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleCopy(item.id, item.output)}
                        className={`btn btn-sm ${isCopied ? 'btn-secondary' : 'btn-primary'}`}
                        style={{ padding: '5px 12px', fontSize: '0.78rem', display: 'inline-flex', alignItems: 'center', gap: '5px', flexShrink: 0 }}
                      >
                        {isCopied ? <Check size={13} /> : <Copy size={13} />}
                        {isCopied ? 'Copied!' : 'Copy Bold'}
                      </button>
                    </div>
                    <div
                      className="bold-font-card-preview"
                      onClick={() => handleCopy(item.id, item.output)}
                      title="Click to copy"
                    >
                      {item.output}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
