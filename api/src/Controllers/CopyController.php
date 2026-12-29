<?php
declare(strict_types=1);

namespace Library\Controllers;

use Library\Audit;
use Library\Database;
use Library\Holds;
use Library\HttpError;
use Library\Inventory;
use Library\Lending\LoanBook;
use Library\Page;
use Library\Request;
use Library\Text;
use PDOException;

/** Physical copies and the code scanner. */
final class CopyController
{
    /** @return array{0: string, 1: array} */
    public static function filter(Request $request): array
    {
        $where = ['1 = 1'];
        $values = [];
        $book = Request::positive($_GET['book_id'] ?? null);
        if ($book !== null) {
            $where[] = 'c.book_id = ?';
            $values[] = $book;
        }
        $keyword = $request->query('q');
        if ($keyword !== '') {
            $where[] = Text::matching(['b.title', 'b.isbn', 'c.copy_code', 'c.barcode', 'c.shelf'], $keyword, $values);
        }
        $state = $request->query('state');
        if (in_array($state, ['available', 'on_loan', 'on_hold', ...array_slice(Inventory::SERVICES, 1)], true)) {
            $where[] = '(' . Inventory::STATE . ') = ?';
            $values[] = $state;
        }
        return [implode(' AND ', $where), $values];
    }

    public static function index(Request $request): array
    {
        [$where, $values] = self::filter($request);
        return [200, Page::of(Inventory::select(), Inventory::from() . " WHERE $where", $values, 'c.book_id, c.copy_code',
            static fn (array $row): array => $row, ($_GET['limit'] ?? '') === '200' ? 200 : null, 'c.id')];
    }

    /** One copy with its loans and condition history. */
    public static function show(Request $request, array $staff, int $id): array
    {
        $copy = Inventory::find($id);
        $loans = Database::all(
            'SELECT ' . LoanBook::columns() . ' ' . LoanBook::from() . ' WHERE l.copy_id = ? ORDER BY l.id DESC LIMIT 100',
            [$id],
        );
        $events = Database::all(
            'SELECT e.happened_at, e.service_before, e.service_after, e.condition_before, e.condition_after, e.reason, s.username AS staff
               FROM copy_events e LEFT JOIN staff s ON s.id = e.staff_id WHERE e.copy_id = ? ORDER BY e.id DESC',
            [$id],
        );
        return [200, $copy + ['loans' => array_map([LoanBook::class, 'present'], $loans), 'events' => $events]];
    }

    public static function create(Request $request, array $staff, int $bookId): array
    {
        Database::one('SELECT 1 FROM books WHERE id = ?', [$bookId]) ?? throw new HttpError(404, 'Không tìm thấy sách.');
        $count = Request::positive($request->raw('count'));
        $shelf = $request->text('shelf');
        $acquired = $request->text('acquired_on') ?: date('Y-m-d');
        $condition = $request->text('condition') ?: 'good';
        HttpError::check([
            'count' => $count !== null && $count <= 100 ? null : 'Nhập từ 1 đến 100 bản.',
            'shelf' => Text::max($shelf, 20),
            'acquired_on' => Text::date($acquired) && $acquired <= date('Y-m-d') ? null : 'Ngày nhập không hợp lệ.',
            'condition' => in_array($condition, ['good', 'worn'], true) ? null : 'Bản mới nhập phải còn dùng được.',
        ]);
        $ids = Database::transaction(static function () use ($bookId, $count, $shelf, $acquired, $condition): array {
            $ids = Inventory::add($bookId, $count, $shelf ?: null, $acquired, $condition);
            Audit::record('copy.create', 'book', $bookId, ['count' => $count]);
            Holds::settle($bookId);
            return $ids;
        });
        return [201, ['ids' => $ids], "Đã thêm $count bản sao."];
    }

    /** Shelf, barcode and note. */
    public static function update(Request $request, array $staff, int $id): array
    {
        $copy = Inventory::find($id);
        $shelf = $request->text('shelf');
        $barcode = $request->text('barcode') ?: $copy['barcode'];
        $note = $request->text('note');
        HttpError::check([
            'shelf' => Text::max($shelf, 20),
            'barcode' => !preg_match('/^[A-Za-z0-9-]{3,32}$/D', $barcode) ? 'Mã vạch gồm 3–32 chữ, số hoặc dấu gạch nối.'
                : (preg_match('/^M\d{7}$/Di', $barcode) ? 'Dạng M0000000 dành cho thẻ bạn đọc.'
                : (Database::one('SELECT 1 FROM book_copies WHERE (barcode = ? OR copy_code = ?) AND id <> ?', [$barcode, $barcode, $id]) !== null
                    ? 'Mã này đang dùng cho bản khác.' : null)),
            'note' => Text::max($note, 500),
        ]);
        try {
            Database::update('book_copies', $id, ['shelf' => $shelf ?: null, 'barcode' => $barcode, 'note' => $note ?: null]);
        } catch (PDOException $error) {
            throw $error->getCode() === '23000' ? new HttpError(409, 'Mã vạch vừa được dùng cho bản khác.') : $error;
        }
        Audit::record('copy.update', 'copy', $id, ['barcode' => $barcode, 'shelf' => $shelf]);
        return [200, Inventory::find($id), 'Đã lưu bản sao.'];
    }

    /** Damaged, under repair, lost, withdrawn, or back in service. */
    public static function move(Request $request, array $staff, int $id): array
    {
        $copy = Inventory::find($id);
        $service = $request->text('service');
        $chosen = $request->text('condition');
        $condition = $chosen ?: $copy['condition'];
        $reason = $request->text('reason');
        HttpError::check([
            'service' => in_array($service, Inventory::SERVICES, true) ? null : 'Hãy chọn trạng thái.',
            'condition' => !in_array($condition, Inventory::CONDITIONS, true) ? 'Hãy chọn tình trạng.'
                : ($condition === 'damaged' && $service === 'in_service' ? 'Bản hư hỏng chưa thể đưa ra lưu thông.' : null),
            'reason' => $service === 'in_service' ? Text::max($reason, 500) : Text::required($reason, 500, 'lý do'),
        ]);
        Database::transaction(static function () use ($copy, $id, $service, $chosen, $reason, $staff): void {
            Database::lockBook($copy['book_id']);
            if (Database::one('SELECT id FROM loans WHERE open_copy = ?', [$id]) !== null) {
                throw new HttpError(409, 'Bản này đang được mượn. Hãy ghi nhận ở màn hình trả sách.');
            }
            // read again: a return may have changed the condition while we waited
            $condition = $chosen ?: Inventory::find($id)['condition'];
            if ($condition === 'damaged' && $service === 'in_service') {
                throw new HttpError(409, 'Bản hư hỏng chưa thể đưa ra lưu thông.');
            }
            if ($service !== 'in_service') {
                Holds::requeue($id);
            }
            Inventory::move($id, $service, $condition, $reason ?: null, $staff['id']);
            Audit::record('copy.status', 'copy', $id, ['service' => $service, 'condition' => $condition]);
            Holds::settle($copy['book_id']);
        });
        return [200, Inventory::find($id), 'Đã cập nhật tình trạng.'];
    }

    /**
     * Tells what a scanned or typed code is: a copy, a library card, or an ISBN.
     * ?expect=copy|member turns a wrong kind of code into a clear message.
     */
    public static function scan(Request $request): array
    {
        $code = $request->query('code', 40);
        HttpError::check(['code' => $code === '' ? 'Chưa nhập mã.' : null], 'Chưa nhập mã.');
        $expect = $request->query('expect');

        $copy = Inventory::byCode($code);
        $member = null;
        if ($copy === null) {
            $card = preg_match('/^M(\d{7})$/Di', $code, $match) ? (int) $match[1] : 0;
            $member = Database::one(
                'SELECT id, member_type, member_code, full_name, state FROM members WHERE id = ? OR member_code = ?',
                [$card, $code],
            );
        }
        $isbn = str_replace(['-', ' '], '', $code);
        $book = $copy === null && $member === null && preg_match('/^(\d{10}|\d{13})$/D', $isbn)
            ? Database::one('SELECT id, title AS name FROM books WHERE isbn = ?', [$isbn]) : null;

        $kind = $copy !== null ? 'copy' : ($member !== null ? 'member' : ($book !== null ? 'isbn' : null));
        if ($kind === null) {
            throw new HttpError(404, "Không có gì khớp với mã “{$code}”.");
        }
        if ($expect === 'copy' && $kind !== 'copy') {
            throw new HttpError(422, $kind === 'isbn'
                ? 'Đây là mã ISBN của đầu sách. Hãy quét mã dán trên từng cuốn.' : 'Đây là mã bạn đọc, không phải mã sách.');
        }
        if ($expect === 'member' && $kind !== 'member') {
            throw new HttpError(422, 'Đây là mã sách, không phải mã bạn đọc.');
        }
        return [200, ['kind' => $kind] + match ($kind) {
            'copy' => ['copy' => $copy],
            'member' => ['member' => LoanController::borrower($member)],
            'isbn' => ['book' => $book],
        }];
    }
}
