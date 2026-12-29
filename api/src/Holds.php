<?php
declare(strict_types=1);

namespace Library;

/** Reservation queue: first come, first served; ties broken by id. */
final class Holds
{
    private static function now(): string
    {
        return date('Y-m-d H:i:s');
    }

    /**
     * Expires overdue holds, then hands free copies to the queue.
     * Every change to a book's availability ends here, under the book lock.
     */
    public static function settle(int $bookId): void
    {
        $title = (string) Database::value('SELECT title FROM books WHERE id = ?', [$bookId]);
        $late = Database::all(
            "SELECT id, member_id FROM reservations WHERE book_id = ? AND state = 'ready' AND expires_at <= ? FOR UPDATE",
            [$bookId, self::now()],
        );
        foreach ($late as $row) {
            Database::update('reservations', $row['id'], ['state' => 'expired', 'closed_at' => self::now()]);
            Notices::add($row['member_id'], 'hold_expired', "Đã hết hạn nhận “{$title}”. Lượt đặt trước được chuyển cho người tiếp theo.",
                "expired:{$row['id']}", true);
            Audit::record('reservation.expire', 'reservation', $row['id']);
        }
        while (Inventory::free($bookId) > 0) {
            $next = Database::one(
                "SELECT r.id, r.member_id FROM reservations r JOIN members m ON m.id = r.member_id
                  WHERE r.book_id = ? AND r.state = 'waiting' AND m.state = 'active' ORDER BY r.created_at, r.id LIMIT 1 FOR UPDATE",
                [$bookId],
            );
            if ($next === null) {
                return;
            }
            $copy = Database::value(
                'SELECT c.id FROM book_copies c ' . Inventory::JOINS
                . " WHERE c.book_id = ? AND c.service = 'in_service' AND ol.id IS NULL AND hr.id IS NULL ORDER BY c.id LIMIT 1",
                [$bookId],
            );
            $hours = Settings::get('hold_hours');
            $expires = date('Y-m-d H:i:s', time() + 3600 * $hours);
            Database::update('reservations', $next['id'], ['state' => 'ready', 'copy_id' => $copy, 'ready_at' => self::now(), 'expires_at' => $expires]);
            Notices::add($next['member_id'], 'hold_ready',
                "“{$title}” đã sẵn sàng. Hãy đến nhận trước " . date('H:i d/m/Y', (int) strtotime($expires)) . '.',
                "ready:{$next['id']}:$expires", true);
        }
    }

    /** Releases the hold on a copy that is leaving service; the member keeps their place in the queue. */
    public static function requeue(int $copyId): void
    {
        Database::run(
            "UPDATE reservations SET state = 'waiting', copy_id = NULL, ready_at = NULL, expires_at = NULL WHERE held_copy = ?",
            [$copyId],
        );
    }

    public static function reserve(int $memberId, int $bookId): array
    {
        $id = Database::transaction(static function () use ($memberId, $bookId): int {
            $member = Database::one('SELECT state FROM members WHERE id = ? FOR UPDATE', [$memberId]);
            $book = Database::one('SELECT title FROM books WHERE id = ? FOR UPDATE', [$bookId])
                ?? throw new HttpError(404, 'Không tìm thấy sách.');
            self::settle($bookId);
            $one = static fn (string $sql): mixed => Database::value($sql, [$memberId, $bookId]);
            $refusal = match (true) {
                $member === null || $member['state'] !== 'active' => 'Tài khoản này đang không hoạt động.',
                (int) Database::value('SELECT COUNT(*) FROM loans WHERE member_id = ? AND returned_on IS NULL AND due_on < ?', [$memberId, date('Y-m-d')]) > 0
                    => 'Hãy trả sách quá hạn trước khi đặt thêm.',
                (int) $one('SELECT COUNT(*) FROM loans WHERE member_id = ? AND book_id = ? AND returned_on IS NULL') > 0 => 'Bạn đang mượn cuốn này.',
                (int) $one("SELECT COUNT(*) FROM reservations WHERE member_id = ? AND book_id = ? AND state IN ('waiting', 'ready')") > 0
                    => 'Bạn đã đặt trước cuốn này.',
                (int) Database::value("SELECT COUNT(*) FROM reservations WHERE member_id = ? AND state IN ('waiting', 'ready')", [$memberId])
                    >= Settings::get('max_reservations') => 'Bạn đã đặt trước tối đa số cuốn cho phép.',
                (int) Database::value("SELECT COUNT(*) FROM book_copies WHERE book_id = ? AND service = 'in_service'", [$bookId]) === 0
                    => 'Sách này hiện không lưu thông.',
                Inventory::free($bookId) > 0 => 'Sách còn trên kệ, bạn có thể đến mượn ngay.',
                default => null,
            };
            if ($refusal !== null) {
                throw new HttpError(409, $refusal);
            }
            $id = Database::insert('reservations', ['book_id' => $bookId, 'member_id' => $memberId, 'created_at' => date('Y-m-d H:i:s.') . sprintf('%06d', (int) (fmod(microtime(true), 1) * 1e6))]);
            Notices::add($memberId, 'reserved', "Đã đặt trước “{$book['title']}”.", "reserved:$id");
            Audit::record('reservation.create', 'reservation', $id, ['book_id' => $bookId]);
            return $id;
        });
        return self::find($id);
    }

    /** $memberId limits cancelling to that member's own reservation. */
    public static function cancel(int $id, ?int $memberId = null): void
    {
        Database::transaction(static function () use ($id, $memberId): void {
            $row = Database::one('SELECT book_id, member_id FROM reservations WHERE id = ?', [$id]);
            if ($row === null || ($memberId !== null && $row['member_id'] !== $memberId)) {
                throw new HttpError(404, 'Không tìm thấy yêu cầu đặt trước.');
            }
            Database::lockBook($row['book_id']);
            $changed = Database::run(
                "UPDATE reservations SET state = 'cancelled', closed_at = ? WHERE id = ? AND state IN ('waiting', 'ready')",
                [self::now(), $id],
            )->rowCount();
            if ($changed === 0) {
                throw new HttpError(409, 'Yêu cầu này đã kết thúc.');
            }
            Audit::record('reservation.cancel', 'reservation', $id);
            self::settle($row['book_id']);
        });
    }

    /** Drops every active reservation of a member, e.g. when the account is locked. Call inside a transaction. */
    public static function cancelAll(int $memberId): void
    {
        $rows = Database::all("SELECT id, book_id FROM reservations WHERE member_id = ? AND state IN ('waiting', 'ready') ORDER BY book_id", [$memberId]);
        foreach ($rows as $row) {
            Database::lockBook($row['book_id']);
            Database::update('reservations', $row['id'], ['state' => 'cancelled', 'closed_at' => self::now()]);
            self::settle($row['book_id']);
        }
    }

    public static function select(): string
    {
        return "r.id, r.book_id, b.title AS book_name, r.member_id, m.member_code, m.full_name AS reader_name, r.state,
            r.created_at, r.ready_at, r.expires_at, c.copy_code, c.barcode,
            IF(r.state = 'waiting', 1 + (SELECT COUNT(*) FROM reservations q WHERE q.book_id = r.book_id AND q.state = 'waiting'
                AND (q.created_at < r.created_at OR (q.created_at = r.created_at AND q.id < r.id))), NULL) AS position";
    }

    public static function from(): string
    {
        return 'FROM reservations r JOIN books b ON b.id = r.book_id JOIN members m ON m.id = r.member_id
            LEFT JOIN book_copies c ON c.id = r.copy_id';
    }

    public static function find(int $id): array
    {
        return Database::one('SELECT ' . self::select() . ' ' . self::from() . ' WHERE r.id = ?', [$id]);
    }
}
