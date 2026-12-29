<?php
// Measures the "similar books" suggestions on the catalogue in the configured database.
//   php bench/recommendations.php
// A label is left out of the vectors, then we count how often suggestions still share it.
// Method and limits: docs/recommendations.md.
declare(strict_types=1);

require __DIR__ . '/../api/src/bootstrap.php';

use Library\Database;
use Library\Recommender;

const TOP = 4;

$books = [];
foreach (Database::all(
    "SELECT b.id, b.title, b.authors AS author, c.title AS category, b.keywords, b.summary FROM books b
       JOIN categories c ON c.id = b.category_id
      WHERE EXISTS (SELECT 1 FROM book_copies x WHERE x.book_id = b.id AND x.service = 'in_service')",
) as $row) {
    $books[$row['id']] = $row;
}
$count = count($books);
if ($count < 10) {
    exit("Too few books to measure.\n");
}
$full = Recommender::vectors($books);
$categories = array_count_values(array_column($books, 'category'));
$authors = array_count_values(array_column($books, 'author'));

// what a random pick would score, for comparison
$randomCategory = $randomAuthor = 0.0;
foreach ($books as $book) {
    $randomCategory += ($categories[$book['category']] - 1) / ($count - 1);
    $randomAuthor += ($authors[$book['author']] - 1) / ($count - 1);
}

$measure = static function (array $fields) use ($books, $full, $count): array {
    $visible = array_map(static fn (array $book): array => array_intersect_key($book, array_flip($fields)), $books);
    $vectors = Recommender::vectors($visible);
    $slots = $category = $author = $short = 0;
    $distinctCategories = $distinctAuthors = $spread = 0.0;
    $lists = 0;
    $shown = [];
    foreach ($books as $id => $book) {
        $ids = array_column(Recommender::rank($vectors, [$id], TOP), 'id');
        $short += count($ids) < TOP ? 1 : 0;
        foreach ($ids as $other) {
            $slots++;
            $shown[$other] = true;
            $category += $books[$other]['category'] === $book['category'] ? 1 : 0;
            $author += $books[$other]['author'] === $book['author'] ? 1 : 0;
        }
        if (count($ids) < 2) {
            continue;
        }
        $lists++;
        $distinctCategories += count(array_unique(array_map(static fn (int $i) => $books[$i]['category'], $ids)));
        $distinctAuthors += count(array_unique(array_map(static fn (int $i) => $books[$i]['author'], $ids)));
        // diversity: 1 - mean similarity between the books of one list, on the full description
        $sum = 0.0;
        $pairs = 0;
        foreach ($ids as $i => $a) {
            foreach (array_slice($ids, $i + 1) as $b) {
                $sum += Recommender::similarity($full[$a], $full[$b]);
                $pairs++;
            }
        }
        $spread += 1 - $sum / $pairs;
    }
    return [
        'category' => 100 * $category / max(1, $slots), 'author' => 100 * $author / max(1, $slots),
        'diversity' => $spread / max(1, $lists), 'categories' => $distinctCategories / max(1, $lists),
        'authors' => $distinctAuthors / max(1, $lists), 'coverage' => 100 * count($shown) / $count, 'short' => $short,
    ];
};

printf("%d books, %d categories, %d authors; %d with keywords, %d with a description\n\n",
    $count, count($categories), count($authors),
    count(array_filter($books, static fn (array $b): bool => trim((string) $b['keywords']) !== '')),
    count(array_filter($books, static fn (array $b): bool => trim((string) $b['summary']) !== '')));
printf("Random pick: same category %.1f%%, same author %.1f%%\n\n", 100 * $randomCategory / $count, 100 * $randomAuthor / $count);
echo "| Fields used | Same category | Same author | Diversity | Categories per list | Authors per list | Catalogue shown | Lists under " . TOP . " |\n";
echo "| --- | --- | --- | --- | --- | --- | --- | --- |\n";
foreach ([
    'all (as the app does)' => ['title', 'author', 'category', 'keywords', 'summary'],
    'without category' => ['title', 'author', 'keywords', 'summary'],
    'without author' => ['title', 'category', 'keywords', 'summary'],
    'text only (no category, no author)' => ['title', 'keywords', 'summary'],
    'new record: title, author, category' => ['title', 'author', 'category'],
    'title only' => ['title'],
] as $label => $fields) {
    $r = $measure($fields);
    printf("| %s | %.1f%% | %.1f%% | %.2f | %.2f | %.2f | %.1f%% | %d |\n",
        $label, $r['category'], $r['author'], $r['diversity'], $r['categories'], $r['authors'], $r['coverage'], $r['short']);
}

// a new reader who has borrowed a few books of one subject, with the category kept out of the vectors
$blind = Recommender::vectors(array_map(static fn (array $book): array => array_diff_key($book, ['category' => true]), $books));
$subjects = [];
foreach ($books as $id => $book) {
    $subjects[$book['category']][] = $id;
}
echo "\n| Books borrowed from one subject | Profiles | Of 6 suggestions, same subject | Random pick | Authors among the 6 |\n";
echo "| --- | --- | --- | --- | --- |\n";
foreach ([1, 3, 5] as $size) {
    $profiles = $same = $slots = $distinct = 0;
    $chance = 0.0;
    foreach ($subjects as $subject => $ids) {
        if (count($ids) <= $size) {
            continue;
        }
        // every run of $size consecutive books of the subject is one reader
        foreach ($ids as $start => $unused) {
            $known = array_map(static fn (int $i): int => $ids[($start + $i) % count($ids)], range(0, $size - 1));
            $found = array_column(Recommender::rank($blind, $known, 6), 'id');
            $profiles++;
            $slots += count($found);
            $same += count(array_filter($found, static fn (int $i): bool => $books[$i]['category'] === $subject));
            $distinct += count(array_unique(array_map(static fn (int $i) => $books[$i]['author'], $found)));
            $chance += (count($ids) - $size) / ($count - $size);
        }
    }
    printf("| %d | %d | %.1f%% | %.1f%% | %.2f |\n", $size, $profiles, 100 * $same / max(1, $slots), 100 * $chance / max(1, $profiles), $distinct / max(1, $profiles));
}
