<?php
declare(strict_types=1);

namespace Library\Controllers;

use Library\Audit;
use Library\Database;
use Library\Holds;
use Library\HttpError;
use Library\Mailer;
use Library\Page;
use Library\Request;
use Library\Text;
use Library\Uploads;
use PDOException;
use Throwable;

final class MemberController
{
    private const SELECT = 'id, member_type AS type, member_code, full_name AS name, email, state AS status,
        photo AS avatar, about AS description, password_requested_at IS NOT NULL AS reset_requested';

    public static function present(array $row): array
    {
        $row['reset_requested'] = (bool) $row['reset_requested'];
        $row['card'] = self::card($row['id']);
        return $row;
    }

    /** The number printed on the library card. */
    public static function card(int $id): string
    {
        return sprintf('M%07d', $id);
    }

    private static function find(int $id): array
    {
        $row = Database::one('SELECT ' . self::SELECT . ' FROM members WHERE id = ?', [$id]);
        return $row === null ? throw new HttpError(404, 'Không tìm thấy tài khoản.') : self::present($row);
    }

    public static function index(Request $request): array
    {
        $where = ['1 = 1'];
        $values = [];
        foreach (['type' => ['member_type', ['teacher', 'student']], 'status' => ['state', ['pending', 'active', 'locked']]] as $key => [$column, $allowed]) {
            $value = $request->query($key);
            if (in_array($value, $allowed, true)) {
                $where[] = "$column = ?";
                $values[] = $value;
            }
        }
        $keyword = $request->query('q');
        if ($keyword !== '') {
            $where[] = '(full_name LIKE ? OR email LIKE ? OR member_code LIKE ? OR about LIKE ?)';
            array_push($values, ...array_fill(0, 4, Database::contains($keyword)));
        }
        if (($_GET['reset'] ?? '') === '1') {
            $where[] = 'password_requested_at IS NOT NULL';
        }
        return [200, Page::of(self::SELECT, 'FROM members WHERE ' . implode(' AND ', $where), $values, 'id DESC', [self::class, 'present'])];
    }

    public static function show(Request $request, array $staff, int $id): array
    {
        return [200, self::find($id)];
    }

    public static function create(Request $request): array
    {
        return self::save($request, null);
    }

    public static function update(Request $request, array $staff, int $id): array
    {
        return self::save($request, self::find($id));
    }

    private static function save(Request $request, ?array $current): array
    {
        $id = $current['id'] ?? 0;
        $name = $request->text('name');
        $type = $request->text('type');
        $code = $request->text('member_code');
        $email = $request->text('email');
        $password = (string) ($request->raw('password') ?? '');
        $about = $request->text('description');
        [$photoError, $photo] = Uploads::inspect('avatar', ['jpg', 'png', 'gif'], $current === null);
        $taken = static fn (string $column, string $value): bool =>
            Database::one("SELECT 1 FROM members WHERE $column = ? AND id <> ?", [$value, $id]) !== null;

        HttpError::check([
            'name' => Text::required($name, 250, 'họ tên'),
            'type' => in_array($type, ['teacher', 'student'], true) ? null : 'Hãy chọn một loại.',
            'member_code' => !preg_match('/^[A-Za-z0-9]{1,10}$/D', $code) ? 'Mã gồm chữ không dấu hoặc số, tối đa 10 ký tự.'
                : ($taken('member_code', $code) ? 'Mã này đã được cấp.' : null),
            'email' => Text::email($email) ?? ($taken('email', $email) ? 'Email này đã có tài khoản.' : null),
            'password' => $password === '' && $current !== null ? null : Text::password($password),
            'description' => Text::required($about, 1000, 'mô tả'),
            'avatar' => $photoError,
        ]);
        $row = ['full_name' => $name, 'member_type' => $type, 'member_code' => $code, 'email' => $email, 'about' => $about];
        if ($request->checkOnly()) {
            return [200, $row];
        }
        if ($password !== '') {
            $row['password_hash'] = password_hash($password, PASSWORD_DEFAULT);
        }
        $stored = $photo === null ? null : Uploads::store('avatar', $photo);
        if ($stored !== null) {
            $row['photo'] = $stored;
        }
        try {
            if ($current === null) {
                $id = Database::insert('members', $row + ['state' => 'active']);
            } else {
                Database::update('members', $id, $row);
            }
        } catch (Throwable $error) {
            Uploads::delete('avatar', $stored);
            if ($error instanceof PDOException && $error->getCode() === '23000') {
                throw new HttpError(409, 'Mã hoặc email vừa được người khác dùng.');
            }
            throw $error;
        }
        Audit::record($current === null ? 'member.create' : 'member.update', 'member', $id, ['type' => $type, 'member_code' => $code]);
        if ($stored !== null && $current !== null) {
            Uploads::delete('avatar', $current['avatar']);
        }
        return [$current === null ? 201 : 200, self::find($id), $current === null ? 'Đã tạo tài khoản.' : 'Đã lưu tài khoản.'];
    }

    private static function move(int $id, string $from, string $to, string $refusal): array
    {
        self::find($id);
        Database::transaction(static function () use ($id, $from, $to, $refusal): void {
            if (Database::run('UPDATE members SET state = ? WHERE id = ? AND state = ?', [$to, $id, $from])->rowCount() === 0) {
                throw new HttpError(409, $refusal);
            }
            if ($to === 'locked') {
                Holds::cancelAll($id);
            }
            Audit::record($to === 'locked' ? 'member.lock' : 'member.unlock', 'member', $id);
        });
        return self::find($id);
    }

    public static function lock(Request $request, array $staff, int $id): array
    {
        return [200, self::move($id, 'active', 'locked', 'Chỉ khóa được tài khoản đang hoạt động.'), 'Đã khóa tài khoản.'];
    }

    public static function unlock(Request $request, array $staff, int $id): array
    {
        return [200, self::move($id, 'locked', 'active', 'Tài khoản này không bị khóa.'), 'Đã mở khóa tài khoản.'];
    }

    // no 0/O/1/l in the alphabet
    private static function newPassword(): string
    {
        $sets = ['ABCDEFGHJKLMNPQRSTUVWXYZ', 'abcdefghijkmnpqrstuvwxyz', '23456789'];
        $pool = implode('', $sets);
        do {
            $password = '';
            for ($i = 0; $i < 10; $i++) {
                $password .= $pool[random_int(0, strlen($pool) - 1)];
            }
        } while (!preg_match('/[A-Z]/', $password) || !preg_match('/[a-z]/', $password) || !preg_match('/\d/', $password));
        return $password;
    }

    // rolled back if the mail fails
    public static function resetPassword(Request $request, array $staff, int $id): array
    {
        Database::transaction(static function () use ($id): void {
            $row = Database::one('SELECT email, full_name, password_requested_at FROM members WHERE id = ? FOR UPDATE', [$id])
                ?? throw new HttpError(404, 'Không tìm thấy tài khoản.');
            if ($row['password_requested_at'] === null) {
                throw new HttpError(409, 'Tài khoản này không chờ cấp lại mật khẩu.');
            }
            $password = self::newPassword();
            Database::update('members', $id, ['password_hash' => password_hash($password, PASSWORD_DEFAULT), 'password_requested_at' => null]);
            try {
                Mailer::send($row['email'], 'Mật khẩu thư viện mới',
                    "Chào {$row['full_name']},\n\nMật khẩu mới: $password\n\nHãy đổi mật khẩu sau khi đăng nhập.\n");
            } catch (Throwable $error) {
                error_log((string) $error);
                throw new HttpError(502, 'Chưa gửi được thư nên mật khẩu được giữ nguyên. Hãy thử lại.');
            }
        });
        Audit::record('member.reset_password', 'member', $id);
        return [200, self::find($id), 'Đã gửi mật khẩu mới qua email.'];
    }

    public static function delete(Request $request, array $staff, int $id): array
    {
        $member = self::find($id);
        if (Database::one('SELECT 1 FROM loans WHERE member_id = ? AND returned_on IS NULL', [$id]) !== null) {
            throw new HttpError(409, 'Tài khoản còn giữ sách. Hãy khóa thay vì xóa.');
        }
        try {
            Database::transaction(static function () use ($id): void {
                Holds::cancelAll($id);
                Database::run('DELETE FROM reservations WHERE member_id = ?', [$id]);
                Database::run('DELETE FROM members WHERE id = ?', [$id]);
                Audit::record('member.delete', 'member', $id);
            });
        } catch (PDOException $error) {
            throw $error->getCode() === '23000' ? new HttpError(409, 'Tài khoản đã từng mượn sách nên chỉ có thể khóa.') : $error;
        }
        Uploads::delete('avatar', $member['avatar']);
        return [200, null, 'Đã xóa tài khoản.'];
    }
}
