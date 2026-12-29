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

Text is lowercased and Vietnamese accents are removed, whether they were typed as one character or as separate marks. Word pairs matter because most Vietnamese words have two syllables; a pair never crosses punctuation, so neighbouring keywords are not joined. A short stop-word list drops very common syllables from the single words.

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

`tests/rules.php` checks ordering, exclusion, the empty catalogue, accent folding and word pairs. `tests/library.test.mjs` checks the reasons, the new-reader case and that results follow a change to the catalogue.

### Offline measurement

```sh
php bench/recommendations.php
```

The demo borrowing history is randomly generated, so predicting the next loan from it would measure nothing. Instead, a label is left out of the vectors and we count how often the top four similar books still share it. "Diversity" is one minus the mean similarity between the books of one list. The figures below are for the demo catalogue: 96 books in circulation, 15 categories, 24 authors, all invented, 72 with keywords.

A random pick shares the category 6.1% of the time and the author 3.4%.

| Fields used | Same category | Same author | Diversity | Authors per list of 4 | Catalogue shown | Lists under 4 |
| --- | --- | --- | --- | --- | --- | --- |
| all (as the app does) | 67.2% | 56.0% | 0.86 | 2.47 | 100% | 0 |
| without category | **57.1%** | 52.4% | 0.87 | 2.56 | 99% | 2 |
| without author | 53.3% | **34.2%** | 0.87 | 2.97 | 96% | 1 |
| text only | **43.1%** | **33.4%** | 0.88 | 2.98 | 96% | 9 |
| new record: title, author, category | 77.9% | 77.1% | 0.85 | 1.84 | 100% | 0 |
| title only | 20.5% | 14.1% | 0.95 | 3.43 | 97% | 25 |

Bold figures are held out: the label was not part of the input. The others are partly circular.

A new reader, simulated by taking a few books of one subject as their history, with the category left out:

| Books borrowed | Of 6 suggestions, same subject | Random pick | Authors among the 6 |
| --- | --- | --- | --- |
| 1 | 45.5% | 6.1% | 3.78 |
| 3 | 42.4% | 4.1% | 4.16 |
| 5 | 35.2% | 3.2% | 4.49 |

The share falls with a longer history partly because books already read cannot be suggested again, which leaves fewer of the subject.

What this shows: the text alone places books near others of their subject far more often than chance, and lists are not dominated by one author. What it does not show: whether readers would borrow the suggestions. That needs real borrowing data and, ideally, a comparison in use.

## Limits

- Words are matched, not meaning: synonyms are not related.
- There is no collaborative filtering; other readers' habits only enter through the popularity fallback.
- The vectors are rebuilt when the catalogue changes and cached in `api/storage/cache`. With about 5,000 titles a request takes a few hundred milliseconds; a much larger catalogue would need a precomputed index.
