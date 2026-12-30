<?php
declare(strict_types=1);

namespace Library;

use Library\Controllers\BookController;
use Throwable;

final class SemanticSearch
{
    /** Returns null when disabled, unavailable or warming up. No reader fields leave PHP. */
    public static function search(Request $request): ?array
    {
        $query = $request->query('q', 300);
        if ($query === '') return null;
        $url = Config::get('SEMANTIC_URL');
        $key = Config::get('SEMANTIC_KEY');
        if ($url === '' || $key === '') return null;
        // counted only when a model call would follow
        Throttle::take('semantic:' . Throttle::address(), max(1, (int) Config::get('SEMANTIC_RATE_LIMIT', '20')), 60);
        try {
            $books = Database::all("SELECT b.id, b.title, b.authors AS author, c.title AS category,
                COALESCE(b.keywords, '') AS keywords, COALESCE(b.summary, '') AS summary
                FROM books b JOIN categories c ON c.id=b.category_id
                WHERE EXISTS (SELECT 1 FROM book_copies x WHERE x.book_id=b.id AND x.service='in_service') ORDER BY b.id LIMIT 10001");
            if (count($books) > 10000) return null;
            $body = json_encode(['query' => $query, 'books' => $books], JSON_THROW_ON_ERROR);
            $context = stream_context_create(['http' => ['method' => 'POST', 'timeout' => 3,
                'header' => "Content-Type: application/json\r\nX-Semantic-Key: $key\r\nConnection: close\r\n",
                'content' => $body, 'ignore_errors' => true, 'follow_location' => 0]]);
            $raw = @file_get_contents(rtrim($url, '/') . '/search', false, $context, 0, 2000000);
            if ($raw === false || !preg_match('/^HTTP\/\S+ 200 /', $http_response_header[0] ?? '')) return null;
            $response = json_decode($raw, true, 512, JSON_THROW_ON_ERROR);
            if (!isset($response['items']) || !is_array($response['items'])) return null;
            $known = array_fill_keys(array_column($books, 'id'), true);
            $ids = [];
            foreach ($response['items'] as $item) {
                $id = Request::positive($item['id'] ?? null);
                if ($id === null || !isset($known[$id])) return null;
                $ids[$id] = $id;
            }
            // Validated on the evaluation set: preserve exact keyword matches, then semantic recall.
            [$keywordWhere, $keywordValues] = BookController::filter($request, ($_GET['available'] ?? '') === '1' ? ['available'] : []);
            $keywordIds = array_column(Database::all('SELECT b.id ' . BookController::FROM . " WHERE $keywordWhere
                AND EXISTS (SELECT 1 FROM book_copies x WHERE x.book_id=b.id AND x.service='in_service') ORDER BY b.id DESC LIMIT 20", $keywordValues), 'id');
            $ids = array_unique(array_merge($keywordIds, array_values($ids)));
            $old = $_GET;
            try {
                unset($_GET['q']);
                [$where, $values] = BookController::filter($request, ($_GET['available'] ?? '') === '1' ? ['available'] : []);
            } finally { $_GET = $old; }
            $idList = implode(',', $ids) ?: '0';
            $where .= " AND b.id IN ($idList) AND EXISTS (SELECT 1 FROM book_copies x WHERE x.book_id=b.id AND x.service='in_service')";
            $result = Page::of(BookController::select(), BookController::FROM . " WHERE $where", $values,
                "FIELD(b.id,$idList)", [BookController::class, 'present'], null, 'b.id');
            return $result + ['categories' => Database::all('SELECT id, title AS name FROM categories ORDER BY position, title'), 'search_mode' => 'semantic'];
        } catch (Throwable $error) {
            error_log('semantic_search_unavailable');
            return null;
        }
    }
}
