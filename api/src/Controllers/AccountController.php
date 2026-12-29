<?php
declare(strict_types=1);

namespace Library\Controllers;

use Library\Audit;
use Library\Config;
use Library\Database;
use Library\Demo;
use Library\HttpError;
use Library\Mailer;
use Library\Request;
use Library\Session;
use Library\Text;
use Library\Throttle;
use Library\Uploads;
use PDOException;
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
        $password = $request->secret('password');
        HttpError::check([
            'login' => $login === '' ? 'Chưa nhập email hoặc mã đăng nhập.' : null,
            'password' => $password === '' ? 'Chưa nhập mật khẩu.' : null,
        ]);
        $staff = !str_contains($login, '@');
        $row = $staff
            ? Database::one('SELECT id, password_hash FROM staff WHERE username = ?', [$login])
            : Database::one('SELECT id, password_hash, state FROM members WHERE email = ?', [$login]);
        // counted by account: the columns also match accented spellings of a login
        $account = $row === null ? 'login ' . mb_strtolower($login) : ($staff ? 'staff ' : 'member ') . $row['id'];
        $attempt = Throttle::take('sign-in|' . Throttle::address() . '|' . $account, 10, 900);
        // and across logins, against guessing one password on many accounts
        $wide = Throttle::take('sign-in|' . Throttle::address(), 100, 900);
        // dummy hash at the current cost: same response time for unknown accounts
        $dummy = sprintf('$2y$%02d$usesomesillystringforsalt$', PHP_VERSION_ID >= 80400 ? 12 : 10);
        if (!password_verify($password, $row['password_hash'] ?? $dummy) || $row === null) {
            // demo visitors share the log, so what they typed stays out of it
            Audit::record('session.sign_in', null, null, Demo::on() ? [] : ['login' => mb_substr($login, 0, 100)], 'denied');
            throw new HttpError(401, 'Thông tin đăng nhập không đúng.');
        }
        // only failures count against the limit
        Throttle::release($attempt, $wide);
        if (!$staff) {
            if ($row['state'] === 'pending') {
                throw new HttpError(403, 'Tài khoản chưa được kích hoạt. Hãy mở thư kích hoạt.');
            }
            if ($row['state'] === 'locked') {
                throw new HttpError(403, 'Tài khoản đã bị khóa. Hãy liên hệ thủ thư.');
            }
            Database::run('UPDATE members SET last_login_at = NOW() WHERE id = ?', [$row['id']]);
        }
        Session::signIn($staff ? 'admin' : 'user', $row['id'], $row['password_hash']);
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
        $password = $request->secret('password');
        [$photoError, $photo] = Uploads::inspect('avatar', ['jpg', 'png', 'gif']);
        // the form reports taken addresses, so limit how many can be tried
        Throttle::take('register-check|' . Throttle::address(), 60, 3600);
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

        Throttle::take('register|' . Throttle::address(), 20, 3600);
        $token = bin2hex(random_bytes(32));
        $stored = $photo === null ? null : Uploads::store('avatar', $photo);
        try {
            Database::transaction(static function () use ($email, $name, $password, $stored, $token, $old, $replaceable): void {
                if ($replaceable) {
                    Database::run("DELETE FROM members WHERE id = ? AND state = 'pending'", [$old['id']]);
                }
                Database::run(
                    "INSERT INTO members (member_type, full_name, email, password_hash, photo, activation_digest, activation_expires_at)
                     VALUES ('student', ?, ?, ?, ?, ?, NOW() + INTERVAL 1 DAY)",
                    [$name, $email, password_hash($password, PASSWORD_DEFAULT), $stored, hash('sha256', $token)],
                );
                $link = rtrim(Config::get('API_URL', 'http://localhost:8000'), '/') . "/activate?token=$token";
                Mailer::send($email, 'Kích hoạt tài khoản thư viện',
                    "Chào $name,\n\nMở liên kết sau trong 24 giờ để kích hoạt tài khoản:\n$link\n");
            });
        } catch (Throwable $error) {
            Uploads::delete('avatar', $stored);
            // the same address registered a moment ago
            if ($error instanceof PDOException && $error->getCode() === '23000') {
                throw new HttpError(422, 'Email này đã có tài khoản.', ['email' => 'Email này đã có tài khoản.']);
            }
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
        Throttle::take('password-request|' . Throttle::address(), 20, 3600);
        $_SESSION['password_requests'] = [...$recent, time()];
        Database::run("UPDATE members SET password_requested_at = NOW() WHERE email = ? AND state = 'active'", [$email]);
        return [200, null, 'Đã ghi nhận yêu cầu.'];
    }

    /** Uses the link a librarian mailed. It works once, for an hour, and only its hash is stored. */
    public static function resetPassword(Request $request): array
    {
        Throttle::take('password-reset|' . Throttle::address(), 30, 900);
        $token = $request->secret('token');
        $password = $request->secret('password');
        HttpError::check([
            'password' => Text::password($password),
            'password_confirm' => $request->raw('password_confirm') === $password ? null : 'Hai mật khẩu chưa khớp.',
        ]);
        $hash = password_hash($password, PASSWORD_DEFAULT);
        $invalid = 'Liên kết không hợp lệ hoặc đã được sử dụng. Hãy gửi lại yêu cầu.';
        if (!preg_match('/^[a-f0-9]{64}$/D', $token)) {
            throw new HttpError(422, $invalid);
        }
        // the row lock lets only one of two requests with the same link through
        $result = Database::transaction(static function () use ($token, $hash): int|string|null {
            $digest = hash('sha256', $token);
            // the member row is locked first, in the same order as when a link is sent
            $owner = Database::one('SELECT member_id FROM password_resets WHERE token_digest = ?', [$digest]);
            if ($owner === null
                || Database::one("SELECT id FROM members WHERE id = ? AND state = 'active' FOR UPDATE", [$owner['member_id']]) === null) {
                return null;
            }
            // read again under the lock: the link may have been used or replaced meanwhile
            $row = Database::one(
                'SELECT member_id, expires_at <= NOW() AS expired FROM password_resets WHERE token_digest = ? FOR UPDATE',
                [$digest],
            );
            if ($row === null) {
                return null;
            }
            Database::run('DELETE FROM password_resets WHERE member_id = ?', [$row['member_id']]);
            if ($row['expired']) {
                return 'expired';
            }
            // a new hash also ends every session opened with the old password
            Database::run('UPDATE members SET password_hash = ?, password_requested_at = NULL WHERE id = ?', [$hash, $row['member_id']]);
            return (int) $row['member_id'];
        });
        if (!is_int($result)) {
            throw new HttpError(422, $result === 'expired' ? 'Liên kết đã hết hạn. Hãy gửi lại yêu cầu.' : $invalid);
        }
        Audit::record('account.password_reset', 'member', $result);
        return [200, null, 'Đã đặt lại mật khẩu. Hãy đăng nhập bằng mật khẩu mới.'];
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
        $current = $request->secret('current_password');
        $password = $request->secret('password');
        $hash = (string) Database::value('SELECT password_hash FROM members WHERE id = ?', [$member['id']]);
        // a borrowed session must not be a way to guess the password
        $attempt = Throttle::take("password-change|{$member['id']}", 10, 900);
        $matches = password_verify($current, $hash);
        if ($matches) {
            Throttle::release($attempt);
        }
        HttpError::check([
            'current_password' => $matches ? null : 'Mật khẩu hiện tại không đúng.',
            'password' => Text::password($password) ?? ($password === $current ? 'Hãy chọn mật khẩu khác mật khẩu đang dùng.' : null),
            'password_confirm' => $request->raw('password_confirm') === $password ? null : 'Hai mật khẩu chưa khớp.',
        ]);
        $new = password_hash($password, PASSWORD_DEFAULT);
        Database::update('members', $member['id'], ['password_hash' => $new]);
        Session::passwordChanged($new);
        Audit::record('account.password_change', 'member', $member['id']);
        // an older link must not override the password just chosen
        Database::run('DELETE FROM password_resets WHERE member_id = ?', [$member['id']]);
        return [200, null, 'Đã đổi mật khẩu. Các thiết bị khác đã được đăng xuất.'];
    }
}
