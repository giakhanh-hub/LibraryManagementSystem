<?php
declare(strict_types=1);

namespace Library\Controllers;

use Library\Database;
use Library\HttpError;
use Library\Recommender;
use Library\Request;

/** Everything is computed here from our own tables; nothing leaves the server. */
final class RecommendationController
{
    private const RECENT = 20;

    private static function catalogue(): array
    {
        $books = [];
        // only titles a reader could actually get
        foreach (Database::all(
            "SELECT b.id, b.title, b.authors AS author, c.title AS category, b.keywords, b.summary FROM books b
               JOIN categories c ON c.id = b.category_id
              WHERE EXISTS (SELECT 1 FROM book_copies x WHERE x.book_id = b.id AND x.service = 'in_service')
              ORDER BY b.id",
        ) as $row) {
            $books[$row['id']] = $row;
        }
        return $books;
    }

    /** Vectors only change when the catalogue does, so they are kept on disk under its hash. */
    private static function vectors(array $books): array
    {
        $folder = __DIR__ . '/../../storage/cache';
        $file = "$folder/suggest-" . md5(serialize([Recommender::VERSION, Recommender::WEIGHTS, $books])) . '.bin';
        $kept = is_file($file) ? unserialize((string) file_get_contents($file), ['allowed_classes' => false]) : null;
        if (is_array($kept)) {
            return $kept;
        }
        $vectors = Recommender::vectors($books);
        // a cache that cannot be written only costs time
        if (is_dir($folder) || @mkdir($folder, 0775, true)) {
            array_map(static fn (string $old): bool => @unlink($old), glob("$folder/suggest-*.bin") ?: []);
            $temporary = $file . '.' . bin2hex(random_bytes(4));
            if (@file_put_contents($temporary, serialize($vectors)) !== false) {
                @rename($temporary, $file);
            }
        }
        return $vectors;
    }

    private static function cards(array $reasons): array
    {
        if ($reasons === []) {
            return [];
        }
        $ids = array_keys($reasons);
        $marks = implode(', ', array_fill(0, count($ids), '?'));
        $rows = [];
        foreach (Database::all('SELECT ' . BookController::select() . ' ' . BookController::FROM . " WHERE b.id IN ($marks)", $ids) as $row) {
            $rows[$row['id']] = BookController::present($row) + ['reason' => $reasons[$row['id']]];
        }
        return array_values(array_filter(array_map(static fn (int $id): ?array => $rows[$id] ?? null, $ids)));
    }

    private static function reason(array $book, array $like): string
    {
        return match (true) {
            $book['author'] === $like['author'] => "Cùng tác giả {$book['author']}",
            $book['category'] === $like['category'] => "Cùng thể loại {$book['category']} với “{$like['title']}”",
            default => "Nội dung gần với “{$like['title']}”",
        };
    }

    /** @return array<int, string> id => reason, from the most borrowed titles */
    private static function popular(array $books, array $skip, int $limit): array
    {
        $reasons = [];
        foreach (Database::all('SELECT book_id, COUNT(*) AS n FROM loans GROUP BY book_id ORDER BY n DESC, book_id LIMIT 100') as $row) {
            if (count($reasons) < $limit && isset($books[$row['book_id']]) && !in_array($row['book_id'], $skip, true)) {
                $reasons[$row['book_id']] = "Được mượn {$row['n']} lượt";
            }
        }
        foreach (array_reverse(array_keys($books)) as $id) {
            if (count($reasons) < $limit && !isset($reasons[$id]) && !in_array($id, $skip, true)) {
                $reasons[$id] = 'Sách mới trong thư viện';
            }
        }
        return $reasons;
    }

    public static function similar(Request $request, ?array $user, int $id): array
    {
        $books = self::catalogue();
        if (!isset($books[$id])) {
            Database::one('SELECT 1 FROM books WHERE id = ?', [$id]) ?? throw new HttpError(404, 'Không tìm thấy sách.');
            return [200, ['items' => []]];
        }
        $reasons = [];
        foreach (Recommender::rank(self::vectors($books), [$id], 4) as $match) {
            $reasons[$match['id']] = self::reason($books[$match['id']], $books[$id]);
        }
        return [200, ['items' => self::cards($reasons)]];
    }

    public static function mine(Request $request, array $member): array
    {
        $books = self::catalogue();
        // newest first; the profile uses the latest titles, but nothing already read is suggested
        $known = array_column(Database::all(
            "SELECT book_id, MAX(seen) AS seen FROM (
                SELECT book_id, lent_on AS seen FROM loans WHERE member_id = ?
                UNION ALL SELECT book_id, DATE(created_at) FROM reservations WHERE member_id = ? AND state IN ('waiting', 'ready')
             ) h GROUP BY book_id ORDER BY seen DESC, book_id",
            [$member['id'], $member['id']],
        ), 'book_id');
        $reasons = [];
        $inCatalogue = array_values(array_filter($known, static fn (int $id): bool => isset($books[$id])));
        if ($inCatalogue !== []) {
            foreach (Recommender::rank(self::vectors($books), array_slice($inCatalogue, 0, self::RECENT), 6, 0.05, $known) as $match) {
                $reasons[$match['id']] = self::reason($books[$match['id']], $books[$match['like']]);
            }
        }
        // new readers, or too little to go on
        $personal = count($reasons);
        $reasons += self::popular($books, [...$known, ...array_keys($reasons)], 6 - $personal);
        return [200, ['items' => self::cards($reasons), 'personal' => $personal > 0]];
    }
}
