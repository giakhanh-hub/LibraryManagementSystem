<?php
// Creates the database named in api/.env.  Usage: php db/install.php [--fresh] [--no-seed]
declare(strict_types=1);

require __DIR__ . '/../api/src/bootstrap.php';

use Library\Config;
use Library\Database;

$fresh = in_array('--fresh', $argv, true);
$seed = !in_array('--no-seed', $argv, true);
$name = Config::get('DB_NAME', 'library_management_system');
if (!preg_match('/^[A-Za-z0-9_]+$/', $name)) {
    exit("DB_NAME may only contain letters, digits and underscores.\n");
}
$password = Config::get('DEMO_PASSWORD');
if ($seed && strlen($password) < 8) {
    fwrite(STDERR, "Set DEMO_PASSWORD (8 characters or more) in api/.env, or use --no-seed.\n");
    exit(1);
}

$server = Database::connect(null);
if ($fresh) {
    $server->exec("DROP DATABASE IF EXISTS `$name`");
}
$server->exec("CREATE DATABASE IF NOT EXISTS `$name` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci");
$server->exec("USE `$name`");
if ($server->query('SHOW TABLES')->fetchColumn() !== false) {
    fwrite(STDERR, "$name already has tables. Use --fresh to rebuild it.\n");
    exit(1);
}

$run = static function (string $file) use ($server): void {
    foreach (preg_split('/;\s*$/m', (string) file_get_contents($file)) as $statement) {
        $statement = trim((string) preg_replace('/^--.*$/m', '', $statement));
        if ($statement !== '') {
            $server->exec($statement);
        }
    }
};
$run(__DIR__ . '/schema.sql');
if ($seed) {
    $hash = $server->quote(password_hash($password, PASSWORD_DEFAULT));
    $server->exec("SET @demo_hash = $hash");
    $run(__DIR__ . '/seed.sql');
    foreach (glob(__DIR__ . '/demo/covers/*.jpg') as $cover) {
        copy($cover, __DIR__ . '/../api/storage/uploads/cover/' . basename($cover)) || exit("Could not copy a demo cover.\n");
    }
}
echo "Installed $name" . ($seed ? " with demo data.\n" : ".\n");
