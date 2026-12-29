<?php
declare(strict_types=1);

namespace Library\Controllers;

use Library\Audit;
use Library\Config;
use Library\Database;
use Library\HttpError;
use Library\Mailer;
use Library\Request;
use Library\Session;
use Library\Text;
use Library\Throttle;
use Library\Uploads;
use Throwable;

final class AccountController
{
    public static function current(): array
    {
        return [200, Session::snapshot()];
    }

    /** No "@" means a staff username. */
    public static function signIn(Request $request): array
    {
        $login = $request->text('login');
        $password = (string) ($request->raw('password') ?? '');
        HttpError::check([
            'login' => $login === '' ? 'Chưa nhập email hoặc mã đăng nhập.' : null,
            'password' => $password === '' ? 'Chưa nhập mật khẩu.' : null,
        ]);
        $bucket = 'sign-in|' . Throttle::address() . '|' . mb_strtolower($login);
        Throttle::check($bucket, 10, 900);
        // and across logins, against guessing one password on many accounts
        $wide = 'sign-in|' . Throttle::address();
        Throttle::check($wide, 100, 900);
        $staff = !str_contains($login, '@');
        $row = $staff
            ? Database::one('SELECT id, password_hash FROM staff WHERE username = ?', [$login])
            : Database::one('SELECT id, password_hash, state FROM members WHERE email = ?', [$login]);
        // dummy hash: same response time for unknown accounts
        if (!password_verify($password, $row['password_hash'] ?? '$2y$10$usesomesillystringforsalt$') || $row === null) {
            Throttle::hit($bucket);
            Throttle::hit($wide);
            Audit::record('session.sign_in', null, null, ['login' => mb_substr($login, 0, 100)], 'denied');
            throw new HttpError(401, 'Thông tin đăng nhập không đúng.');
        }
        if (!$staff) {
            if ($row['state'] === 'pending') {
                throw new HttpError(403, 'Tài khoản chưa được kích hoạt. Hãy mở thư kích hoạt.');
            }
            if ($row['state'] === 'locked') {
                throw new HttpError(403, 'Tài khoản đã bị khóa. Hãy liên hệ thủ thư.');
            }
            Database::run('UPDATE members SET last_login_at = NOW() WHERE id = ?', [$row['id']]);
        }
        Session::signIn($staff ? 'admin' : 'user', $row['id']);
        Audit::actor(Session::user());
        Audit::record('session.sign_in');
        return [200, Session::snapshot(), 'Đã đăng nhập.'];
    }

    public static function signOut(): array
    {
        Session::signOut();
        return [200, Session::snapshot(), 'Đã đăng xuất.'];
    }

    public static function register(Request $request): array
    {
        $email = $request->text('email');
        $name = $request->text('name');
        $password = (string) ($request->raw('password') ?? '');
        [$photoError, $photo] = Uploads::inspect('avatar', ['jpg', 'png', 'gif']);
        // unactivated for a day: the email can be reused
        $old = Database::one(
            'SELECT id, photo, state, created_at < NOW() - INTERVAL 1 DAY AS stale FROM members WHERE email = ?',
            [$email],
        );
        $replaceable = $old !== null && $old['state'] === 'pending' && $old['stale'];
        HttpError::check([
            'email' => Text::email($email) ?? ($old !== null && !$replaceable ? 'Email này đã có tài khoản.' : null),
            'password' => Text::password($password),
            'password_confirm' => $request->raw('password_confirm') === $password ? null : 'Hai mật khẩu chưa khớp.',
            'name' => Text::required($name, 250, 'họ tên'),
            'avatar' => $photoError,
        ]);
        if ($request->checkOnly()) {
            return [200, ['email' => $email, 'name' => $name]];
        }

        $bucket = 'register|' . Throttle::address();
        Throttle::check($bucket, 20, 3600);
        Throttle::hit($bucket);
        $token = bin2hex(random_bytes(32));
        $stored = $photo === null ? null : Uploads::store('avatar', $photo);
        try {
            Database::transaction(static function () use ($email, $name, $password, $stored, $token, $old, $replaceable): void {
                if ($replaceable) {
                    Database::run("DELETE FROM members WHERE id = ? AND state = 'pending'", [$old['id']]);
                }
                Database::run(
                    "INSERT INTO members (member_type, full_name, email, password_hash, photo, activation_digest, activation_expires_at)
                     VALUES ('teacher', ?, ?, ?, ?, ?, NOW() + INTERVAL 1 DAY)",
                    [$name, $email, password_hash($password, PASSWORD_DEFAULT), $stored, hash('sha256', $token)],
                );
                $link = rtrim(Config::get('API_URL', 'http://localhost:8000'), '/') . "/activate?token=$token";
                Mailer::send($email, 'Kích hoạt tài khoản thư viện',
                    "Chào $name,\n\nMở liên kết sau trong 24 giờ để kích hoạt tài khoản:\n$link\n");
            });
        } catch (Throwable $error) {
            Uploads::delete('avatar', $stored);
            error_log((string) $error);
            throw new HttpError(502, 'Chưa gửi được thư kích hoạt nên tài khoản chưa được tạo. Hãy thử lại.');
        }
        if ($replaceable) {
            Uploads::delete('avatar', $old['photo']);
        }
        return [201, ['email' => $email], 'Đã tạo tài khoản.'];
    }

    public static function activate(): string
    {
        $token = $_GET['token'] ?? '';
        $result = 'invalid';
        if (is_string($token) && preg_match('/^[a-f0-9]{64}$/D', $token)) {
            $row = Database::one(
                "SELECT id, activation_expires_at < NOW() AS expired FROM members WHERE activation_digest = ? AND state = 'pending'",
                [hash('sha256', $token)],
            );
            if ($row !== null && $row['expired']) {
                $result = 'expired';
            } elseif ($row !== null) {
                Database::run("UPDATE members SET state = 'active', activation_digest = NULL, activation_expires_at = NULL WHERE id = ?", [$row['id']]);
                $result = 'ok';
            }
        }
        return rtrim(Config::get('APP_URL', 'http://localhost:5173'), '/') . "/#/kich-hoat?result=$result";
    }

    /** Same reply whether or not the email exists. */
    public static function requestPassword(Request $request): array
    {
        $recent = array_filter($_SESSION['password_requests'] ?? [], static fn (int $time): bool => $time > time() - 600);
        if (count($recent) >= 5) {
            throw new HttpError(429, 'Bạn đã gửi nhiều yêu cầu. Hãy thử lại sau ít phút.');
        }
        $email = $request->text('email');
        HttpError::check(['email' => Text::email($email)]);
        $bucket = 'password-request|' . Throttle::address();
        Throttle::check($bucket, 20, 3600);
        Throttle::hit($bucket);
        $_SESSION['password_requests'] = [...$recent, time()];
        Database::run("UPDATE members SET password_requested_at = NOW() WHERE email = ? AND state = 'active'", [$email]);
        return [200, null, 'Đã ghi nhận yêu cầu.'];
    }

    private static function profileOf(int $id): array
    {
        return Database::one(
            'SELECT email, member_code, member_type AS type, full_name AS name, photo AS avatar FROM members WHERE id = ?',
            [$id],
        ) + ['card' => MemberController::card($id)];
    }

    public static function profile(Request $request, array $member): array
    {
        return [200, self::profileOf($member['id'])];
    }

    public static function saveProfile(Request $request, array $member): array
    {
        $name = $request->text('name');
        [$photoError, $photo] = Uploads::inspect('avatar', ['jpg', 'png', 'gif']);
        HttpError::check(['name' => Text::required($name, 250, 'họ tên'), 'avatar' => $photoError]);
        $previous = self::profileOf($member['id'])['avatar'];
        $row = ['full_name' => $name];
        if ($photo !== null) {
            $row['photo'] = Uploads::store('avatar', $photo);
        }
        Database::update('members', $member['id'], $row);
        if (isset($row['photo'])) {
            Uploads::delete('avatar', $previous);
        }
        return [200, self::profileOf($member['id']), 'Đã lưu hồ sơ.'];
    }

    public static function changePassword(Request $request, array $member): array
    {
        $current = (string) ($request->raw('current_password') ?? '');
        $password = (string) ($request->raw('password') ?? '');
        $hash = (string) Database::value('SELECT password_hash FROM members WHERE id = ?', [$member['id']]);
        HttpError::check([
            'current_password' => password_verify($current, $hash) ? null : 'Mật khẩu hiện tại không đúng.',
            'password' => Text::password($password) ?? ($password === $current ? 'Hãy chọn mật khẩu khác mật khẩu đang dùng.' : null),
            'password_confirm' => $request->raw('password_confirm') === $password ? null : 'Hai mật khẩu chưa khớp.',
        ]);
        Database::update('members', $member['id'], ['password_hash' => password_hash($password, PASSWORD_DEFAULT)]);
        session_regenerate_id(true);
        return [200, null, 'Đã đổi mật khẩu.'];
    }
}
