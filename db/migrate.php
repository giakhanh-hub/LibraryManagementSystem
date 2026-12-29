<?php
// Upgrades an existing database without touching its data.
//   php db/migrate.php --backup=library.sql     dump first, then migrate
//   php db/migrate.php --no-backup              you already have one
// Restore with: mysql -u USER -p DB_NAME < library.sql  (into an empty database)
declare(strict_types=1);

require __DIR__ . '/../api/src/bootstrap.php';
require __DIR__ . '/Migrator.php';

use Library\Config;
use Library\Database;

$options = getopt('', ['backup:', 'no-backup']);
if (!isset($options['backup']) && !isset($options['no-backup'])) {
    fwrite(STDERR, "Choose --backup=FILE or --no-backup.\n");
    exit(1);
}
$name = Config::get('DB_NAME', 'library_management_system');
$db = Database::connect($name);
if (isset($options['backup'])) {
    $command = [
        Config::get('MYSQLDUMP', 'mysqldump'), '--single-transaction', '--routines', '--triggers',
        '--host=' . Config::get('DB_HOST', '127.0.0.1'), '--port=' . Config::get('DB_PORT', '3306'),
        '--user=' . Config::get('DB_USER', 'root'), '--result-file=' . $options['backup'], $name,
    ];
    // the password goes through the environment, not the command line
    $environment = getenv() + ['MYSQL_PWD' => Config::get('DB_PASS')];
    $process = proc_open($command, [2 => ['pipe', 'w']], $pipes, null, $environment);
    $error = $process === false ? 'could not start mysqldump' : stream_get_contents($pipes[2]);
    if ($process === false || proc_close($process) !== 0) {
        fwrite(STDERR, "Backup failed, nothing was changed: $error\nSet MYSQLDUMP to the program's full path if needed.\n");
        exit(1);
    }
    echo "Backup written to {$options['backup']}\n";
}
$applied = Migrator::migrate($db);
echo $applied === [] ? "$name is up to date.\n" : "$name: applied " . implode(', ', $applied) . "\n";
