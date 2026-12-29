<?php
// Creates a librarian account or sets a new password for one.
//   php api/bin/staff.php admin001          asks for the password
//   STAFF_PASSWORD=... php api/bin/staff.php admin001
// A changed password signs that account out everywhere.
declare(strict_types=1);

if (PHP_SAPI !== 'cli') {
    exit(1);
}
require __DIR__ . '/../src/bootstrap.php';

use Library\Audit;
use Library\Database;
use Library\Text;

$username = $argv[1] ?? '';
// an "@" would be taken for a reader's email at sign-in
if (!preg_match('/^[A-Za-z0-9._-]{3,30}$/D', $username)) {
    fwrite(STDERR, "Usage: php api/bin/staff.php USERNAME (3-30 letters, digits, dot, dash or underscore)\n");
    exit(1);
}
$password = getenv('STAFF_PASSWORD');
if ($password === false || $password === '') {
    fwrite(STDERR, 'New password (8-32 characters, letters and digits): ');
    $password = rtrim((string) fgets(STDIN), "\r\n");
}
$problem = Text::password($password);
if ($problem !== null) {
    fwrite(STDERR, "The password needs 8 to 32 characters with both letters and digits.\n");
    exit(1);
}

$hash = password_hash($password, PASSWORD_DEFAULT);
$id = Database::value('SELECT id FROM staff WHERE username = ?', [$username]);
if ($id === false) {
    $id = Database::insert('staff', ['username' => $username, 'password_hash' => $hash]);
    $message = "Created librarian $username.";
} else {
    Database::update('staff', (int) $id, ['password_hash' => $hash]);
    $message = "Changed the password of $username.";
}
Audit::record('staff.password', 'staff', (int) $id);
echo "$message\n";
