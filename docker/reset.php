<?php
// Public demo only: puts the seeded data back every DEMO_RESET_HOURS hours, or once with --now.
declare(strict_types=1);

require __DIR__ . '/../api/src/bootstrap.php';

use Library\Demo;

// this drops the database, so it must never run against a real library
if (!Demo::on()) {
    fwrite(STDERR, "reset.php only runs with DEMO_MODE=1.\n");
    exit(1);
}
$once = in_array('--now', $argv, true);
$install = escapeshellarg(PHP_BINARY) . ' ' . escapeshellarg(dirname(__DIR__) . '/db/install.php') . ' --fresh';

do {
    if (!$once) {
        sleep(Demo::notice()['reset_hours'] * 3600);
    }
    passthru($install, $status);
} while (!$once);
exit($status);
