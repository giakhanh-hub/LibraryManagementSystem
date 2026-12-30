<?php
// Stands in for cron: notices, mail and the search index every 15 minutes, unconfirmed accounts every hour.
declare(strict_types=1);

$bin = __DIR__ . '/../api/bin';
$run = static function (string $job) use ($bin): int {
    passthru(escapeshellarg(PHP_BINARY) . ' ' . escapeshellarg("$bin/$job"), $status);
    return $status;
};
$every = max(60, (int) (getenv('SCHEDULE_SECONDS') ?: 900));

$semantic = (string) getenv('SEMANTIC_KEY') !== '';

for ($turn = 0; ; $turn++) {
    // 2 means some mail could not be sent; the job itself ran
    if ($run('notify.php') !== 1) {
        touch('/tmp/last-run');
    }
    if ($semantic) {
        // the model needs a while to load after a start, so the first turn tries a few times
        for ($attempt = 1; $run('semantic-index.php') !== 0 && $turn === 0 && $attempt < 6; $attempt++) {
            sleep(30);
        }
    }
    if ($turn % max(1, intdiv(3600, $every)) === 0) {
        $run('delete-pending-accounts.php');
    }
    sleep($every);
}
