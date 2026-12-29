<?php
declare(strict_types=1);

namespace Library\Controllers;

use Library\Audit;
use Library\Database;
use Library\HttpError;
use Library\Page;
use Library\Request;
use Library\Text;
use PDOException;

final class CategoryController
{
    private const SELECT = 'c.id, c.code, c.title AS name, c.position, (SELECT COUNT(*) FROM books b WHERE b.category_id = c.id) AS book_count';

    public static function index(Request $request): array
    {
        $like = Database::contains($request->query('q'));
        $from = 'FROM categories c WHERE c.code LIKE ? OR c.title LIKE ?';
        return [200, Page::of(self::SELECT, $from, [$like, $like], 'c.id DESC', static fn (array $row): array => $row)];
    }

    private static function find(int $id): array
    {
        return Database::one('SELECT ' . self::SELECT . ' FROM categories c WHERE c.id = ?', [$id])
            ?? throw new HttpError(404, 'Không tìm thấy thể loại.');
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
        self::find($id);
        return self::save($request, $id);
    }

    private static function save(Request $request, ?int $id): array
    {
        $code = $request->text('code');
        $title = $request->text('name');
        $position = $request->text('position');
        $taken = static fn (string $column, string $value): bool =>
            Database::one("SELECT 1 FROM categories WHERE $column = ? AND id <> ?", [$value, $id ?? 0]) !== null;
        HttpError::check([
            'code' => !preg_match('/^[A-Z0-9]{1,10}$/D', $code) ? 'Mã gồm chữ in hoa hoặc số, tối đa 10 ký tự.'
                : ($taken('code', $code) ? 'Mã này đã được dùng.' : null),
            'name' => Text::required($title, 100, 'tên thể loại') ?? ($taken('title', $title) ? 'Tên này đã được dùng.' : null),
            'position' => ctype_digit($position) && $position <= 999 ? null : 'Nhập số nguyên từ 0 đến 999.',
        ]);
        $row = ['code' => $code, 'title' => $title, 'position' => (int) $position];
        if ($request->checkOnly()) {
            return [200, $row];
        }
        try {
            if ($id === null) {
                $created = Database::insert('categories', $row);
                Audit::record('category.create', 'category', $created, $row);
                return [201, self::find($created), 'Đã thêm thể loại.'];
            }
            Database::update('categories', $id, $row);
            Audit::record('category.update', 'category', $id, $row);
        } catch (PDOException $error) {
            throw $error->getCode() === '23000' ? new HttpError(409, 'Mã hoặc tên vừa được người khác dùng.') : $error;
        }
        return [200, self::find($id), 'Đã lưu thể loại.'];
    }

    public static function delete(Request $request, array $staff, int $id): array
    {
        self::find($id);
        try {
            Database::run('DELETE FROM categories WHERE id = ?', [$id]);
        } catch (PDOException $error) {
            // FK: category still has books
            throw $error->getCode() === '23000' ? new HttpError(409, 'Còn sách thuộc thể loại này nên chưa xóa được.') : $error;
        }
        Audit::record('category.delete', 'category', $id);
        return [200, null, 'Đã xóa thể loại.'];
    }
}
