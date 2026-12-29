<?php
declare(strict_types=1);

namespace Library;

final class Settings
{
    public const RANGES = ['hold_hours' => [1, 240], 'max_reservations' => [0, 20], 'due_soon_days' => [1, 14]];

    public static function get(string $name): int
    {
        return (int) Database::value('SELECT value FROM settings WHERE name = ?', [$name]);
    }
}
