<?php
declare(strict_types=1);

namespace Library\Controllers;

use Library\Database;
use Library\Lending\LoanBook;
use Library\Page;
use Library\Request;

final class ReportController
{
    public static function dashboard(): array
    {
        $today = LoanBook::today();
        $books = Database::one('SELECT COUNT(*) AS titles, COALESCE(SUM(copies), 0) AS copies FROM books');
        $open = Database::one(
            'SELECT COUNT(*) AS borrowed, COALESCE(SUM(due_on < ?), 0) AS overdue,
                    COALESCE(SUM(due_on BETWEEN ? AND ? + INTERVAL 3 DAY), 0) AS due_soon
               FROM loans WHERE returned_on IS NULL',
            [$today, $today, $today],
        );
        $late = Database::all(
            'SELECT ' . LoanBook::columns() . ' ' . LoanBook::from()
            . ' WHERE l.returned_on IS NULL AND l.due_on < ? ORDER BY l.due_on, l.id LIMIT 5',
            [$today],
        );
        return [200, ['today' => $today]
            + array_map('intval', $books + $open)
            + ['longest_overdue' => array_map([LoanBook::class, 'present'], $late)]];
    }

    /** Loans grouped by book or by member, or the individual loans of one of them. */
    public static function history(Request $request): array
    {
        $today = LoanBook::today();
        [$year, $month, $day] = array_map('intval', explode('-', $today));
        $lastDay = (int) date('t', mktime(0, 0, 0, $month, 1, $year - 1));
        [$from, $to] = LoanController::range($request, sprintf('%04d-%02d-%02d', $year - 1, $month, min($day, $lastDay)), $today);

        $where = ['l.lent_on BETWEEN ? AND ?'];
        $values = [$from, $to];
        $book = $request->query('book');
        if ($book !== '') {
            $where[] = '(b.title LIKE ? OR b.isbn LIKE ?)';
            array_push($values, Database::contains($book), Database::contains($book));
        }
        $reader = $request->query('reader');
        if ($reader !== '') {
            $where[] = '(m.member_code LIKE ? OR m.full_name LIKE ?)';
            array_push($values, Database::contains($reader), Database::contains($reader));
        }

        foreach (['book_id' => 'l.book_id', 'member_id' => 'l.member_id'] as $key => $column) {
            $id = Request::positive($_GET[$key] ?? null);
            if ($id !== null) {
                $rows = Database::all(
                    'SELECT ' . LoanBook::columns() . ' ' . LoanBook::from()
                    . ' WHERE ' . implode(' AND ', [...$where, "$column = ?"]) . ' ORDER BY l.lent_on DESC, l.id DESC',
                    [...$values, $id],
                );
                return [200, ['items' => array_map([LoanBook::class, 'present'], $rows), 'total' => count($rows)]];
            }
        }

        $byMember = ($_GET['mode'] ?? '') === 'reader';
        $group = $byMember
            ? ['m.id AS member_id, m.member_code, m.full_name AS name, m.member_type AS reader_type', 'm.id']
            : ['b.id AS book_id, b.title AS book_name, c.title AS category_name', 'b.id'];
        $items = Database::all(
            "SELECT {$group[0]}, COUNT(*) AS loan_count,
                    SUM(l.returned_on IS NULL) AS borrowing_count,
                    COALESCE(SUM(l.returned_on > l.due_on), 0) AS late_return_count,
                    MAX(l.lent_on) AS last_lent_on
               " . LoanBook::from() . ' JOIN categories c ON c.id = b.category_id
              WHERE ' . implode(' AND ', $where) . " GROUP BY {$group[1]} ORDER BY loan_count DESC, last_lent_on DESC, {$group[1]}",
            $values,
        );
        foreach ($items as &$item) {
            $item['borrowing_count'] = (int) $item['borrowing_count'];
            $item['late_return_count'] = (int) $item['late_return_count'];
        }
        return [200, ['items' => $items, 'total' => count($items)]];
    }
}
