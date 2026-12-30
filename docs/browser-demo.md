# Browser demo

The browser demo is the same Vue application as the full stack, built so that it needs no server. Data is kept in IndexedDB, the business rules run in JavaScript, and search by meaning runs the embedding model inside the page. It is meant for trying the screens, not for running a library.

## How it fits together

```
Vue screens ── services/api.js ─┬─ full stack:  fetch ──► PHP API ──► MariaDB ──► Python service
                                └─ demo build:  web/src/demo ──► IndexedDB ──► model in a Web Worker
```

The mode is chosen when the front end is built. `npm run build` talks to the PHP API and contains none of the demo code; `npm run build:demo` (or `VITE_APP_MODE=demo`) answers the same requests in the browser, with the same status codes, messages, field errors and pagination.

| Path | Contents |
| --- | --- |
| `web/src/demo/routes/` | One handler per API route, ported from the PHP controllers |
| `web/src/demo/domain/` | Lending, reservation and copy rules |
| `web/src/demo/store.js` | IndexedDB: one transaction per request, versioned schema |
| `web/src/demo/jobs.js` | Expired holds and reminders |
| `web/src/demo/semantic/` | The model, its worker and the precomputed catalogue vectors |
| `web/src/demo/seed.json` | Sample data, exported from the same seed as the full stack |

## What works

- Catalogue with keyword and meaning search, similar books and recommendations
- Books, individual copies, categories and reader accounts
- Lending, returns, renewals, reservations and the waiting queue, with the lending rules enforced
- Lost and damaged copies, overdue days, notifications, dashboard, history and activity log
- Barcode input by keyboard scanner or camera, label and slip printing
- CSV and XLSX reports
- Two roles, switched from the account menu, and a button that restores the sample data

## What is simulated or missing

| Full stack | Browser demo |
| --- | --- |
| Accounts with hashed passwords, sessions, CSRF tokens, rate limits | Two fixed demo accounts. Passwords typed into forms are checked and then thrown away |
| Permissions enforced by the server | The same checks run in the page. Anyone can bypass them with developer tools, on their own copy of the data |
| Registration, activation and password reset by email | Unavailable, and the screens say so. No email is ever sent |
| Scheduler every 15 minutes | Due work runs when the page is opened and before requests |
| One database shared by everyone | Each browser has its own. Nothing is synchronised between people or devices |

Changes survive reloading and closing the tab. They are lost when the browser's site data is cleared, and some browsers remove it by themselves (Safari does after seven days without a visit). Private windows may refuse to store anything, in which case the demo says it cannot run.

Dates in the sample data are relative to the first visit. Someone returning more than a week later finds every date moved forward by the time away, so loans are not all months overdue.

## Search by meaning

The demo uses the model of the full stack, `intfloat/multilingual-e5-small` at revision `614241f6…`, in its published int8 ONNX form, with `onnxruntime-web` on the CPU (WebAssembly, one thread). Text prefixes, mean pooling, normalisation, the 512-token limit and the threshold of 0.875 are the same as in the Python service.

- Nothing is loaded until the first search by meaning.
- That search downloads about 135 MB from huggingface.co (model 118 MB, tokenizer 17 MB) with a progress line, then keeps it in the browser's cache. The files are checked against their SHA-256 before use. The runtime itself (15 MB, 4 MB compressed) is served by the site.
- The vectors of the sample books are precomputed. A book added or edited in the demo is embedded in the browser.
- If the browser is unsupported, reports under 2 GB of memory, has data saving on, or the model fails or stalls for 45 seconds, the catalogue falls back to keyword search and says so.

### Measured results

The same catalogue of 96 titles and the same queries as in [search by meaning](semantic-search.md), compared with the recorded results of the Python service. The threshold was not tuned on the independent queries.

Independent set, 61 queries:

| | Precision@5 | Recall@5 | MRR | NDCG@5 | Irrelevant queries answered with nothing |
| --- | --- | --- | --- | --- | --- |
| Keyword (both) | 0.094 | 0.323 | 0.354 | 0.335 | 10/10 |
| Meaning only, Python | 0.055 | 0.190 | 0.255 | 0.213 | 10/10 |
| Meaning only, browser | 0.055 | 0.184 | 0.235 | 0.204 | 10/10 |
| Combined, Python | 0.114 | 0.365 | 0.433 | 0.393 | 10/10 |
| Combined, browser | 0.110 | 0.356 | 0.413 | 0.381 | 10/10 |

The browser returned the same five books in the same order as Python for 57 of 61 queries on meaning alone and 58 of 61 combined. It is close to the server, not identical: the int8 model scores a few books just above or below the threshold. On the 16 development queries the combined results are the same. A threshold of 0.86 scored higher there but answered a query that should match nothing, so the server's value was kept.

Speed, on one Windows laptop (8 threads, 16 GB of memory):

| | Time |
| --- | --- |
| First search with the files already downloaded | about 2 s |
| Later searches | about 0.1 s |
| Embedding one query (Node, same runtime), median and 95th percentile | 9 ms and 13 ms |

Not measured: memory use inside a browser, phones, older computers, Safari and Firefox. Download time depends on the connection.

To repeat the comparison, put `model.onnx`, `tokenizer.json` and `tokenizer_config.json` of that revision in a folder and run:

```sh
node semantic/evaluate_browser.mjs <folder> semantic/queries-eval.json docs/semantic-search-results-independent.json
```

## Run it locally

```sh
cd web
npm ci
npm run dev:demo      # development server
npm run build:demo    # production build in web/dist
npm run preview
```

## Deploy to Vercel

The demo is a static site, so it fits the Hobby plan, which is free and meant for personal, non-commercial use. The model is downloaded from Hugging Face by the visitor's browser and does not count against the site's traffic.

1. On vercel.com, sign in with GitHub, choose **Add New → Project** and import the repository.
2. Set **Root Directory** to `web`. Leave the other settings as they are: `web/vercel.json` sets the build command, the output folder and the security headers.
3. No environment variables are needed. Press **Deploy**.
4. Open the address, sign in with one of the role buttons, and try one search by meaning.

The build reads the sample book covers from `db/demo/covers`, outside the root directory. Vercel includes such files by default; if the build cannot find them, turn on **Include files outside the root directory** in the project settings.

Vercel builds the default branch on import, so the demo has to be there, or the production branch has to be changed in the project settings. The published copy was uploaded with `vercel deploy --prod` from a clean clone, so a push does not update it.

The browser tests can check a published copy:

```sh
DEMO_URL=https://library-management-demo-peach.vercel.app DEMO_MODEL=1 node --test tests/demo/e2e.test.mjs
```

To put the full stack behind Vercel instead, see [deployment](deployment.md).

## Refresh the sample data

After a change to the seed, with PHP and a scratch MariaDB configured as for the tests:

```sh
node db/demo/export-browser-seed.mjs
node db/demo/embed-browser-seed.mjs <folder with the model files>
```

Raise `version` in the export script when stored data from an earlier version would no longer make sense; visitors are then given the new data and told why.

## Tests

```sh
node --test tests/demo/adapter.test.mjs   # storage, reset, several tabs, returning visitors, search fallback
node --test tests/demo/parity.test.mjs    # same requests to PHP and to the demo, same answers (needs MariaDB)
node --test tests/demo/e2e.test.mjs       # the production build in a browser, with the deployment's headers
```

`DEMO_BROWSER=chrome` or `msedge` uses an installed browser. `DEMO_MODEL=1` adds the test with the real model, which downloads it; `DEMO_MODEL_DIR` uses files already on disk.
