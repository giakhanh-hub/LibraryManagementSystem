<?php
declare(strict_types=1);

namespace Library;

/** Counts attempts per bucket in a sliding window. */
final class Throttle
{
    /**
     * Records the attempt first and counts afterwards, so parallel requests cannot all
     * slip under the limit. Returns the row, for release() when the attempt should not count.
     */
    public static function take(string $bucket, int $limit, int $seconds): int
    {
        $key = hash('sha256', $bucket);
        $id = Database::insert('throttle', ['bucket' => $key, 'at' => date('Y-m-d H:i:s')]);
        $count = Database::value(
            'SELECT COUNT(*) FROM throttle WHERE bucket = ? AND at > ? AND id <= ?',
            [$key, date('Y-m-d H:i:s', time() - $seconds), $id],
        );
        if ($count > $limit) {
            self::release($id);
            throw new HttpError(429, 'Bạn đã thử quá nhiều lần. Hãy đợi ít phút rồi thử lại.');
        }
        return $id;
    }

    public static function release(int ...$ids): void
    {
        foreach ($ids as $id) {
            Database::run('DELETE FROM throttle WHERE id = ?', [$id]);
        }
    }

    public static function address(): string
    {
        return $_SERVER['REMOTE_ADDR'] ?? 'cli';
    }
}
