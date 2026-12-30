<?php
declare(strict_types=1);

namespace Library\Controllers;

use Library\Demo;
use Library\Database;
use Library\HttpError;
use Library\Inventory;
use Library\Lending\LoanBook;
use Library\Page;
use Library\Request;
use Library\Text;

final class LoanController
{
    private const LOOKUP_LIMIT = 20;

    public static function borrower(array $row): array
    {
        $policy = LoanBook::policy($row['member_type']);
        $counters = LoanBook::counters($row['id']);
        return [
            'id' => $row['id'],
            'card' => MemberController::card($row['id']),
            'member_code' => $row['member_code'],
            'name' => $row['full_name'],
            'state' => $row['state'],
            'type' => $row['member_type'],
            'type_label' => LoanBook::LABELS[$row['member_type']],
            'open_count' => $counters['open'],
            'overdue_count' => $counters['overdue'],
            'max_books' => $policy['max_open'] ?? null,
            'loan_days' => $policy['loan_days'] ?? null,
            'holds' => Database::all(
                "SELECT r.book_id, b.title AS book_name, c.barcode, r.expires_at FROM reservations r
                   JOIN books b ON b.id = r.book_id JOIN book_copies c ON c.id = r.copy_id
                  WHERE r.member_id = ? AND r.state = 'ready' ORDER BY r.expires_at",
                [$row['id']],
            ),
        ];
    }

    public static function findMembers(Request $request): array
    {
        $values = [];
        $match = Text::matching(['full_name', 'email', 'member_code'], $request->query('q'), $values);
        $from = "FROM members WHERE state = 'active' AND $match";
        $result = Page::of('id, member_type, member_code, full_name, state', $from, $values, 'full_name, id', [self::class, 'borrower'], self::LOOKUP_LIMIT);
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

    public static function lend(Request $request, array $staff): array
    {
        $dryRun = $request->checkOnly();
        $memberId = Request::positive($request->raw('member_id'));
        $copyIds = $request->raw('copy_ids');
        $valid = is_array($copyIds) && $copyIds !== [] && count($copyIds) <= 20
            && count(array_filter($copyIds, static fn ($id): bool => Request::positive($id) !== null)) === count($copyIds);
        $dueOn = $request->raw('due_on') ?? '';
        $note = $request->raw('note') ?? '';
        $key = $request->raw('request_id');
        HttpError::check([
            'member_id' => $memberId === null ? 'Chưa chọn người mượn.' : null,
            'copy_ids' => !$valid ? 'Chưa chọn bản sách nào.' : (count(array_unique($copyIds)) !== count($copyIds) ? 'Một bản được chọn hai lần.' : null),
            'due_on' => is_string($dueOn) ? null : 'Hạn trả không phải ngày hợp lệ.',
            'note' => is_string($note) ? Text::max(trim($note), 500) : 'Ghi chú phải là chữ.',
            'request_id' => $key === null || (is_string($key) && preg_match('/^[A-Za-z0-9-]{8,64}$/D', $key)) ? null : 'Mã yêu cầu không hợp lệ.',
        ], 'Chưa thể lập phiếu mượn.');
        $note = trim($note) === '' ? null : trim($note);
        $loan = LoanBook::lend($memberId, array_map('intval', $copyIds), $dueOn, Demo::text($note), $staff['id'], $dryRun, $key);
        return $dryRun ? [200, $loan] : [201, $loan, 'Đã lập phiếu mượn.'];
    }

    /** For the return desk: which open loan belongs to the scanned copy. */
    public static function lookupReturn(Request $request): array
    {
        $code = $request->query('code', 40);
        $copy = Inventory::byCode($code) ?? throw new HttpError(404, "Không có bản sách nào mang mã “{$code}”.");
        $select = 'SELECT ' . LoanBook::columns() . ' ' . LoanBook::from();
        $loan = $copy['loan_id'] === null ? null : LoanBook::find($copy['loan_id']);
        // old loans without a copy on record: the librarian picks which one this is
        $candidates = $loan !== null || $copy['state'] !== 'available' ? [] : Database::all(
            "$select WHERE l.book_id = ? AND l.copy_id IS NULL AND l.returned_on IS NULL ORDER BY l.due_on, l.id",
            [$copy['book_id']],
        );
        if ($loan === null && $candidates === []) {
            throw new HttpError(409, "Bản {$copy['copy_code']} không có phiếu mượn nào đang mở.");
        }
        return [200, ['copy' => $copy, 'loan' => $loan, 'candidates' => array_map([LoanBook::class, 'present'], $candidates)]];
    }

    /** @return array{0: string, 1: array} */
    public static function filter(Request $request): array
    {
        $today = LoanBook::today();
        $where = ['1 = 1'];
        $values = [];
        $book = $request->query('book');
        if ($book !== '') {
            $where[] = Text::matching(['b.title', 'b.isbn', 'c.copy_code', 'c.barcode'], $book, $values);
        }
        $reader = $request->query('reader');
        if ($reader !== '') {
            $where[] = Text::matching(['m.member_code', 'm.full_name', 'm.email'], $reader, $values);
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
        return [implode(' AND ', $where), $values];
    }

    public static function ledger(Request $request): array
    {
        [$where, $values] = self::filter($request);
        return [200, Page::of(LoanBook::columns(), LoanBook::from() . " WHERE $where", $values, 'l.due_on, l.id', [LoanBook::class, 'present'], null, 'l.id')];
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
        $result = $request->raw('condition') ?? 'good';
        $note = $request->text('note');
        $copy = $request->raw('copy_id');
        HttpError::check([
            'condition' => in_array($result, LoanBook::RETURNS, true) ? null : 'Tình trạng khi trả không hợp lệ.',
            'note' => ($result === 'damaged' || $result === 'lost') ? Text::required($note, 500, 'ghi chú về sự cố') : Text::max($note, 500),
            'copy_id' => $copy === null || Request::positive($copy) !== null ? null : 'Bản sách không hợp lệ.',
        ], 'Chưa thể ghi nhận trả sách.');
        $loan = LoanBook::receive($id, $staff['id'], $result, Demo::text($note) ?: null, $copy === null ? null : (int) $copy);
        return [200, $loan, 'Đã ghi nhận trả sách.'];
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
                'card' => MemberController::card($member['id']),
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
