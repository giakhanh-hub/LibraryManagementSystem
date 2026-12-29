<?php
declare(strict_types=1);

namespace Library;

final class Session
{
    public static function start(): void
    {
        $secure = Config::get('COOKIE_SECURE');
        session_start([
            'name' => 'library_session',
            'cookie_httponly' => true,
            'cookie_samesite' => 'Lax',
            'cookie_secure' => $secure === '' ? !empty($_SERVER['HTTPS']) : $secure === '1',
            'use_strict_mode' => true,
            // never below PHP's default: other sessions may share the save path
            'gc_maxlifetime' => max(1440, self::limit('SESSION_IDLE_SECONDS', 7200)),
        ]);
        $_SESSION['csrf'] ??= bin2hex(random_bytes(32));
    }

    private static function limit(string $key, int $default): int
    {
        return max(1, (int) Config::get($key, (string) $default));
    }

    /** Changes with the password, so sessions opened with the old one stop working. */
    private static function stamp(string $passwordHash): string
    {
        return hash('sha256', $passwordHash);
    }

    public static function signIn(string $role, int $id, string $passwordHash): void
    {
        session_regenerate_id(true);
        $_SESSION = [
            'role' => $role, 'id' => $id, 'stamp' => self::stamp($passwordHash),
            'since' => date('Y-m-d H:i'), 'started' => time(), 'seen' => time(),
            'csrf' => bin2hex(random_bytes(32)),
        ];
    }

    /** Keeps this session alive after its owner changed the password. */
    public static function passwordChanged(string $passwordHash): void
    {
        session_regenerate_id(true);
        $_SESSION['stamp'] = self::stamp($passwordHash);
    }

    public static function signOut(): void
    {
        session_regenerate_id(true);
        $_SESSION = ['csrf' => bin2hex(random_bytes(32))];
    }

    /** Ends the session when the account is locked or gone, the password changed, or time ran out. */
    public static function user(): ?array
    {
        $role = $_SESSION['role'] ?? null;
        $row = match ($role) {
            'admin' => Database::one('SELECT id, username, password_hash FROM staff WHERE id = ?', [$_SESSION['id']]),
            'user' => Database::one("SELECT id, full_name AS name, photo AS avatar, password_hash FROM members WHERE id = ? AND state = 'active'", [$_SESSION['id']]),
            default => null,
        };
        $now = time();
        if ($row !== null && (!hash_equals(self::stamp($row['password_hash']), $_SESSION['stamp'] ?? '')
            || $now - ($_SESSION['seen'] ?? 0) > self::limit('SESSION_IDLE_SECONDS', 7200)
            || $now - ($_SESSION['started'] ?? 0) > self::limit('SESSION_MAX_SECONDS', 43200))) {
            $row = null;
        }
        if ($role !== null && $row === null) {
            self::signOut();
        }
        if ($row === null) {
            return null;
        }
        $_SESSION['seen'] = $now;
        unset($row['password_hash']);
        return $row + ['role' => $role, 'logged_in_at' => $_SESSION['since']];
    }

    public static function require(string ...$roles): array
    {
        $user = self::user() ?? throw new HttpError(401, 'Bạn cần đăng nhập để tiếp tục.');
        if (!in_array($user['role'], $roles, true)) {
            throw new HttpError(403, 'Tài khoản này không dùng được chức năng đó.');
        }
        return $user;
    }

    public static function snapshot(): array
    {
        return ['user' => self::user(), 'csrf' => $_SESSION['csrf']] + (Demo::on() ? ['demo' => Demo::notice()] : []);
    }
}
