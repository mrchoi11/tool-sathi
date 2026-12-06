<?php
/**
 * ProToolBox TeraBox API & Streaming Gateway (PHP)
 * High-performance, low-latency in-browser streaming gateway
 *
 * Features:
 *  - Parallel multi-host resolution via curl_multi (cuts cold resolve time by 3x-5x)
 *  - Native TeraBox HLS (.m3u8 + .ts segment proxy) for instant playback & seeking on large videos (1GB-4GB+)
 *  - Bounded 8MB HTTP 206 Byte-Range chunked MP4 proxy fallback (zero 302 header pollution, instant abort cleanup)
 *  - Folder / nested video detection when share links point to a directory
 *  - 1800s File Cache for instant repeat playback
 */

@ini_set('max_execution_time', 0);
@ini_set('memory_limit', '512M');
if (function_exists('apache_setenv')) {
    @apache_setenv('no-gzip', 1);
}
@ini_set('zlib.output_compression', 0);

// Global CORS Headers
header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Methods: GET, POST, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type, Range, Authorization, X-Requested-With');
header('Access-Control-Expose-Headers: Content-Range, Content-Length, Accept-Ranges');
header('Access-Control-Max-Age: 86400');

if (($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'OPTIONS') {
    http_response_code(204);
    exit;
}

// ─── Load secret config ─────────────────────────────────────────────────────
$configFile = __DIR__ . '/config.php';
if (file_exists($configFile)) {
    require_once $configFile;
}
$FALLBACK_NDUS = defined('TERABOX_NDUS') ? TERABOX_NDUS : 'YqsIMBVpeHuirL2Ygy3MXxvrJzN2zaZ2ZxVZR7Cg';
$ndus = $_GET['ndus'] ?? $_POST['ndus'] ?? $FALLBACK_NDUS;
$COOKIE_STR = $ndus ? "ndus=$ndus; lang=en" : 'lang=en';

$DESKTOP_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
$API_HOSTS = ['www.terabox.app', 'dm.terabox.app', 'www.1024tera.com'];

// ─── CACHE HELPERS ───────────────────────────────────────────────────────────

function cacheGet(string $key) {
    $file = sys_get_temp_dir() . '/ptb_tb_' . md5($key) . '.json';
    if (!file_exists($file)) return null;
    $raw = @file_get_contents($file);
    if (!$raw) return null;
    $data = json_decode($raw, true);
    if (!$data || empty($data['expires']) || time() > $data['expires']) {
        @unlink($file);
        return null;
    }
    return $data['value'];
}

function cacheSet(string $key, $value, int $ttl = 1800): void {
    $file = sys_get_temp_dir() . '/ptb_tb_' . md5($key) . '.json';
    @file_put_contents($file, json_encode(['expires' => time() + $ttl, 'value' => $value]), LOCK_EX);
}

function cacheDelete(string $key): void {
    $file = sys_get_temp_dir() . '/ptb_tb_' . md5($key) . '.json';
    if (file_exists($file)) @unlink($file);
}

// ─── SSL CA HELPER ───────────────────────────────────────────────────────────

function applyTeraboxSsl($ch): void {
    foreach (['/etc/ssl/certs/ca-certificates.crt', '/etc/pki/tls/certs/ca-bundle.crt', '/etc/ssl/cert.pem'] as $ca) {
        if (@is_readable($ca)) {
            curl_setopt($ch, CURLOPT_CAINFO, $ca);
            curl_setopt($ch, CURLOPT_SSL_VERIFYPEER, true);
            curl_setopt($ch, CURLOPT_SSL_VERIFYHOST, 2);
            return;
        }
    }
    curl_setopt($ch, CURLOPT_SSL_VERIFYPEER, false);
    curl_setopt($ch, CURLOPT_SSL_VERIFYHOST, false);
}

// ─── DOMAIN ALLOWLIST (All legitimate TeraBox CDN clusters) ──────────────────

function isAllowedTeraboxDomain(string $url): bool {
    $host = strtolower(parse_url($url, PHP_URL_HOST) ?? '');
    if (!$host) return false;
    if ($host === 'localhost' || str_ends_with($host, '.local') || str_ends_with($host, '.internal')) {
        return false;
    }

    $allowedKeywords = [
        'terabox', '1024tera', 'terafileshare', 'terasharelink',
        '4funbox', 'mirrobox', 'nephobox', 'momerybox',
        'tibibox', 'freeterabox', 'baidupcs', 'baidu', 'dubox',
        'tera', 'bdsealink', 'bdlink', 'bcebos', 'teraboxlink'
    ];
    foreach ($allowedKeywords as $kw) {
        if (str_contains($host, $kw)) {
            return true;
        }
    }
    return false;
}

// ─── URL PARSER (supports shorteners & mirror redirects) ─────────────────────

function parseSurlKeys(string $input): ?array {
    $clean = trim($input);
    if ($clean === '') return null;
    $key = $clean;

    // Follow 1-hop redirect if user pasted a shortener URL without /s/ or ?surl=
    if (preg_match('/^https?:\/\//i', $clean) && !preg_match('/(?:surl=|\/s\/)/', $clean) && isAllowedTeraboxDomain($clean)) {
        $ch = curl_init($clean);
        curl_setopt($ch, CURLOPT_NOBODY, true);
        curl_setopt($ch, CURLOPT_FOLLOWLOCATION, false);
        curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
        curl_setopt($ch, CURLOPT_TIMEOUT, 4);
        applyTeraboxSsl($ch);
        curl_exec($ch);
        $loc = curl_getinfo($ch, CURLINFO_REDIRECT_URL);
        curl_close($ch);
        if ($loc && isAllowedTeraboxDomain($loc)) {
            $clean = $loc;
        }
    }

    if (preg_match('/(?:surl=|\/s\/)([a-zA-Z0-9_-]+)/', $clean, $m)) {
        $key = $m[1];
    } elseif (str_contains($clean, '?')) {
        $parts = parse_url($clean);
        if (isset($parts['query'])) {
            parse_str($parts['query'], $query);
            if (!empty($query['surl'])) $key = $query['surl'];
        }
    }

    $key = preg_replace('/[^a-zA-Z0-9_-]/', '', $key);
    if (!$key) return null;

    if (str_starts_with($key, '1')) {
        return ['with1' => $key, 'without1' => substr($key, 1)];
    }
    return ['with1' => '1' . $key, 'without1' => $key];
}

// ─── PARALLEL jsToken FETCHER (curl_multi + 10-min token cache) ──────────────

function fetchJsTokenParallel(string $surlWith1, string $cookieStr, string $userAgent): array {
    global $API_HOSTS;

    $tokenCacheKey = 'jstoken|' . md5($cookieStr);
    $cached = cacheGet($tokenCacheKey);
    if (is_array($cached) && !empty($cached['jsToken'])) {
        return $cached;
    }

    $mh = curl_multi_init();
    $handles = [];

    foreach ($API_HOSTS as $host) {
        $pageUrl = "https://{$host}/sharing/link?surl=" . urlencode($surlWith1);
        $ch = curl_init($pageUrl);
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_USERAGENT => $userAgent,
            CURLOPT_FOLLOWLOCATION => true,
            CURLOPT_MAXREDIRS => 4,
            CURLOPT_TIMEOUT => 5,
            CURLOPT_CONNECTTIMEOUT => 3,
            CURLOPT_IPRESOLVE => CURL_IPRESOLVE_V4,
            CURLOPT_HTTP_VERSION => CURL_HTTP_VERSION_1_1,
            CURLOPT_HTTPHEADER => [
                "Cookie: $cookieStr",
                "Accept: text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
                "Accept-Language: en-US,en;q=0.8",
            ],
        ]);
        applyTeraboxSsl($ch);
        $handles[$host] = $ch;
        curl_multi_add_handle($mh, $ch);
    }

    $result = ['jsToken' => '', 'host' => $API_HOSTS[0]];
    $active = null;
    do {
        $status = curl_multi_exec($mh, $active);
        while ($done = curl_multi_info_read($mh)) {
            $ch = $done['handle'];
            $html = curl_multi_getcontent($ch);
            $code = curl_getinfo($ch, CURLINFO_HTTP_CODE);
            if ($html && $code < 400) {
                $token = '';
                if (preg_match('/fn%28%22(.*?)%22%29/', $html, $m)) {
                    $token = $m[1];
                } elseif (preg_match('/"jsToken":"([^"]+)"/', $html, $m)) {
                    $token = $m[1];
                }
                if ($token !== '') {
                    $matchedHost = array_search($ch, $handles, true) ?: $API_HOSTS[0];
                    $result = ['jsToken' => $token, 'host' => $matchedHost];
                    cacheSet($tokenCacheKey, $result, 600);
                    break 2;
                }
            }
        }
        if ($active && $status === CURLM_OK) {
            curl_multi_select($mh, 0.2);
        }
    } while ($active && $status === CURLM_OK);

    foreach ($handles as $ch) {
        curl_multi_remove_handle($mh, $ch);
        curl_close($ch);
    }
    curl_multi_close($mh);

    return $result;
}

// ─── HELPER: PICK BEST VIDEO FROM FILE LIST ─────────────────────────────────

function isVideoFilename(string $name): bool {
    return (bool)preg_match('/\.(mp4|mkv|webm|mov|avi|m4v|flv|ts|3gp|wmv)$/i', $name);
}

function pickBestVideoFromList(array $list): ?array {
    $videos = [];
    $files = [];
    foreach ($list as $item) {
        if ((int)($item['isdir'] ?? 0) === 1) continue;
        $name = $item['server_filename'] ?? '';
        $cat = (int)($item['category'] ?? 0);
        if ($cat === 1 || isVideoFilename($name)) {
            $videos[] = $item;
        } else {
            $files[] = $item;
        }
    }
    if (!empty($videos)) {
        usort($videos, fn($a, $b) => ((int)($b['size'] ?? 0)) <=> ((int)($a['size'] ?? 0)));
        return $videos[0];
    }
    if (!empty($files)) {
        return $files[0];
    }
    return $list[0] ?? null;
}

// ─── HELPER: FETCH SHARE LIST ────────────────────────────────────────────────

function fetchShareList(string $host, string $shorturl, string $jsToken, string $cookieStr, string $pwd = '', string $dir = ''): ?array {
    global $DESKTOP_UA;
    $pageUrl = "https://{$host}/sharing/link?surl=" . urlencode($shorturl);
    $apiUrl = "https://{$host}/share/list?app_id=250528&shorturl=" . urlencode($shorturl);
    if ($dir !== '') {
        $apiUrl .= "&dir=" . urlencode($dir) . "&root=0";
    } else {
        $apiUrl .= "&root=1";
    }
    if ($jsToken !== '') $apiUrl .= "&jsToken=" . urlencode($jsToken);
    if ($pwd !== '')     $apiUrl .= "&pwd=" . urlencode($pwd);

    $ch = curl_init($apiUrl);
    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_USERAGENT => $DESKTOP_UA,
        CURLOPT_FOLLOWLOCATION => true,
        CURLOPT_TIMEOUT => 7,
        CURLOPT_CONNECTTIMEOUT => 4,
        CURLOPT_IPRESOLVE => CURL_IPRESOLVE_V4,
        CURLOPT_HTTP_VERSION => CURL_HTTP_VERSION_1_1,
        CURLOPT_HTTPHEADER => [
            "Host: {$host}",
            "Referer: $pageUrl",
            "Origin: https://{$host}",
            "Accept: application/json, text/plain, */*",
            "Accept-Language: en-US,en;q=0.9",
            "X-Requested-With: XMLHttpRequest",
            "Cookie: $cookieStr",
        ],
    ]);
    applyTeraboxSsl($ch);
    $raw = curl_exec($ch);
    curl_close($ch);
    if (!$raw) return null;
    $data = json_decode($raw, true);
    return is_array($data) ? $data : null;
}

// ─── HELPER: CHECK HLS AVAILABILITY & FETCH M3U8 ─────────────────────────────

function buildHlsStreamingUrl(string $host, array $meta, string $streamType): string {
    $params = http_build_query([
        'uk' => $meta['uk'],
        'shareid' => $meta['shareid'],
        'type' => $streamType,
        'fid' => $meta['fid'],
        'sign' => $meta['sign'],
        'timestamp' => $meta['timestamp'],
        'esl' => '1',
        'isplayer' => '1',
        'ehps' => '1',
        'clienttype' => '0',
        'app_id' => '250528',
        'web' => '1',
        'channel' => 'dubox',
    ]);
    return "https://{$host}/share/streaming?{$params}";
}

function fetchM3u8Playlist(string $targetUrl, string $host, string $surl, string $cookieStr): ?array {
    global $DESKTOP_UA;
    $ch = curl_init($targetUrl);
    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_FOLLOWLOCATION => true,
        CURLOPT_MAXREDIRS => 5,
        CURLOPT_TIMEOUT => 5,
        CURLOPT_CONNECTTIMEOUT => 3,
        CURLOPT_IPRESOLVE => CURL_IPRESOLVE_V4,
        CURLOPT_HTTP_VERSION => CURL_HTTP_VERSION_1_1,
        CURLOPT_USERAGENT => $DESKTOP_UA,
        CURLOPT_HTTPHEADER => [
            "Referer: https://{$host}/sharing/link?surl=" . urlencode($surl),
            "Origin: https://{$host}",
            "Accept: */*",
            "Cookie: $cookieStr",
        ],
    ]);
    applyTeraboxSsl($ch);
    $body = curl_exec($ch);
    $code = curl_getinfo($ch, CURLINFO_HTTP_CODE);
    $finalUrl = curl_getinfo($ch, CURLINFO_EFFECTIVE_URL) ?: $targetUrl;
    curl_close($ch);

    if ($code >= 200 && $code < 300 && $body && str_contains($body, '#EXTM3U')) {
        return ['body' => $body, 'finalUrl' => $finalUrl];
    }
    return null;
}

// ─── RESOLVE TeraBox (parallel token + fast host probing + HLS check) ────────

function resolveTeraBox(array $keys, string $ndus, string $cookieStr, string $pwd = '', bool $forceRefresh = false): array {
    global $DESKTOP_UA, $API_HOSTS;

    $cacheKey = 'resolve|' . $keys['with1'] . '|' . $pwd . '|v4';
    if (!$forceRefresh) {
        $cached = cacheGet($cacheKey);
        if ($cached && (!empty($cached['dlink']) || !empty($cached['hasHls']))) {
            return $cached;
        }
    }

    $tokenInfo = fetchJsTokenParallel($keys['with1'], $cookieStr, $DESKTOP_UA);
    $jsToken = $tokenInfo['jsToken'];
    $preferredHost = $tokenInfo['host'];

    // Order hosts so the one that just answered fastest goes first
    $orderedHosts = array_values(array_unique(array_merge([$preferredHost], $API_HOSTS)));
    $shorturls = [$keys['without1'], $keys['with1']];

    $lastError = 'Failed to resolve TeraBox link. The link may be expired or deleted.';
    $resolvedData = null;
    $resolvedHost = $preferredHost;
    $resolvedShorturl = $keys['without1'];

    foreach ($orderedHosts as $host) {
        foreach ($shorturls as $shorturl) {
            $data = fetchShareList($host, $shorturl, $jsToken, $cookieStr, $pwd);
            if (!$data || !isset($data['errno'])) continue;

            if ((int)$data['errno'] === 0 && !empty($data['list'])) {
                $resolvedData = $data;
                $resolvedHost = $host;
                $resolvedShorturl = $shorturl;
                break 2;
            }

            $errno = (int)$data['errno'];
            if ($errno === 140) {
                $lastError = 'This TeraBox link has expired or was deleted by the owner. Please get a new share link.';
                break 2;
            } elseif ($errno === 105) {
                $lastError = 'TeraBox share link not found. It may have been removed.';
                break 2;
            } elseif ($errno === 400141 || $errno === 4000020) {
                $lastError = 'TeraBox requires captcha verification for this link right now. Please try again in a minute.';
            } elseif (!empty($data['errmsg'])) {
                $lastError = $data['errmsg'];
            }
        }
    }

    if (!$resolvedData) {
        throw new Exception($lastError);
    }

    $file = pickBestVideoFromList($resolvedData['list']);

    // If top-level entry is a folder, inspect 1 level deep for the video file
    if ($file && (int)($file['isdir'] ?? 0) === 1 && !empty($file['path'])) {
        $sub = fetchShareList($resolvedHost, $resolvedShorturl, $jsToken, $cookieStr, $pwd, $file['path']);
        if ($sub && (int)($sub['errno'] ?? -1) === 0 && !empty($sub['list'])) {
            $innerFile = pickBestVideoFromList($sub['list']);
            if ($innerFile) $file = $innerFile;
        }
    }

    if (!$file) {
        throw new Exception('No playable video file found in this TeraBox share link.');
    }

    $fid = (string)($file['fs_id'] ?? '');
    $uk = (string)($resolvedData['uk'] ?? '');
    $shareid = (string)($resolvedData['shareid'] ?? '');
    $sign = (string)($resolvedData['sign'] ?? '');
    $timestamp = (string)($resolvedData['timestamp'] ?? '');
    $dlink = (string)($file['dlink'] ?? '');
    $size = (int)($file['size'] ?? 0);

    // Probe whether TeraBox HLS (M3U8) transcoding is ready for instant smooth streaming
    $hasHls = false;
    if ($fid !== '' && $uk !== '' && $shareid !== '' && $sign !== '' && $timestamp !== '') {
        $probeMeta = compact('fid', 'uk', 'shareid', 'sign', 'timestamp');
        $probeUrl = buildHlsStreamingUrl($resolvedHost, $probeMeta, 'M3U8_AUTO_720');
        $m3u8 = fetchM3u8Playlist($probeUrl, $resolvedHost, $keys['with1'], $cookieStr);
        if ($m3u8 !== null) {
            $hasHls = true;
            cacheSet('m3u8|' . $keys['with1'] . '|720', $m3u8, 240);
        } else {
            // Try 480p transcode check if 720p wasn't available
            $probeUrl480 = buildHlsStreamingUrl($resolvedHost, $probeMeta, 'M3U8_AUTO_480');
            $m3u8_480 = fetchM3u8Playlist($probeUrl480, $resolvedHost, $keys['with1'], $cookieStr);
            if ($m3u8_480 !== null) {
                $hasHls = true;
                cacheSet('m3u8|' . $keys['with1'] . '|480', $m3u8_480, 240);
            }
        }
    }

    $result = [
        'file_name'       => $file['server_filename'] ?? 'video.mp4',
        'title'           => $file['server_filename'] ?? 'video.mp4',
        'name'            => $file['server_filename'] ?? 'video.mp4',
        'size'            => $size,
        'thumb'           => $file['thumbs']['url3'] ?? $file['thumbs']['url2'] ?? $file['thumbs']['url1'] ?? '',
        'dlink'           => $dlink,
        'surl'            => $keys['with1'],
        'host'            => $resolvedHost,
        'fid'             => $fid,
        'uk'              => $uk,
        'shareid'         => $shareid,
        'sign'            => $sign,
        'timestamp'       => $timestamp,
        'hasHls'          => $hasHls,
        'hasDirectStream' => !empty($dlink),
    ];

    cacheSet($cacheKey, $result, 1800);
    return $result;
}

// ─── REWRITE M3U8 URLS TO PROXY SEGMENTS THROUGH GATEWAY ────────────────────

function resolveRelativeUrl(string $baseUrl, string $rel): string {
    $rel = trim($rel);
    if (preg_match('/^https?:\/\//i', $rel)) return $rel;
    $parts = parse_url($baseUrl);
    $scheme = $parts['scheme'] ?? 'https';
    $host = $parts['host'] ?? '';
    if (str_starts_with($rel, '//')) return "{$scheme}:{$rel}";
    if (str_starts_with($rel, '/')) return "{$scheme}://{$host}{$rel}";
    $dir = preg_replace('/\/[^\/]*$/', '/', $parts['path'] ?? '/');
    return "{$scheme}://{$host}{$dir}{$rel}";
}

function rewriteM3u8Content(string $playlist, string $baseUrl): string {
    $lines = preg_split("/\r\n|\n|\r/", $playlist);
    $out = [];
    foreach ($lines as $line) {
        $trimmed = trim($line);
        if ($trimmed === '') {
            $out[] = $line;
            continue;
        }
        if (str_starts_with($trimmed, '#')) {
            // Rewrite key URI="..." if encrypted
            if (preg_match('/URI="([^"]+)"/', $line, $m)) {
                $abs = resolveRelativeUrl($baseUrl, $m[1]);
                $proxied = '/api/terabox.php?mode=seg&url=' . rawurlencode($abs);
                $line = str_replace($m[1], $proxied, $line);
            }
            $out[] = $line;
            continue;
        }
        $abs = resolveRelativeUrl($baseUrl, $trimmed);
        $nextMode = str_contains(strtolower($abs), '.m3u8') ? 'm3u8_sub' : 'seg';
        $out[] = '/api/terabox.php?mode=' . $nextMode . '&url=' . rawurlencode($abs);
    }
    return implode("\n", $out);
}

// ─── RESOLVE & CACHE FINAL CDN URL FOR FAST RANGE REQUESTS ───────────────────

function resolveFinalCdnUrl(string $dlink, string $cookieStr, string $surl): string {
    global $DESKTOP_UA;
    $cdnCacheKey = 'cdn_final|' . $surl . '|' . md5($dlink);
    $cached = cacheGet($cdnCacheKey);
    if (is_string($cached) && $cached !== '') {
        return $cached;
    }

    $current = $dlink;
    for ($hop = 0; $hop < 6; $hop++) {
        $ch = curl_init($current);
        curl_setopt_array($ch, [
            CURLOPT_NOBODY => true,
            CURLOPT_FOLLOWLOCATION => false,
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_HEADER => true,
            CURLOPT_TIMEOUT => 5,
            CURLOPT_CONNECTTIMEOUT => 3,
            CURLOPT_IPRESOLVE => CURL_IPRESOLVE_V4,
            CURLOPT_USERAGENT => $DESKTOP_UA,
            CURLOPT_HTTPHEADER => [
                "Referer: https://www.terabox.com/",
                "Origin: https://www.terabox.com",
                "Cookie: $cookieStr",
            ],
        ]);
        applyTeraboxSsl($ch);
        $raw = curl_exec($ch);
        $code = curl_getinfo($ch, CURLINFO_HTTP_CODE);
        curl_close($ch);

        if (in_array($code, [301, 302, 303, 307, 308], true) && $raw && preg_match('/^Location:\s*(.+)$/mi', $raw, $m)) {
            $next = resolveRelativeUrl($current, trim($m[1]));
            if (isAllowedTeraboxDomain($next)) {
                $current = $next;
                continue;
            }
        }
        break;
    }

    cacheSet($cdnCacheKey, $current, 300);
    return $current;
}

// ─── STREAM PROXY (Clean Headers, Bounded 8MB Ranges, Instant Abort) ─────────

function streamProxyUrl(string $targetUrl, string $cookieStr, int $knownTotalSize = 0, string $defaultMime = 'video/mp4', bool $capOpenRange = true): void {
    global $DESKTOP_UA;

    if (!isAllowedTeraboxDomain($targetUrl)) {
        http_response_code(403);
        header('Content-Type: application/json');
        echo json_encode(['error' => 'Forbidden: target domain not in allowed list.']);
        exit;
    }

    if (session_id()) session_write_close();
    while (ob_get_level() > 0) {
        @ob_end_clean();
    }
    @ignore_user_abort(false);

    $rangeHeader = $_SERVER['HTTP_RANGE'] ?? null;

    // For large MP4s, cap open-ended browser requests (bytes=START-) into 8MB HTTP 206 chunks
    // so long-lived upstream sockets never stall or get dropped mid-video.
    if ($capOpenRange && $rangeHeader && $knownTotalSize > 10 * 1024 * 1024) {
        if (preg_match('/^bytes=(\d+)-(\d*)$/i', trim($rangeHeader), $rm)) {
            $start = (int)$rm[1];
            $reqEnd = $rm[2] !== '' ? (int)$rm[2] : null;
            $chunkCap = 8 * 1024 * 1024; // 8 MB per range request
            if ($reqEnd === null || ($reqEnd - $start + 1) > $chunkCap) {
                $cappedEnd = min($knownTotalSize - 1, $start + $chunkCap - 1);
                if ($cappedEnd >= $start) {
                    $rangeHeader = "bytes={$start}-{$cappedEnd}";
                }
            }
        }
    }

    $headers = [
        "User-Agent: $DESKTOP_UA",
        "Referer: https://www.terabox.com/",
        "Origin: https://www.terabox.com",
        "Accept: */*",
        "Accept-Language: en-US,en;q=0.9",
        "Connection: keep-alive",
        "Cookie: $cookieStr",
    ];
    if ($rangeHeader) {
        $headers[] = "Range: $rangeHeader";
    }

    $ch = curl_init($targetUrl);
    curl_setopt_array($ch, [
        CURLOPT_FOLLOWLOCATION => true,
        CURLOPT_MAXREDIRS => 8,
        CURLOPT_AUTOREFERER => true,
        CURLOPT_UNRESTRICTED_AUTH => true,
        CURLOPT_COOKIE => $cookieStr,
        CURLOPT_TIMEOUT => 0,
        CURLOPT_BUFFERSIZE => 128 * 1024,
        CURLOPT_TCP_NODELAY => true,
        CURLOPT_CONNECTTIMEOUT => 8,
        CURLOPT_IPRESOLVE => CURL_IPRESOLVE_V4,
        CURLOPT_HTTP_VERSION => CURL_HTTP_VERSION_1_1,
        CURLOPT_HTTPHEADER => $headers,
    ]);
    applyTeraboxSsl($ch);

    // Collect ONLY the final non-3xx response headers (prevents 302 Content-Length: 0 pollution!)
    $finalStatus = 200;
    $finalHeaders = [];
    $headersFlushed = false;

    curl_setopt($ch, CURLOPT_HEADERFUNCTION, function ($curl, $line) use (&$finalStatus, &$finalHeaders) {
        $len = strlen($line);
        $trimmed = trim($line);

        if (preg_match('#^HTTP/[\d\.]+\s+(\d+)#i', $trimmed, $m)) {
            $finalStatus = (int)$m[1];
            $finalHeaders = []; // Reset on each redirect hop
            return $len;
        }

        if ($trimmed === '') {
            return $len;
        }

        $parts = explode(':', $trimmed, 2);
        if (count($parts) === 2) {
            $name = strtolower(trim($parts[0]));
            if (in_array($name, ['content-type', 'content-length', 'content-range', 'accept-ranges', 'last-modified', 'etag'], true)) {
                $finalHeaders[$name] = trim($parts[1]);
            }
        }
        return $len;
    });

    curl_setopt($ch, CURLOPT_WRITEFUNCTION, function ($curl, $data) use (&$finalStatus, &$finalHeaders, &$headersFlushed, $defaultMime) {
        if (connection_aborted()) {
            return 0; // Immediately abort upstream download on seek/pause/close
        }

        if (!$headersFlushed) {
            $headersFlushed = true;
            http_response_code($finalStatus ?: 200);

            $ctype = $finalHeaders['content-type'] ?? $defaultMime;
            if (str_contains(strtolower($ctype), 'octet-stream') || $ctype === '') {
                $ctype = $defaultMime;
            }
            header('Content-Type: ' . $ctype, true);

            foreach (['content-length', 'content-range', 'last-modified', 'etag'] as $hKey) {
                if (!empty($finalHeaders[$hKey])) {
                    header($hKey . ': ' . $finalHeaders[$hKey], true);
                }
            }
            header('Accept-Ranges: bytes', true);
            header('Cache-Control: ' . ($defaultMime === 'video/mp2t' ? 'public, max-age=600' : 'no-store'), true);
            header('X-Accel-Buffering: no', true);
        }

        echo $data;
        if (ob_get_level() > 0) @ob_flush();
        flush();
        return strlen($data);
    });

    curl_exec($ch);
    $errNo = curl_errno($ch);
    curl_close($ch);

    if (!$headersFlushed && $errNo !== 0) {
        http_response_code(502);
        header('Content-Type: application/json');
        echo json_encode(['error' => 'Upstream stream failed or timed out.', 'curl_errno' => $errNo]);
    }
    exit;
}

// ─── ROUTING ─────────────────────────────────────────────────────────────────

$requestUri = $_SERVER['REQUEST_URI'] ?? '';
$path = parse_url($requestUri, PHP_URL_PATH) ?: '';
$mode = $_GET['mode'] ?? '';

// 1. HLS segment or sub-playlist proxy
if ($mode === 'seg') {
    $segUrl = $_GET['url'] ?? '';
    if ($segUrl !== '') {
        streamProxyUrl($segUrl, $COOKIE_STR, 0, 'video/mp2t', false);
    }
    http_response_code(400);
    exit;
}

if ($mode === 'm3u8_sub') {
    $subUrl = $_GET['url'] ?? '';
    if (!$subUrl || !isAllowedTeraboxDomain($subUrl)) {
        http_response_code(403);
        exit;
    }
    $host = parse_url($subUrl, PHP_URL_HOST) ?: 'www.terabox.app';
    $m3u8 = fetchM3u8Playlist($subUrl, $host, '', $COOKIE_STR);
    if ($m3u8) {
        header('Content-Type: application/vnd.apple.mpegurl');
        header('Cache-Control: public, max-age=180');
        echo rewriteM3u8Content($m3u8['body'], $m3u8['finalUrl']);
        exit;
    }
    http_response_code(502);
    exit;
}

// 2. Primary HLS M3U8 playlist endpoint (mode=m3u8&surl=...&q=720|480|360)
if ($mode === 'm3u8') {
    $rawInput = $_GET['surl'] ?? '';
    $q = preg_replace('/[^0-9]/', '', $_GET['q'] ?? '720');
    if (!in_array($q, ['720', '480', '360'], true)) $q = '720';
    $streamType = 'M3U8_AUTO_' . $q;

    $keys = parseSurlKeys($rawInput);
    if (!$keys) {
        http_response_code(400);
        header('Content-Type: application/json');
        echo json_encode(['error' => 'Missing surl']);
        exit;
    }

    try {
        $m3u8CacheKey = 'm3u8|' . $keys['with1'] . '|' . $q;
        $cachedM3u8 = cacheGet($m3u8CacheKey);
        if (is_array($cachedM3u8) && !empty($cachedM3u8['body'])) {
            header('Content-Type: application/vnd.apple.mpegurl');
            header('Cache-Control: public, max-age=180');
            echo rewriteM3u8Content($cachedM3u8['body'], $cachedM3u8['finalUrl']);
            exit;
        }

        $file = resolveTeraBox($keys, $ndus, $COOKIE_STR);
        if (!empty($file['fid']) && !empty($file['uk']) && !empty($file['shareid']) && !empty($file['sign'])) {
            $host = $file['host'] ?: 'www.terabox.app';
            $m3u8Url = buildHlsStreamingUrl($host, $file, $streamType);
            $m3u8 = fetchM3u8Playlist($m3u8Url, $host, $keys['with1'], $COOKIE_STR);

            // If cached sign/timestamp expired, force fresh resolve once
            if (!$m3u8) {
                $file = resolveTeraBox($keys, $ndus, $COOKIE_STR, '', true);
                $host = $file['host'] ?: 'www.terabox.app';
                $m3u8Url = buildHlsStreamingUrl($host, $file, $streamType);
                $m3u8 = fetchM3u8Playlist($m3u8Url, $host, $keys['with1'], $COOKIE_STR);
            }

            if ($m3u8) {
                cacheSet($m3u8CacheKey, $m3u8, 240);
                header('Content-Type: application/vnd.apple.mpegurl');
                header('Cache-Control: public, max-age=180');
                echo rewriteM3u8Content($m3u8['body'], $m3u8['finalUrl']);
                exit;
            }
        }

        http_response_code(404);
        header('Content-Type: application/json');
        echo json_encode(['error' => 'HLS playlist unavailable for this video.']);
        exit;
    } catch (Exception $e) {
        http_response_code(502);
        header('Content-Type: application/json');
        echo json_encode(['error' => $e->getMessage()]);
        exit;
    }
}

// 3. Direct URL stream proxy
$streamUrl = $_GET['url'] ?? '';
if ($mode === '' && !empty($streamUrl)) {
    streamProxyUrl($streamUrl, $COOKIE_STR, 0, 'video/mp4', true);
    exit;
}

// 4. mode=stream&surl=<key> — Direct MP4 Range Stream Proxy (Original quality / fallback)
if ($mode === 'stream' || str_contains($path, '/stream')) {
    $rawInput = $_GET['surl'] ?? '';
    $keys = parseSurlKeys($rawInput);
    if ($keys) {
        try {
            $file = resolveTeraBox($keys, $ndus, $COOKIE_STR);
            $dlink = $file['dlink'] ?? '';
            $totalSize = (int)($file['size'] ?? 0);

            if (!empty($dlink)) {
                $cdnUrl = resolveFinalCdnUrl($dlink, $COOKIE_STR, $keys['with1']);
                streamProxyUrl($cdnUrl, $COOKIE_STR, $totalSize, 'video/mp4', true);
                exit;
            } else {
                http_response_code(502);
                header('Content-Type: application/json');
                echo json_encode(['error' => 'No direct video stream link returned from TeraBox.', 'errno' => 'no_dlink']);
                exit;
            }
        } catch (Exception $e) {
            http_response_code(500);
            header('Content-Type: application/json');
            echo json_encode(['error' => $e->getMessage(), 'errno' => 'resolve_failed']);
            exit;
        }
    }
}

// 5. Resolve metadata (Fast JSON)
if ($mode === 'resolve' || ($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'POST' || isset($_GET['surl'])) {
    $rawInput = '';
    $pwd = '';

    if (($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'POST') {
        $body = json_decode(file_get_contents('php://input'), true) ?? [];
        $rawInput = $body['url'] ?? $body['surl'] ?? $_POST['url'] ?? $_POST['surl'] ?? '';
        $pwd = $body['pwd'] ?? $_POST['pwd'] ?? '';
    } else {
        $rawInput = $_GET['surl'] ?? $_GET['url'] ?? '';
        $pwd = $_GET['pwd'] ?? '';
    }

    $keys = parseSurlKeys($rawInput);
    if (!$keys) {
        http_response_code(400);
        header('Content-Type: application/json');
        echo json_encode(['error' => 'Parameter `surl` or `url` is required.']);
        exit;
    }

    try {
        $file = resolveTeraBox($keys, $ndus, $COOKIE_STR, $pwd);
        header('Content-Type: application/json');
        echo json_encode($file);
        exit;
    } catch (Exception $e) {
        http_response_code(500);
        header('Content-Type: application/json');
        echo json_encode(['error' => $e->getMessage()]);
        exit;
    }
}

// 6. Health check
header('Content-Type: application/json');
echo json_encode([
    'status'       => 'online',
    'service'      => 'ProToolBox TeraBox Native Gateway',
    'domain'       => 'protoolbox.in',
    'php_version'  => PHP_VERSION,
    'cookieActive' => !empty($ndus),
    'cacheDir'     => sys_get_temp_dir(),
], JSON_PRETTY_PRINT);
