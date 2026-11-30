<?php
declare(strict_types=1);

$config = require __DIR__ . '/config.php';
$requestId = bin2hex(random_bytes(8));

// ---------- CORS (React dev server <-> PHP API, with cookies) ----------
header('Access-Control-Allow-Origin: ' . $config['frontend_origin']);
header('Access-Control-Allow-Credentials: true');
header('Access-Control-Allow-Headers: Content-Type, X-CSRF-Token');
header('Access-Control-Allow-Methods: GET, POST, PUT, DELETE, OPTIONS');
header('Vary: Origin');
header('Content-Type: application/json; charset=utf-8');
if (($_SERVER['REQUEST_METHOD'] ?? '') === 'OPTIONS') { http_response_code(204); exit; }

// ---------- Session ----------
session_set_cookie_params([
    'lifetime' => 0,
    'path'     => '/',
    'httponly' => true,
    'samesite' => 'Lax',
    'secure'   => !empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off',
]);
session_start();

if (empty($_SESSION['csrf_token'])) {
    $_SESSION['csrf_token'] = bin2hex(random_bytes(32));
}

// ---------- Database (PDO + prepared statements) ----------
function db(): PDO {
    static $pdo = null;
    global $config;
    if ($pdo === null) {
        $c = $config['db'];
        try {
            $pdo = new PDO(
                "pgsql:host={$c['host']};port={$c['port']};dbname={$c['name']};sslmode={$c['sslmode']}",
                $c['user'], $c['pass'],
                [
                    PDO::ATTR_ERRMODE            => PDO::ERRMODE_EXCEPTION,
                    PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
                    PDO::ATTR_EMULATE_PREPARES   => false,
                ]
            );
        } catch (PDOException $e) {
            error_log(sprintf('[%s] Database connection failed (%s): %s', $requestId, get_class($e), $e->getMessage()));
            respond(['error' => 'The service is temporarily unavailable. Please try again.'], 500);
        }
    }
    return $pdo;
}

// ---------- Helpers ----------
function respond(array $data, int $code = 200): never {
    if ($code >= 400) {
        if (!array_key_exists('error', $data)) {
            $data['error'] = 'The request could not be completed.';
        }
        $data['request_id'] = $data['request_id'] ?? $GLOBALS['requestId'];
    }
    http_response_code($code);
    echo json_encode($data, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
    exit;
}

function body(): array {
    $raw = file_get_contents('php://input');
    if ($raw === false) {
        respond(['error' => 'The request body could not be read.'], 400);
    }
    if ($raw !== '') {
        $data = json_decode($raw, true);
        if (json_last_error() !== JSON_ERROR_NONE) {
            respond(['error' => 'The request body contains invalid JSON.'], 400);
        }
        return is_array($data) ? $data : $_POST;
    }
    $data = json_decode($raw ?: '', true);
    return is_array($data) ? $data : $_POST;
}

function require_csrf(): void {
    $provided = $_SERVER['HTTP_X_CSRF_TOKEN'] ?? '';
    if (!is_string($provided) || !hash_equals($_SESSION['csrf_token'] ?? '', $provided)) {
        respond(['error' => 'Your session token expired. Refresh and try again.'], 419);
    }
}

function clean(?string $v): string {
    return trim(strip_tags((string)$v));
}

function bool_value($value): bool {
    return in_array($value, [true, 1, '1', 't', 'true', 'yes', 'on'], true);
}

function current_user(): ?array {
    $user = $_SESSION['user'] ?? null;
    if (!is_array($user) || empty($user['id'])) return null;
    $stmt = db()->prepare('SELECT role,branch_id,is_active,is_verified,auth_version FROM users WHERE id=?');
    $stmt->execute([(int)$user['id']]);
    $account = $stmt->fetch();
    if (!$account ||
        !bool_value($account['is_active']) ||
        !bool_value($account['is_verified']) ||
        (int)($_SESSION['auth_version'] ?? 0) !== (int)$account['auth_version']) {
        unset($_SESSION['user'], $_SESSION['auth_version']);
        return null;
    }
    $_SESSION['user']['role'] = $account['role'];
    $_SESSION['user']['branch_id'] = isset($account['branch_id']) ? (int)$account['branch_id'] : null;
    $_SESSION['user']['is_verified'] = true;
    return $_SESSION['user'];
}

function require_login(): array {
    $u = current_user();
    if (!$u) respond(['error' => 'Please log in first.'], 401);
    return $u;
}

function require_role(string ...$roles): array {
    $u = require_login();
    $branchStaff = in_array($u['role'], ['branch_admin', 'investigator'], true) &&
        in_array('staff', $roles, true);
    if (!$branchStaff && !in_array($u['role'], $roles, true)) {
        respond(['error' => 'You do not have permission to do this.'], 403);
    }
    return $u;
}

function is_staff_user(array $user): bool {
    return in_array($user['role'] ?? '', ['staff', 'investigator', 'branch_admin', 'admin'], true);
}

function assert_branch_access(array $user, ?int $branchId): void {
    if (($user['role'] ?? '') === 'admin') return;
    if (!in_array($user['role'] ?? '', ['staff', 'investigator', 'branch_admin'], true) ||
        empty($user['branch_id']) || $branchId === null ||
        (int)$user['branch_id'] !== $branchId) {
        respond(['error' => 'This record is not available in your assigned branch.'], 404);
    }
    $stmt = db()->prepare(
        'SELECT b.is_active,u.branch_id,u.role,u.is_active AS user_active
         FROM branches b CROSS JOIN users u WHERE b.id=? AND u.id=?'
    );
    $stmt->execute([$branchId, (int)$user['id']]);
    $access = $stmt->fetch();
    if (!$access ||
        (int)$access['branch_id'] !== $branchId ||
        !in_array($access['role'], ['staff', 'investigator', 'branch_admin'], true) ||
        !bool_value($access['user_active'])) {
        respond(['error' => 'This record is not available in your assigned branch.'], 404);
    }
    if (!bool_value($access['is_active'])) {
        respond(['error' => 'Your assigned branch is inactive. Contact a system administrator.'], 403);
    }
}

function branch_scope_sql(array $user, string $column): array {
    if (($user['role'] ?? '') === 'admin') return ['', []];
    if (!in_array($user['role'] ?? '', ['staff', 'investigator', 'branch_admin'], true) || empty($user['branch_id'])) {
        respond(['error' => 'Your account is not assigned to a branch.'], 403);
    }
    assert_branch_access($user, (int)$user['branch_id']);
    return ["$column = ?", [(int)$user['branch_id']]];
}

function log_activity(?int $userId, string $action, string $details = ''): void {
    $branchId = $_SESSION['user']['branch_id'] ?? null;
    $st = db()->prepare('INSERT INTO activity_logs (user_id, branch_id, action, details) VALUES (?,?,?,?)');
    $st->execute([$userId, $branchId ? (int)$branchId : null, $action, mb_substr($details, 0, 1000)]);
}

// Keep internal exception details in server logs; return a safe reference to the client.
set_exception_handler(function (Throwable $e) {
    $requestId = $GLOBALS['requestId'];
    error_log(sprintf('[%s] Unhandled %s: %s in %s:%d', $requestId, get_class($e), $e->getMessage(), $e->getFile(), $e->getLine()));
    respond(['error' => 'The service is temporarily unavailable. Please try again.'], 500);
});
