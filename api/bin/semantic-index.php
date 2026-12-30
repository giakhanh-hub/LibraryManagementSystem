<?php
/** Rebuild/warmup command, sends only public catalogue fields. */
declare(strict_types=1);
require __DIR__ . '/../src/bootstrap.php';
$books = Library\Database::all("SELECT b.id,b.title,b.authors AS author,c.title AS category,COALESCE(b.keywords,'') AS keywords,COALESCE(b.summary,'') AS summary FROM books b JOIN categories c ON c.id=b.category_id WHERE EXISTS(SELECT 1 FROM book_copies x WHERE x.book_id=b.id AND x.service='in_service') ORDER BY b.id");
$key = Library\Config::get('SEMANTIC_KEY');
$url = Library\Config::get('SEMANTIC_URL');
if (!$key || !$url) { fwrite(STDERR, "Configure SEMANTIC_URL and SEMANTIC_KEY.\n"); exit(1); }
$context = stream_context_create(['http' => ['method' => 'POST', 'timeout' => 300,
    'header' => "Content-Type: application/json\r\nX-Semantic-Key: $key\r\n",
    'content' => json_encode(['books' => $books, 'query' => 'sách', 'rebuild' => in_array('--rebuild', $argv, true)], JSON_THROW_ON_ERROR)]]);
$result = @file_get_contents(rtrim($url, '/') . '/search', false, $context);
if ($result === false) { fwrite(STDERR, "Index unavailable.\n"); exit(1); }
echo 'Indexed catalogue: ' . count($books) . " titles\n";
