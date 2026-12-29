<?php
// Cron job, run every 15 minutes: expire holds, send reminders and queued mail.
declare(strict_types=1);

if (PHP_SAPI !== 'cli') {
    exit(1);
}
require __DIR__ . '/../src/bootstrap.php';

use Library\Config;
use Library\Jobs;

$folder = Config::get('BATCH_LOG_DIR', __DIR__ . '/../storage/logs');
$log = static function (string $line) use ($folder): void {
    if (!is_dir($folder)) {
        mkdir($folder, 0700, true);
    }
    file_put_contents("$folder/notify.log", date('Y-m-d H:i:s') . "  $line\n", FILE_APPEND | LOCK_EX);
};

try {
    $done = Jobs::run();
    $line = implode(' ', array_map(static fn ($key, $value): string => "$key=$value", array_keys($done), $done));
    $log($line);
    echo "$line\n";
    exit($done['failed'] > 0 ? 2 : 0);
} catch (Throwable $error) {
    $log('ERROR ' . $error->getMessage());
    fwrite(STDERR, $error->getMessage() . "\n");
    exit(1);
}
