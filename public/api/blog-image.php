<?php
/**
 * ProToolBox Blog Cover Image Endpoint
 * Serves clean binary images (WebP / PNG / JPEG) for blog posts whose coverImage
 * is stored as a base64 data URI in Firestore, avoiding giant 100KB+ data URIs
 * in HTML, JSON-LD, OpenGraph tags, and SEO extensions.
 */

$FIREBASE_PROJECT = 'tool-sathi001';
$cacheDir = sys_get_temp_dir() . '/ptb_blog_img_cache';
if (!is_dir($cacheDir)) {
    @mkdir($cacheDir, 0755, true);
}

// Clear cache endpoint for admin saves
if (isset($_GET['clear_cache'])) {
    $files = @glob($cacheDir . '/*');
    if (is_array($files)) {
        foreach ($files as $f) {
            if (is_file($f)) @unlink($f);
        }
    }
    $listCache = sys_get_temp_dir() . '/protoolbox_ssr_blogs.json';
    if (file_exists($listCache)) @unlink($listCache);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode(['status' => 'ok', 'message' => 'Blog image cache cleared']);
    exit;
}

$slug = trim($_GET['slug'] ?? '');
$slug = preg_replace('/[^a-zA-Z0-9_-]/', '', $slug);

if ($slug === '') {
    http_response_code(400);
    header('Content-Type: text/plain; charset=utf-8');
    echo 'Missing slug parameter';
    exit;
}

$metaCacheFile = $cacheDir . '/' . md5($slug) . '.json';
$binCacheFile = $cacheDir . '/' . md5($slug) . '.bin';
$cacheTtl = 3600; // 1 hour (invalidated immediately on admin save)

if (file_exists($metaCacheFile) && file_exists($binCacheFile) && (time() - filemtime($binCacheFile) < $cacheTtl)) {
    $meta = json_decode(@file_get_contents($metaCacheFile), true);
    $mime = $meta['mime'] ?? 'image/webp';
    $bin = @file_get_contents($binCacheFile);
    if ($bin !== false && strlen($bin) > 0) {
        header('Content-Type: ' . $mime);
        header('Content-Length: ' . strlen($bin));
        header('Cache-Control: public, max-age=86400');
        echo $bin;
        exit;
    }
}

// Fetch from Firestore REST API
$apiUrl = "https://firestore.googleapis.com/v1/projects/{$FIREBASE_PROJECT}/databases/(default)/documents/blog_posts?pageSize=200";
$ch = curl_init($apiUrl);
curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
curl_setopt($ch, CURLOPT_TIMEOUT, 6);
foreach (['/etc/ssl/certs/ca-certificates.crt', '/etc/pki/tls/certs/ca-bundle.crt', '/etc/ssl/cert.pem'] as $ca) {
    if (@is_readable($ca)) {
        curl_setopt($ch, CURLOPT_CAINFO, $ca);
        break;
    }
}
curl_setopt($ch, CURLOPT_SSL_VERIFYPEER, true);
curl_setopt($ch, CURLOPT_SSL_VERIFYHOST, 2);
curl_setopt($ch, CURLOPT_USERAGENT, 'ProToolBox-Image-Proxy/1.0');
$res = curl_exec($ch);
$httpCode = curl_getinfo($ch, CURLINFO_HTTP_CODE);
curl_close($ch);

$foundCover = '';
if ($httpCode === 200 && $res) {
    $json = json_decode($res, true);
    foreach ($json['documents'] ?? [] as $doc) {
        $f = $doc['fields'] ?? [];
        $docSlug = $f['slug']['stringValue'] ?? '';
        if ($docSlug === $slug) {
            $foundCover = $f['coverImage']['stringValue'] ?? '';
            break;
        }
    }
}

if ($foundCover === '') {
    // Fallback to site default OG image
    $fallback = dirname(__DIR__) . '/og-image.png';
    if (file_exists($fallback)) {
        header('Content-Type: image/png');
        header('Cache-Control: public, max-age=3600');
        readfile($fallback);
        exit;
    }
    http_response_code(404);
    exit;
}

if (preg_match('/^https?:\/\//i', $foundCover)) {
    header('Location: ' . $foundCover, true, 302);
    exit;
}

if (preg_match('/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/s', $foundCover, $m)) {
    $mime = strtolower($m[1]);
    $bin = base64_decode($m[2], true);
    if ($bin !== false && strlen($bin) > 0) {
        @file_put_contents($metaCacheFile, json_encode(['mime' => $mime]));
        @file_put_contents($binCacheFile, $bin);
        header('Content-Type: ' . $mime);
        header('Content-Length: ' . strlen($bin));
        header('Cache-Control: public, max-age=86400');
        echo $bin;
        exit;
    }
}

http_response_code(404);
