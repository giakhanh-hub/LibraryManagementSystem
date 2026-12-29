<?php
// Hourly job: delete accounts still not activated a day after registration.
declare(strict_types=1);

if (PHP_SAPI !== 'cli') {
    exit(1);
}
require __DIR__ . '/../src/bootstrap.php';

use Library\Config;
use Library\Database;
use Library\Uploads;

$folder = Config::get('BATCH_LOG_DIR', __DIR__ . '/../storage/logs');
$log = static function (string $line) use ($folder): void {
    if (!is_dir($folder)) {
        mkdir($folder, 0700, true);
    }
    file_put_contents("$folder/delete-pending-accounts.log", date('Y-m-d H:i:s') . "  $line\n", FILE_APPEND);
};

try {
    $photos = Database::transaction(static function (): array {
        $rows = Database::all("SELECT id, photo FROM members WHERE state = 'pending' AND created_at < NOW() - INTERVAL 1 DAY FOR UPDATE");
        foreach ($rows as $row) {
            Database::run('DELETE FROM members WHERE id = ?', [$row['id']]);
        }
        return array_column($rows, 'photo');
    });
    foreach ($photos as $photo) {
        Uploads::delete('avatar', $photo);
    }
    $message = 'deleted ' . count($photos) . ' accounts';
    $log($message);
    echo "$message\n";
} catch (Throwable $error) {
    $log('ERROR ' . $error->getMessage());
    fwrite(STDERR, $error->getMessage() . "\n");
    exit(1);
}
