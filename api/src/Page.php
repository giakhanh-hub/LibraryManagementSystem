<?php
declare(strict_types=1);

namespace Library;

final class Page
{
    public static function of(string $select, string $from, array $values, string $order, callable $shape, ?int $limit = null): array
    {
        $limit ??= ($_GET['limit'] ?? '') === '20' ? 20 : 10;
        $total = (int) Database::value("SELECT COUNT(*) $from", $values);
        $page = max(1, min(Request::positive($_GET['page'] ?? null) ?? 1, max(1, (int) ceil($total / $limit))));
        $offset = ($page - 1) * $limit;
        $items = Database::all("SELECT $select $from ORDER BY $order LIMIT $limit OFFSET $offset", $values);
        return ['items' => array_map($shape, $items), 'total' => $total, 'page' => $page, 'limit' => $limit,
            'total_pages' => max(1, (int) ceil($total / $limit))];
    }
}
