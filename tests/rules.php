<?php
// Unit tests of the lending rules and the loan store.  Usage: php tests/rules.php
declare(strict_types=1);

putenv('DB_NAME=library_management_system_rules_test');
require __DIR__ . '/../api/src/bootstrap.php';

use Library\Config;
use Library\Database;
use Library\HttpError;
use Library\Lending\LoanBook;
use Library\Lending\Rules;

$passed = 0;
$failed = 0;
function ok(bool $condition, string $label): void
{
    global $passed, $failed;
    $condition ? $passed++ : $failed++;
    echo ($condition ? 'ok   ' : 'FAIL ') . "$label\n";
}
function same(mixed $expected, mixed $actual, string $label): void
{
    ok($expected === $actual, $label . ($expected === $actual ? '' : ' (got ' . json_encode($actual) . ')'));
}
/** Form fields refused by a call, [] when it succeeds. */
function refused(callable $call): array
{
    try {
        $call();
        return [];
    } catch (HttpError $error) {
        return array_keys($error->errors) ?: [$error->status];
    }
}

// ---- pure rules -------------------------------------------------------------
same('2027-01-04', Rules::addDays('2026-12-28', 7), 'adding days crosses the year end');
same('2028-02-29', Rules::addDays('2028-02-28', 1), 'leap day is kept');
same(-3, Rules::daysBetween('2026-03-04', '2026-03-01'), 'days between can be negative');

$today = '2026-02-20';
$member = ['state' => 'active', 'open' => 0, 'overdue' => 0];
$student = ['max_open' => 5, 'loan_days' => 14];
$teacher = ['max_open' => 10, 'loan_days' => 30];
$book = ['available' => 1, 'held' => false];
$check = static fn (array $m = [], array $b = [], string $due = '2026-02-27', array $policy = ['max_open' => 5, 'loan_days' => 14]): array =>
    Rules::refusals($m + $member, $policy, $b + $book, $due, $today);

same([], $check(), 'an eligible member may borrow');
same([], $check(['open' => 4]), 'student holding 4 of 5 may borrow');
same(['member_id'], array_keys($check(['open' => 5])), 'student holding 5 of 5 is refused');
same([], $check(['open' => 9], [], '2026-02-27', $teacher), 'teacher holding 9 of 10 may borrow');
same(['member_id'], array_keys($check(['open' => 10], [], '2026-02-27', $teacher)), 'teacher holding 10 of 10 is refused');
same(['member_id'], array_keys($check(['state' => 'locked'])), 'locked account is refused');
same(['member_id'], array_keys($check(['state' => 'pending'])), 'pending account is refused');
ok(str_contains($check(['overdue' => 2])['member_id'] ?? '', '2 sách quá hạn'), 'overdue books block and are counted');
same(['member_id'], array_keys(Rules::refusals(null, $student, $book, '2026-02-27', $today)), 'unknown member');
same(['member_id'], array_keys(Rules::refusals($member, null, $book, '2026-02-27', $today)), 'member type without a policy');
same(['book_id'], array_keys(Rules::refusals($member, $student, null, '2026-02-27', $today)), 'unknown book');
same(['book_id'], array_keys($check([], ['held' => true])), 'second copy of a held title is refused');
same(['book_id'], array_keys($check([], ['available' => 0])), 'no copy left');
same(['member_id', 'book_id', 'due_on'], array_keys($check(['open' => 5], ['available' => 0], '')), 'every problem is reported at once');

same([], $check([], [], '2026-02-21'), 'one day is the shortest loan');
same([], $check([], [], '2026-03-06'), '14 days across the end of February');
same(['due_on'], array_keys($check([], [], '2026-03-07')), '15 days is too long for a student');
same([], $check([], [], '2026-03-22', $teacher), '30 days for a teacher');
same(['due_on'], array_keys($check([], [], '2026-03-23', $teacher)), '31 days is too long for a teacher');
same(['due_on'], array_keys($check([], [], $today)), 'due today is refused');
same(['due_on'], array_keys($check([], [], '2026-02-19')), 'due in the past is refused');
foreach (['', 'abc', '2026-02-30', '26-02-27', '2026/02/27', "2026-02-27\n"] as $bad) {
    same(['due_on'], array_keys($check([], [], $bad)), 'malformed date ' . json_encode($bad));
}

$policy = ['renewal_days' => 7, 'max_renewals' => 1];
$loan = ['due_on' => '2026-12-28', 'returned_on' => null, 'renewals' => 0];
same('2027-01-04', Rules::renewalDate($loan, $policy, '2026-12-20'), 'renewal adds the policy days');
same('2027-01-04', Rules::renewalDate($loan, $policy, '2026-12-28'), 'renewal allowed on the due date');
same(null, Rules::renewalDate($loan, $policy, '2026-12-29'), 'no renewal once overdue');
same(null, Rules::renewalDate(['returned_on' => '2026-12-20'] + $loan, $policy, '2026-12-21'), 'no renewal after return');
same(null, Rules::renewalDate(['renewals' => 1] + $loan, $policy, '2026-12-20'), 'renewals used up');
same('2027-01-04', Rules::renewalDate(['renewals' => 1] + $loan, ['max_renewals' => 2] + $policy, '2026-12-20'), 'limit comes from the policy');
same(null, Rules::renewalDate($loan, ['renewal_days' => 0] + $policy, '2026-12-20'), 'zero days disables renewal');
same(null, Rules::renewalDate($loan, null, '2026-12-20'), 'no policy, no renewal');

same(['borrowing', 0], Rules::status('2026-02-20', null, $today), 'due today is not overdue');
same(['overdue', 1], Rules::status('2026-02-19', null, $today), 'one day overdue');
same(['returned', 0], Rules::status('2026-02-20', '2026-02-20', $today), 'returned on time');
same(['returned_late', 3], Rules::status('2026-02-10', '2026-02-13', $today), 'returned late');

// ---- against the database ----------------------------------------------------
$install = proc_open([PHP_BINARY, __DIR__ . '/../db/install.php', '--fresh', '--no-seed'], [1 => ['pipe', 'w']], $pipes);
stream_get_contents($pipes[1]);
if (proc_close($install) !== 0) {
    exit("Could not install the test database.\n");
}
$now = LoanBook::today();
$day = static fn (int $offset): string => Rules::addDays($now, $offset);
$staff = Database::insert('staff', ['username' => 'tester', 'password_hash' => '-']);
$category = Database::insert('categories', ['code' => 'T', 'title' => 'Test']);
$newBook = static fn (int $copies): int => Database::insert('books', ['category_id' => $category, 'title' => 'Title', 'authors' => 'A', 'copies' => $copies]);
$serial = 0;
$newMember = static function (string $type = 'student', string $state = 'active') use (&$serial): int {
    $serial++;
    return Database::insert('members', ['member_type' => $type, 'member_code' => "M$serial", 'full_name' => "M$serial",
        'email' => "m$serial@example.com", 'password_hash' => '-', 'state' => $state]);
};
$lend = static fn (int $member, int $book, int $days = 7, bool $dry = false): array =>
    LoanBook::lend($member, $book, $day($days), null, $staff, $dry);
$count = static fn (): int => (int) Database::value('SELECT COUNT(*) FROM loans');

same([5, 14, 7, 1], array_values(array_slice(LoanBook::policy('student'), 1)), 'student policy: 5 books, 14 days, +7, once');
same([10, 30, 7, 1], array_values(array_slice(LoanBook::policy('teacher'), 1)), 'teacher policy: 10 books, 30 days, +7, once');

$a = $newMember();
$book = $newBook(2);
$preview = $lend($a, $book, 7, true);
ok(!isset($preview['id']) && $count() === 0, 'a dry run writes nothing');
$first = $lend($a, $book);
same($now, $first['lent_on'], 'the loan date is set by the server');
same(['book_id'], refused(fn () => $lend($a, $book)), 'the same title twice is refused');
$lend($newMember(), $book);
same(['book_id'], refused(fn () => $lend($newMember(), $book)), 'the last copy cannot be lent twice');
LoanBook::receive($first['id'], $staff);
same([], refused(fn () => $lend($a, $book)), 'a returned copy is available again');
same([409], refused(fn () => LoanBook::receive($first['id'], $staff)), 'a loan is returned once');
same([404], refused(fn () => LoanBook::receive(999999, $staff)), 'unknown loan');

$limited = $newMember();
for ($i = 0; $i < 5; $i++) {
    $lend($limited, $newBook(1));
}
same(['member_id'], refused(fn () => $lend($limited, $newBook(1))), 'the sixth loan is refused');
Database::run("UPDATE lending_policies SET max_open = 6 WHERE member_type = 'student'");
same([], refused(fn () => $lend($limited, $newBook(1))), 'the limit follows the policy table');
Database::run("UPDATE lending_policies SET max_open = 5, loan_days = 3 WHERE member_type = 'student'");
same(['due_on'], refused(fn () => $lend($newMember(), $newBook(1), 4)), 'the loan period follows the policy table');
Database::run("UPDATE lending_policies SET loan_days = 14 WHERE member_type = 'student'");

$late = $newMember();
$old = Database::insert('loans', ['book_id' => $newBook(1), 'member_id' => $late, 'lent_on' => $day(-20), 'due_on' => $day(-6), 'lent_by' => $staff]);
same(['member_id'], refused(fn () => $lend($late, $newBook(1))), 'an overdue book blocks lending');
same([409], refused(fn () => LoanBook::renew($old)), 'an overdue loan cannot be renewed');

$owner = $newMember();
$loanId = $lend($owner, $newBook(1))['id'];
same([404], refused(fn () => LoanBook::renew($loanId, $a)), "another member's loan cannot be renewed");
$renewed = LoanBook::renew($loanId, $owner);
same([$day(14), 1], [$renewed['due_on'], $renewed['renewals']], 'renewal moves the due date once');
same([409], refused(fn () => LoanBook::renew($loanId, $owner)), 'second renewal refused');

date_default_timezone_set('UTC');
date_default_timezone_set('Asia/Ho_Chi_Minh');
same((new DateTimeImmutable('now', new DateTimeZone('Asia/Ho_Chi_Minh')))->format('Y-m-d'), LoanBook::today(), 'today follows Vietnam time');

// A second connection shows which rows are locked while a loan is being made.
$other = Database::connect(Config::get('DB_NAME'));
$other->exec('SET SESSION innodb_lock_wait_timeout = 1');
$blocked = static function (string $sql) use ($other): bool {
    $other->beginTransaction();
    try {
        $other->query($sql)->fetchAll();
        return false;
    } catch (PDOException $error) {
        return ($error->errorInfo[1] ?? null) === 1205;
    } finally {
        $other->rollBack();
    }
};
$x = $newMember();
$y = $newBook(1);
Database::transaction(static function () use ($x, $y, $blocked): void {
    LoanBook::member($x, true);
    Database::one('SELECT id FROM books WHERE id = ? FOR UPDATE', [$y]);
    ok($blocked("SELECT id FROM members WHERE id = $x FOR UPDATE"), 'the member row is locked while lending');
    ok($blocked("SELECT id FROM books WHERE id = $y FOR UPDATE"), 'the book row is locked while lending');
});
ok(!$blocked("SELECT id FROM books WHERE id = $y FOR UPDATE"), 'locks are released afterwards');

echo "\nPASS: $passed  FAIL: $failed\n";
exit($failed === 0 ? 0 : 1);
