<?php
// Runs before the API: installs into an empty database, otherwise backs up and applies new migrations.
declare(strict_types=1);

require __DIR__ . '/../api/src/bootstrap.php';

use Library\Config;
use Library\Database;

$root = dirname(__DIR__);
$run = static function (string $script, string ...$arguments): never {
    passthru(implode(' ', array_map('escapeshellarg', [PHP_BINARY, $script, ...$arguments])), $status);
    exit($status);
};
$db = Database::connect(Config::get('DB_NAME', 'library_management_system'));
$tables = $db->query('SHOW TABLES')->fetchAll(PDO::FETCH_COLUMN);

if ($tables === []) {
    $run("$root/db/install.php", ...(Config::get('SEED_DEMO') === '1' ? [] : ['--no-seed']));
}
$applied = in_array('schema_migrations', $tables, true)
    ? $db->query('SELECT name FROM schema_migrations')->fetchAll(PDO::FETCH_COLUMN) : [];
$known = array_map(static fn (string $file): string => basename($file, '.sql'), glob("$root/db/migrations/*.sql"));
if (array_diff($known, $applied) === []) {
    echo "Database is up to date.\n";
    exit(0);
}
$run("$root/db/migrate.php", '--backup=' . "$root/backups/before-" . date('Ymd-His') . '.sql');
