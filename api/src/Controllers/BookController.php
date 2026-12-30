<?php
declare(strict_types=1);

namespace Library\Controllers;

use Library\Audit;
use Library\Database;
use Library\HttpError;
use Library\Inventory;
use Library\Page;
use Library\Request;
use Library\Text;
use Library\Uploads;
use PDOException;
use Throwable;

final class BookController
{
    public const FROM = 'FROM books b JOIN categories c ON c.id = b.category_id';

    private const SORTS = [
        'newest' => 'b.id DESC',
        'title' => 'b.title, b.id',
        'author' => 'b.authors, b.title, b.id',
        'popular' => '(SELECT COUNT(*) FROM loans p WHERE p.book_id = b.id) DESC, b.title, b.id',
    ];

    public static function select(): string
    {
        return "b.id, b.category_id, c.title AS category_name, b.isbn, b.title AS name, b.authors AS author, b.publisher,
            b.published_year AS year, b.shelf, b.cover, b.summary AS description, b.keywords,
            (SELECT GROUP_CONCAT(DISTINCT s.shelf ORDER BY s.shelf SEPARATOR ', ') FROM book_copies s
                WHERE s.book_id = b.id AND s.service = 'in_service') AS shelves,
            (SELECT COUNT(*) FROM book_copies q WHERE q.book_id = b.id AND q.service <> 'withdrawn') AS quantity,
            (SELECT COUNT(*) FROM loans l WHERE l.book_id = b.id AND l.returned_on IS NULL) AS borrowing,
            (SELECT COUNT(*) FROM reservations w WHERE w.book_id = b.id AND w.state = 'waiting') AS waiting,
            " . Inventory::FREE . ' AS available';
    }

    public static function present(array $row): array
    {
        $row['available'] = (int) $row['available'];
        return $row;
    }

    private static function find(int $id): array
    {
        $row = Database::one('SELECT ' . self::select() . ' ' . self::FROM . ' WHERE b.id = ?', [$id]);
        return $row === null ? throw new HttpError(404, 'Không tìm thấy sách.') : self::present($row);
    }

    /** @return array{0: string, 1: array} WHERE clause and its values */
    public static function filter(Request $request, array $states): array
    {
        $where = ['1 = 1'];
        $values = [];
        $category = Request::positive($_GET['category_id'] ?? null);
        if ($category !== null) {
            $where[] = 'b.category_id = ?';
            $values[] = $category;
        }
        $keyword = $request->query('q', ($_GET['mode'] ?? '') === 'semantic' ? 300 : 100);
        if ($keyword !== '') {
            $book = Text::matching(['b.title', 'b.authors', 'b.isbn', 'b.publisher', 'b.keywords', 'b.summary', 'b.shelf', 'c.title'], $keyword, $values);
            $copy = Text::matching(['k.copy_code', 'k.barcode', 'k.shelf'], $keyword, $values);
            $where[] = "($book OR EXISTS (SELECT 1 FROM book_copies k WHERE k.book_id = b.id AND $copy))";
        }
        // both or neither = no filter
        if (in_array('available', $states, true) !== in_array('out', $states, true)) {
            $where[] = Inventory::FREE . (in_array('available', $states, true) ? ' > 0' : ' = 0');
        }
        return [implode(' AND ', $where), $values];
    }

    private static function listing(Request $request, array $states): array
    {
        [$where, $values] = self::filter($request, $states);
        $sort = self::SORTS[$request->query('sort')] ?? self::SORTS['newest'];
        $result = Page::of(self::select(), self::FROM . " WHERE $where", $values, $sort, [self::class, 'present'], null, 'b.id');
        return $result + ['categories' => Database::all('SELECT id, title AS name FROM categories ORDER BY position, title')];
    }

    public static function index(Request $request): array
    {
        return [200, self::listing($request, $request->choices('status'))];
    }

    public static function catalogue(Request $request): array
    {
        // with nothing described there is nothing to rank, so the plain list is the right answer
        if ($request->query('mode') === 'semantic' && $request->query('q', 300) !== '') {
            $result = \Library\SemanticSearch::search($request);
            if ($result !== null) return [200, $result];
            return [200, self::listing($request, ($_GET['available'] ?? '') === '1' ? ['available'] : [])
                + ['search_mode' => 'keyword', 'search_notice' => 'Tìm theo ngữ nghĩa chưa sẵn sàng. Đang dùng tìm kiếm thông thường.']];
        }
        return [200, self::listing($request, ($_GET['available'] ?? '') === '1' ? ['available'] : [])];
    }

    public static function catalogueEntry(Request $request, ?array $user, int $id): array
    {
        $book = self::find($id);
        $next = $book['available'] > 0 ? null : Database::value(
            'SELECT MIN(due_on) FROM loans WHERE book_id = ? AND returned_on IS NULL AND due_on >= ?',
            [$id, date('Y-m-d')],
        );
        // what the public may see about copies: where they are and whether they are free
        $copies = Database::all(
            'SELECT c.copy_code, c.shelf, ' . Inventory::STATE . ' AS state FROM book_copies c ' . Inventory::JOINS
            . " WHERE c.book_id = ? AND c.service = 'in_service' ORDER BY c.copy_code",
            [$id],
        );
        $mine = null;
        $member = \Library\Session::user();
        if (($member['role'] ?? null) === 'user') {
            $mine = Database::value("SELECT state FROM reservations WHERE member_id = ? AND book_id = ? AND state IN ('waiting', 'ready')", [$member['id'], $id]) ?: null;
        }
        return [200, $book + ['expected_date' => $next ?: null, 'copies' => $copies, 'my_reservation' => $mine]];
    }

    public static function show(Request $request, array $staff, int $id): array
    {
        return [200, self::find($id)];
    }

    public static function create(Request $request): array
    {
        return self::save($request, null);
    }

    public static function update(Request $request, array $staff, int $id): array
    {
        return self::save($request, $id);
    }

    /** The number of copies is only asked for a new book; later copies are managed one by one. */
    private static function save(Request $request, ?int $id): array
    {
        $current = $id === null ? null : self::find($id);
        $category = Request::positive($request->text('category_id'));
        $isbn = str_replace(['-', ' '], '', $request->text('isbn'));
        $title = $request->text('name');
        $authors = $request->text('author');
        $publisher = $request->text('publisher');
        $year = $request->text('year');
        $shelf = $request->text('shelf');
        $copies = $request->text('quantity');
        $summary = $request->text('description');
        $keywords = $request->text('keywords');
        [$coverError, $cover] = Uploads::inspect('cover', ['jpg', 'png']);

        $isbnError = null;
        if ($isbn !== '') {
            if (!preg_match('/^(\d{10}|\d{13})$/D', $isbn)) {
                $isbnError = 'ISBN có 10 hoặc 13 chữ số.';
            } elseif (Database::one('SELECT 1 FROM books WHERE isbn = ? AND id <> ?', [$isbn, $id ?? 0]) !== null) {
                $isbnError = 'ISBN này đã có trong kho.';
            }
        }
        HttpError::check([
            'category_id' => $category !== null && Database::one('SELECT 1 FROM categories WHERE id = ?', [$category]) !== null
                ? null : 'Hãy chọn một thể loại.',
            'isbn' => $isbnError,
            'name' => Text::required($title, 250, 'tên sách'),
            'author' => Text::required($authors, 250, 'tên tác giả'),
            'publisher' => Text::max($publisher, 100),
            'year' => $year === '' || (ctype_digit($year) && $year >= 1900 && $year <= date('Y')) ? null : 'Năm từ 1900 đến năm nay.',
            'shelf' => Text::max($shelf, 20),
            'quantity' => $id !== null || (ctype_digit($copies) && $copies >= 1 && $copies <= 999) ? null : 'Nhập số nguyên từ 1 đến 999.',
            'cover' => $coverError,
            'description' => Text::max($summary, 2000),
            'keywords' => Text::max($keywords, 250),
        ]);
        $row = [
            'category_id' => $category,
            'isbn' => $isbn ?: null,
            'title' => $title,
            'authors' => $authors,
            'publisher' => $publisher ?: null,
            'published_year' => $year === '' ? null : (int) $year,
            'shelf' => $shelf ?: null,
            'summary' => $summary ?: null,
            'keywords' => $keywords ?: null,
        ];
        if ($request->checkOnly()) {
            return [200, $row];
        }

        $stored = $cover === null ? null : Uploads::store('cover', $cover);
        if ($stored !== null) {
            $row['cover'] = $stored;
        }
        try {
            $saved = Database::transaction(static function () use ($id, $row, $copies): int {
                if ($id === null) {
                    $new = Database::insert('books', $row);
                    Inventory::add($new, (int) $copies, $row['shelf'], date('Y-m-d'), 'good');
                    Audit::record('book.create', 'book', $new, ['title' => $row['title'], 'copies' => (int) $copies]);
                    return $new;
                }
                Database::update('books', $id, $row);
                Audit::record('book.update', 'book', $id, ['title' => $row['title']]);
                return $id;
            });
        } catch (Throwable $error) {
            Uploads::delete('cover', $stored);
            if ($error instanceof PDOException && $error->getCode() === '23000') {
                throw new HttpError(409, 'ISBN này vừa được thêm vào kho.', ['isbn' => 'ISBN này đã có trong kho.']);
            }
            throw $error;
        }
        if ($stored !== null && $current !== null) {
            Uploads::delete('cover', $current['cover']);
        }
        return [$id === null ? 201 : 200, self::find($saved), $id === null ? 'Đã thêm sách.' : 'Đã lưu sách.'];
    }

    /** Only a title nobody ever borrowed can be removed; otherwise its copies are withdrawn. */
    public static function delete(Request $request, array $staff, int $id): array
    {
        $book = self::find($id);
        Database::transaction(static function () use ($id, $book): void {
            Database::lockBook($id);
            if (Database::value('SELECT COUNT(*) FROM loans WHERE book_id = ?', [$id]) > 0) {
                throw new HttpError(409, 'Sách từng được cho mượn nên phải giữ lại. Bạn có thể ngừng lưu thông các bản sao.');
            }
            if (Database::value("SELECT COUNT(*) FROM reservations WHERE book_id = ? AND state IN ('waiting', 'ready')", [$id]) > 0) {
                throw new HttpError(409, 'Đang có người đặt trước sách này.');
            }
            Database::run('DELETE FROM reservations WHERE book_id = ?', [$id]);
            Database::run('DELETE FROM book_copies WHERE book_id = ?', [$id]);
            Database::run('DELETE FROM books WHERE id = ?', [$id]);
            Audit::record('book.delete', 'book', $id, ['title' => $book['name']]);
        });
        Uploads::delete('cover', $book['cover']);
        return [200, null, 'Đã xóa sách.'];
    }
}
