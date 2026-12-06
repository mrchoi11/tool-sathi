import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const distIndexPath = path.join(rootDir, 'dist/index.html');
const seoRoutesPath = path.join(rootDir, 'public/api/seo-routes.json');

if (!fs.existsSync(distIndexPath) || !fs.existsSync(seoRoutesPath)) {
  console.error('[prerender-dist] Missing dist/index.html or public/api/seo-routes.json');
  process.exit(1);
}

const html = fs.readFileSync(distIndexPath, 'utf8');
const seoData = JSON.parse(fs.readFileSync(seoRoutesPath, 'utf8'));

function esc(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const allTools = Object.values(seoData.tools || {});
const featuredTools = allTools.filter((t) => t.isFeatured).slice(0, 12);
const allCategories = Object.values(seoData.categories || {});

const homeShellHtml = `
<div class="ssr-shell">
  <header class="ssr-header">
    <div class="ssr-container ssr-nav-row">
      <a href="/" class="ssr-brand">ProToolBox</a>
      <nav class="ssr-nav" aria-label="Main navigation">
        <a href="/">Home</a>
        <a href="/tools">All Tools</a>
        <a href="/blog">Blog</a>
        <a href="/about">About</a>
        <a href="/contact">Contact</a>
      </nav>
    </div>
  </header>
  <main class="ssr-container ssr-main">
    <section class="ssr-hero">
      <h1>Every Tool You Need to Create, Convert &amp; Edit.</h1>
      <p>75+ free browser-based online tools for video downloading and streaming, PDF editing, image compression, format conversion, SEO analysis, and everyday developer productivity. Fast, private, zero sign-up required.</p>
      <div class="ssr-actions">
        <a href="/tools" class="ssr-btn">Browse All Tools</a>
        <a href="/blog" class="ssr-btn ssr-btn-secondary">Read Tutorials &amp; Guides</a>
      </div>
    </section>

    <section class="ssr-section">
      <h2>Explore Our Top Tools</h2>
      <div class="ssr-grid">
        ${featuredTools
          .map(
            (t) => `<article class="ssr-card">
          <h3><a href="/tools/${esc(t.slug)}">${esc(t.name)}</a></h3>
          <p>${esc(t.description)}</p>
        </article>`
          )
          .join('\n        ')}
      </div>
    </section>

    <section class="ssr-section">
      <h2>Browse by Category</h2>
      <div class="ssr-grid">
        ${allCategories
          .map(
            (c) => `<article class="ssr-card">
          <h3><a href="/category/${esc(c.catId)}">${esc(c.name)}</a></h3>
          <p>${esc(c.description)}</p>
        </article>`
          )
          .join('\n        ')}
      </div>
    </section>

    <section class="ssr-section">
      <h2>Why Choose ProToolBox?</h2>
      <p>ProToolBox delivers fast, privacy-first online utilities right inside your browser. Compress images, merge or split PDF documents, download public videos, check SEO metadata, and convert data formats without installing software or creating an account.</p>
    </section>
  </main>
  <footer class="ssr-footer">
    <div class="ssr-container ssr-footer-links">
      <a href="/tools">Tools Directory</a>
      <a href="/blog">Blog &amp; Guides</a>
      <a href="/about">About Us</a>
      <a href="/privacy">Privacy Policy</a>
      <a href="/terms">Terms of Service</a>
      <a href="/sitemap">HTML Sitemap</a>
    </div>
  </footer>
</div>`.trim();

const updated = html.replace(
  /<!--SSR_ROOT_START-->[\s\S]*?<!--SSR_ROOT_END-->/,
  `<!--SSR_ROOT_START-->${homeShellHtml}<!--SSR_ROOT_END-->`
);

fs.writeFileSync(distIndexPath, updated, 'utf8');
console.log('[prerender-dist] Injected pre-rendered homepage HTML into dist/index.html');
