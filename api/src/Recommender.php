<?php
declare(strict_types=1);

namespace Library;

/**
 * Content-based suggestions: each book is a TF-IDF vector over its title, authors,
 * category, keywords and description; books are compared by cosine similarity.
 * See docs/recommendations.md.
 */
final class Recommender
{
    /** Part of the cache key: raise it when terms or weighting change. */
    public const VERSION = 2;

    public const WEIGHTS = ['title' => 2, 'keywords' => 3, 'author' => 4, 'category' => 3, 'summary' => 1];

    private const STOP = ['va', 'cua', 'la', 'cho', 'trong', 'mot', 'nhung', 'cac', 'voi', 've', 'tu', 'den', 'khi', 'nguoi', 'co', 'khong',
        'the', 'nao', 'de', 'o', 'ra', 'len', 'qua', 'theo', 'nay', 'do', 'duoc', 'ban', 'cach', 'nhu', 'moi', 'hon'];

    public static function fold(string $text): string
    {
        $text = mb_strtolower($text);
        foreach (['a' => 'àáảãạăằắẳẵặâầấẩẫậ', 'e' => 'èéẻẽẹêềếểễệ', 'i' => 'ìíỉĩị', 'o' => 'òóỏõọôồốổỗộơờớởỡợ',
            'u' => 'ùúủũụưừứửữự', 'y' => 'ỳýỷỹỵ', 'd' => 'đ'] as $plain => $marked) {
            $text = (string) preg_replace("/[$marked]/u", $plain, $text);
        }
        // marks typed separately from their letter
        return (string) preg_replace('/\p{M}+/u', '', $text);
    }

    /** Words and neighbouring pairs: most Vietnamese words are two syllables. */
    public static function terms(string $text): array
    {
        $terms = [];
        // a pair never crosses punctuation, so two keywords in a list stay apart
        foreach (preg_split('/[^\p{L}\p{M}\p{N}\s]+/u', self::fold($text)) ?: [] as $phrase) {
            preg_match_all('/[\p{L}\p{N}]+/u', $phrase, $match);
            $words = $match[0];
            foreach ($words as $i => $word) {
                if (mb_strlen($word) > 1 && !in_array($word, self::STOP, true)) {
                    $terms[] = $word;
                }
                if ($i > 0) {
                    $terms[] = "{$words[$i - 1]}_$word";
                }
            }
        }
        return $terms;
    }

    /**
     * @param array $books id => [title, author, category, keywords, summary]
     * @return array id => term => weight, each vector of length 1
     */
    public static function vectors(array $books): array
    {
        $counts = [];
        $seen = [];
        foreach ($books as $id => $book) {
            $tf = [];
            foreach (self::WEIGHTS as $field => $weight) {
                $value = (string) ($book[$field] ?? '');
                // the whole author and category names also count as one term each
                $terms = $field === 'author' || $field === 'category'
                    ? ($value === '' ? [] : ["$field:" . self::fold($value)]) : self::terms($value);
                foreach ($terms as $term) {
                    $tf[$term] = ($tf[$term] ?? 0) + $weight;
                }
            }
            $counts[$id] = $tf;
            foreach ($tf as $term => $unused) {
                $seen[$term] = ($seen[$term] ?? 0) + 1;
            }
        }
        $total = count($books);
        $vectors = [];
        foreach ($counts as $id => $tf) {
            $vector = [];
            foreach ($tf as $term => $count) {
                $vector[$term] = $count * (log((1 + $total) / (1 + $seen[$term])) + 1);
            }
            $vectors[$id] = self::normalise($vector);
        }
        return $vectors;
    }

    private static function normalise(array $vector): array
    {
        $length = sqrt(array_sum(array_map(static fn (float $v): float => $v * $v, $vector)));
        return $length > 0 ? array_map(static fn (float $v): float => $v / $length, $vector) : [];
    }

    public static function similarity(array $a, array $b): float
    {
        if (count($a) > count($b)) {
            [$a, $b] = [$b, $a];
        }
        $sum = 0.0;
        foreach ($a as $term => $value) {
            $sum += $value * ($b[$term] ?? 0.0);
        }
        return $sum;
    }

    /**
     * Ranks candidates against the books a reader already knows.
     *
     * @param int[] $known  ids the profile is built from
     * @param int[] $skip   further ids never to suggest
     * @return array{id: int, score: float, like: int}[] best first; "like" is the closest known book
     */
    public static function rank(array $vectors, array $known, int $limit = 6, float $minimum = 0.05, array $skip = []): array
    {
        $profile = [];
        foreach ($known as $id) {
            foreach ($vectors[$id] ?? [] as $term => $value) {
                $profile[$term] = ($profile[$term] ?? 0) + $value;
            }
        }
        $profile = self::normalise($profile);
        $skip = array_flip([...$known, ...$skip]);
        $scores = [];
        foreach ($vectors as $id => $vector) {
            if (!isset($skip[$id]) && ($score = self::similarity($profile, $vector)) >= $minimum) {
                $scores[$id] = round($score, 4);
            }
        }
        $ids = array_keys($scores);
        usort($ids, static fn (int $a, int $b): int => [$scores[$b], $a] <=> [$scores[$a], $b]);
        $ranked = [];
        foreach (array_slice($ids, 0, $limit) as $id) {
            $like = 0;
            $best = -1.0;
            foreach ($known as $other) {
                $close = self::similarity($vectors[$other] ?? [], $vectors[$id]);
                if ($close > $best) {
                    [$like, $best] = [$other, $close];
                }
            }
            $ranked[] = ['id' => $id, 'score' => $scores[$id], 'like' => $like];
        }
        return $ranked;
    }
}
