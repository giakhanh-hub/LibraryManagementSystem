<?php
// Test helper: runs one statement against a test database and prints the rows as JSON.
declare(strict_types=1);

require __DIR__ . '/../api/src/bootstrap.php';

if (!str_ends_with(Library\Config::get('DB_NAME'), '_test')) {
    fwrite(STDERR, "Refusing to run: DB_NAME must end with _test.\n");
    exit(2);
}
[$sql, $values] = json_decode((string) stream_get_contents(STDIN), true, 8, JSON_THROW_ON_ERROR);
echo json_encode(Library\Database::all($sql, $values), JSON_THROW_ON_ERROR);
