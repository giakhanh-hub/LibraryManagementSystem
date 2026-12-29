<?php
declare(strict_types=1);

namespace Library;

/** In-app notifications, some of them also queued as email. */
final class Notices
{
    /** $key makes a notification unique, so jobs can run as often as they like. */
    public static function add(int $memberId, string $kind, string $message, string $key, bool $email = false): bool
    {
        $added = Database::run(
            'INSERT IGNORE INTO notifications (member_id, kind, message, dedupe_key, created_at) VALUES (?, ?, ?, ?, ?)',
            [$memberId, $kind, mb_substr($message, 0, 500), $key, date('Y-m-d H:i:s')],
        )->rowCount() === 1;
        if ($added && $email) {
            Database::insert('email_outbox', ['notification_id' => (int) Database::pdo()->lastInsertId(), 'next_attempt_at' => date('Y-m-d H:i:s')]);
        }
        return $added;
    }

    public static function day(string $date): string
    {
        return date('d/m/Y', (int) strtotime($date));
    }

    /**
     * Sends queued mail. A row is claimed before sending, so two runs never send it twice;
     * a failure is retried later, five times at most.
     *
     * @return array{0: int, 1: int} sent, failed
     */
    public static function deliver(): array
    {
        $sent = $failed = 0;
        $due = Database::all(
            'SELECT o.notification_id AS id, o.attempts, n.message, m.email, m.full_name
               FROM email_outbox o JOIN notifications n ON n.id = o.notification_id JOIN members m ON m.id = n.member_id
              WHERE o.sent_at IS NULL AND o.attempts < 5 AND o.next_attempt_at <= ? ORDER BY o.notification_id LIMIT 200',
            [date('Y-m-d H:i:s')],
        );
        foreach ($due as $row) {
            $claimed = Database::run(
                'UPDATE email_outbox SET attempts = attempts + 1, next_attempt_at = ? WHERE notification_id = ? AND attempts = ? AND sent_at IS NULL',
                [date('Y-m-d H:i:s', time() + 600 * 2 ** $row['attempts']), $row['id'], $row['attempts']],
            )->rowCount();
            if ($claimed === 0) {
                continue;
            }
            try {
                Mailer::send($row['email'], 'Thông báo từ thư viện', "Chào {$row['full_name']},\n\n{$row['message']}\n");
                Database::run('UPDATE email_outbox SET sent_at = ?, last_error = NULL WHERE notification_id = ?', [date('Y-m-d H:i:s'), $row['id']]);
                $sent++;
            } catch (\Throwable $error) {
                Database::run('UPDATE email_outbox SET last_error = ? WHERE notification_id = ?', [mb_substr($error->getMessage(), 0, 250), $row['id']]);
                $failed++;
            }
        }
        return [$sent, $failed];
    }
}
