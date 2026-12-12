<?php
/**
 * ProToolBox Server-Side HTML Shell Renderer (SSR Lite)
 * Ensures Googlebot, Bingbot, social crawlers, and SEO tools receive complete,
 * page-specific <title>, meta tags, canonical URL, OpenGraph, JSON-LD, and
 * semantic HTML inside #root on the very first HTTP response before JS hydrates.
 */

$BASE_URL = 'https://protoolbox.in';
$FIREBASE_PROJECT = 'tool-sathi001';

// Cache invalidation endpoint
if (isset($_GET['clear_cache'])) {
    $files = [
        sys_get_temp_dir() . '/protoolbox_ssr_blogs.json',
        sys_get_temp_dir() . '/protoolbox_ssr_seo_overrides.json',
    ];
    foreach ($files as $f) {
        if (file_exists($f)) @unlink($f);
    }
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode(['status' => 'ok', 'message' => 'SSR cache cleared']);
    exit;
}

function esc(string $str): string {
    return htmlspecialchars($str, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
}

function stripDangerousTags(string $html): string {
    return preg_replace('/<script\b[^>]*>.*?<\/script>/is', '', $html) ?? $html;
}

function resolvePublicCoverUrl(string $rawCover, string $slug, string $versionTag = ''): string {
    $rawCover = trim($rawCover);
    if ($rawCover === '') return '';
    if (str_starts_with($rawCover, 'data:image/') && $slug !== '') {
        $v = $versionTag !== '' ? substr(preg_replace('/[^a-zA-Z0-9_-]/', '', $versionTag), -16) : (string)strlen($rawCover);
        return "https://protoolbox.in/api/blog-image.php?slug=" . rawurlencode($slug) . "&v=" . rawurlencode($v);
    }
    return $rawCover;
}

function fetchFirestoreCollectionCached(string $collection, string $cacheName, int $ttlSeconds = 3600): array {
    global $FIREBASE_PROJECT;
    $cacheFile = sys_get_temp_dir() . '/' . $cacheName;
    if (file_exists($cacheFile) && (time() - filemtime($cacheFile) < $ttlSeconds)) {
        $cached = json_decode(@file_get_contents($cacheFile), true);
        if (is_array($cached)) return $cached;
    }

    $apiUrl = "https://firestore.googleapis.com/v1/projects/{$FIREBASE_PROJECT}/databases/(default)/documents/{$collection}?pageSize=200";
    $ch = curl_init($apiUrl);
    curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
    curl_setopt($ch, CURLOPT_CONNECTTIMEOUT, 1);
    curl_setopt($ch, CURLOPT_TIMEOUT, 2);
    foreach (['/etc/ssl/certs/ca-certificates.crt', '/etc/pki/tls/certs/ca-bundle.crt', '/etc/ssl/cert.pem'] as $ca) {
        if (@is_readable($ca)) {
            curl_setopt($ch, CURLOPT_CAINFO, $ca);
            break;
        }
    }
    curl_setopt($ch, CURLOPT_SSL_VERIFYPEER, true);
    curl_setopt($ch, CURLOPT_SSL_VERIFYHOST, 2);
    curl_setopt($ch, CURLOPT_USERAGENT, 'ProToolBox-SSR/1.0');
    $res = curl_exec($ch);
    $httpCode = curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);

    if ($httpCode === 200 && $res) {
        $json = json_decode($res, true);
        $docs = $json['documents'] ?? [];
        if (is_array($docs)) {
            @file_put_contents($cacheFile, json_encode($docs));
            return $docs;
        }
    }

    if (file_exists($cacheFile)) {
        $cached = json_decode(@file_get_contents($cacheFile), true);
        if (is_array($cached)) return $cached;
    }

    return [];
}

function getSeoOverridesMap(): array {
    $docs = fetchFirestoreCollectionCached('seo_metadata', 'protoolbox_ssr_seo_overrides.json', 3600);
    $map = [];
    foreach ($docs as $doc) {
        $nameParts = explode('/', $doc['name'] ?? '');
        $id = end($nameParts);
        $f = $doc['fields'] ?? [];
        if ($id) {
            $map[$id] = [
                'title' => $f['title']['stringValue'] ?? '',
                'description' => $f['description']['stringValue'] ?? '',
                'keywords' => $f['keywords']['stringValue'] ?? '',
            ];
        }
    }
    return $map;
}

function getPublishedBlogPostsSsr(): array {
    $docs = fetchFirestoreCollectionCached('blog_posts', 'protoolbox_ssr_blogs.json', 3600);
    $posts = [];
    foreach ($docs as $doc) {
        $f = $doc['fields'] ?? [];
        $status = $f['status']['stringValue'] ?? 'published';
        $title = $f['title']['stringValue'] ?? '';
        $slug = $f['slug']['stringValue'] ?? '';
        if ($status !== 'published' || $title === '' || $slug === '') continue;

        $lowerTitle = strtolower($title);
        if (str_contains($lowerTitle, 'ds dmsmksd') || str_contains($lowerTitle, 'bhvgvg') || str_contains($lowerTitle, 'hijiojio')) {
            continue;
        }

        $tags = [];
        foreach ($f['tags']['arrayValue']['values'] ?? [] as $tv) {
            if (!empty($tv['stringValue'])) $tags[] = $tv['stringValue'];
        }

        $faqs = [];
        foreach ($f['faqs']['arrayValue']['values'] ?? [] as $fv) {
            $ff = $fv['mapValue']['fields'] ?? [];
            $q = $ff['question']['stringValue'] ?? '';
            $a = $ff['answer']['stringValue'] ?? '';
            if ($q !== '' && $a !== '') {
                $faqs[] = ['question' => $q, 'answer' => $a];
            }
        }

        $takeaways = [];
        foreach ($f['keyTakeaways']['arrayValue']['values'] ?? [] as $kv) {
            if (!empty($kv['stringValue'])) $takeaways[] = $kv['stringValue'];
        }

        $authorFields = $f['author']['mapValue']['fields'] ?? [];
        $updatedAt = $f['updatedAt']['stringValue'] ?? '';
        $publishedAt = $f['publishedAt']['stringValue'] ?? '';
        $rawCover = $f['coverImage']['stringValue'] ?? '';

        $posts[] = [
            'slug' => $slug,
            'title' => $title,
            'excerpt' => $f['excerpt']['stringValue'] ?? '',
            'content' => $f['content']['stringValue'] ?? '',
            'category' => $f['category']['stringValue'] ?? 'General',
            'tags' => $tags,
            'coverImage' => resolvePublicCoverUrl($rawCover, $slug, $updatedAt ?: $publishedAt),
            'coverImageAlt' => $f['coverImageAlt']['stringValue'] ?? $title,
            'publishedAt' => $publishedAt,
            'updatedAt' => $updatedAt,
            'readTime' => $f['readTime']['stringValue'] ?? '4 min read',
            'quickAnswer' => $f['quickAnswer']['stringValue'] ?? '',
            'keyTakeaways' => $takeaways,
            'faqs' => $faqs,
            'metaTitle' => $f['metaTitle']['stringValue'] ?? '',
            'metaDescription' => $f['metaDescription']['stringValue'] ?? '',
            'canonicalUrl' => $f['canonicalUrl']['stringValue'] ?? '',
            'authorName' => $authorFields['name']['stringValue'] ?? 'ProToolBox Editor',
            'authorRole' => $authorFields['role']['stringValue'] ?? 'Tech Specialist',
        ];
    }

    usort($posts, function ($a, $b) {
        return strtotime($b['publishedAt'] ?: '0') <=> strtotime($a['publishedAt'] ?: '0');
    });

    return $posts;
}

function buildShellLayout(string $bodyInnerHtml): string {
    return '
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
  <main class="ssr-container ssr-main">' . $bodyInnerHtml . '</main>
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
</div>';
}

function isBotUserAgent(): bool {
    $ua = $_SERVER['HTTP_USER_AGENT'] ?? '';
    if ($ua === '') return false;
    return (bool) preg_match(
        '/Googlebot|Google-InspectionTool|GoogleOther|Google-Extended|Google-Read-Aloud|Storebot-Google|AdsBot-Google|Mediapartners-Google|APIs-Google|Bingbot|BingPreview|msnbot|Slurp|DuckDuckBot|Baiduspider|YandexBot|facebot|ia_archiver|Twitterbot|LinkedInBot|WhatsApp|TelegramBot|Applebot|Slackbot|Discordbot|Screaming.?Frog|AhrefsBot|SemrushBot|PetalBot|GPTBot|ClaudeBot|OAI-SearchBot|PerplexityBot|Chrome-Lighthouse/i',
        $ua
    );
}

// Load template index.html & seo-routes.json
$templatePath = dirname(__DIR__) . '/index.html';
if (!file_exists($templatePath)) {
    http_response_code(500);
    echo 'Application shell missing.';
    exit;
}
$templateHtml = file_get_contents($templatePath);

$seoDataPath = __DIR__ . '/seo-routes.json';
$seoData = file_exists($seoDataPath) ? (json_decode(file_get_contents($seoDataPath), true) ?: []) : [];
$corePages = $seoData['corePages'] ?? [];
$categories = $seoData['categories'] ?? [];
$tools = $seoData['tools'] ?? [];

$rawUri = $_SERVER['REQUEST_URI'] ?? '/';
$path = parse_url($rawUri, PHP_URL_PATH) ?: '/';
$cleanPath = ($path === '/') ? '/' : rtrim($path, '/');

$status = 200;
$robots = 'index, follow';
$title = 'ProToolBox: Free Online Tools for Video, PDF, Image and More';
$description = '75+ free browser-based online tools: play videos, merge PDFs, compress images, generate QR codes, convert formats, and more. Fast, private, no file uploads needed.';
$keywords = 'protoolbox, online tools, video player, pdf tools, image compressor';
$canonical = $BASE_URL . ($cleanPath === '/' ? '/' : $cleanPath);
$ogType = 'website';
$ogImage = $BASE_URL . '/og-image.png';
$jsonLdScripts = [];
$rootHtml = '';

$overrides = getSeoOverridesMap();

// Helper to apply admin SEO override
$applyOverride = function (string $id) use (&$title, &$description, &$keywords, $overrides) {
    if (!empty($overrides[$id])) {
        if (!empty($overrides[$id]['title'])) $title = $overrides[$id]['title'];
        if (!empty($overrides[$id]['description'])) $description = $overrides[$id]['description'];
        if (!empty($overrides[$id]['keywords'])) $keywords = $overrides[$id]['keywords'];
    }
};

// ─── ROUTE MATCHING ──────────────────────────────────────────────────────────
if ($cleanPath === '/admin' || str_starts_with($cleanPath, '/admin/')) {
    $robots = 'noindex, nofollow';
    $title = 'Admin Portal | ProToolBox';
    $rootHtml = '';
} elseif (isset($corePages[$cleanPath]) && $cleanPath !== '/blog') {
    $page = $corePages[$cleanPath];
    $title = $page['title'];
    $description = $page['description'];
    $keywords = $page['keywords'];
    $applyOverride($page['id']);

    if ($cleanPath === '/tools') {
        $toolCards = '';
        foreach ($tools as $t) {
            $toolCards .= '<article class="ssr-card"><h3><a href="/tools/' . esc($t['slug']) . '">' . esc($t['name']) . '</a></h3><p>' . esc($t['description']) . '</p></article>';
        }
        $catLinks = '';
        foreach ($categories as $c) {
            $catLinks .= '<a href="/category/' . esc($c['catId']) . '" class="ssr-pill">' . esc($c['name']) . '</a> ';
        }
        $rootHtml = buildShellLayout(
            '<section class="ssr-hero"><h1>' . esc($page['h1']) . '</h1><p>' . esc($description) . '</p><div class="ssr-pills">' . $catLinks . '</div></section>'
            . '<section class="ssr-section"><div class="ssr-grid">' . $toolCards . '</div></section>'
        );
    } elseif ($cleanPath === '/sitemap') {
        $toolLinks = '';
        foreach ($tools as $t) {
            $toolLinks .= '<li><a href="/tools/' . esc($t['slug']) . '">' . esc($t['name']) . '</a></li>';
        }
        $catLinks = '';
        foreach ($categories as $c) {
            $catLinks .= '<li><a href="/category/' . esc($c['catId']) . '">' . esc($c['name']) . '</a></li>';
        }
        $rootHtml = buildShellLayout(
            '<section class="ssr-hero"><h1>' . esc($page['h1']) . '</h1><p>' . esc($description) . '</p></section>'
            . '<section class="ssr-section"><h2>Categories</h2><ul class="ssr-list">' . $catLinks . '</ul></section>'
            . '<section class="ssr-section"><h2>All Tools</h2><ul class="ssr-list">' . $toolLinks . '</ul></section>'
        );
    } elseif ($cleanPath === '/') {
        $featuredCards = '';
        $countFeatured = 0;
        foreach ($tools as $t) {
            if ($countFeatured < 8) {
                $featuredCards .= '<article class="ssr-card"><h3><a href="/tools/' . esc($t['slug']) . '">' . esc($t['name']) . '</a></h3><p>' . esc($t['description']) . '</p></article>';
                $countFeatured++;
            }
        }
        $catLinks = '';
        foreach ($categories as $c) {
            $catLinks .= '<a href="/category/' . esc($c['catId']) . '" class="ssr-pill">' . esc($c['name']) . '</a> ';
        }
        $allToolLinks = '';
        foreach ($tools as $t) {
            $allToolLinks .= '<li><a href="/tools/' . esc($t['slug']) . '">' . esc($t['name']) . '</a></li>';
        }
        $blogCards = '';
        $latestPosts = isBotUserAgent() ? array_slice(getPublishedBlogPostsSsr(), 0, 4) : [];
        foreach ($latestPosts as $bp) {
            $blogCards .= '<article class="ssr-card"><h3><a href="/blog/' . esc($bp['slug']) . '">' . esc($bp['title']) . '</a></h3><p>' . esc($bp['excerpt']) . '</p></article>';
        }
        $rootHtml = buildShellLayout(
            '<section class="ssr-hero"><h1>' . esc($page['h1']) . '</h1><p>' . esc($description) . '</p>'
            . '<div class="ssr-actions"><a href="/tools" class="ssr-btn">Browse All Tools</a><a href="/blog" class="ssr-btn ssr-btn-secondary">Read Tutorials &amp; Guides</a></div></section>'
            . '<section class="ssr-section"><h2>Explore Our Top Tools</h2><div class="ssr-grid">' . $featuredCards . '</div></section>'
            . '<section class="ssr-section"><h2>Browse by Category</h2><div class="ssr-pills">' . $catLinks . '</div></section>'
            . ($blogCards !== '' ? '<section class="ssr-section"><h2>Latest Tutorials &amp; Guides</h2><div class="ssr-grid">' . $blogCards . '</div></section>' : '')
            . '<section class="ssr-section"><h2>All Free Online Tools Directory</h2><ul class="ssr-list">' . $allToolLinks . '</ul></section>'
        );
    } else {
        $rootHtml = buildShellLayout(
            '<section class="ssr-hero"><h1>' . esc($page['h1']) . '</h1><p>' . esc($description) . '</p></section>'
        );
    }
} elseif (preg_match('#^/tools/([a-zA-Z0-9_-]+)$#', $cleanPath, $m) && isset($tools[$m[1]])) {
    $t = $tools[$m[1]];
    $cat = $categories[$t['category']] ?? null;
    $title = $t['title'];
    $description = $t['metaDescription'];
    $keywords = $t['keywords'];
    $applyOverride($t['id']);

    $jsonLdScripts[] = [
        '@context' => 'https://schema.org',
        '@type' => 'SoftwareApplication',
        'name' => $t['name'],
        'applicationCategory' => 'UtilitiesApplication',
        'operatingSystem' => 'Any',
        'url' => $canonical,
        'description' => $description,
        'offers' => ['@type' => 'Offer', 'price' => '0', 'priceCurrency' => 'USD'],
    ];
    $bcItems = [
        ['@type' => 'ListItem', 'position' => 1, 'name' => 'Home', 'item' => $BASE_URL . '/'],
    ];
    if ($cat) {
        $bcItems[] = ['@type' => 'ListItem', 'position' => 2, 'name' => $cat['name'], 'item' => $BASE_URL . '/category/' . $cat['catId']];
        $bcItems[] = ['@type' => 'ListItem', 'position' => 3, 'name' => $t['name'], 'item' => $canonical];
    } else {
        $bcItems[] = ['@type' => 'ListItem', 'position' => 2, 'name' => $t['name'], 'item' => $canonical];
    }
    $jsonLdScripts[] = [
        '@context' => 'https://schema.org',
        '@type' => 'BreadcrumbList',
        'itemListElement' => $bcItems,
    ];

    $relatedHtml = '';
    if (!empty($t['relatedTools'])) {
        $relatedHtml .= '<section class="ssr-section"><h2>Related Tools</h2><div class="ssr-grid">';
        foreach ($t['relatedTools'] as $relSlug) {
            if (isset($tools[$relSlug])) {
                $rt = $tools[$relSlug];
                $relatedHtml .= '<article class="ssr-card"><h3><a href="/tools/' . esc($rt['slug']) . '">' . esc($rt['name']) . '</a></h3><p>' . esc($rt['description']) . '</p></article>';
            }
        }
        $relatedHtml .= '</div></section>';
    }

    $formatsHtml = '';
    $fmts = array_merge($t['inputFormats'] ?? [], $t['outputFormats'] ?? []);
    if (!empty($fmts)) {
        $tags = array_map(fn($f) => '<span class="ssr-pill">.' . esc($f) . '</span>', array_unique($fmts));
        $formatsHtml = '<section class="ssr-section"><h2>Supported Formats</h2><div class="ssr-pills">' . implode(' ', $tags) . '</div></section>';
    }

    $breadcrumbHtml = '<nav class="ssr-breadcrumb" aria-label="Breadcrumb"><a href="/">Home</a> &rsaquo; '
        . ($cat ? '<a href="/category/' . esc($cat['catId']) . '">' . esc($cat['name']) . '</a> &rsaquo; ' : '')
        . '<span>' . esc($t['name']) . '</span></nav>';

    $longDesc = $t['longDescription'] !== '' ? $t['longDescription'] : ($t['description'] . ' This tool processes your data directly in your browser whenever possible, keeping your files private and secure.');

    $rootHtml = buildShellLayout(
        $breadcrumbHtml
        . '<section class="ssr-hero"><h1>' . esc($t['name']) . '</h1><p>' . esc($t['description']) . '</p></section>'
        . '<section class="ssr-section"><h2>What does this tool do?</h2><p>' . esc($longDesc) . '</p></section>'
        . $formatsHtml
        . $relatedHtml
    );
} elseif (preg_match('#^/category/([a-zA-Z0-9_-]+)$#', $cleanPath, $m) && isset($categories[$m[1]])) {
    $cat = $categories[$m[1]];
    $title = $cat['title'];
    $description = $cat['metaDescription'];
    $keywords = $cat['keywords'];
    $applyOverride($cat['id']);

    $cards = '';
    foreach ($tools as $t) {
        if ($t['category'] === $cat['catId']) {
            $cards .= '<article class="ssr-card"><h3><a href="/tools/' . esc($t['slug']) . '">' . esc($t['name']) . '</a></h3><p>' . esc($t['description']) . '</p></article>';
        }
    }
    $rootHtml = buildShellLayout(
        '<nav class="ssr-breadcrumb" aria-label="Breadcrumb"><a href="/">Home</a> &rsaquo; <a href="/tools">All Tools</a> &rsaquo; <span>' . esc($cat['name']) . '</span></nav>'
        . '<section class="ssr-hero"><h1>' . esc($cat['name']) . '</h1><p>' . esc($cat['description']) . '</p></section>'
        . '<section class="ssr-section"><div class="ssr-grid">' . $cards . '</div></section>'
    );
} elseif ($cleanPath === '/blog') {
    $page = $corePages['/blog'] ?? [];
    $title = $page['title'] ?? 'ProToolBox Insights & Tutorials | ProToolBox';
    $description = $page['description'] ?? $description;
    $keywords = $page['keywords'] ?? $keywords;
    $applyOverride('page-blog');

    $posts = getPublishedBlogPostsSsr();
    $cardsHtml = '';
    foreach ($posts as $p) {
        $imgHtml = $p['coverImage'] !== ''
            ? '<img src="' . esc($p['coverImage']) . '" alt="' . esc($p['coverImageAlt']) . '" class="ssr-blog-img" />'
            : '';
        $cardsHtml .= '<article class="ssr-card">'
            . $imgHtml
            . '<div class="ssr-meta">' . esc($p['category']) . ' &middot; ' . esc($p['readTime']) . '</div>'
            . '<h2><a href="/blog/' . esc($p['slug']) . '">' . esc($p['title']) . '</a></h2>'
            . '<p>' . esc($p['excerpt']) . '</p>'
            . '</article>';
    }

    $jsonLdScripts[] = [
        '@context' => 'https://schema.org',
        '@type' => 'Blog',
        'name' => 'ProToolBox Insights & Tutorials',
        'url' => $BASE_URL . '/blog',
        'description' => $description,
    ];

    $rootHtml = buildShellLayout(
        '<section class="ssr-hero"><h1>ProToolBox Insights &amp; Tutorials</h1><p>' . esc($description) . '</p></section>'
        . '<section class="ssr-section"><div class="ssr-grid">' . $cardsHtml . '</div></section>'
    );
} elseif (preg_match('#^/blog/([a-zA-Z0-9_-]+)$#', $cleanPath, $m)) {
    $slug = $m[1];
    $posts = getPublishedBlogPostsSsr();
    $found = null;
    $related = [];
    foreach ($posts as $p) {
        if ($p['slug'] === $slug) {
            $found = $p;
        } else {
            $related[] = $p;
        }
    }

    if ($found) {
        $title = $found['metaTitle'] !== '' ? $found['metaTitle'] : ($found['title'] . ' | ProToolBox');
        $description = $found['metaDescription'] !== '' ? $found['metaDescription'] : $found['excerpt'];
        $keywords = !empty($found['tags']) ? implode(', ', $found['tags']) : $keywords;
        if ($found['canonicalUrl'] !== '') {
            $canonical = $found['canonicalUrl'];
        }
        $ogType = 'article';
        if ($found['coverImage'] !== '') {
            $ogImage = $found['coverImage'];
        }

        $jsonLdScripts[] = [
            '@context' => 'https://schema.org',
            '@type' => 'Article',
            'headline' => $found['title'],
            'description' => $found['excerpt'],
            'image' => $found['coverImage'] !== '' ? [$found['coverImage']] : [],
            'datePublished' => $found['publishedAt'],
            'dateModified' => $found['updatedAt'] ?: $found['publishedAt'],
            'author' => [
                '@type' => 'Person',
                'name' => $found['authorName'],
                'jobTitle' => $found['authorRole'],
            ],
            'publisher' => [
                '@type' => 'Organization',
                'name' => 'ProToolBox',
                'url' => $BASE_URL,
                'logo' => [
                    '@type' => 'ImageObject',
                    'url' => $BASE_URL . '/ProToolBox%20Logo.png',
                ],
            ],
            'mainEntityOfPage' => ['@type' => 'WebPage', '@id' => $canonical],
        ];

        $jsonLdScripts[] = [
            '@context' => 'https://schema.org',
            '@type' => 'BreadcrumbList',
            'itemListElement' => [
                ['@type' => 'ListItem', 'position' => 1, 'name' => 'Home', 'item' => $BASE_URL . '/'],
                ['@type' => 'ListItem', 'position' => 2, 'name' => 'Blog', 'item' => $BASE_URL . '/blog'],
                ['@type' => 'ListItem', 'position' => 3, 'name' => $found['category'], 'item' => $BASE_URL . '/blog?category=' . rawurlencode($found['category'])],
                ['@type' => 'ListItem', 'position' => 4, 'name' => $found['title'], 'item' => $canonical],
            ],
        ];

        if (!empty($found['faqs'])) {
            $jsonLdScripts[] = [
                '@context' => 'https://schema.org',
                '@type' => 'FAQPage',
                'mainEntity' => array_map(fn($f) => [
                    '@type' => 'Question',
                    'name' => $f['question'],
                    'acceptedAnswer' => ['@type' => 'Answer', 'text' => $f['answer']],
                ], $found['faqs']),
            ];
        }

        $coverHtml = $found['coverImage'] !== ''
            ? '<figure class="ssr-figure"><img src="' . esc($found['coverImage']) . '" alt="' . esc($found['coverImageAlt']) . '" /></figure>'
            : '';

        $quickHtml = $found['quickAnswer'] !== ''
            ? '<section class="ssr-callout"><h2>Quick Answer</h2><p>' . esc($found['quickAnswer']) . '</p></section>'
            : '';

        $takeawayHtml = '';
        if (!empty($found['keyTakeaways'])) {
            $items = array_map(fn($k) => '<li>' . esc($k) . '</li>', $found['keyTakeaways']);
            $takeawayHtml = '<section class="ssr-section"><h2>Key Takeaways</h2><ul>' . implode('', $items) . '</ul></section>';
        }

        $faqHtml = '';
        if (!empty($found['faqs'])) {
            $faqItems = array_map(fn($f) => '<div><h3>' . esc($f['question']) . '</h3><p>' . esc($f['answer']) . '</p></div>', $found['faqs']);
            $faqHtml = '<section class="ssr-section"><h2>Frequently Asked Questions</h2>' . implode('', $faqItems) . '</section>';
        }

        $relatedHtml = '';
        if (!empty($related)) {
            $relCards = '';
            foreach (array_slice($related, 0, 3) as $rp) {
                $relCards .= '<article class="ssr-card"><h3><a href="/blog/' . esc($rp['slug']) . '">' . esc($rp['title']) . '</a></h3><p>' . esc($rp['excerpt']) . '</p></article>';
            }
            $relatedHtml = '<section class="ssr-section"><h2>Related Articles</h2><div class="ssr-grid">' . $relCards . '</div></section>';
        }

        $breadcrumbHtml = '<nav class="ssr-breadcrumb" aria-label="Breadcrumb"><a href="/">Home</a> &rsaquo; <a href="/blog">Blog</a> &rsaquo; <a href="/blog?category=' . esc(rawurlencode($found['category'])) . '">' . esc($found['category']) . '</a> &rsaquo; <span>' . esc($found['title']) . '</span></nav>';

        $rootHtml = buildShellLayout(
            $breadcrumbHtml
            . '<article class="ssr-article">'
            . '<h1>' . esc($found['title']) . '</h1>'
            . '<p class="ssr-lead">' . esc($found['excerpt']) . '</p>'
            . '<div class="ssr-meta">By ' . esc($found['authorName']) . ' &middot; ' . esc($found['publishedAt']) . ' &middot; ' . esc($found['readTime']) . '</div>'
            . $coverHtml
            . $quickHtml
            . '<div class="ssr-article-body">' . stripDangerousTags($found['content']) . '</div>'
            . $takeawayHtml
            . $faqHtml
            . '</article>'
            . $relatedHtml
        );
    } else {
        $status = 404;
        $robots = 'noindex, nofollow';
        $title = 'Article Not Found | ProToolBox';
        $rootHtml = buildShellLayout('<section class="ssr-hero"><h1>Article Not Found</h1><p>This article could not be found. Browse our <a href="/blog">Blog Directory</a>.</p></section>');
    }
} else {
    $status = 404;
    $robots = 'noindex, nofollow';
    $title = 'Page Not Found | ProToolBox';
    $rootHtml = buildShellLayout('<section class="ssr-hero"><h1>404 Page Not Found</h1><p>Visit the <a href="/">ProToolBox Homepage</a> or browse <a href="/tools">All Tools</a>.</p></section>');
}

// Assemble dynamic <head> meta tags
$metaBlock = "\n    <title>" . esc($title) . "</title>\n"
    . '    <meta name="title" content="' . esc($title) . '" />' . "\n"
    . '    <meta name="description" content="' . esc($description) . '" />' . "\n"
    . '    <meta name="keywords" content="' . esc($keywords) . '" />' . "\n"
    . '    <meta name="author" content="ProToolBox" />' . "\n"
    . '    <meta name="robots" content="' . esc($robots) . '" />' . "\n"
    . '    <link rel="canonical" href="' . esc($canonical) . '" />' . "\n"
    . '    <meta property="og:type" content="' . esc($ogType) . '" />' . "\n"
    . '    <meta property="og:url" content="' . esc($canonical) . '" />' . "\n"
    . '    <meta property="og:title" content="' . esc($title) . '" />' . "\n"
    . '    <meta property="og:description" content="' . esc($description) . '" />' . "\n"
    . '    <meta property="og:image" content="' . esc($ogImage) . '" />' . "\n"
    . '    <meta property="og:site_name" content="ProToolBox" />' . "\n"
    . '    <meta property="twitter:card" content="summary_large_image" />' . "\n"
    . '    <meta property="twitter:url" content="' . esc($canonical) . '" />' . "\n"
    . '    <meta property="twitter:title" content="' . esc($title) . '" />' . "\n"
    . '    <meta property="twitter:description" content="' . esc($description) . '" />' . "\n"
    . '    <meta property="twitter:image" content="' . esc($ogImage) . '" />' . "\n";

$output = preg_replace(
    '/<!--SSR_META_START-->[\s\S]*?<!--SSR_META_END-->/',
    '<!--SSR_META_START-->' . $metaBlock . '    <!--SSR_META_END-->',
    $templateHtml,
    1
) ?? $templateHtml;

if (!empty($jsonLdScripts)) {
    $extraJsonLd = "\n";
    foreach ($jsonLdScripts as $schema) {
        $extraJsonLd .= '    <script type="application/ld+json">' . json_encode($schema, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE) . "</script>\n";
    }
    $output = str_replace('<!--SSR_JSONLD_END-->', $extraJsonLd . '    <!--SSR_JSONLD_END-->', $output);
}

$isBot = isBotUserAgent();
$finalRootHtml = $isBot
    ? $rootHtml
    : '<div class="page-wrapper" aria-hidden="true"></div>';

$output = preg_replace(
    '/<!--SSR_ROOT_START-->[\s\S]*?<!--SSR_ROOT_END-->/',
    '<!--SSR_ROOT_START-->' . $finalRootHtml . '<!--SSR_ROOT_END-->',
    $output,
    1
) ?? $output;

http_response_code($status);
header('Content-Type: text/html; charset=utf-8');
if ($isBot) {
    header('Cache-Control: public, max-age=300, stale-while-revalidate=3600');
} else {
    header('Cache-Control: public, max-age=0, must-revalidate');
}
header('X-Content-Type-Options: nosniff');
header('X-Frame-Options: SAMEORIGIN');
header('Referrer-Policy: strict-origin-when-cross-origin');
header('Vary: Accept-Encoding, User-Agent');
echo $output;
