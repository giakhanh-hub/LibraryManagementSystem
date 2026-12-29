<?php
declare(strict_types=1);

namespace Library\Controllers;

use Library\Database;
use Library\HttpError;
use Library\Page;
use Library\Request;
use Library\Text;
use Library\Uploads;
use PDOException;
use Throwable;

final class BookController
{
    private const OUT = '(SELECT COUNT(*) FROM loans l WHERE l.book_id = b.id AND l.returned_on IS NULL)';

    private static function select(): string
    {
        return 'b.id, b.category_id, c.title AS category_name, b.isbn, b.title AS name, b.authors AS author, b.publisher,
            b.published_year AS year, b.shelf, b.copies AS quantity, b.cover, b.summary AS description, ' . self::OUT . ' AS borrowing';
    }

    private const FROM = 'FROM books b JOIN categories c ON c.id = b.category_id';

    public static function present(array $row): array
    {
        return $row + ['available' => max(0, $row['quantity'] - $row['borrowing'])];
    }

    private static function find(int $id): array
    {
        $row = Database::one('SELECT ' . self::select() . ' ' . self::FROM . ' WHERE b.id = ?', [$id]);
        return $row === null ? throw new HttpError(404, 'Không tìm thấy sách.') : self::present($row);
    }

    private static function listing(Request $request, array $states): array
    {
        $where = ['1 = 1'];
        $values = [];
        $category = Request::positive($_GET['category_id'] ?? null);
        if ($category !== null) {
            $where[] = 'b.category_id = ?';
            $values[] = $category;
        }
        $keyword = $request->query('q');
        if ($keyword !== '') {
            $where[] = '(b.title LIKE ? OR b.authors LIKE ? OR b.isbn LIKE ? OR b.publisher LIKE ?)';
            array_push($values, ...array_fill(0, 4, Database::contains($keyword)));
        }
        // Choosing both states, or neither, means no restriction.
        if (in_array('available', $states, true) !== in_array('out', $states, true)) {
            $where[] = 'b.copies ' . (in_array('available', $states, true) ? '>' : '<=') . ' ' . self::OUT;
        }
        $result = Page::of(self::select(), self::FROM . ' WHERE ' . implode(' AND ', $where), $values, 'b.id DESC', [self::class, 'present']);
        return $result + ['categories' => Database::all('SELECT id, title AS name FROM categories ORDER BY position, title')];
    }

    public static function index(Request $request): array
    {
        return [200, self::listing($request, $request->choices('status'))];
    }

    public static function catalogue(Request $request): array
    {
        return [200, self::listing($request, ($_GET['available'] ?? '') === '1' ? ['available'] : [])];
    }

    public static function catalogueEntry(Request $request, ?array $user, int $id): array
    {
        $book = self::find($id);
        $next = $book['available'] > 0 ? null : Database::value(
            'SELECT MIN(due_on) FROM loans WHERE book_id = ? AND returned_on IS NULL AND due_on >= ?',
            [$id, date('Y-m-d')],
        );
        return [200, $book + ['expected_date' => $next ?: null]];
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

    private static function tooFew(int $borrowing): string
    {
        return "Đang cho mượn $borrowing cuốn, không thể đặt số lượng thấp hơn.";
    }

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
        [$coverError, $cover] = Uploads::inspect('cover', ['jpg', 'png']);

        $isbnError = null;
        if ($isbn !== '') {
            if (!preg_match('/^(\d{10}|\d{13})$/D', $isbn)) {
                $isbnError = 'ISBN có 10 hoặc 13 chữ số.';
            } elseif (Database::one('SELECT 1 FROM books WHERE isbn = ? AND id <> ?', [$isbn, $id ?? 0]) !== null) {
                $isbnError = 'ISBN này đã có trong kho.';
            }
        }
        $copiesError = null;
        if (!ctype_digit($copies) || $copies < 1 || $copies > 999) {
            $copiesError = 'Nhập số nguyên từ 1 đến 999.';
        } elseif ($current !== null && $copies < $current['borrowing']) {
            $copiesError = self::tooFew($current['borrowing']);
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
            'quantity' => $copiesError,
            'cover' => $coverError,
            'description' => Text::max($summary, 2000),
        ]);
        $row = [
            'category_id' => $category,
            'isbn' => $isbn ?: null,
            'title' => $title,
            'authors' => $authors,
            'publisher' => $publisher ?: null,
            'published_year' => $year === '' ? null : (int) $year,
            'shelf' => $shelf ?: null,
            'copies' => (int) $copies,
            'summary' => $summary ?: null,
        ];
        if ($request->checkOnly()) {
            return [200, $row];
        }

        $stored = $cover === null ? null : Uploads::store('cover', $cover);
        if ($stored !== null) {
            $row['cover'] = $stored;
        }
        try {
            $saved = Database::transaction(static function () use ($id, $row): int {
                if ($id === null) {
                    return Database::insert('books', $row);
                }
                // Lending locks the same row, so no copy can leave between this count and the update.
                Database::one('SELECT id FROM books WHERE id = ? FOR UPDATE', [$id]);
                $borrowing = (int) Database::value('SELECT COUNT(*) FROM loans WHERE book_id = ? AND returned_on IS NULL', [$id]);
                if ($row['copies'] < $borrowing) {
                    throw new HttpError(422, self::tooFew($borrowing), ['quantity' => self::tooFew($borrowing)]);
                }
                Database::update('books', $id, $row);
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

    public static function delete(Request $request, array $staff, int $id): array
    {
        $book = self::find($id);
        try {
            Database::run('DELETE FROM books WHERE id = ?', [$id]);
        } catch (PDOException $error) {
            // Loans keep a foreign key to the book, open or returned.
            throw $error->getCode() === '23000' ? new HttpError(409, 'Sách từng được cho mượn nên phải giữ lại.') : $error;
        }
        Uploads::delete('cover', $book['cover']);
        return [200, null, 'Đã xóa sách.'];
    }
}
