# Book suggestions

Suggestions are content-based and computed on the server from the library's own tables. No external service is called and no reader data leaves the machine.

## Where they appear

- **Similar books** on a book's detail view, for everyone.
- **Home page** of a signed-in reader, based on what they have borrowed or reserved.

Each suggestion carries a short reason: same author, same category, or close content to a named title.

## How a book is described

Every title that has a copy in circulation becomes a vector of weighted terms:

| Field | Weight | Terms |
| --- | --- | --- |
| author | 4 | the whole name, as one term |
| keywords | 3 | words and neighbouring word pairs |
| category | 3 | the whole name, as one term |
| title | 2 | words and neighbouring word pairs |
| description | 1 | words and neighbouring word pairs |

Text is lowercased and Vietnamese accents are removed. Word pairs matter because most Vietnamese words have two syllables. A short stop-word list drops very common syllables.

## Scoring

For term `t` in book `d`, with `N` books and `df(t)` books containing the term:

```
tf(t, d)     = sum of the weights of the fields where t occurs, once per occurrence
idf(t)       = ln((1 + N) / (1 + df(t))) + 1
w(t, d)      = tf(t, d) * idf(t)            then each vector is scaled to length 1
score(a, b)  = sum over shared terms of w(t, a) * w(t, b)     (cosine similarity)
```

A reader's profile is the sum of the vectors of the 20 titles they touched most recently, scaled to length 1. Candidates are ranked by their score against the profile; ties go to the lower id. Scores under 0.05 are ignored, and nothing the reader has already borrowed or reserved is suggested.

## When there is little to go on

- A new reader gets the most borrowed titles.
- If fewer than six books match, the list is topped up with popular titles, then with the newest ones.
- A book with no keywords or description is still matched on title, author and category.

## Checking the results

`tests/rules.php` checks ordering, exclusion, the empty catalogue and accent folding. `tests/library.test.mjs` checks the reasons, the new-reader case and that results follow a change to the catalogue.

On the demo catalogue (98 books, 15 categories), 68.9% of the top four similar books share the category of the book they are shown for, against 6.2% for a random pick, and 56.9% share its author. This measures how coherent the lists are, not whether readers like them. The demo borrowing history is randomly generated, so measuring how well it predicts the next loan would say nothing. The category and author are themselves part of the score, which makes these figures favourable.

## Limits

- Words are matched, not meaning: synonyms are not related.
- There is no collaborative filtering; other readers' habits only enter through the popularity fallback.
- The vectors are rebuilt when the catalogue changes and cached in `api/storage/cache`. With about 5,000 titles a request takes a few hundred milliseconds; a much larger catalogue would need a precomputed index.
