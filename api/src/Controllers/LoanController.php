<?php
declare(strict_types=1);

namespace Library\Controllers;

use Library\Database;
use Library\HttpError;
use Library\Lending\LoanBook;
use Library\Page;
use Library\Request;
use Library\Text;

final class LoanController
{
    private const LOOKUP_LIMIT = 20;

    private static function borrower(array $row): array
    {
        $policy = LoanBook::policy($row['member_type']);
        $counters = LoanBook::counters($row['id']);
        return [
            'id' => $row['id'],
            'member_code' => $row['member_code'],
            'name' => $row['full_name'],
            'type' => $row['member_type'],
            'type_label' => LoanBook::LABELS[$row['member_type']],
            'open_count' => $counters['open'],
            'overdue_count' => $counters['overdue'],
            'max_books' => $policy['max_open'] ?? null,
            'loan_days' => $policy['loan_days'] ?? null,
        ];
    }

    public static function findMembers(Request $request): array
    {
        $like = Database::contains($request->query('q'));
        $from = "FROM members WHERE state = 'active' AND (full_name LIKE ? OR email LIKE ? OR member_code LIKE ?)";
        $values = [$like, $like, $like];
        $result = Page::of('id, member_type, member_code, full_name', $from, $values, 'full_name, id', [self::class, 'borrower'], self::LOOKUP_LIMIT);
        return [200, $result + ['lent_on' => LoanBook::today()]];
    }

    public static function member(Request $request, array $staff, int $id): array
    {
        $row = LoanBook::member($id) ?? throw new HttpError(404, 'Không tìm thấy người mượn.');
        if ($row['state'] !== 'active') {
            throw new HttpError(422, 'Tài khoản này đang không hoạt động.');
        }
        return [200, ['lent_on' => LoanBook::today(), 'member' => self::borrower($row)]];
    }

    public static function findBooks(Request $request): array
    {
        $like = Database::contains($request->query('q'));
        $out = '(SELECT COUNT(*) FROM loans l WHERE l.book_id = b.id AND l.returned_on IS NULL)';
        $from = "FROM books b WHERE (b.title LIKE ? OR b.authors LIKE ? OR b.isbn LIKE ?) AND b.copies > $out";
        $select = "b.id, b.title AS name, b.authors AS author, b.isbn, b.shelf, b.copies AS quantity, b.copies - $out AS available";
        return [200, Page::of($select, $from, [$like, $like, $like], 'b.title, b.id', static fn (array $row): array => $row, self::LOOKUP_LIMIT)];
    }

    public static function lend(Request $request, array $staff): array
    {
        $dryRun = $request->checkOnly();
        $memberId = Request::positive($request->raw('member_id'));
        $bookId = Request::positive($request->raw('book_id'));
        $dueOn = $request->raw('due_on') ?? '';
        $note = $request->raw('note') ?? '';
        HttpError::check([
            'member_id' => $memberId === null ? 'Chưa chọn người mượn.' : null,
            'book_id' => $bookId === null ? 'Chưa chọn sách.' : null,
            'due_on' => is_string($dueOn) ? null : 'Hạn trả không phải ngày hợp lệ.',
            'note' => is_string($note) ? Text::max(trim($note), 500) : 'Ghi chú phải là chữ.',
        ], 'Chưa thể lập phiếu mượn.');
        $note = trim($note) === '' ? null : trim($note);
        $loan = LoanBook::lend($memberId, $bookId, $dueOn, $note, $staff['id'], $dryRun);
        return $dryRun ? [200, $loan] : [201, $loan, 'Đã lập phiếu mượn.'];
    }

    public static function ledger(Request $request): array
    {
        $today = LoanBook::today();
        $where = ['1 = 1'];
        $values = [];
        $book = $request->query('book');
        if ($book !== '') {
            $where[] = '(b.title LIKE ? OR b.isbn LIKE ?)';
            array_push($values, Database::contains($book), Database::contains($book));
        }
        $reader = $request->query('reader');
        if ($reader !== '') {
            $where[] = '(m.member_code LIKE ? OR m.full_name LIKE ? OR m.email LIKE ?)';
            array_push($values, Database::contains($reader), Database::contains($reader), Database::contains($reader));
        }
        $states = [
            'borrowing' => ['(l.returned_on IS NULL AND l.due_on >= ?)', $today],
            'overdue' => ['(l.returned_on IS NULL AND l.due_on < ?)', $today],
            'returned' => ['(l.returned_on IS NOT NULL AND l.lent_on <= ?)', $today],
        ];
        $chosen = array_intersect_key($states, array_flip($request->choices('status')));
        if ($chosen !== []) {
            $where[] = '(' . implode(' OR ', array_column($chosen, 0)) . ')';
            array_push($values, ...array_values(array_column($chosen, 1)));
        }
        $groups = ['1-3' => [1, 3], '4-7' => [4, 7], '8-14' => [8, 14], '15+' => [15, 100000]];
        $group = $groups[$request->query('overdue_group')] ?? null;
        if ($group !== null) {
            $where[] = 'l.returned_on IS NULL AND DATEDIFF(?, l.due_on) BETWEEN ? AND ?';
            array_push($values, $today, ...$group);
        }
        [$from, $to] = self::range($request, null, null);
        if ($from !== null) {
            $where[] = 'l.lent_on >= ?';
            $values[] = $from;
        }
        if ($to !== null) {
            $where[] = 'l.lent_on <= ?';
            $values[] = $to;
        }
        $sql = LoanBook::from() . ' WHERE ' . implode(' AND ', $where);
        return [200, Page::of(LoanBook::columns(), $sql, $values, 'l.due_on, l.id', [LoanBook::class, 'present'])];
    }

    /** The from/to filters of a list, validated. */
    public static function range(Request $request, ?string $defaultFrom, ?string $defaultTo): array
    {
        $from = $request->query('from') ?: $defaultFrom;
        $to = $request->query('to') ?: $defaultTo;
        HttpError::check([
            'from' => $from !== null && !Text::date($from) ? 'Ngày bắt đầu không hợp lệ.' : null,
            'to' => $to !== null && !Text::date($to) ? 'Ngày kết thúc không hợp lệ.' : null,
        ], 'Khoảng ngày chưa đúng.');
        if ($from !== null && $to !== null && $from > $to) {
            $message = 'Ngày bắt đầu không được sau ngày kết thúc.';
            throw new HttpError(422, $message, ['from' => $message]);
        }
        return [$from, $to];
    }

    public static function receive(Request $request, array $staff, int $id): array
    {
        return [200, LoanBook::receive($id, $staff['id']), 'Đã ghi nhận trả sách.'];
    }

    public static function renew(Request $request, array $staff, int $id): array
    {
        return [200, LoanBook::renew($id), 'Đã gia hạn.'];
    }

    public static function mine(Request $request, array $member): array
    {
        $profile = LoanBook::member($member['id']);
        $policy = LoanBook::policy($profile['member_type']);
        $select = 'SELECT ' . LoanBook::columns() . ' ' . LoanBook::from() . ' WHERE l.member_id = ? AND l.returned_on IS NULL ORDER BY l.due_on, l.id';
        $closed = LoanBook::from() . ' WHERE l.member_id = ? AND l.returned_on IS NOT NULL';
        return [200, [
            'summary' => [
                'type_label' => LoanBook::LABELS[$profile['member_type']],
                'open_count' => $profile['open'],
                'max_books' => $policy['max_open'] ?? null,
                'overdue_count' => $profile['overdue'],
                'nearest_due' => $profile['nearest_due'],
            ],
            'open' => array_map([LoanBook::class, 'present'], Database::all($select, [$member['id']])),
            'history' => Page::of(LoanBook::columns(), $closed, [$member['id']], 'l.returned_on DESC, l.id DESC', [LoanBook::class, 'present'], 10),
        ]];
    }

    public static function renewMine(Request $request, array $member, int $id): array
    {
        return [200, LoanBook::renew($id, $member['id']), 'Đã gia hạn.'];
    }
}
