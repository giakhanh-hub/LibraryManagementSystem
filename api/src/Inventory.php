<?php
declare(strict_types=1);

namespace Library;

/**
 * Physical copies. "On loan" and "on hold" are never stored: they follow from the open
 * loan and the ready reservation pointing at the copy.
 */
final class Inventory
{
    public const SERVICES = ['in_service', 'maintenance', 'lost', 'withdrawn'];
    public const CONDITIONS = ['unknown', 'good', 'worn', 'damaged'];

    /** Join these to book_copies c before using STATE. Each matches at most one row. */
    public const JOINS = 'LEFT JOIN loans ol ON ol.open_copy = c.id LEFT JOIN reservations hr ON hr.held_copy = c.id';

    public const STATE = "CASE WHEN c.service <> 'in_service' THEN c.service
        WHEN ol.id IS NOT NULL THEN 'on_loan' WHEN hr.id IS NOT NULL THEN 'on_hold' ELSE 'available' END";

    /** Copies of book b that anyone may take. Old loans without a known copy still occupy one. */
    public const FREE = "GREATEST(0, (SELECT COUNT(*) FROM book_copies fc
            LEFT JOIN loans fl ON fl.open_copy = fc.id LEFT JOIN reservations fr ON fr.held_copy = fc.id
            WHERE fc.book_id = b.id AND fc.service = 'in_service' AND fl.id IS NULL AND fr.id IS NULL)
        - (SELECT COUNT(*) FROM loans ul WHERE ul.book_id = b.id AND ul.returned_on IS NULL AND ul.copy_id IS NULL))";

    /** The same rule summed over all books, in one pass. */
    public const FREE_TOTAL = "(SELECT COALESCE(SUM(GREATEST(0, f.n - COALESCE(u.n, 0))), 0)
        FROM (SELECT fc.book_id, COUNT(*) AS n FROM book_copies fc
              LEFT JOIN loans fl ON fl.open_copy = fc.id LEFT JOIN reservations fr ON fr.held_copy = fc.id
              WHERE fc.service = 'in_service' AND fl.id IS NULL AND fr.id IS NULL GROUP BY fc.book_id) f
        LEFT JOIN (SELECT book_id, COUNT(*) AS n FROM loans WHERE returned_on IS NULL AND copy_id IS NULL GROUP BY book_id) u
          ON u.book_id = f.book_id)";

    public static function free(int $bookId): int
    {
        return (int) Database::value('SELECT ' . self::FREE . ' FROM books b WHERE b.id = ?', [$bookId]);
    }

    public static function select(): string
    {
        return 'c.id, c.book_id, b.title AS book_name, b.authors AS author, b.isbn, c.copy_code, c.barcode, c.shelf,
            c.acquired_on, c.item_condition AS `condition`, c.service, c.note, ' . self::STATE . ' AS state,
            ol.id AS loan_id, ol.due_on';
    }

    public static function from(): string
    {
        return 'FROM book_copies c JOIN books b ON b.id = c.book_id ' . self::JOINS;
    }

    public static function find(int $id): array
    {
        return Database::one('SELECT ' . self::select() . ' ' . self::from() . ' WHERE c.id = ?', [$id])
            ?? throw new HttpError(404, 'Không tìm thấy bản sao.');
    }

    /** By barcode or copy code, as typed or scanned. */
    public static function byCode(string $code): ?array
    {
        return Database::one('SELECT ' . self::select() . ' ' . self::from() . ' WHERE c.barcode = ? OR c.copy_code = ?', [$code, $code]);
    }

    /** Call inside a transaction. @return int[] ids of the new copies */
    public static function add(int $bookId, int $count, ?string $shelf, ?string $acquiredOn, string $condition): array
    {
        Database::lockBook($bookId);
        $last = (int) Database::value(
            "SELECT COALESCE(MAX(CAST(SUBSTRING_INDEX(copy_code, '-', -1) AS UNSIGNED)), 0) FROM book_copies WHERE book_id = ?",
            [$bookId],
        );
        $ids = [];
        for ($i = 1; $i <= $count; $i++) {
            $code = sprintf('%05d-%03d', $bookId, $last + $i);
            $id = Database::insert('book_copies', [
                'book_id' => $bookId, 'copy_code' => $code, 'barcode' => "new-$code", 'shelf' => $shelf,
                'acquired_on' => $acquiredOn, 'item_condition' => $condition,
            ]);
            // a librarian may have typed this number onto another copy already
            $barcode = sprintf('C%07d', $id);
            while (Database::one('SELECT 1 FROM book_copies WHERE barcode = ?', [$barcode]) !== null) {
                $barcode = 'C' . random_int(1000000, 9999999);
            }
            Database::update('book_copies', $id, ['barcode' => $barcode]);
            $ids[] = $id;
        }
        return $ids;
    }

    /**
     * Changes service status and condition and writes the history entry.
     * Call inside a transaction that already holds the book lock.
     */
    public static function move(int $copyId, string $service, string $condition, ?string $reason, ?int $staffId): void
    {
        $copy = Database::one('SELECT service, item_condition FROM book_copies WHERE id = ? FOR UPDATE', [$copyId]);
        if ($copy['service'] === $service && $copy['item_condition'] === $condition) {
            return;
        }
        Database::update('book_copies', $copyId, ['service' => $service, 'item_condition' => $condition]);
        Database::insert('copy_events', [
            'copy_id' => $copyId, 'staff_id' => $staffId, 'happened_at' => date('Y-m-d H:i:s'),
            'service_before' => $copy['service'], 'service_after' => $service,
            'condition_before' => $copy['item_condition'], 'condition_after' => $condition, 'reason' => $reason,
        ]);
    }
}
