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

// Human browsers get a clean zero-CLS shell matching the page-wrapper gradient;
// Search/social crawlers receive full semantic .ssr-shell HTML via public/api/ssr.php.
const cleanBrowserShell = '<div class="page-wrapper" aria-hidden="true"></div>';

const updated = html.replace(
  /<!--SSR_ROOT_START-->[\s\S]*?<!--SSR_ROOT_END-->/,
  `<!--SSR_ROOT_START-->${cleanBrowserShell}<!--SSR_ROOT_END-->`
);

fs.writeFileSync(distIndexPath, updated, 'utf8');
console.log('[prerender-dist] Prepared clean zero-CLS shell in dist/index.html');

// Copy pdfjs-dist standard_fonts, cmaps, wasm, and iccs to dist/pdfjs/ so complex PDFs render with zero missing fonts or images
const pdfjsAssets = ['standard_fonts', 'cmaps', 'wasm', 'iccs'];
for (const folder of pdfjsAssets) {
  const srcDir = path.join(rootDir, 'node_modules/pdfjs-dist', folder);
  const destDir = path.join(rootDir, 'dist/pdfjs', folder);
  if (fs.existsSync(srcDir)) {
    fs.cpSync(srcDir, destDir, { recursive: true });
  }
}
console.log('[prerender-dist] Copied pdfjs-dist fonts, cmaps, wasm & iccs to dist/pdfjs/');
