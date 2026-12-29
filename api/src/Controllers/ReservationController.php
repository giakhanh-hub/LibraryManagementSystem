<?php
declare(strict_types=1);

namespace Library\Controllers;

use Library\Database;
use Library\Holds;
use Library\HttpError;
use Library\Page;
use Library\Request;
use Library\Text;

/** Reservations and in-app notifications. */
final class ReservationController
{
    public static function mine(Request $request, array $member): array
    {
        $rows = Database::all(
            'SELECT ' . Holds::select() . ' ' . Holds::from() . ' WHERE r.member_id = ? ORDER BY r.id DESC LIMIT 50',
            [$member['id']],
        );
        return [200, ['items' => $rows]];
    }

    public static function reserve(Request $request, array $member): array
    {
        $bookId = Request::positive($request->raw('book_id'));
        HttpError::check(['book_id' => $bookId === null ? 'Chưa chọn sách.' : null]);
        return [201, Holds::reserve($member['id'], $bookId), 'Đã đặt trước.'];
    }

    public static function cancelMine(Request $request, array $member, int $id): array
    {
        Holds::cancel($id, $member['id']);
        return [200, null, 'Đã hủy đặt trước.'];
    }

    /** @return array{0: string, 1: array} */
    public static function filter(Request $request): array
    {
        $where = ['1 = 1'];
        $values = [];
        $state = $request->query('state') ?: 'active';
        if ($state === 'active') {
            $where[] = "r.state IN ('waiting', 'ready')";
        } elseif (in_array($state, ['waiting', 'ready', 'collected', 'cancelled', 'expired'], true)) {
            $where[] = 'r.state = ?';
            $values[] = $state;
        }
        $keyword = $request->query('q');
        if ($keyword !== '') {
            $where[] = Text::matching(['b.title', 'm.full_name', 'm.member_code'], $keyword, $values);
        }
        return [implode(' AND ', $where), $values];
    }

    public static function index(Request $request): array
    {
        [$where, $values] = self::filter($request);
        // ready holds first, then each title's queue in order
        return [200, Page::of(Holds::select(), Holds::from() . " WHERE $where", $values,
            "r.state = 'ready' DESC, b.title, r.created_at, r.id", static fn (array $row): array => $row)];
    }

    public static function cancel(Request $request, array $staff, int $id): array
    {
        Holds::cancel($id);
        return [200, null, 'Đã hủy yêu cầu.'];
    }

    public static function notifications(Request $request, array $member): array
    {
        $result = Page::of('id, kind, message, created_at, read_at', 'FROM notifications WHERE member_id = ?', [$member['id']],
            'id DESC', static fn (array $row): array => $row, 20);
        return [200, $result + ['unread' => self::unread($member['id'])]];
    }

    private static function unread(int $memberId): int
    {
        return (int) Database::value('SELECT COUNT(*) FROM notifications WHERE member_id = ? AND read_at IS NULL', [$memberId]);
    }

    public static function unreadCount(Request $request, array $member): array
    {
        return [200, ['unread' => self::unread($member['id'])]];
    }

    public static function read(Request $request, array $member, int $id): array
    {
        $row = Database::one('SELECT id FROM notifications WHERE id = ? AND member_id = ?', [$id, $member['id']])
            ?? throw new HttpError(404, 'Không tìm thấy thông báo.');
        Database::run('UPDATE notifications SET read_at = COALESCE(read_at, ?) WHERE id = ?', [date('Y-m-d H:i:s'), $row['id']]);
        return [200, ['unread' => self::unread($member['id'])]];
    }

    public static function readAll(Request $request, array $member): array
    {
        Database::run('UPDATE notifications SET read_at = ? WHERE member_id = ? AND read_at IS NULL', [date('Y-m-d H:i:s'), $member['id']]);
        return [200, ['unread' => 0]];
    }
}
