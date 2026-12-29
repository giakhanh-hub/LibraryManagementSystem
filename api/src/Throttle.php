<?php
declare(strict_types=1);

namespace Library;

/** Counts attempts per bucket in a sliding window. */
final class Throttle
{
    public static function check(string $bucket, int $limit, int $seconds): void
    {
        $count = Database::value(
            'SELECT COUNT(*) FROM throttle WHERE bucket = ? AND at > ?',
            [hash('sha256', $bucket), date('Y-m-d H:i:s', time() - $seconds)],
        );
        if ($count >= $limit) {
            throw new HttpError(429, 'Bạn đã thử quá nhiều lần. Hãy đợi ít phút rồi thử lại.');
        }
    }

    public static function hit(string $bucket): void
    {
        Database::insert('throttle', ['bucket' => hash('sha256', $bucket), 'at' => date('Y-m-d H:i:s')]);
    }

    public static function address(): string
    {
        return $_SERVER['REMOTE_ADDR'] ?? 'cli';
    }
}
