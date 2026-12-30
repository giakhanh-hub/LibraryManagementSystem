<?php
declare(strict_types=1);

namespace Library;

/** DEMO_MODE=1: a public copy with invented data that visitors share. See docs/demo.md. */
final class Demo
{
    /** Writes a visitor may make. Anything else is refused, including routes added later. */
    private const WRITES = [
        'POST session', 'DELETE session',
        'POST loans', 'POST loans/{id}/return', 'POST loans/{id}/renew', 'POST my-loans/{id}/renew',
        'POST reservations', 'DELETE reservations/{id}', 'DELETE my-reservations/{id}',
        'POST notifications/read-all', 'POST notifications/{id}/read',
    ];

    public static function on(): bool
    {
        return Config::get('DEMO_MODE') === '1';
    }

    public static function allows(string $method, string $route): bool
    {
        return in_array("$method " . preg_replace('#(?<=/)\d+(?=/|$)#', '{id}', $route), self::WRITES, true);
    }

    /** Free text typed by one visitor would be read by the next, so the demo keeps a fixed line instead. */
    public static function text(?string $typed): ?string
    {
        return $typed === null || $typed === '' || !self::on() ? $typed : 'Bản demo không lưu nội dung ghi chú.';
    }

    /** Shown on every screen. DEMO_PASSWORD is public here by design. */
    public static function notice(): array
    {
        return [
            'reset_hours' => max(1, (int) Config::get('DEMO_RESET_HOURS', '6')),
            'librarian' => 'admin001',
            'reader' => 'minh.anh@example.com',
            'password' => Config::get('DEMO_PASSWORD'),
        ];
    }
}
