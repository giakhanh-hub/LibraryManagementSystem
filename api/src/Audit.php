<?php
declare(strict_types=1);

namespace Library;

/** Activity log. Never pass passwords, tokens or session ids in $details. */
final class Audit
{
    /** @var ?array{0: string, 1: ?int, 2: ?string} type, id, name */
    private static ?array $actor = null;

    public static function actor(?array $user): void
    {
        self::$actor = $user === null ? null
            : [$user['role'] === 'admin' ? 'staff' : 'member', $user['id'], $user['username'] ?? $user['name']];
    }

    public static function record(string $action, ?string $type = null, ?int $id = null, array $details = [], string $outcome = 'ok'): void
    {
        [$actorType, $actorId, $actorName] = self::$actor ?? [PHP_SAPI === 'cli' ? 'system' : 'guest', null, null];
        $text = $details === [] ? null : mb_substr((string) json_encode($details, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES), 0, 1000);
        Database::insert('audit_log', [
            'actor_type' => $actorType, 'actor_id' => $actorId, 'actor_name' => $actorName, 'action' => $action,
            'target_type' => $type, 'target_id' => $id, 'outcome' => $outcome, 'details' => $text,
        ]);
    }
}
