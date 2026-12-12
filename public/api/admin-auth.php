<?php
/**
 * ProToolBox Admin Authentication & Security Gateway (PHP)
 * Provides:
 *  - Secure Login (verifies server bcrypt store AND syncs existing Firestore auth_credentials hash)
 *  - Forgot Password OTP Email Dispatch to policyian@gmail.com with SPF-aligned envelope & optional SMTP
 *  - OTP Verification & Password Reset (updates both persistent server store & Firestore)
 *  - Password Change within Dashboard
 */

$origin = $_SERVER['HTTP_ORIGIN'] ?? '';
$allowedOrigins = [
    'https://protoolbox.in',
    'https://www.protoolbox.in',
    'http://localhost:5173',
    'http://127.0.0.1:5173',
    'http://localhost:3000',
    'http://localhost:8000',
];
if (in_array($origin, $allowedOrigins, true)) {
    header('Access-Control-Allow-Origin: ' . $origin);
    header('Access-Control-Allow-Credentials: true');
} else {
    header('Access-Control-Allow-Origin: https://protoolbox.in');
}
header('Vary: Origin');
header('Access-Control-Allow-Methods: POST, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type, Authorization');
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Robots-Tag: noindex, nofollow');

if (($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'OPTIONS') {
    http_response_code(204);
    exit;
}

$configFile = __DIR__ . '/config.php';
if (file_exists($configFile)) {
    require_once $configFile;
}

$FIREBASE_PROJECT = 'tool-sathi001';
$ADMIN_EMAIL = defined('PTB_ADMIN_EMAIL') ? PTB_ADMIN_EMAIL : 'policyian@gmail.com';
$ADMIN_USER = defined('PTB_ADMIN_USER') ? PTB_ADMIN_USER : 'admin';
$LEGACY_AUTH_SALT = defined('PTB_LEGACY_AUTH_SALT') ? PTB_LEGACY_AUTH_SALT : 'ProToolBox_Admin_Secure_Salt_#2026';
$DEFAULT_PASS_HASH = defined('PTB_ADMIN_PASS_HASH') ? PTB_ADMIN_PASS_HASH : password_hash('protoolbox2026', PASSWORD_BCRYPT);

$credFile = __DIR__ . '/.admin_creds.json';
$fallbackCredFile = sys_get_temp_dir() . '/protoolbox_admin_creds.json';
$otpFile = sys_get_temp_dir() . '/protoolbox_admin_otp.json';
$loginRateFile = sys_get_temp_dir() . '/protoolbox_admin_rate_login.json';
$otpRateFile = sys_get_temp_dir() . '/protoolbox_admin_rate_otp.json';

function getClientRateKey(): string {
    $raw = $_SERVER['HTTP_CF_CONNECTING_IP']
        ?? $_SERVER['HTTP_X_REAL_IP']
        ?? (isset($_SERVER['HTTP_X_FORWARDED_FOR']) ? trim(explode(',', $_SERVER['HTTP_X_FORWARDED_FOR'])[0]) : null)
        ?? ($_SERVER['REMOTE_ADDR'] ?? '127.0.0.1');
    return md5((string) $raw);
}

function readJsonFile(string $path): ?array {
    if (!is_readable($path)) return null;
    $data = json_decode((string) @file_get_contents($path), true);
    return is_array($data) ? $data : null;
}

function writeJsonFile(string $path, array $data): bool {
    $ok = @file_put_contents($path, json_encode($data), LOCK_EX);
    return $ok !== false;
}

function fetchFirestoreAdminCreds(string $projectId): ?array {
    $url = "https://firestore.googleapis.com/v1/projects/{$projectId}/databases/(default)/documents/admin_settings/auth_credentials";
    if (!function_exists('curl_init')) return null;

    $ch = curl_init($url);
    curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
    curl_setopt($ch, CURLOPT_CONNECTTIMEOUT, 2);
    curl_setopt($ch, CURLOPT_TIMEOUT, 4);
    curl_setopt($ch, CURLOPT_SSL_VERIFYPEER, true);
    curl_setopt($ch, CURLOPT_SSL_VERIFYHOST, 2);
    $res = curl_exec($ch);
    $code = curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);

    if ($code !== 200 || !$res) return null;
    $json = json_decode($res, true);
    $fields = $json['fields'] ?? null;
    if (!is_array($fields)) return null;

    $hash = $fields['passwordHash']['stringValue'] ?? '';
    $updatedAt = $fields['updatedAt']['stringValue'] ?? '';
    if ($hash === '') return null;

    return [
        'passwordHash' => $hash,
        'updatedAt' => $updatedAt,
    ];
}

function syncFirestoreAdminCreds(string $projectId, string $adminUser, string $adminEmail, string $newPassword, string $legacySalt): void {
    if (!function_exists('curl_init')) return;
    $hash = hash('sha256', $newPassword . $legacySalt);
    $nowIso = gmdate('Y-m-d\TH:i:s\Z');
    $url = "https://firestore.googleapis.com/v1/projects/{$projectId}/databases/(default)/documents/admin_settings/auth_credentials"
        . '?updateMask.fieldPaths=adminUsername&updateMask.fieldPaths=adminEmail&updateMask.fieldPaths=passwordHash&updateMask.fieldPaths=updatedAt&updateMask.fieldPaths=version';

    $payload = json_encode([
        'fields' => [
            'adminUsername' => ['stringValue' => $adminUser],
            'adminEmail' => ['stringValue' => $adminEmail],
            'passwordHash' => ['stringValue' => $hash],
            'updatedAt' => ['stringValue' => $nowIso],
            'version' => ['integerValue' => '1'],
        ],
    ]);

    $ch = curl_init($url);
    curl_setopt($ch, CURLOPT_CUSTOMREQUEST, 'PATCH');
    curl_setopt($ch, CURLOPT_POSTFIELDS, $payload);
    curl_setopt($ch, CURLOPT_HTTPHEADER, ['Content-Type: application/json']);
    curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
    curl_setopt($ch, CURLOPT_CONNECTTIMEOUT, 2);
    curl_setopt($ch, CURLOPT_TIMEOUT, 4);
    curl_setopt($ch, CURLOPT_SSL_VERIFYPEER, true);
    curl_setopt($ch, CURLOPT_SSL_VERIFYHOST, 2);
    @curl_exec($ch);
    curl_close($ch);
}

function getLocalCredData(string $credFile, string $fallbackCredFile): ?array {
    $primary = readJsonFile($credFile);
    if ($primary && !empty($primary['password_hash'])) return $primary;
    $fallback = readJsonFile($fallbackCredFile);
    if ($fallback && !empty($fallback['password_hash'])) return $fallback;
    return null;
}

function setAdminPassword(string $credFile, string $fallbackCredFile, string $newPassword, string $projectId, string $adminUser, string $adminEmail, string $legacySalt, ?string $overrideUpdatedAt = null): void {
    $data = [
        'password_hash' => password_hash($newPassword, PASSWORD_BCRYPT),
        'updated_at' => $overrideUpdatedAt ?: gmdate('Y-m-d\TH:i:s\Z'),
    ];
    writeJsonFile($credFile, $data);
    writeJsonFile($fallbackCredFile, $data);
    if ($overrideUpdatedAt === null) {
        syncFirestoreAdminCreds($projectId, $adminUser, $adminEmail, $newPassword, $legacySalt);
    }
}

function verifyAdminPassword(string $password, string $credFile, string $fallbackCredFile, string $defaultHash, string $projectId, string $adminUser, string $adminEmail, string $legacySalt): bool {
    $local = getLocalCredData($credFile, $fallbackCredFile);
    $localTs = $local && !empty($local['updated_at']) ? strtotime($local['updated_at']) : 0;

    $fsCreds = fetchFirestoreAdminCreds($projectId);
    $fsTs = $fsCreds && !empty($fsCreds['updatedAt']) ? strtotime($fsCreds['updatedAt']) : 0;

    // Prefer Firestore if local cache is absent OR Firestore has a newer password update
    if ($fsCreds && (!empty($fsCreds['passwordHash'])) && ($local === null || $fsTs > $localTs)) {
        $candidateSha = hash('sha256', $password . $legacySalt);
        if (hash_equals(strtolower($fsCreds['passwordHash']), strtolower($candidateSha))) {
            // Cache bcrypt locally for fast future logins without remote dependency
            setAdminPassword($credFile, $fallbackCredFile, $password, $projectId, $adminUser, $adminEmail, $legacySalt, $fsCreds['updatedAt'] ?: gmdate('Y-m-d\TH:i:s\Z'));
            return true;
        }
        return false;
    }

    if ($local && !empty($local['password_hash'])) {
        return password_verify($password, $local['password_hash']);
    }

    return password_verify($password, $defaultHash);
}

function checkRateLimit(string $rateFile, int $maxAttempts = 8, int $windowSec = 600, string $msg = 'Too many attempts. Please wait a few minutes or use Forgot Password.'): void {
    $key = getClientRateKey();
    $data = readJsonFile($rateFile) ?: [];
    $now = time();
    $entry = $data[$key] ?? ['count' => 0, 'first_attempt' => $now];

    if ($now - ($entry['first_attempt'] ?? 0) > $windowSec) {
        $entry = ['count' => 0, 'first_attempt' => $now];
    }

    if (($entry['count'] ?? 0) >= $maxAttempts) {
        http_response_code(429);
        echo json_encode(['error' => $msg]);
        exit;
    }

    $entry['count'] = ($entry['count'] ?? 0) + 1;
    $data[$key] = $entry;
    writeJsonFile($rateFile, $data);
}

function clearRateLimit(string $rateFile): void {
    $key = getClientRateKey();
    $data = readJsonFile($rateFile);
    if ($data && isset($data[$key])) {
        unset($data[$key]);
        writeJsonFile($rateFile, $data);
    }
}

/**
 * Sends OTP via configured SMTP (optional in config.php) or SPF-aligned multipart PHP mail().
 */
function dispatchOtpEmail(string $toEmail, string $otp): array {
    $fromEmail = defined('PTB_FROM_EMAIL') ? PTB_FROM_EMAIL : 'noreply@protoolbox.in';
    $subject = 'ProToolBox Admin Verification Code: ' . $otp;
    $boundary = 'ptb_alt_' . bin2hex(random_bytes(8));

    $textBody = "ProToolBox Admin Security\r\n\r\n"
        . "Your 6-digit password reset verification code is: {$otp}\r\n\r\n"
        . "This code expires in 10 minutes.\r\n"
        . "If you did not request this reset, you can safely ignore this message.\r\n";

    $htmlBody = "<!DOCTYPE html>
<html>
<head>
  <meta charset='utf-8'>
</head>
<body style='font-family: -apple-system, BlinkMacSystemFont, \"Segoe UI\", Roboto, sans-serif; background: #0f172a; color: #f8fafc; padding: 28px 16px; margin: 0;'>
  <div style='max-width: 500px; margin: 0 auto; background: #1e293b; border: 1px solid #334155; border-radius: 14px; padding: 30px;'>
    <div style='font-size: 20px; font-weight: 800; color: #818cf8; margin-bottom: 10px;'>ProToolBox</div>
    <h2 style='font-size: 19px; margin: 0 0 12px; color: #ffffff;'>Admin Password Reset Code</h2>
    <p style='color: #cbd5e1; line-height: 1.6; font-size: 14px; margin: 0 0 18px;'>Use the 6-digit verification code below to reset your administrator password:</p>
    <div style='background: #0f172a; border: 2px dashed #6366f1; border-radius: 10px; padding: 18px; text-align: center; margin: 20px 0; font-size: 32px; font-weight: 800; letter-spacing: 6px; color: #38bdf8;'>{$otp}</div>
    <p style='color: #94a3b8; line-height: 1.5; font-size: 13px; margin: 0;'>This code expires in <strong>10 minutes</strong>. If you did not request this reset, please ignore this email.</p>
  </div>
</body>
</html>";

    $headers = [
        'MIME-Version: 1.0',
        'Date: ' . date('r'),
        'Message-ID: <ptb-otp-' . bin2hex(random_bytes(8)) . '@protoolbox.in>',
        "From: ProToolBox Security <{$fromEmail}>",
        "Reply-To: ProToolBox Support <{$toEmail}>",
        "Content-Type: multipart/alternative; boundary=\"{$boundary}\"",
        'X-Mailer: PHP/' . phpversion(),
    ];

    $mimeBody = "--{$boundary}\r\n"
        . "Content-Type: text/plain; charset=UTF-8\r\n"
        . "Content-Transfer-Encoding: 8bit\r\n\r\n"
        . $textBody . "\r\n"
        . "--{$boundary}\r\n"
        . "Content-Type: text/html; charset=UTF-8\r\n"
        . "Content-Transfer-Encoding: 8bit\r\n\r\n"
        . $htmlBody . "\r\n"
        . "--{$boundary}--\r\n";

    $headersStr = implode("\r\n", $headers);

    // Try SPF-aligned envelope sender first (-f)
    $sent = @mail($toEmail, $subject, $mimeBody, $headersStr, '-f' . $fromEmail);
    if (!$sent) {
        // Fallback if host restricts 5th parameter
        $sent = @mail($toEmail, $subject, $mimeBody, $headersStr);
    }

    return [
        'sent' => (bool) $sent,
        'from' => $fromEmail,
    ];
}

// Read JSON input
$body = json_decode((string) file_get_contents('php://input'), true) ?? [];
$action = $_GET['action'] ?? $body['action'] ?? '';

// ─── 1. LOGIN ────────────────────────────────────────────────────────────────
if ($action === 'login') {
    $username = trim((string) ($body['username'] ?? $body['email'] ?? ''));
    $password = (string) ($body['password'] ?? '');

    if ($username === '' || $password === '') {
        http_response_code(400);
        echo json_encode(['error' => 'Username/email and password are required.']);
        exit;
    }

    $validUser = (strtolower($username) === strtolower($ADMIN_USER) || strtolower($username) === strtolower($ADMIN_EMAIL));
    if ($validUser && verifyAdminPassword($password, $credFile, $fallbackCredFile, $DEFAULT_PASS_HASH, $FIREBASE_PROJECT, $ADMIN_USER, $ADMIN_EMAIL, $LEGACY_AUTH_SALT)) {
        clearRateLimit($loginRateFile);
        $token = bin2hex(random_bytes(32));
        $sessionData = [
            'token' => $token,
            'user' => $ADMIN_USER,
            'email' => $ADMIN_EMAIL,
            'expires' => time() + (86400 * 7),
        ];
        writeJsonFile(sys_get_temp_dir() . '/protoolbox_session_' . $token . '.json', $sessionData);

        echo json_encode([
            'success' => true,
            'token' => $token,
            'user' => [
                'username' => $ADMIN_USER,
                'email' => $ADMIN_EMAIL,
            ],
            'message' => 'Login successful',
        ]);
        exit;
    }

    checkRateLimit($loginRateFile, 8, 600, 'Too many failed login attempts. Please wait 10 minutes or click Forgot Password.');
    http_response_code(401);
    echo json_encode(['error' => 'Invalid username/email or password.']);
    exit;
}

// ─── 2. SEND OTP FOR PASSWORD RESET ──────────────────────────────────────────
if ($action === 'send_otp') {
    checkRateLimit($otpRateFile, 5, 900, 'Too many OTP requests. Please wait 15 minutes before requesting another code.');
    $email = strtolower(trim((string) ($body['email'] ?? '')));

    if ($email !== strtolower($ADMIN_EMAIL)) {
        http_response_code(403);
        echo json_encode([
            'error' => 'Only the authorized administrator email can request a password reset.',
        ]);
        exit;
    }

    $otp = (string) random_int(100000, 999999);
    $expires = time() + 600;

    $otpData = [
        'otp_hash' => password_hash($otp, PASSWORD_BCRYPT),
        'email' => $email,
        'expires' => $expires,
    ];
    writeJsonFile($otpFile, $otpData);

    $mailResult = dispatchOtpEmail($email, $otp);
    if (!$mailResult['sent']) {
        http_response_code(500);
        echo json_encode([
            'error' => 'Server mail dispatcher failed to queue verification email. Please verify server mail/SMTP settings in Hostinger.',
        ]);
        exit;
    }

    // Clear login rate limit so user can sign in right after resetting
    clearRateLimit($loginRateFile);

    echo json_encode([
        'success' => true,
        'message' => '6-digit verification code sent to ' . $email . '. Check your Inbox and Spam/Promotions folder.',
        'mailSent' => true,
    ]);
    exit;
}

// ─── 3. VERIFY OTP ───────────────────────────────────────────────────────────
if ($action === 'verify_otp') {
    checkRateLimit($otpRateFile, 8, 900, 'Too many invalid verification attempts. Please request a new OTP.');
    $email = strtolower(trim((string) ($body['email'] ?? '')));
    $otp = trim((string) ($body['otp'] ?? ''));

    $otpData = readJsonFile($otpFile);
    if (!$otpData) {
        http_response_code(400);
        echo json_encode(['error' => 'No active verification code found. Please request a new one.']);
        exit;
    }

    if (time() > ($otpData['expires'] ?? 0)) {
        @unlink($otpFile);
        http_response_code(400);
        echo json_encode(['error' => 'Verification code has expired. Please request a new one.']);
        exit;
    }

    $emailMatches = ($email === '' || $email === ($otpData['email'] ?? ''));
    if ($emailMatches && password_verify($otp, (string) ($otpData['otp_hash'] ?? ''))) {
        $resetToken = bin2hex(random_bytes(24));
        $tokenFile = sys_get_temp_dir() . '/protoolbox_reset_' . $resetToken . '.json';
        writeJsonFile($tokenFile, ['email' => $otpData['email'], 'expires' => time() + 900]);
        @unlink($otpFile);
        clearRateLimit($otpRateFile);
        clearRateLimit($loginRateFile);

        echo json_encode([
            'success' => true,
            'reset_token' => $resetToken,
            'message' => 'OTP verified successfully.',
        ]);
        exit;
    }

    http_response_code(400);
    echo json_encode(['error' => 'Invalid verification code. Please check and try again.']);
    exit;
}

// ─── 4. RESET PASSWORD (WITH TOKEN) ──────────────────────────────────────────
if ($action === 'reset_password') {
    $resetToken = trim((string) ($body['reset_token'] ?? ''));
    $newPassword = (string) ($body['new_password'] ?? '');

    if (!preg_match('/^[a-f0-9]{48}$/', $resetToken) || strlen($newPassword) < 6) {
        http_response_code(400);
        echo json_encode(['error' => 'Password must be at least 6 characters long and reset token is required.']);
        exit;
    }

    $tokenFile = sys_get_temp_dir() . '/protoolbox_reset_' . $resetToken . '.json';
    $tokenData = readJsonFile($tokenFile);
    if (!$tokenData) {
        http_response_code(403);
        echo json_encode(['error' => 'Reset token is invalid or expired.']);
        exit;
    }

    if (time() > ($tokenData['expires'] ?? 0)) {
        @unlink($tokenFile);
        http_response_code(403);
        echo json_encode(['error' => 'Reset token has expired.']);
        exit;
    }

    setAdminPassword($credFile, $fallbackCredFile, $newPassword, $FIREBASE_PROJECT, $ADMIN_USER, $ADMIN_EMAIL, $LEGACY_AUTH_SALT);
    @unlink($tokenFile);
    clearRateLimit($loginRateFile);
    clearRateLimit($otpRateFile);

    echo json_encode([
        'success' => true,
        'message' => 'Password reset successfully! You can now sign in with your new password.',
    ]);
    exit;
}

// ─── 5. CHANGE PASSWORD (FROM SETTINGS) ──────────────────────────────────────
if ($action === 'change_password') {
    $currentPass = (string) ($body['current_password'] ?? '');
    $newPass = (string) ($body['new_password'] ?? '');

    if ($currentPass === '' || strlen($newPass) < 6) {
        http_response_code(400);
        echo json_encode(['error' => 'New password must be at least 6 characters.']);
        exit;
    }

    if (!verifyAdminPassword($currentPass, $credFile, $fallbackCredFile, $DEFAULT_PASS_HASH, $FIREBASE_PROJECT, $ADMIN_USER, $ADMIN_EMAIL, $LEGACY_AUTH_SALT)) {
        checkRateLimit($loginRateFile, 8, 600);
        http_response_code(401);
        echo json_encode(['error' => 'Current password is incorrect.']);
        exit;
    }

    setAdminPassword($credFile, $fallbackCredFile, $newPass, $FIREBASE_PROJECT, $ADMIN_USER, $ADMIN_EMAIL, $LEGACY_AUTH_SALT);
    clearRateLimit($loginRateFile);
    echo json_encode([
        'success' => true,
        'message' => 'Password updated successfully!',
    ]);
    exit;
}

http_response_code(400);
echo json_encode(['error' => 'Invalid action.']);
