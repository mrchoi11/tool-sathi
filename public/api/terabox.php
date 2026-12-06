<?php
/**
 * ProToolBox TeraBox API & Streaming Gateway (PHP)
 * High-performance, low-latency streaming for small and large (1.5GB+) videos
 *
 * Key Optimizations:
 *  - Parallel curl_multi across shorturlinfo (for sign/timestamp) + share/list (for dlink) + jsToken
 *  - Parallel HLS (.m3u8) quality probing across 480p, 360p, 720p (free cookies often allow 480p/360p HLS even when 720p is VIP-gated)
 *  - Rewrites M3U8 segments cleanly through gateway segment proxy for 2-5s start on 1.5GB+ videos
 *  - Eliminated blocking HEAD pre-flight on dlink; uses adaptive 1.5MB-3MB HTTP 206 Byte-Range chunks with automatic expired-link recovery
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

// ─── DOMAIN ALLOWLIST ────────────────────────────────────────────────────────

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

// ─── URL PARSER ──────────────────────────────────────────────────────────────

function parseSurlKeys(string $input): ?array {
    $clean = trim($input);
    if ($clean === '') return null;
    $key = $clean;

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

// ─── PARALLEL jsToken + shorturlinfo FETCHER ─────────────────────────────────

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
            CURLOPT_TIMEOUT => 4,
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
            curl_multi_select($mh, 0.15);
        }
    } while ($active && $status === CURLM_OK);

    foreach ($handles as $ch) {
        curl_multi_remove_handle($mh, $ch);
        curl_close($ch);
    }
    curl_multi_close($mh);

    return $result;
}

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

/**
 * Queries BOTH /api/shorturlinfo (provides sign + timestamp + shareid + uk)
 * AND /share/list (provides dlink + list) in parallel across candidate hosts.
 */
function fetchShareInfoParallel(array $hosts, array $shorturls, string $jsToken, string $cookieStr, string $pwd = ''): array {
    global $DESKTOP_UA;

    $mh = curl_multi_init();
    $jobs = [];

    // Try primary host first for both shorturls on both endpoints in parallel (max 6-8 handles, very fast)
    $primaryHosts = array_slice($hosts, 0, 2);
    foreach ($primaryHosts as $host) {
        foreach ($shorturls as $shorturl) {
            $pageUrl = "https://{$host}/sharing/link?surl=" . urlencode($shorturl);

            $listUrl = "https://{$host}/share/list?app_id=250528&shorturl=" . urlencode($shorturl) . "&root=1";
            if ($jsToken !== '') $listUrl .= "&jsToken=" . urlencode($jsToken);
            if ($pwd !== '')     $listUrl .= "&pwd=" . urlencode($pwd);

            $infoUrl = "https://{$host}/api/shorturlinfo?app_id=250528&shorturl=" . urlencode($shorturl) . "&root=1";
            if ($jsToken !== '') $infoUrl .= "&jsToken=" . urlencode($jsToken);
            if ($pwd !== '')     $infoUrl .= "&pwd=" . urlencode($pwd);

            foreach (['list' => $listUrl, 'info' => $infoUrl] as $kind => $url) {
                $ch = curl_init($url);
                curl_setopt_array($ch, [
                    CURLOPT_RETURNTRANSFER => true,
                    CURLOPT_USERAGENT => $DESKTOP_UA,
                    CURLOPT_FOLLOWLOCATION => true,
                    CURLOPT_TIMEOUT => 5,
                    CURLOPT_CONNECTTIMEOUT => 3,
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
                $id = (int)$ch;
                $jobs[$id] = ['ch' => $ch, 'host' => $host, 'shorturl' => $shorturl, 'kind' => $kind];
                curl_multi_add_handle($mh, $ch);
            }
        }
    }

    $active = null;
    do {
        $status = curl_multi_exec($mh, $active);
        if ($active && $status === CURLM_OK) {
            curl_multi_select($mh, 0.15);
        }
    } while ($active && $status === CURLM_OK);

    $bestList = null;
    $bestInfo = null;
    $bestHost = $primaryHosts[0];
    $bestShorturl = $shorturls[0];
    $lastErrno = null;
    $lastErrmsg = '';

    foreach ($jobs as $job) {
        $raw = curl_multi_getcontent($job['ch']);
        curl_multi_remove_handle($mh, $job['ch']);
        curl_close($job['ch']);

        if (!$raw) continue;
        $data = json_decode($raw, true);
        if (!is_array($data) || !isset($data['errno'])) continue;

        $errno = (int)$data['errno'];
        if ($errno === 0 && !empty($data['list'])) {
            if ($job['kind'] === 'list' && $bestList === null) {
                $bestList = $data;
                $bestHost = $job['host'];
                $bestShorturl = $job['shorturl'];
            } elseif ($job['kind'] === 'info' && $bestInfo === null) {
                $bestInfo = $data;
                if ($bestList === null) {
                    $bestHost = $job['host'];
                    $bestShorturl = $job['shorturl'];
                }
            }
        } else {
            if (!in_array($lastErrno, [105, 140, 400141, 4000020], true)) {
                $lastErrno = $errno;
            }
            $errmsg = trim((string)($data['errmsg'] ?? ''));
            if ($errmsg !== '' && strtolower($errmsg) !== 'dragdrop') {
                $lastErrmsg = $errmsg;
            }
        }
    }
    curl_multi_close($mh);

    return [
        'listData' => $bestList,
        'infoData' => $bestInfo,
        'host' => $bestHost,
        'shorturl' => $bestShorturl,
        'lastErrno' => $lastErrno,
        'lastErrmsg' => $lastErrmsg,
    ];
}

function fetchShareSubdir(string $host, string $shorturl, string $jsToken, string $cookieStr, string $pwd, string $dir): ?array {
    global $DESKTOP_UA;
    $pageUrl = "https://{$host}/sharing/link?surl=" . urlencode($shorturl);
    $apiUrl = "https://{$host}/share/list?app_id=250528&shorturl=" . urlencode($shorturl) . "&dir=" . urlencode($dir) . "&root=0";
    if ($jsToken !== '') $apiUrl .= "&jsToken=" . urlencode($jsToken);
    if ($pwd !== '')     $apiUrl .= "&pwd=" . urlencode($pwd);

    $ch = curl_init($apiUrl);
    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_USERAGENT => $DESKTOP_UA,
        CURLOPT_FOLLOWLOCATION => true,
        CURLOPT_TIMEOUT => 5,
        CURLOPT_CONNECTTIMEOUT => 3,
        CURLOPT_IPRESOLVE => CURL_IPRESOLVE_V4,
        CURLOPT_HTTPHEADER => [
            "Host: {$host}",
            "Referer: $pageUrl",
            "Origin: https://{$host}",
            "Accept: application/json, text/plain, */*",
            "Cookie: $cookieStr",
        ],
    ]);
    applyTeraboxSsl($ch);
    $raw = curl_exec($ch);
    curl_close($ch);
    $data = $raw ? json_decode($raw, true) : null;
    return is_array($data) ? $data : null;
}

// ─── PARALLEL HLS M3U8 PROBING (480p, 360p, 720p in 1 round-trip) ───────────

function buildHlsStreamingUrl(string $host, array $meta, string $streamType, string $jsToken = ''): string {
    $params = [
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
    ];
    if ($jsToken !== '') {
        $params['jsToken'] = $jsToken;
    }
    return "https://{$host}/share/streaming?" . http_build_query($params);
}

function fetchM3u8Playlist(string $targetUrl, string $host, string $surl, string $cookieStr): ?array {
    global $DESKTOP_UA;
    $ch = curl_init($targetUrl);
    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_FOLLOWLOCATION => true,
        CURLOPT_MAXREDIRS => 5,
        CURLOPT_TIMEOUT => 4,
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

function probeHlsQualitiesParallel(string $host, array $meta, string $surl, string $cookieStr, string $jsToken = ''): array {
    global $DESKTOP_UA;

    $types = [
        '1080' => 'M3U8_AUTO_1080',
        '720'  => 'M3U8_AUTO_720',
        '480'  => 'M3U8_AUTO_480',
        '360'  => 'M3U8_AUTO_360',
    ];

    $mh = curl_multi_init();
    $jobs = [];
    foreach ($types as $q => $type) {
        $url = buildHlsStreamingUrl($host, $meta, $type, $jsToken);
        $ch = curl_init($url);
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_FOLLOWLOCATION => true,
            CURLOPT_MAXREDIRS => 5,
            CURLOPT_TIMEOUT => 6,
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
        $jobs[$q] = $ch;
        curl_multi_add_handle($mh, $ch);
    }

    $active = null;
    do {
        $status = curl_multi_exec($mh, $active);
        if ($active && $status === CURLM_OK) {
            curl_multi_select($mh, 0.15);
        }
    } while ($active && $status === CURLM_OK);

    $available = [];
    foreach ($jobs as $q => $ch) {
        $body = curl_multi_getcontent($ch);
        $code = curl_getinfo($ch, CURLINFO_HTTP_CODE);
        $finalUrl = curl_getinfo($ch, CURLINFO_EFFECTIVE_URL) ?: '';
        curl_multi_remove_handle($mh, $ch);
        curl_close($ch);

        if ($code >= 200 && $code < 300 && $body && str_contains($body, '#EXTM3U')) {
            $available[] = (string)$q;
            cacheSet('m3u8|' . $surl . '|' . $q, ['body' => $body, 'finalUrl' => $finalUrl], 240);
        }
    }
    curl_multi_close($mh);

    // Order strictly high -> low resolution
    usort($available, fn($a, $b) => (int)$b <=> (int)$a);
    return $available;
}

// ─── RESOLVE TeraBox ─────────────────────────────────────────────────────────

function resolveTeraBox(array $keys, string $ndus, string $cookieStr, string $pwd = '', bool $forceRefresh = false): array {
    global $DESKTOP_UA, $API_HOSTS;

    $cacheKey = 'resolve|' . $keys['with1'] . '|' . $pwd . '|v6';
    if (!$forceRefresh) {
        $cached = cacheGet($cacheKey);
        if ($cached && (!empty($cached['dlink']) || !empty($cached['hasHls']))) {
            return $cached;
        }
    } else {
        cacheDelete('jstoken|' . md5($cookieStr));
    }

    $tokenInfo = fetchJsTokenParallel($keys['with1'], $cookieStr, $DESKTOP_UA);
    $jsToken = $tokenInfo['jsToken'];
    $preferredHost = $tokenInfo['host'];
    $orderedHosts = array_values(array_unique(array_merge([$preferredHost], $API_HOSTS)));
    $shorturls = [$keys['without1'], $keys['with1']];

    $batch = fetchShareInfoParallel($orderedHosts, $shorturls, $jsToken, $cookieStr, $pwd);
    $listData = $batch['listData'];
    $infoData = $batch['infoData'];
    $resolvedHost = $batch['host'];
    $resolvedShorturl = $batch['shorturl'];

    // Fallback to 3rd host if first 2 failed and errno wasn't permanent 105/140
    if (!$listData && !$infoData && !in_array($batch['lastErrno'], [105, 140], true) && count($orderedHosts) > 2) {
        $batch = fetchShareInfoParallel([$orderedHosts[2]], $shorturls, $jsToken, $cookieStr, $pwd);
        $listData = $batch['listData'];
        $infoData = $batch['infoData'];
        if ($listData || $infoData) {
            $resolvedHost = $batch['host'];
            $resolvedShorturl = $batch['shorturl'];
        }
    }

    if (!$listData && !$infoData) {
        $errno = $batch['lastErrno'];
        if ($errno === 140) {
            throw new Exception('This TeraBox link has expired or was deleted by the owner. Please get a new share link.');
        } elseif ($errno === 105) {
            throw new Exception('TeraBox share link not found. It may have been removed.');
        } elseif ($errno === 400141 || $errno === 4000020) {
            cacheDelete('jstoken|' . md5($cookieStr));
            throw new Exception('TeraBox requires captcha verification right now. Please try again in a minute.');
        }
        cacheDelete('jstoken|' . md5($cookieStr));
        throw new Exception($batch['lastErrmsg'] ?: 'Failed to resolve TeraBox link. The link may be expired or private.');
    }

    $primarySource = $listData ?: $infoData;
    $file = pickBestVideoFromList($primarySource['list']);

    // If top-level entry is a folder, inspect 1 level deep
    if ($file && (int)($file['isdir'] ?? 0) === 1 && !empty($file['path'])) {
        $sub = fetchShareSubdir($resolvedHost, $resolvedShorturl, $jsToken, $cookieStr, $pwd, $file['path']);
        if ($sub && (int)($sub['errno'] ?? -1) === 0 && !empty($sub['list'])) {
            $innerFile = pickBestVideoFromList($sub['list']);
            if ($innerFile) $file = $innerFile;
        }
    }

    // Also pull dlink from listData if primarySource was infoData without dlink
    if ($file && empty($file['dlink']) && $listData && !empty($listData['list'])) {
        $listMatch = pickBestVideoFromList($listData['list']);
        if ($listMatch && !empty($listMatch['dlink'])) {
            $file['dlink'] = $listMatch['dlink'];
        }
    }

    if (!$file) {
        throw new Exception('No playable video file found in this TeraBox share link.');
    }

    $fid = (string)($file['fs_id'] ?? '');
    $uk = (string)($infoData['uk'] ?? $listData['uk'] ?? '');
    $shareid = (string)($infoData['shareid'] ?? $listData['shareid'] ?? $infoData['share_id'] ?? $listData['share_id'] ?? '');
    $sign = (string)($infoData['sign'] ?? $listData['sign'] ?? '');
    $timestamp = (string)($infoData['timestamp'] ?? $listData['timestamp'] ?? '');
    $dlink = (string)($file['dlink'] ?? '');
    $size = (int)($file['size'] ?? 0);

    // Fallback: extract sign/timestamp from dlink if missing from JSON
    if (($sign === '' || $timestamp === '') && $dlink !== '') {
        parse_str(parse_url($dlink, PHP_URL_QUERY) ?? '', $dq);
        if ($sign === '' && !empty($dq['sign'])) $sign = (string)$dq['sign'];
        if ($timestamp === '' && !empty($dq['dstime'])) $timestamp = (string)$dq['dstime'];
        if ($timestamp === '' && !empty($dq['timestamp'])) $timestamp = (string)$dq['timestamp'];
    }

    // Parallel probe 480p, 360p, 720p HLS M3U8 streams
    $availableQualities = [];
    if ($fid !== '' && $uk !== '' && $shareid !== '' && $sign !== '' && $timestamp !== '') {
        $probeMeta = compact('fid', 'uk', 'shareid', 'sign', 'timestamp');
        $availableQualities = probeHlsQualitiesParallel($resolvedHost, $probeMeta, $keys['with1'], $cookieStr, $jsToken);
    }

    $hasHls = !empty($availableQualities);
    // Prefer 720p/1080p HD HLS if available; else 480p; else 360p (frontend can also fast-race Original HD MP4)
    if (in_array('720', $availableQualities, true)) {
        $defaultQuality = '720';
    } elseif (in_array('1080', $availableQualities, true)) {
        $defaultQuality = '1080';
    } elseif (in_array('480', $availableQualities, true)) {
        $defaultQuality = '480';
    } else {
        $defaultQuality = $availableQualities[0] ?? 'original';
    }

    $result = [
        'file_name'          => $file['server_filename'] ?? 'video.mp4',
        'title'              => $file['server_filename'] ?? 'video.mp4',
        'name'               => $file['server_filename'] ?? 'video.mp4',
        'size'               => $size,
        'thumb'              => $file['thumbs']['url3'] ?? $file['thumbs']['url2'] ?? $file['thumbs']['url1'] ?? '',
        'dlink'              => $dlink,
        'surl'               => $keys['with1'],
        'host'               => $resolvedHost,
        'fid'                => $fid,
        'uk'                 => $uk,
        'shareid'            => $shareid,
        'sign'               => $sign,
        'timestamp'          => $timestamp,
        'jsToken'            => $jsToken,
        'hasHls'             => $hasHls,
        'availableQualities' => $availableQualities,
        'defaultQuality'     => $defaultQuality,
        'hasDirectStream'    => !empty($dlink),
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

// ─── STREAM PROXY (Adaptive 1.5MB-3MB Ranges, Zero Redirect Pollution) ────────

function streamProxyUrl(string $targetUrl, string $cookieStr, int $knownTotalSize = 0, string $defaultMime = 'video/mp4', bool $capOpenRange = true): array {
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

    // Adaptive Range chunk cap so browsers never stall downloading giant chunks before playback starts:
    // - Initial probe (bytes=0-): 1.5 MB -> starts in ~1-2s, triggers moov seek fast if moov is at EOF
    // - Tail seek (>90% of file): 2 MB -> quickly reads trailing moov atom
    // - Mid-stream playback: 3 MB -> avoids upstream timeouts & keeps buffering snappy
    if ($capOpenRange && $rangeHeader && $knownTotalSize > 4 * 1024 * 1024) {
        if (preg_match('/^bytes=(\d+)-(\d*)$/i', trim($rangeHeader), $rm)) {
            $start = (int)$rm[1];
            $reqEnd = $rm[2] !== '' ? (int)$rm[2] : null;
            if ($start === 0) {
                $chunkCap = 1024 * 1024; // 1 MB fast header probe
            } elseif ($start > (int)($knownTotalSize * 0.90)) {
                $chunkCap = 2 * 1024 * 1024; // 2 MB trailing moov read
            } else {
                $chunkCap = 4 * 1024 * 1024; // 4 MB continuous playback chunk
            }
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
        CURLOPT_BUFFERSIZE => 131072,
        CURLOPT_TCP_NODELAY => true,
        CURLOPT_CONNECTTIMEOUT => 6,
        CURLOPT_LOW_SPEED_LIMIT => 1024,
        CURLOPT_LOW_SPEED_TIME => 15,
        CURLOPT_IPRESOLVE => CURL_IPRESOLVE_V4,
        CURLOPT_HTTP_VERSION => CURL_HTTP_VERSION_1_1,
        CURLOPT_HTTPHEADER => $headers,
    ]);
    applyTeraboxSsl($ch);

    $finalStatus = 200;
    $finalHeaders = [];
    $headersFlushed = false;
    $rejectedUpstream = false;

    curl_setopt($ch, CURLOPT_HEADERFUNCTION, function ($curl, $line) use (&$finalStatus, &$finalHeaders) {
        $len = strlen($line);
        $trimmed = trim($line);

        if (preg_match('#^HTTP/[\d\.]+\s+(\d+)#i', $trimmed, $m)) {
            $finalStatus = (int)$m[1];
            $finalHeaders = [];
            return $len;
        }
        if ($trimmed === '') return $len;

        $parts = explode(':', $trimmed, 2);
        if (count($parts) === 2) {
            $name = strtolower(trim($parts[0]));
            if (in_array($name, ['content-type', 'content-length', 'content-range', 'accept-ranges', 'last-modified', 'etag'], true)) {
                $finalHeaders[$name] = trim($parts[1]);
            }
        }
        return $len;
    });

    curl_setopt($ch, CURLOPT_WRITEFUNCTION, function ($curl, $data) use (&$finalStatus, &$finalHeaders, &$headersFlushed, &$rejectedUpstream, $defaultMime) {
        if (connection_aborted()) {
            return 0;
        }

        if (!$headersFlushed) {
            $ctype = strtolower($finalHeaders['content-type'] ?? '');
            // Reject HTML/JSON error pages disguised as stream so caller can re-resolve & retry
            if ($finalStatus >= 400 || str_contains($ctype, 'text/html') || str_contains($ctype, 'application/json')) {
                $rejectedUpstream = true;
                return 0;
            }

            $headersFlushed = true;
            http_response_code($finalStatus ?: 200);

            $outMime = $finalHeaders['content-type'] ?? $defaultMime;
            if (str_contains(strtolower($outMime), 'octet-stream') || $outMime === '') {
                $outMime = $defaultMime;
            }
            header('Content-Type: ' . $outMime, true);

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

    return ['sent' => $headersFlushed, 'rejected' => $rejectedUpstream, 'status' => $finalStatus, 'curl_errno' => $errNo];
}

// ─── ROUTING ─────────────────────────────────────────────────────────────────

$requestUri = $_SERVER['REQUEST_URI'] ?? '';
$path = parse_url($requestUri, PHP_URL_PATH) ?: '';
$mode = $_GET['mode'] ?? '';

// 1. HLS segment or sub-playlist proxy
if ($mode === 'seg') {
    $segUrl = $_GET['url'] ?? '';
    if ($segUrl !== '') {
        $out = streamProxyUrl($segUrl, $COOKIE_STR, 0, 'video/mp2t', false);
        if (!$out['sent']) {
            http_response_code($out['status'] >= 400 ? $out['status'] : 502);
        }
        exit;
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

// 2. Primary HLS M3U8 playlist endpoint
if ($mode === 'm3u8') {
    $rawInput = $_GET['surl'] ?? '';
    $q = preg_replace('/[^0-9]/', '', $_GET['q'] ?? '720');
    if (!in_array($q, ['1080', '720', '480', '360'], true)) $q = '720';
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
            $jsTok = $file['jsToken'] ?? '';
            $m3u8Url = buildHlsStreamingUrl($host, $file, $streamType, $jsTok);
            $m3u8 = fetchM3u8Playlist($m3u8Url, $host, $keys['with1'], $COOKIE_STR);

            if (!$m3u8) {
                $file = resolveTeraBox($keys, $ndus, $COOKIE_STR, '', true);
                $host = $file['host'] ?: 'www.terabox.app';
                $jsTok = $file['jsToken'] ?? '';
                $m3u8Url = buildHlsStreamingUrl($host, $file, $streamType, $jsTok);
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
    $out = streamProxyUrl($streamUrl, $COOKIE_STR, 0, 'video/mp4', true);
    if (!$out['sent']) {
        http_response_code($out['status'] >= 400 ? $out['status'] : 502);
    }
    exit;
}

// 4. mode=stream&surl=<key> — Direct MP4 Byte-Range Stream Proxy with auto refresh on expired dlink
if ($mode === 'stream' || str_contains($path, '/stream')) {
    $rawInput = $_GET['surl'] ?? '';
    $keys = parseSurlKeys($rawInput);
    if ($keys) {
        try {
            $file = resolveTeraBox($keys, $ndus, $COOKIE_STR);
            $dlink = $file['dlink'] ?? '';
            $totalSize = (int)($file['size'] ?? 0);

            if (!empty($dlink)) {
                $outcome = streamProxyUrl($dlink, $COOKIE_STR, $totalSize, 'video/mp4', true);
                // If cached dlink expired/rejected by upstream, re-resolve once cleanly and retry
                if ($outcome['rejected'] && !$outcome['sent']) {
                    $file = resolveTeraBox($keys, $ndus, $COOKIE_STR, '', true);
                    $dlink = $file['dlink'] ?? '';
                    $totalSize = (int)($file['size'] ?? 0);
                    if (!empty($dlink)) {
                        $outcome = streamProxyUrl($dlink, $COOKIE_STR, $totalSize, 'video/mp4', true);
                    }
                }
                if (!$outcome['sent']) {
                    http_response_code(502);
                    header('Content-Type: application/json');
                    echo json_encode(['error' => 'Upstream video stream rejected or timed out.', 'status' => $outcome['status']]);
                }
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
