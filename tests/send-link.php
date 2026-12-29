<?php
// Plays a librarian sending a new reset link while the reader is using the old one:
// locks the member, waits until another connection is queued behind that lock, then replaces the link.
declare(strict_types=1);

require __DIR__ . '/../api/src/bootstrap.php';

use Library\Config;
use Library\Database;

if (!str_ends_with(Config::get('DB_NAME'), '_test')) {
    fwrite(STDERR, "Refusing to run: DB_NAME must end with _test.\n");
    exit(2);
}
$member = (int) ($argv[1] ?? 0);
$db = Database::pdo();
// not Database::transaction(): a retry would hide the deadlock
$db->exec('SET TRANSACTION ISOLATION LEVEL READ COMMITTED');
$db->beginTransaction();
try {
    Database::one('SELECT id FROM members WHERE id = ? FOR UPDATE', [$member]);
    echo "locked\n";
    $queued = 'SELECT COUNT(*) FROM information_schema.innodb_lock_waits w
        JOIN information_schema.innodb_trx t ON t.trx_id = w.blocking_trx_id
        WHERE t.trx_mysql_thread_id = CONNECTION_ID()';
    $deadline = microtime(true) + 10;
    do {
        if (microtime(true) > $deadline) {
            throw new RuntimeException('Nothing waited for the member lock.');
        }
        // these tables are cached and only refreshed after a short pause
        usleep(200000);
    } while ((int) Database::value($queued) === 0);
    Database::run(
        'REPLACE INTO password_resets (member_id, token_digest, expires_at) VALUES (?, ?, NOW() + INTERVAL 1 HOUR)',
        [$member, str_repeat('0', 64)],
    );
    $db->commit();
    echo "sent\n";
} catch (Throwable $error) {
    if ($db->inTransaction()) {
        $db->rollBack();
    }
    echo $error->getMessage(), "\n";
}
