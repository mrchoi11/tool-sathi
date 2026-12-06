import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import ts from 'typescript';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

function loadTsModule(relPath) {
  const fullPath = path.join(rootDir, relPath);
  const source = fs.readFileSync(fullPath, 'utf8');
  const transpiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
    },
  });
  const mod = { exports: {} };
  const fn = new Function('exports', 'require', 'module', transpiled.outputText);
  fn(mod.exports, () => ({}), mod);
  return mod.exports;
}

const toolMod = loadTsModule('src/data/toolRegistry.ts');
const categories = toolMod.categories || [];
const tools = (toolMod.tools || []).filter((t) => t.status === 'active');

const corePages = {
  '/': {
    id: 'page-home',
    title: 'ProToolBox: Free Online Tools for Video, PDF, Image and More',
    description:
      '75+ free browser-based online tools: play videos, merge PDFs, compress images, generate QR codes, convert formats, and more. Fast, private, no file uploads needed.',
    keywords:
      'protoolbox, online tools, video player, terabox player, PDF merger, image compressor, QR code generator, file converter, free tools, browser tools',
    h1: 'Every Tool You Need to Create, Convert & Edit.',
  },
  '/tools': {
    id: 'page-tools',
    title: 'All Free Online Tools: Video, PDF, Image & Utilities | ProToolBox',
    description:
      'Browse all 75+ free online utilities. Fast, privacy-friendly, zero sign-up required.',
    keywords: 'free web tools, online utilities, browser tools',
    h1: 'All Free Online Tools',
  },
  '/blog': {
    id: 'page-blog',
    title: 'ProToolBox Insights & Tutorials | ProToolBox',
    description:
      'Read our expert articles and tutorials on cloud video streaming, client-side PDF architectures, web performance, and modern online developer tools.',
    keywords: 'tech blog, video tutorials, productivity guides, pdf tutorials',
    h1: 'ProToolBox Insights & Tutorials',
  },
  '/about': {
    id: 'page-about',
    title: 'About ProToolBox: Fast, Private Web Utilities',
    description:
      'Learn about ProToolBox: our mission to provide high-speed, client-side online tools with zero file upload privacy.',
    keywords: 'about protoolbox, privacy tools',
    h1: 'About ProToolBox',
  },
  '/contact': {
    id: 'page-contact',
    title: 'Contact Us: ProToolBox Support & Feedback | ProToolBox',
    description:
      'Have questions, feedback, or tool requests? Contact the ProToolBox engineering and support team.',
    keywords: 'contact support, protoolbox feedback',
    h1: 'Contact ProToolBox',
  },
  '/privacy': {
    id: 'page-privacy',
    title: 'Privacy Policy: ProToolBox Zero-Upload Security',
    description:
      'Our privacy policy details how files are processed locally in your browser without cloud storage retention.',
    keywords: 'privacy policy, zero upload privacy',
    h1: 'Privacy Policy',
  },
  '/terms': {
    id: 'page-terms',
    title: 'Terms of Service | ProToolBox',
    description:
      'Review the terms and conditions for using ProToolBox browser tools and utilities.',
    keywords: 'terms of service, user agreement',
    h1: 'Terms of Service',
  },
  '/sitemap': {
    id: 'page-sitemap',
    title: 'Sitemap: Directory of Tools & Pages | ProToolBox',
    description:
      'HTML sitemap: browse the full directory of tools, categories, blogs, and static pages available on ProToolBox.',
    keywords: 'sitemap, all tools directory',
    h1: 'ProToolBox HTML Sitemap',
  },
};

const categoryMap = {};
for (const cat of categories) {
  categoryMap[cat.id] = {
    id: `cat-${cat.id}`,
    catId: cat.id,
    name: cat.name,
    description: cat.description,
    title: `${cat.name}: Free Online Utilities | ProToolBox`,
    metaDescription: `${cat.description}. Free, fast, in-browser processing with zero file uploads.`,
    keywords: `${cat.name}, free ${cat.id} tools, online utilities`,
  };
}

const toolMap = {};
for (const t of tools) {
  toolMap[t.slug] = {
    id: `tool-${t.slug}`,
    slug: t.slug,
    name: t.name,
    category: t.category,
    description: t.description,
    longDescription: t.longDescription || '',
    inputFormats: t.inputFormats || [],
    outputFormats: t.outputFormats || [],
    relatedTools: t.relatedTools || [],
    isFeatured: Boolean(t.isFeatured),
    title: t.seo?.title || `${t.name}: Free In-Browser Tool | ProToolBox`,
    metaDescription: t.seo?.description || t.description,
    keywords: Array.isArray(t.keywords) ? t.keywords.join(', ') : '',
  };
}

const seoRoutesPath = path.join(rootDir, 'public/api/seo-routes.json');
fs.writeFileSync(
  seoRoutesPath,
  JSON.stringify(
    {
      generatedAt: new Date().toISOString(),
      corePages,
      categories: categoryMap,
      tools: toolMap,
    },
    null,
    2
  )
);

// Keep sitemap-data.json in sync with active tools and categories
const sitemapDataPath = path.join(rootDir, 'public/api/sitemap-data.json');
let existingSitemap = {};
try {
  existingSitemap = JSON.parse(fs.readFileSync(sitemapDataPath, 'utf8').replace(/^\uFEFF/, ''));
} catch {
  existingSitemap = {};
}
const updatedSitemap = {
  categories: categories.map((c) => c.id),
  tools: tools.map((t) => t.slug),
  pages: existingSitemap.pages || [
    { path: '', priority: '1.0', changefreq: 'daily' },
    { path: 'tools', priority: '0.9', changefreq: 'daily' },
    { path: 'blog', priority: '0.8', changefreq: 'daily' },
    { path: 'about', priority: '0.6', changefreq: 'monthly' },
    { path: 'contact', priority: '0.6', changefreq: 'monthly' },
    { path: 'privacy', priority: '0.4', changefreq: 'monthly' },
    { path: 'terms', priority: '0.4', changefreq: 'monthly' },
    { path: 'sitemap', priority: '0.5', changefreq: 'weekly' },
  ],
};
fs.writeFileSync(sitemapDataPath, JSON.stringify(updatedSitemap, null, 2));

console.log(
  `[generate-seo-data] Wrote ${Object.keys(toolMap).length} tools & ${Object.keys(categoryMap).length} categories to seo-routes.json`
);
