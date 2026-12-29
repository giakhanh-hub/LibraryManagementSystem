<?php
declare(strict_types=1);

namespace Library;

final class Page
{
    /**
     * With $key, the page of ids is picked first and only those rows are read in full. Worth it when
     * $select is costly and the order needs a sort. $from must then end in its WHERE clause.
     */
    public static function of(string $select, string $from, array $values, string $order, callable $shape, ?int $limit = null, ?string $key = null): array
    {
        $limit ??= ($_GET['limit'] ?? '') === '20' ? 20 : 10;
        $total = (int) Database::value("SELECT COUNT(*) $from", $values);
        $page = max(1, min(Request::positive($_GET['page'] ?? null) ?? 1, max(1, (int) ceil($total / $limit))));
        $slice = "ORDER BY $order LIMIT $limit OFFSET " . (($page - 1) * $limit);
        if ($key === null) {
            $items = Database::all("SELECT $select $from $slice", $values);
        } else {
            $ids = implode(', ', array_map('intval', array_column(Database::all("SELECT $key AS id $from $slice", $values), 'id')));
            $items = $ids === '' ? [] : Database::all("SELECT $select $from AND $key IN ($ids) ORDER BY FIELD($key, $ids)", $values);
        }
        return ['items' => array_map($shape, $items), 'total' => $total, 'page' => $page, 'limit' => $limit,
            'total_pages' => max(1, (int) ceil($total / $limit))];
    }
}
