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
use Library\Settings;
use Library\Spreadsheet;
use Library\Text;

/** Dashboard, borrowing history, exports and the activity log. */
final class ReportController
{
    /**
     * Figures as of now, plus activity within from..to (default: the last 30 days).
     * The meaning of each number is written in docs/metrics.md.
     */
    public static function dashboard(Request $request): array
    {
        $today = LoanBook::today();
        [$from, $to] = LoanController::range($request, date('Y-m-d', strtotime('-29 days')), $today);
        $soon = Settings::get('due_soon_days');
        $now = Database::one(
            "SELECT (SELECT COUNT(*) FROM books) AS titles,
                (SELECT COUNT(*) FROM book_copies WHERE service <> 'withdrawn') AS copies,
                " . Inventory::FREE_TOTAL . " AS available,
                (SELECT COUNT(*) FROM loans WHERE returned_on IS NULL) AS borrowed,
                (SELECT COUNT(*) FROM loans WHERE returned_on IS NULL AND due_on < ?) AS overdue,
                (SELECT COUNT(*) FROM loans WHERE returned_on IS NULL AND due_on BETWEEN ? AND ? + INTERVAL $soon DAY) AS due_soon,
                (SELECT COUNT(*) FROM book_copies WHERE service IN ('maintenance', 'lost')) AS damaged_or_lost,
                (SELECT COUNT(*) FROM reservations WHERE state IN ('waiting', 'ready')) AS reservations",
            [$today, $today, $today],
        );
        $period = Database::one(
            'SELECT (SELECT COUNT(*) FROM loans WHERE lent_on BETWEEN ? AND ?) AS loans,
                (SELECT COUNT(DISTINCT member_id) FROM loans WHERE lent_on BETWEEN ? AND ?) AS active_members,
                COUNT(*) AS returns, COALESCE(SUM(returned_on > due_on), 0) AS late_returns
               FROM loans WHERE returned_on BETWEEN ? AND ? AND outcome <> \'lost\'',
            [$from, $to, $from, $to, $from, $to],
        );
        $now = array_map('intval', $now);
        $period = array_map('intval', $period);

        // one point per day up to two months, then per month
        $daily = strtotime($to) - strtotime($from) <= 62 * 86400;
        $format = $daily ? '%Y-%m-%d' : '%Y-%m';
        $series = [];
        for ($day = strtotime($daily ? $from : substr($from, 0, 8) . '01'); $day <= strtotime($to) && count($series) < 400; $day = strtotime($daily ? '+1 day' : '+1 month', $day)) {
            $series[date($daily ? 'Y-m-d' : 'Y-m', $day)] = ['label' => date($daily ? 'Y-m-d' : 'Y-m', $day), 'loans' => 0, 'returns' => 0];
        }
        foreach (['lent_on' => 'loans', 'returned_on' => 'returns'] as $column => $key) {
            $extra = $column === 'returned_on' ? "AND outcome <> 'lost'" : '';
            foreach (Database::all(
                "SELECT DATE_FORMAT($column, '$format') AS label, COUNT(*) AS n FROM loans WHERE $column BETWEEN ? AND ? $extra GROUP BY label",
                [$from, $to],
            ) as $row) {
                if (isset($series[$row['label']])) {
                    $series[$row['label']][$key] = $row['n'];
                }
            }
        }

        $late = Database::all(
            'SELECT ' . LoanBook::columns() . ' ' . LoanBook::from()
            . ' WHERE l.returned_on IS NULL AND l.due_on < ? ORDER BY l.due_on, l.id LIMIT 5',
            [$today],
        );
        return [200, ['today' => $today, 'due_soon_days' => $soon, 'from' => $from, 'to' => $to, 'granularity' => $daily ? 'day' : 'month']
            + $now + $period + [
                'late_rate' => $period['returns'] > 0 ? round(100 * $period['late_returns'] / $period['returns'], 1) : null,
                'series' => array_values($series),
                'top_books' => Database::all(
                    'SELECT b.id, b.title AS name, COUNT(*) AS loans FROM loans l JOIN books b ON b.id = l.book_id
                      WHERE l.lent_on BETWEEN ? AND ? GROUP BY b.id ORDER BY loans DESC, b.title LIMIT 8', [$from, $to]),
                // count the period's loans once, then attach them to every title in circulation
                'idle_books' => Database::all(
                    "SELECT b.id, b.title AS name, COALESCE(n.loans, 0) AS loans FROM books b
                       LEFT JOIN (SELECT book_id, COUNT(*) AS loans FROM loans WHERE lent_on BETWEEN ? AND ? GROUP BY book_id) n ON n.book_id = b.id
                      WHERE EXISTS (SELECT 1 FROM book_copies x WHERE x.book_id = b.id AND x.service = 'in_service')
                      ORDER BY loans, b.title LIMIT 8", [$from, $to]),
                'categories' => Database::all(
                    'SELECT c.title AS name, COUNT(l.id) AS loans FROM categories c
                       JOIN books b ON b.category_id = c.id JOIN loans l ON l.book_id = b.id AND l.lent_on BETWEEN ? AND ?
                      GROUP BY c.id ORDER BY loans DESC, c.title LIMIT 8', [$from, $to]),
                'demand' => Database::all(
                    "SELECT b.id, b.title AS name, COUNT(r.id) AS waiting,
                        (SELECT COUNT(*) FROM book_copies x WHERE x.book_id = b.id AND x.service = 'in_service') AS copies
                       FROM reservations r JOIN books b ON b.id = r.book_id
                      WHERE r.state = 'waiting' GROUP BY b.id ORDER BY waiting DESC, b.title LIMIT 8"),
                'longest_overdue' => array_map([LoanBook::class, 'present'], $late),
            ]];
    }

    /** @return array{0: string, 1: array} */
    private static function historyFilter(Request $request): array
    {
        $today = LoanBook::today();
        [$year, $month, $day] = array_map('intval', explode('-', $today));
        $lastDay = (int) date('t', mktime(0, 0, 0, $month, 1, $year - 1));
        [$from, $to] = LoanController::range($request, sprintf('%04d-%02d-%02d', $year - 1, $month, min($day, $lastDay)), $today);
        $where = ['l.lent_on BETWEEN ? AND ?'];
        $values = [$from, $to];
        $book = $request->query('book');
        if ($book !== '') {
            $where[] = Text::matching(['b.title', 'b.isbn'], $book, $values);
        }
        $reader = $request->query('reader');
        if ($reader !== '') {
            $where[] = Text::matching(['m.member_code', 'm.full_name'], $reader, $values);
        }
        return [implode(' AND ', $where), $values];
    }

    /** Loans grouped by book or by member, or the individual loans of one of them. */
    public static function history(Request $request): array
    {
        [$where, $values] = self::historyFilter($request);
        foreach (['book_id' => 'l.book_id', 'member_id' => 'l.member_id'] as $key => $column) {
            $id = Request::positive($_GET[$key] ?? null);
            if ($id !== null) {
                $rows = Database::all(
                    'SELECT ' . LoanBook::columns() . ' ' . LoanBook::from() . " WHERE $where AND $column = ? ORDER BY l.lent_on DESC, l.id DESC",
                    [...$values, $id],
                );
                return [200, ['items' => array_map([LoanBook::class, 'present'], $rows), 'total' => count($rows)]];
            }
        }
        $byMember = ($_GET['mode'] ?? '') === 'reader';
        $group = $byMember
            ? ['m.id AS member_id, m.member_code, m.full_name AS name, m.member_type AS reader_type', 'm.id']
            : ['b.id AS book_id, b.title AS book_name, cat.title AS category_name', 'b.id'];
        $from = LoanBook::from() . " JOIN categories cat ON cat.id = b.category_id WHERE $where";
        $total = (int) Database::value("SELECT COUNT(DISTINCT {$group[1]}) $from", $values);
        $pages = max(1, (int) ceil($total / 20));
        $page = min(Request::positive($_GET['page'] ?? null) ?? 1, $pages);
        $offset = ($page - 1) * 20;
        $items = Database::all(
            "SELECT {$group[0]}, COUNT(*) AS loan_count,
                    SUM(l.returned_on IS NULL) AS borrowing_count,
                    COALESCE(SUM(l.returned_on > l.due_on), 0) AS late_return_count,
                    MAX(l.lent_on) AS last_lent_on
               $from GROUP BY {$group[1]} ORDER BY loan_count DESC, last_lent_on DESC, {$group[1]} LIMIT 20 OFFSET $offset",
            $values,
        );
        foreach ($items as &$item) {
            $item['borrowing_count'] = (int) $item['borrowing_count'];
            $item['late_return_count'] = (int) $item['late_return_count'];
        }
        return [200, ['items' => $items, 'total' => $total, 'page' => $page, 'limit' => 20, 'total_pages' => $pages]];
    }

    /**
     * One report as [file name, header, rows]. Filters are the same as on the matching screen.
     * Only the listed columns leave the database: no emails, hashes or tokens.
     */
    private static function table(string $name, Request $request): array
    {
        $states = ['available' => 'Có sẵn', 'on_loan' => 'Đang mượn', 'on_hold' => 'Đang giữ',
            'maintenance' => 'Bảo trì', 'lost' => 'Mất', 'withdrawn' => 'Ngừng lưu thông'];
        $conditions = ['unknown' => 'Chưa kiểm tra', 'good' => 'Tốt', 'worn' => 'Cũ', 'damaged' => 'Hư hỏng'];
        $limit = ' LIMIT 20000';

        if ($name === 'catalogue' || $name === 'stock') {
            [$where, $values] = BookController::filter($request, $request->choices('status'));
            $rows = Database::all('SELECT ' . BookController::select() . ' ' . BookController::FROM . " WHERE $where ORDER BY b.title, b.id$limit", $values);
            if ($name === 'catalogue') {
                return ['danh-muc-sach', ['Tên sách', 'Tác giả', 'Thể loại', 'ISBN', 'Nhà xuất bản', 'Năm', 'Vị trí'], array_map(static fn ($r) =>
                    [$r['name'], $r['author'], $r['category_name'], (string) $r['isbn'], (string) $r['publisher'], $r['year'] ?? '', (string) $r['shelves']], $rows)];
            }
            return ['ton-kho', ['Tên sách', 'Số bản', 'Đang mượn', 'Còn trên kệ', 'Đang chờ'], array_map(static fn ($r) =>
                [$r['name'], $r['quantity'], $r['borrowing'], (int) $r['available'], $r['waiting']], $rows)];
        }
        if ($name === 'copies' || $name === 'damaged') {
            [$where, $values] = CopyController::filter($request);
            if ($name === 'damaged') {
                $where .= " AND (c.service IN ('maintenance', 'lost') OR c.item_condition = 'damaged')";
            }
            $rows = Database::all('SELECT ' . Inventory::select() . ' ' . Inventory::from() . " WHERE $where ORDER BY c.book_id, c.copy_code$limit", $values);
            return [$name === 'copies' ? 'ban-sao' : 'mat-hong', ['Mã bản sao', 'Mã vạch', 'Tên sách', 'Vị trí', 'Ngày nhập', 'Tình trạng', 'Trạng thái', 'Ghi chú'],
                array_map(static fn ($r) => [$r['copy_code'], $r['barcode'], $r['book_name'], (string) $r['shelf'], (string) $r['acquired_on'],
                    $conditions[$r['condition']], $states[$r['state']], (string) $r['note']], $rows)];
        }
        if (in_array($name, ['open-loans', 'overdue', 'transactions'], true)) {
            [$where, $values] = LoanController::filter($request);
            if ($name !== 'transactions') {
                $where .= ' AND l.returned_on IS NULL' . ($name === 'overdue' ? ' AND l.due_on < ?' : '');
                if ($name === 'overdue') {
                    $values[] = LoanBook::today();
                }
            }
            $rows = Database::all('SELECT ' . LoanBook::columns() . ' ' . LoanBook::from() . " WHERE $where ORDER BY l.lent_on, l.id$limit", $values);
            $labels = ['borrowing' => 'Đang mượn', 'overdue' => 'Quá hạn', 'returned' => 'Đã trả', 'returned_late' => 'Trả muộn', 'lost' => 'Mất'];
            $files = ['open-loans' => 'dang-muon', 'overdue' => 'qua-han', 'transactions' => 'giao-dich'];
            return [$files[$name], ['Sách', 'Mã bản sao', 'Mã bạn đọc', 'Bạn đọc', 'Ngày mượn', 'Hạn trả', 'Ngày trả', 'Gia hạn', 'Tình trạng'],
                array_map(static function ($r) use ($labels) {
                    $r = LoanBook::present($r);
                    return [$r['book_name'], (string) $r['copy_code'], (string) $r['member_code'], $r['reader_name'], $r['lent_on'], $r['due_on'],
                        (string) $r['returned_on'], $r['renewals'], $labels[$r['status']]];
                }, $rows)];
        }
        if ($name === 'reservations') {
            $rows = Database::all(
                "SELECT b.title, SUM(r.state = 'waiting') AS waiting, SUM(r.state = 'ready') AS ready, SUM(r.state = 'collected') AS collected,
                        SUM(r.state = 'cancelled') AS cancelled, SUM(r.state = 'expired') AS expired, COUNT(*) AS total
                   FROM reservations r JOIN books b ON b.id = r.book_id GROUP BY b.id ORDER BY total DESC, b.title$limit");
            return ['dat-truoc', ['Tên sách', 'Đang chờ', 'Đang giữ', 'Đã nhận', 'Đã hủy', 'Hết hạn', 'Tổng'],
                array_map(static fn ($r) => [$r['title'], (int) $r['waiting'], (int) $r['ready'], (int) $r['collected'],
                    (int) $r['cancelled'], (int) $r['expired'], $r['total']], $rows)];
        }
        throw new HttpError(404, 'Không có báo cáo này.');
    }

    public static function export(Request $request): array
    {
        $name = (string) ($_GET['name'] ?? '');
        $format = ($_GET['format'] ?? 'csv') === 'xlsx' ? 'xlsx' : 'csv';
        [$file, $header, $rows] = self::table($name, $request);
        Audit::record('report.export', null, null, ['report' => $name, 'format' => $format, 'rows' => count($rows)]);
        $content = $format === 'xlsx' ? Spreadsheet::xlsx($header, $rows) : Spreadsheet::csv($header, $rows);
        $type = $format === 'xlsx' ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' : 'text/csv; charset=utf-8';
        return [200, ['download' => ["$file-" . date('Ymd') . ".$format", $type, $content]]];
    }

    public static function audit(Request $request): array
    {
        $where = ['1 = 1'];
        $values = [];
        $action = $request->query('action');
        if ($action !== '') {
            $where[] = 'action LIKE ?';
            $values[] = addcslashes($action, '\\%_') . '%';
        }
        $keyword = $request->query('q');
        if ($keyword !== '') {
            $where[] = Text::matching(['actor_name', 'details'], $keyword, $values);
        }
        [$from, $to] = LoanController::range($request, null, null);
        if ($from !== null) {
            $where[] = 'happened_at >= ?';
            $values[] = "$from 00:00:00";
        }
        if ($to !== null) {
            $where[] = 'happened_at <= ?';
            $values[] = "$to 23:59:59";
        }
        return [200, Page::of('id, happened_at, actor_type, actor_name, action, target_type, target_id, outcome, details',
            'FROM audit_log WHERE ' . implode(' AND ', $where), $values, 'happened_at DESC, id DESC', static fn (array $row): array => $row, 20)];
    }

    /** The borrowing rules, readable by anyone. */
    public static function rules(): array
    {
        return self::settings();
    }

    public static function settings(): array
    {
        return [200, [
            'policies' => Database::all('SELECT * FROM lending_policies ORDER BY member_type'),
            'settings' => array_map('intval', array_column(Database::all('SELECT name, value FROM settings'), 'value', 'name')),
        ]];
    }

    public static function saveSettings(Request $request): array
    {
        $policies = $request->raw('policies');
        $settings = $request->raw('settings');
        $ranges = ['max_open' => [1, 50], 'loan_days' => [1, 365], 'renewal_days' => [0, 90], 'max_renewals' => [0, 10]];
        $errors = [];
        $number = static fn (mixed $v, array $range): bool => (is_int($v) || (is_string($v) && ctype_digit($v))) && $v >= $range[0] && $v <= $range[1];
        foreach (['teacher', 'student'] as $type) {
            foreach ($ranges as $field => $range) {
                if (!$number($policies[$type][$field] ?? null, $range)) {
                    $errors["$type.$field"] = "Nhập từ {$range[0]} đến {$range[1]}.";
                }
            }
        }
        foreach (\Library\Settings::RANGES as $name => $range) {
            if (!$number($settings[$name] ?? null, $range)) {
                $errors[$name] = "Nhập từ {$range[0]} đến {$range[1]}.";
            }
        }
        HttpError::check($errors);
        Database::transaction(static function () use ($policies, $settings, $ranges): void {
            foreach (['teacher', 'student'] as $type) {
                $values = array_map(static fn (string $field): int => (int) $policies[$type][$field], array_keys($ranges));
                Database::run('UPDATE lending_policies SET max_open = ?, loan_days = ?, renewal_days = ?, max_renewals = ? WHERE member_type = ?', [...$values, $type]);
            }
            foreach (array_keys(\Library\Settings::RANGES) as $name) {
                Database::run('UPDATE settings SET value = ? WHERE name = ?', [(int) $settings[$name], $name]);
            }
            Audit::record('policy.update', null, null, ['policies' => $policies, 'settings' => $settings]);
        });
        return [200, null, 'Đã lưu quy định.'];
    }
}
