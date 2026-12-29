<?php
declare(strict_types=1);

namespace Library\Lending;

use Library\Audit;
use Library\Database;
use Library\Holds;
use Library\HttpError;
use Library\Inventory;
use Library\Notices;
use PDOException;

/**
 * Loans. Rows are always locked in the order member, book, copy or loan,
 * and everything is checked again after the locks are taken.
 */
final class LoanBook
{
    public const LABELS = ['teacher' => 'Giáo viên', 'student' => 'Sinh viên'];
    public const RETURNS = ['good', 'worn', 'damaged', 'lost'];

    private const FROM = 'FROM loans l
        JOIN books b ON b.id = l.book_id
        JOIN members m ON m.id = l.member_id
        LEFT JOIN book_copies c ON c.id = l.copy_id
        LEFT JOIN lending_policies p ON p.member_type = m.member_type';

    private const COLUMNS = "l.id, l.book_id, b.title AS book_name, b.isbn, l.copy_id, c.copy_code, c.barcode,
        l.member_id, m.member_code, m.full_name AS reader_name, m.state AS member_state,
        l.lent_on, l.due_on, l.returned_on, l.outcome, l.renewals, l.note, p.max_renewals, p.renewal_days,
        (SELECT COUNT(*) FROM reservations w WHERE w.book_id = l.book_id AND w.state = 'waiting') AS waiting";

    public static function today(): string
    {
        return date('Y-m-d');
    }

    public static function from(): string
    {
        return self::FROM;
    }

    public static function columns(): string
    {
        return self::COLUMNS;
    }

    public static function present(array $row): array
    {
        $today = self::today();
        [$status, $late] = Rules::status($row['due_on'], $row['returned_on'], $today);
        if ($row['outcome'] === 'lost') {
            $status = 'lost';
        }
        $policy = $row['max_renewals'] === null ? null : $row;
        $refusal = Rules::renewalRefusal($row, $policy, $today, $row['member_state'] === 'active', $row['waiting']);
        $renewTo = $refusal === null ? Rules::addDays($row['due_on'], (int) $row['renewal_days']) : null;
        unset($row['renewal_days'], $row['member_state'], $row['waiting']);
        return $row + [
            'status' => $status,
            'late_days' => $late,
            'days_left' => Rules::daysBetween($today, $row['due_on']),
            'can_return' => $row['returned_on'] === null,
            'can_renew' => $renewTo !== null,
            'renew_to' => $renewTo,
            'renew_blocked' => $row['returned_on'] === null ? $refusal : null,
        ];
    }

    public static function find(int $id): ?array
    {
        $row = Database::one('SELECT ' . self::COLUMNS . ' ' . self::FROM . ' WHERE l.id = ?', [$id]);
        return $row === null ? null : self::present($row);
    }

    public static function member(int $id, bool $lock = false): ?array
    {
        $row = Database::one(
            'SELECT id, member_type, member_code, full_name, state FROM members WHERE id = ?' . ($lock ? ' FOR UPDATE' : ''),
            [$id],
        );
        return $row === null ? null : $row + self::counters($id);
    }

    public static function counters(int $memberId): array
    {
        $row = Database::one(
            'SELECT COUNT(*) AS open, COALESCE(SUM(due_on < ?), 0) AS overdue, MIN(due_on) AS nearest_due
               FROM loans WHERE member_id = ? AND returned_on IS NULL',
            [self::today(), $memberId],
        );
        return ['open' => (int) $row['open'], 'overdue' => (int) $row['overdue'], 'nearest_due' => $row['nearest_due']];
    }

    public static function policy(string $memberType): ?array
    {
        return Database::one('SELECT * FROM lending_policies WHERE member_type = ?', [$memberType]);
    }

    /**
     * Lends one or more copies to a member, all or nothing.
     * A repeated $requestKey returns the answer of the first request instead of lending again.
     *
     * @param int[] $copyIds
     */
    public static function lend(int $memberId, array $copyIds, string $dueOn, ?string $note, int $staffId, bool $dryRun, ?string $requestKey = null): array
    {
        $key = $requestKey === null || $dryRun ? null : hash('sha256', "$staffId:$requestKey");
        try {
            return Database::transaction(static function () use ($memberId, $copyIds, $dueOn, $note, $staffId, $dryRun, $key): array {
                if ($key !== null) {
                    // waits for a concurrent request with the same key, then fails on the primary key
                    Database::run("INSERT INTO requests (request_key, response) VALUES (?, '')", [$key]);
                }
                $result = self::checkAndLend($memberId, $copyIds, $dueOn, $note, $staffId, $dryRun);
                if ($key !== null) {
                    Database::run('UPDATE requests SET response = ? WHERE request_key = ?', [json_encode($result, JSON_UNESCAPED_UNICODE), $key]);
                }
                return $result;
            });
        } catch (PDOException $error) {
            $stored = $key !== null && $error->getCode() === '23000'
                ? Database::value('SELECT response FROM requests WHERE request_key = ?', [$key]) : false;
            if ($stored === false) {
                throw $error->getCode() === '23000' ? new HttpError(409, 'Bản sách vừa được cho người khác mượn.') : $error;
            }
            return json_decode((string) $stored, true);
        }
    }

    private static function checkAndLend(int $memberId, array $copyIds, string $dueOn, ?string $note, int $staffId, bool $dryRun): array
    {
        $member = self::member($memberId, !$dryRun);
        $books = [];
        foreach ($copyIds as $copyId) {
            $bookId = Database::value('SELECT book_id FROM book_copies WHERE id = ?', [$copyId]);
            if ($bookId === false) {
                throw new HttpError(422, 'Không tìm thấy bản sách.', ['copy_ids' => 'Có mã bản sao không tồn tại.']);
            }
            $books[$copyId] = $bookId;
        }
        if (!$dryRun) {
            $sorted = array_unique($books);
            sort($sorted);
            foreach ($sorted as $bookId) {
                Database::lockBook($bookId);
                Holds::settle($bookId);
            }
        }
        $items = [];
        foreach ($books as $copyId => $bookId) {
            $copy = Inventory::find($copyId);
            $items[] = $copy + [
                'title' => $copy['book_name'],
                'mine' => $copy['state'] === 'on_hold'
                    && (int) Database::value('SELECT member_id FROM reservations WHERE held_copy = ?', [$copyId]) === $memberId,
                'held' => (int) Database::value('SELECT COUNT(*) FROM loans WHERE member_id = ? AND book_id = ? AND returned_on IS NULL', [$memberId, $bookId]) > 0,
                'stock' => Inventory::free($bookId),
            ];
        }
        $policy = $member === null ? null : self::policy($member['member_type']);
        HttpError::check(Rules::refusals($member, $policy, $items, $dueOn, self::today()), 'Chưa thể lập phiếu mượn.');

        $lines = [];
        foreach ($items as $item) {
            $line = [
                'copy_id' => $item['id'], 'copy_code' => $item['copy_code'], 'barcode' => $item['barcode'],
                'book_id' => $item['book_id'], 'book_name' => $item['book_name'], 'author' => $item['author'], 'shelf' => $item['shelf'],
            ];
            if (!$dryRun) {
                $line['loan_id'] = Database::insert('loans', [
                    'book_id' => $item['book_id'], 'copy_id' => $item['id'], 'member_id' => $memberId,
                    'lent_on' => self::today(), 'due_on' => $dueOn, 'note' => $note, 'lent_by' => $staffId,
                ]);
                $closed = Database::run(
                    "UPDATE reservations SET state = 'collected', closed_at = ? WHERE member_id = ? AND book_id = ? AND state IN ('waiting', 'ready')",
                    [date('Y-m-d H:i:s'), $memberId, $item['book_id']],
                )->rowCount();
                if ($closed > 0) {
                    // if another copy was being held for them it is free now
                    Holds::settle($item['book_id']);
                }
                Audit::record('loan.create', 'loan', $line['loan_id'], ['member_id' => $memberId, 'copy' => $item['copy_code'], 'due_on' => $dueOn]);
            }
            $lines[] = $line;
        }
        return [
            'member_id' => $memberId,
            'member_code' => $member['member_code'],
            'reader_name' => $member['full_name'],
            'type_label' => self::LABELS[$member['member_type']],
            'open_count' => $member['open'],
            'max_books' => $policy['max_open'],
            'items' => $lines,
            'lent_on' => self::today(),
            'due_on' => $dueOn,
            'note' => $note,
        ];
    }

    /**
     * Records a return. $copyId identifies the copy of an old loan that never had one.
     * $result is good, worn, damaged or lost.
     */
    public static function receive(int $id, int $staffId, string $result = 'good', ?string $note = null, ?int $copyId = null): array
    {
        return Database::transaction(static function () use ($id, $staffId, $result, $note, $copyId): array {
            $bookId = Database::value('SELECT book_id FROM loans WHERE id = ?', [$id]);
            if ($bookId === false) {
                throw new HttpError(404, 'Không tìm thấy phiếu mượn.');
            }
            Database::lockBook($bookId);
            $loan = Database::one('SELECT copy_id, returned_on, member_id FROM loans WHERE id = ? FOR UPDATE', [$id]);
            if ($loan['returned_on'] !== null) {
                throw new HttpError(409, 'Cuốn này đã được ghi nhận trả từ trước.');
            }
            $copy = $loan['copy_id'];
            if ($copy === null && $copyId !== null) {
                $found = Inventory::find($copyId);
                if ($found['book_id'] !== $bookId || $found['state'] !== 'available') {
                    throw new HttpError(422, 'Bản sách không khớp với phiếu mượn.', ['copy_id' => 'Chọn một bản của đúng đầu sách này.']);
                }
                $copy = $copyId;
            }
            if ($copy === null && ($result === 'damaged' || $result === 'lost')) {
                throw new HttpError(422, 'Cần biết bản sách nào bị hỏng hoặc mất.', ['copy_id' => 'Chọn bản sách.']);
            }
            Database::update('loans', $id, [
                'copy_id' => $copy, 'returned_on' => self::today(), 'received_by' => $staffId,
                'outcome' => $result === 'damaged' || $result === 'lost' ? $result : 'normal',
            ]);
            if ($copy !== null) {
                $current = Database::one('SELECT service FROM book_copies WHERE id = ?', [$copy])['service'];
                $service = match ($result) { 'damaged' => 'maintenance', 'lost' => 'lost', default => $current };
                $condition = $result === 'lost' ? Database::value('SELECT item_condition FROM book_copies WHERE id = ?', [$copy]) : $result;
                Inventory::move($copy, $service, $condition, $note, $staffId);
            }
            Audit::record('loan.return', 'loan', $id, ['result' => $result]);
            Holds::settle($bookId);
            $next = $copy === null ? null : Database::one(
                "SELECT m.full_name AS reader_name, m.member_code, r.expires_at FROM reservations r JOIN members m ON m.id = r.member_id WHERE r.held_copy = ?",
                [$copy],
            );
            return self::find($id) + ['held_for' => $next];
        });
    }

    /** Pass $memberId when a member renews their own loan. */
    public static function renew(int $id, ?int $memberId = null): array
    {
        return Database::transaction(static function () use ($id, $memberId): array {
            $loan = Database::one('SELECT member_id, book_id FROM loans WHERE id = ?', [$id]);
            if ($loan === null || ($memberId !== null && $loan['member_id'] !== $memberId)) {
                throw new HttpError(404, 'Không tìm thấy phiếu mượn.');
            }
            Database::one('SELECT id FROM members WHERE id = ? FOR UPDATE', [$loan['member_id']]);
            Database::lockBook($loan['book_id']);
            Database::one('SELECT id FROM loans WHERE id = ? FOR UPDATE', [$id]);
            $current = self::find($id);
            if (!$current['can_renew']) {
                throw new HttpError(409, "Không gia hạn được: {$current['renew_blocked']}");
            }
            Database::run('UPDATE loans SET due_on = ?, renewals = renewals + 1 WHERE id = ?', [$current['renew_to'], $id]);
            Notices::add($loan['member_id'], 'renewed', "Đã gia hạn “{$current['book_name']}” đến " . Notices::day($current['renew_to']) . '.',
                "renewed:$id:{$current['renew_to']}");
            Audit::record('loan.renew', 'loan', $id, ['due_on' => $current['renew_to']]);
            return self::find($id);
        });
    }
}
