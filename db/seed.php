<?php
// Demo data on top of seed.sql, after the migrations. The same every run, apart from dates following today.
declare(strict_types=1);

use Library\Database;
use Library\Inventory;
use Library\Jobs;

function seed(): void
{
    mt_srand(20240);
    $day = static fn (int $offset): string => date('Y-m-d', strtotime("$offset days"));
    $time = static fn (string $offset): string => date('Y-m-d H:i:s', strtotime($offset));
    $categories = array_column(Database::all('SELECT id, code FROM categories'), 'id', 'code');
    $shelves = array_column(Database::all('SELECT category_id, MIN(LEFT(shelf, 2)) AS s FROM books GROUP BY category_id'), 's', 'category_id');

    // descriptions for the first books, so that suggestions have something to compare
    foreach (Database::all('SELECT b.id, b.title, c.title AS category FROM books b JOIN categories c ON c.id = b.category_id') as $book) {
        Database::run('UPDATE books SET summary = COALESCE(summary, ?) WHERE id = ?',
            ["“{$book['title']}” thuộc mảng " . mb_strtolower($book['category']) . '.', $book['id']]);
    }

    // the first books got their copies from the upgrade, which cannot know these
    Database::run("UPDATE book_copies SET item_condition = IF(id % 6 = 0, 'worn', 'good'), acquired_on = DATE_SUB(CURDATE(), INTERVAL 400 + book_id DAY)");

    $lines = array_values(array_filter(file(__DIR__ . '/demo/books.txt', FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES), static fn ($l) => $l[0] !== '#'));
    foreach ($lines as $index => $line) {
        [$title, $author, $code, $keywords] = explode('|', $line);
        $number = 25 + $index;
        $body = sprintf('200000000%03d', $number);
        $sum = 0;
        for ($i = 0; $i < 12; $i++) {
            $sum += (int) $body[$i] * ($i % 2 === 0 ? 1 : 3);
        }
        $category = $categories[$code];
        $shelf = ($shelves[$category] ?? 'K') . '-' . sprintf('%02d', 1 + $index % 9);
        $cover = sprintf('demo-%02d.jpg', $number);
        $id = Database::insert('books', [
            'category_id' => $category, 'isbn' => $body . ((10 - $sum % 10) % 10), 'title' => $title, 'authors' => $author,
            'publisher' => ['NXB Mái Hiên', 'NXB Bến Đọc', 'NXB Hạt Thông'][$index % 3], 'published_year' => 2015 + $index % 10,
            'shelf' => $shelf, 'cover' => is_file(__DIR__ . "/demo/covers/$cover") ? $cover : null,
            'summary' => "Sách giới thiệu về $keywords qua ví dụ gần gũi, phù hợp để đọc dần.", 'keywords' => $keywords,
        ]);
        Database::transaction(static fn () => Inventory::add($id, 1 + ($index * 7) % 4, $shelf, $day(-400 - $index), 'good'));
    }

    $families = ['Nguyễn', 'Trần', 'Lê', 'Phạm', 'Hoàng', 'Võ', 'Đặng', 'Bùi', 'Đỗ'];
    $middles = ['Minh', 'Thu', 'Quang', 'Ngọc', 'Gia', 'Hải', 'Thanh', 'Bảo'];
    $names = ['An', 'Bình', 'Chi', 'Dũng', 'Giang', 'Hà', 'Khoa', 'Linh', 'Mai', 'Nam', 'Phúc', 'Quân', 'Sơn', 'Trang', 'Uyên', 'Vy'];
    $hash = Database::value('SELECT password_hash FROM members WHERE id = 1');
    for ($i = 13; $i <= 48; $i++) {
        $teacher = $i % 6 === 0;
        Database::insert('members', [
            'id' => $i, 'member_type' => $teacher ? 'teacher' : 'student', 'member_code' => ($teacher ? 'GV' : 'SV') . sprintf('%03d', 100 + $i),
            'full_name' => $families[$i % 9] . ' ' . $middles[($i * 3) % 8] . ' ' . $names[($i * 5) % 16],
            'email' => "docgia$i@example.com", 'password_hash' => $hash, 'state' => 'active',
        ]);
    }

    // open loans from seed.sql get a copy each
    foreach (Database::all('SELECT id, book_id FROM loans WHERE returned_on IS NULL ORDER BY id') as $loan) {
        $copy = Database::value('SELECT c.id FROM book_copies c LEFT JOIN loans l ON l.open_copy = c.id WHERE c.book_id = ? AND l.id IS NULL ORDER BY c.id LIMIT 1', [$loan['book_id']]);
        Database::update('loans', $loan['id'], ['copy_id' => $copy]);
    }

    $free = static fn (int $bookId): array => array_column(Database::all(
        'SELECT c.id FROM book_copies c ' . Inventory::JOINS . " WHERE c.book_id = ? AND c.service = 'in_service' AND ol.id IS NULL AND hr.id IS NULL ORDER BY c.id",
        [$bookId]), 'id');
    $lend = static function (int $bookId, int $copyId, int $member, int $ago) use ($day): void {
        Database::insert('loans', ['book_id' => $bookId, 'copy_id' => $copyId, 'member_id' => $member,
            'lent_on' => $day(-$ago), 'due_on' => $day(14 - $ago), 'lent_by' => 1]);
    };
    // current loans, a few of them overdue
    foreach ([27 => 3, 30 => 25, 33 => 1, 38 => 12, 41 => 20, 45 => 6, 52 => 30, 57 => 2, 61 => 13, 66 => 18, 70 => 4, 75 => 9] as $book => $ago) {
        $lend($book, $free($book)[0], 13 + $book % 30, $ago);
    }

    // queues: every copy out, then people waiting
    $member = 20;
    foreach ([32 => 3, 39 => 2, 53 => 1] as $book => $waiting) {
        foreach ($free($book) as $copy) {
            $lend($book, $copy, $member++, 5);
        }
        for ($i = 0; $i < $waiting; $i++) {
            Database::insert('reservations', ['book_id' => $book, 'member_id' => $i === 0 && $book === 39 ? 1 : $member++,
                'created_at' => $time('-' . (50 - $i) . ' hours')]);
        }
    }
    // copies waiting at the desk
    foreach ([[47, 2, 40], [64, 1, 8]] as [$book, $holder, $hours]) {
        Database::insert('reservations', ['book_id' => $book, 'member_id' => $holder, 'state' => 'ready', 'copy_id' => $free($book)[0],
            'created_at' => $time('-3 days'), 'ready_at' => $time('-' . (48 - $hours) . ' hours'), 'expires_at' => $time("+$hours hours")]);
    }

    // a year of returned loans, never overlapping on one copy (or with the loan it is out on now)
    $copies = Database::all('SELECT c.id, c.book_id, l.lent_on FROM book_copies c LEFT JOIN loans l ON l.open_copy = c.id WHERE c.book_id > 24 ORDER BY c.id');
    foreach ($copies as $copy) {
        $popular = $copy['book_id'] % 7 === 0;
        $end = $copy['lent_on'] === null ? 0 : (int) round((strtotime($copy['lent_on']) - strtotime($day(0))) / 86400);
        for ($start = -360 + mt_rand(0, 60); ; $start += $length + mt_rand($popular ? 3 : 25, $popular ? 15 : 110)) {
            $length = mt_rand(3, 17);
            if ($start + $length >= $end) {
                break;
            }
            Database::insert('loans', [
                'book_id' => $copy['book_id'], 'copy_id' => $copy['id'], 'member_id' => mt_rand(13, 48), 'lent_on' => $day($start),
                'due_on' => $day($start + 14), 'returned_on' => $day($start + $length), 'lent_by' => 1, 'received_by' => 1,
            ]);
        }
    }

    foreach ([[29, 'maintenance', 'damaged', 'Bung gáy'], [44, 'maintenance', 'damaged', 'Ướt vài trang'], [50, 'lost', 'worn', 'Không thấy khi kiểm kê'],
        [58, 'withdrawn', 'damaged', 'Rách nhiều, không sửa'], [69, 'lost', 'good', 'Bạn đọc báo mất']] as [$book, $service, $condition, $reason]) {
        $spare = $free($book);
        if ($spare !== []) {
            Database::transaction(static function () use ($spare, $service, $condition, $reason): void {
                Inventory::move(end($spare), $service, $condition, $reason, 1);
            });
        }
    }

    // two weeks of desk activity for the log
    foreach (['loan.create' => 'lent_on', 'loan.return' => 'returned_on'] as $action => $column) {
        Database::run(
            "INSERT INTO audit_log (happened_at, actor_type, actor_id, actor_name, action, target_type, target_id, outcome)
             SELECT TIMESTAMP($column, MAKETIME(8 + id % 9, id % 60, 0)), 'staff', 1, 'admin001', ?, 'loan', id, 'ok'
               FROM loans WHERE $column BETWEEN CURDATE() - INTERVAL 14 DAY AND CURDATE() - INTERVAL 1 DAY ORDER BY $column, id",
            [$action],
        );
    }

    Jobs::run(false);
}
