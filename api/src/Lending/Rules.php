<?php
declare(strict_types=1);

namespace Library\Lending;

use DateTimeImmutable;

/** No database or clock here, so it is easy to test. */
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
     * Errors by form field, empty if the loan is allowed.
     *
     * @param ?array $member state, open, overdue
     * @param ?array $policy max_open, loan_days
     * @param array  $items  one per scanned copy: book_id, title, state, mine (held for this member),
     *                       held (member already has this title), stock (free copies of the title)
     */
    public static function refusals(?array $member, ?array $policy, array $items, string $dueOn, string $today): array
    {
        $errors = [];
        $count = count($items);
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
        } elseif ($member['open'] + $count > $policy['max_open']) {
            $left = $policy['max_open'] - $member['open'];
            $errors['member_id'] = "Chỉ còn mượn thêm được $left cuốn, đang chọn $count.";
        }

        $titles = [];
        foreach ($items as $item) {
            $problem = null;
            if (!in_array($item['state'], ['available', 'on_hold'], true)) {
                $problem = match ($item['state']) {
                    'on_loan' => 'đang được người khác mượn',
                    'maintenance' => 'đang bảo trì',
                    'lost' => 'đã ghi nhận mất',
                    default => 'đã ngừng lưu thông',
                };
            } elseif ($item['state'] === 'on_hold' && !$item['mine']) {
                $problem = 'đang giữ cho người đặt trước';
            } elseif ($item['held'] || isset($titles[$item['book_id']])) {
                $problem = 'trùng tên sách người này đang mượn';
            } elseif (!$item['mine'] && $item['stock'] < 1) {
                $problem = 'không còn bản nào để cho mượn';
            }
            $titles[$item['book_id']] = true;
            if ($problem !== null) {
                $errors['copy_ids'] = "“{$item['title']}” $problem.";
                break;
            }
        }
        if ($count === 0) {
            $errors['copy_ids'] = 'Chưa chọn bản sách nào.';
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
     * Why a loan cannot be renewed, or null if it can.
     *
     * @param array  $loan   due_on, returned_on, renewals
     * @param ?array $policy renewal_days, max_renewals
     */
    public static function renewalRefusal(array $loan, ?array $policy, string $today, bool $active = true, int $waiting = 0): ?string
    {
        return match (true) {
            $loan['returned_on'] !== null => 'Sách đã được trả.',
            $loan['due_on'] < $today => 'Phiếu đã quá hạn.',
            $policy === null || $policy['renewal_days'] < 1 || $loan['renewals'] >= $policy['max_renewals'] => 'Đã hết lượt gia hạn.',
            !$active => 'Tài khoản đang không hoạt động.',
            $waiting > 0 => 'Có người đang chờ cuốn này.',
            default => null,
        };
    }

    public static function renewalDate(array $loan, ?array $policy, string $today, bool $active = true, int $waiting = 0): ?string
    {
        return self::renewalRefusal($loan, $policy, $today, $active, $waiting) === null
            ? self::addDays($loan['due_on'], (int) $policy['renewal_days'])
            : null;
    }

    /** @return array{0: string, 1: int} status, days late */
    public static function status(string $dueOn, ?string $returnedOn, string $today): array
    {
        $late = max(0, self::daysBetween($dueOn, $returnedOn ?? $today));
        if ($returnedOn === null) {
            return [$late > 0 ? 'overdue' : 'borrowing', $late];
        }
        return [$late > 0 ? 'returned_late' : 'returned', $late];
    }
}
