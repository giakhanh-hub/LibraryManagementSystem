<?php
declare(strict_types=1);

namespace Library;

/** Return an error message, or null if fine. */
final class Text
{
    public static function required(string $value, int $limit, string $label): ?string
    {
        return $value === '' ? "Chưa nhập $label." : self::max($value, $limit);
    }

    public static function max(string $value, int $limit): ?string
    {
        return mb_strlen($value) > $limit ? "Tối đa $limit ký tự." : null;
    }

    public static function email(string $value): ?string
    {
        if ($value === '') {
            return 'Chưa nhập email.';
        }
        return mb_strlen($value) > 100 || filter_var($value, FILTER_VALIDATE_EMAIL) === false ? 'Địa chỉ email chưa đúng.' : null;
    }

    public static function password(string $value): ?string
    {
        if ($value === '') {
            return 'Chưa nhập mật khẩu.';
        }
        return preg_match('/^(?=.*[A-Za-z])(?=.*\d).{8,32}$/Ds', $value) ? null : 'Mật khẩu dài 8–32 ký tự, gồm cả chữ và số.';
    }

    /** SQL condition matching text in any of the columns, ignoring case and Vietnamese accents. */
    public static function matching(array $columns, string $keyword, array &$values): string
    {
        $parts = [];
        foreach ($columns as $column) {
            $parts[] = "REPLACE(LOWER($column), 'đ', 'd') LIKE ?";
            $values[] = Database::contains(str_replace('đ', 'd', mb_strtolower($keyword)));
        }
        return '(' . implode(' OR ', $parts) . ')';
    }

    public static function date(string $value): bool
    {
        return preg_match('/^(\d{4})-(\d{2})-(\d{2})$/D', $value, $part) === 1 && checkdate((int) $part[2], (int) $part[3], (int) $part[1]);
    }
}
