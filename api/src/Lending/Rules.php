<?php
declare(strict_types=1);

namespace Library\Lending;

use DateTimeImmutable;

/** Lending rules as pure functions of plain data: no database, no clock. */
final class Rules
{
    public static function addDays(string $date, int $days): string
    {
        return (new DateTimeImmutable($date))->modify("$days days")->format('Y-m-d');
    }

    public static function daysBetween(string $from, string $to): int
    {
        return (int) (new DateTimeImmutable($from))->diff(new DateTimeImmutable($to))->format('%r%a');
    }

    /**
     * Why a loan cannot be made, keyed by form field. Empty when it can.
     *
     * @param ?array $member state, open, overdue
     * @param ?array $policy max_open, loan_days
     * @param ?array $book   available, held (the member already has this title)
     */
    public static function refusals(?array $member, ?array $policy, ?array $book, string $dueOn, string $today): array
    {
        $errors = [];
        if ($member === null) {
            $errors['member_id'] = 'Không tìm thấy người mượn.';
        } elseif ($member['state'] !== 'active') {
            $errors['member_id'] = 'Tài khoản này đang không hoạt động.';
        } elseif ($policy === null) {
            $errors['member_id'] = 'Chưa có quy định mượn cho loại tài khoản này.';
        } elseif ($member['overdue'] > 0) {
            $errors['member_id'] = "Còn {$member['overdue']} sách quá hạn, cần trả trước khi mượn thêm.";
        } elseif ($member['open'] >= $policy['max_open']) {
            $errors['member_id'] = "Đã giữ đủ {$policy['max_open']} cuốn được phép mượn.";
        }

        if ($book === null) {
            $errors['book_id'] = 'Không tìm thấy sách.';
        } elseif ($book['held']) {
            $errors['book_id'] = 'Người này đang giữ một cuốn cùng tên.';
        } elseif ($book['available'] < 1) {
            $errors['book_id'] = 'Sách không còn cuốn nào trong kho.';
        }

        if (preg_match('/^(\d{4})-(\d{2})-(\d{2})$/D', $dueOn, $part) !== 1 || !checkdate((int) $part[2], (int) $part[3], (int) $part[1])) {
            $errors['due_on'] = $dueOn === '' ? 'Chưa chọn hạn trả.' : 'Hạn trả không phải ngày hợp lệ.';
        } elseif ($dueOn <= $today) {
            $errors['due_on'] = 'Hạn trả phải từ ngày mai trở đi.';
        } elseif ($policy !== null && $dueOn > self::addDays($today, $policy['loan_days'])) {
            $errors['due_on'] = "Chỉ được mượn tối đa {$policy['loan_days']} ngày.";
        }
        return $errors;
    }

    /**
     * The due date after one more renewal, or null when the loan may not be renewed.
     *
     * @param array  $loan   due_on, returned_on, renewals
     * @param ?array $policy renewal_days, max_renewals
     */
    public static function renewalDate(array $loan, ?array $policy, string $today): ?string
    {
        if (
            $policy === null || $policy['renewal_days'] < 1 || $loan['returned_on'] !== null
            || $loan['due_on'] < $today || $loan['renewals'] >= $policy['max_renewals']
        ) {
            return null;
        }
        return self::addDays($loan['due_on'], (int) $policy['renewal_days']);
    }

    /** borrowing, overdue, returned or returned_late, with the number of days late. */
    public static function status(string $dueOn, ?string $returnedOn, string $today): array
    {
        $late = max(0, self::daysBetween($dueOn, $returnedOn ?? $today));
        if ($returnedOn === null) {
            return [$late > 0 ? 'overdue' : 'borrowing', $late];
        }
        return [$late > 0 ? 'returned_late' : 'returned', $late];
    }
}
