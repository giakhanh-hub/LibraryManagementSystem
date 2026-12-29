<?php
declare(strict_types=1);

namespace Library\Lending;

use Library\Database;
use Library\HttpError;
use PDOException;

/** Reading and changing loans. Every change is safe against concurrent requests. */
final class LoanBook
{
    public const LABELS = ['teacher' => 'Giáo viên', 'student' => 'Sinh viên'];

    private const FROM = 'FROM loans l
        JOIN books b ON b.id = l.book_id
        JOIN members m ON m.id = l.member_id
        LEFT JOIN lending_policies p ON p.member_type = m.member_type';

    private const COLUMNS = 'l.id, l.book_id, b.title AS book_name, b.isbn, l.member_id, m.member_code, m.full_name AS reader_name,
        l.lent_on, l.due_on, l.returned_on, l.renewals, l.note, p.max_renewals, p.renewal_days';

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

    /** Adds the derived fields the screens need. */
    public static function present(array $row): array
    {
        $today = self::today();
        [$status, $late] = Rules::status($row['due_on'], $row['returned_on'], $today);
        $renewTo = Rules::renewalDate($row, $row['max_renewals'] === null ? null : $row, $today);
        unset($row['renewal_days']);
        return $row + [
            'status' => $status,
            'late_days' => $late,
            'days_left' => Rules::daysBetween($today, $row['due_on']),
            'can_return' => $row['returned_on'] === null,
            'can_renew' => $renewTo !== null,
            'renew_to' => $renewTo,
        ];
    }

    public static function find(int $id): ?array
    {
        $row = Database::one('SELECT ' . self::COLUMNS . ' ' . self::FROM . ' WHERE l.id = ?', [$id]);
        return $row === null ? null : self::present($row);
    }

    /** A member with the counters that decide whether they may borrow. */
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
     * Checks a loan and, unless $dryRun, records it. The member row is locked before the book row,
     * always in that order, then everything is checked again under the locks.
     */
    public static function lend(int $memberId, int $bookId, string $dueOn, ?string $note, int $staffId, bool $dryRun): array
    {
        $work = static function () use ($memberId, $bookId, $dueOn, $note, $staffId, $dryRun): array {
            $lock = $dryRun ? '' : ' FOR UPDATE';
            $member = self::member($memberId, !$dryRun);
            $book = Database::one("SELECT id, title, authors, isbn, shelf, copies FROM books WHERE id = ?$lock", [$bookId]);
            if ($book !== null) {
                $open = Database::all('SELECT member_id FROM loans WHERE book_id = ? AND returned_on IS NULL', [$bookId]);
                $book['available'] = max(0, $book['copies'] - count($open));
                $book['held'] = in_array($memberId, array_column($open, 'member_id'), true);
            }
            $policy = $member === null ? null : self::policy($member['member_type']);
            HttpError::check(Rules::refusals($member, $policy, $book, $dueOn, self::today()), 'Chưa thể lập phiếu mượn.');

            $summary = [
                'member_id' => $memberId,
                'member_code' => $member['member_code'],
                'reader_name' => $member['full_name'],
                'type_label' => self::LABELS[$member['member_type']],
                'open_count' => $member['open'],
                'max_books' => $policy['max_open'],
                'book_id' => $bookId,
                'book_name' => $book['title'],
                'author' => $book['authors'],
                'isbn' => $book['isbn'],
                'shelf' => $book['shelf'],
                'quantity' => $book['copies'],
                'available' => $book['available'],
                'lent_on' => self::today(),
                'due_on' => $dueOn,
                'note' => $note,
            ];
            if (!$dryRun) {
                $summary['id'] = Database::insert('loans', [
                    'book_id' => $bookId, 'member_id' => $memberId, 'lent_on' => self::today(),
                    'due_on' => $dueOn, 'note' => $note, 'lent_by' => $staffId,
                ]);
            }
            return $summary;
        };
        if ($dryRun) {
            return $work();
        }
        return self::retryable(static fn (): array => Database::transaction($work));
    }

    public static function receive(int $id, int $staffId): array
    {
        $changed = self::retryable(static fn (): int => Database::run(
            'UPDATE loans SET returned_on = ?, received_by = ? WHERE id = ? AND returned_on IS NULL',
            [self::today(), $staffId, $id],
        )->rowCount());
        $loan = self::find($id) ?? throw new HttpError(404, 'Không tìm thấy phiếu mượn.');
        if ($changed === 0) {
            throw new HttpError(409, 'Cuốn này đã được ghi nhận trả từ trước.');
        }
        return $loan;
    }

    /** $memberId limits the renewal to that member's own loan. */
    public static function renew(int $id, ?int $memberId = null): array
    {
        return self::retryable(static fn (): array => Database::transaction(static function () use ($id, $memberId): array {
            $locked = Database::one('SELECT member_id FROM loans WHERE id = ? FOR UPDATE', [$id]);
            if ($locked === null || ($memberId !== null && $locked['member_id'] !== $memberId)) {
                throw new HttpError(404, 'Không tìm thấy phiếu mượn.');
            }
            $loan = self::find($id);
            if (!$loan['can_renew']) {
                throw new HttpError(409, 'Phiếu này không gia hạn được nữa.');
            }
            Database::run('UPDATE loans SET due_on = ?, renewals = renewals + 1 WHERE id = ?', [$loan['renew_to'], $id]);
            return self::find($id);
        }));
    }

    /** Turns a lock timeout or deadlock into a message asking to try again. */
    private static function retryable(callable $work): mixed
    {
        Database::pdo()->exec('SET SESSION innodb_lock_wait_timeout = 5');
        try {
            return $work();
        } catch (PDOException $error) {
            if (in_array($error->errorInfo[1] ?? null, [1205, 1213], true)) {
                throw new HttpError(409, 'Có người đang cập nhật cùng dữ liệu. Vui lòng thử lại sau giây lát.');
            }
            throw $error;
        }
    }
}
