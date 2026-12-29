<?php
declare(strict_types=1);

namespace Library;

use Library\Lending\LoanBook;

/** Periodic work. Every step is safe to repeat and to run twice at the same time. */
final class Jobs
{
    /** @return array<string, int> what was done */
    public static function run(bool $deliver = true): array
    {
        $done = ['expired' => 0, 'pickup_soon' => 0, 'due_soon' => 0, 'overdue' => 0, 'sent' => 0, 'failed' => 0];
        $now = date('Y-m-d H:i:s');

        $books = Database::all("SELECT DISTINCT book_id FROM reservations WHERE state = 'ready' AND expires_at <= ? ORDER BY book_id", [$now]);
        foreach ($books as $row) {
            $done['expired'] += Database::transaction(static function () use ($row): int {
                Database::lockBook($row['book_id']);
                $count = static fn (): int => (int) Database::value("SELECT COUNT(*) FROM reservations WHERE book_id = ? AND state = 'expired'", [$row['book_id']]);
                $before = $count();
                Holds::settle($row['book_id']);
                return $count() - $before;
            });
        }

        $pickup = Database::all(
            "SELECT r.id, r.member_id, r.expires_at, b.title FROM reservations r JOIN books b ON b.id = r.book_id
              WHERE r.state = 'ready' AND r.expires_at > ? AND r.expires_at <= ?",
            [$now, date('Y-m-d H:i:s', time() + 12 * 3600)],
        );
        foreach ($pickup as $row) {
            $done['pickup_soon'] += (int) Notices::add($row['member_id'], 'pickup_soon',
                "Sắp hết hạn nhận “{$row['title']}”: " . date('H:i d/m/Y', (int) strtotime($row['expires_at'])) . '.',
                "pickup:{$row['id']}:{$row['expires_at']}", true);
        }

        $today = LoanBook::today();
        $loans = Database::all(
            'SELECT l.id, l.member_id, l.due_on, b.title FROM loans l JOIN books b ON b.id = l.book_id
              WHERE l.returned_on IS NULL AND l.due_on <= ?',
            [date('Y-m-d', strtotime("+" . Settings::get('due_soon_days') . ' days'))],
        );
        foreach ($loans as $row) {
            $late = $row['due_on'] < $today;
            $kind = $late ? 'overdue' : 'due_soon';
            $message = $late
                ? "“{$row['title']}” đã quá hạn từ " . Notices::day($row['due_on']) . '. Hãy trả sách sớm.'
                : "“{$row['title']}” đến hạn trả ngày " . Notices::day($row['due_on']) . '.';
            // one notice per loan and due date
            $done[$kind] += (int) Notices::add($row['member_id'], $kind, $message, "$kind:{$row['id']}:{$row['due_on']}", true);
        }

        if ($deliver) {
            [$done['sent'], $done['failed']] = Notices::deliver();
        } else {
            // demo data: show the notices without mailing anyone
            Database::run('UPDATE email_outbox SET sent_at = ?', [$now]);
        }
        $old = date('Y-m-d H:i:s', strtotime('-7 days'));
        Database::run('DELETE FROM throttle WHERE at < ?', [$old]);
        Database::run('DELETE FROM requests WHERE created_at < ?', [$old]);
        return $done;
    }
}
