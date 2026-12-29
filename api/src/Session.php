<?php
declare(strict_types=1);

namespace Library;

/** Cookie session holding either a staff member or a library member. */
final class Session
{
    public static function start(): void
    {
        session_start([
            'name' => 'library_session',
            'cookie_httponly' => true,
            'cookie_samesite' => 'Lax',
            'cookie_secure' => !empty($_SERVER['HTTPS']),
            'use_strict_mode' => true,
        ]);
        $_SESSION['csrf'] ??= bin2hex(random_bytes(32));
    }

    public static function signIn(string $role, int $id): void
    {
        session_regenerate_id(true);
        $_SESSION = ['role' => $role, 'id' => $id, 'since' => date('Y-m-d H:i'), 'csrf' => bin2hex(random_bytes(32))];
    }

    public static function signOut(): void
    {
        session_regenerate_id(true);
        $_SESSION = ['csrf' => bin2hex(random_bytes(32))];
    }

    /** The signed-in account, or null. A member who is no longer active is signed out. */
    public static function user(): ?array
    {
        $role = $_SESSION['role'] ?? null;
        $row = match ($role) {
            'admin' => Database::one('SELECT id, username FROM staff WHERE id = ?', [$_SESSION['id']]),
            'user' => Database::one("SELECT id, full_name AS name, photo AS avatar FROM members WHERE id = ? AND state = 'active'", [$_SESSION['id']]),
            default => null,
        };
        if ($role !== null && $row === null) {
            self::signOut();
        }
        return $row === null ? null : $row + ['role' => $role, 'logged_in_at' => $_SESSION['since']];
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
        return ['user' => self::user(), 'csrf' => $_SESSION['csrf']];
    }
}
