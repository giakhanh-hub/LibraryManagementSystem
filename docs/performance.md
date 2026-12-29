# Performance

Measured on 30 December 2026 with the Docker Compose stack on one laptop. These figures describe this setup; they are not a capacity claim for a server.

## Reproducing

Use a separate Compose project so that no real data is touched. Set `DB_PASSWORD`, `SEED_DEMO=1` and `DEMO_PASSWORD` in `.env`, then:

```sh
export WEB_PORT=8090 APP_URL=http://localhost:8090
docker compose -p library-bench up -d --build --wait
docker compose -p library-bench exec -T db sh -c 'mariadb -u"$MARIADB_USER" -p"$MARIADB_PASSWORD" "$MARIADB_DATABASE"' < bench/scale.sql
DEMO_PASSWORD=... BENCH_URL=http://localhost:8090 node bench/load.mjs
```

`bench/scale.sql` multiplies the demo data to 4,998 titles, 14,484 copies and 63,933 loans. Run it once, on a freshly seeded database. The load test lends and returns books.

## Setup

| Part | Value |
| --- | --- |
| Processor | Intel Core i5-1155G7, 4 cores, 8 threads |
| Memory and disk | 16 GB, NVMe SSD |
| Host | Windows 11 Home, "Balanced" power plan |
| Docker | Engine 29.10.2 in Docker Desktop's Linux VM, 8 CPUs, 7.65 GB |
| API | PHP 8.4 on Apache (prefork), OPcache on |
| Database | MariaDB 10.11 with the image's default settings |
| Front | nginx |
| Load generator | `bench/load.mjs` on Node 24, on the same machine |

## Method

Each virtual user holds a reader session and a librarian session and sends one request after another with no pause, so the number of users is the number of requests in flight, not a number of people. After a 15 second warm-up, every level runs for 30 seconds. A request counts as an error if it fails or returns a status outside 2xx. Percentiles are over individual requests.

| Request | Share |
| --- | --- |
| Catalogue page | 20% |
| Catalogue search | 15% |
| Book detail | 15% |
| Similar books | 10% |
| My loans | 8% |
| Scan a copy | 7% |
| Recommendations, dashboard, overdue ledger, book list search, lend then return | 5% each |

## Results

Two consecutive runs, shown as first / second.

| Concurrent users | Requests/s | p50 ms | p95 ms | p99 ms | Errors |
| --- | --- | --- | --- | --- | --- |
| 1 | 19.1 / 19.4 | 14 / 14 | 182 / 168 | 276 / 243 | 0.0 / 0.0% |
| 5 | 40.4 / 39.5 | 42 / 40 | 378 / 401 | 503 / 520 | 0.0 / 0.0% |
| 10 | 43.4 / 39.5 | 90 / 109 | 728 / 793 | 999 / 1014 | 0.0 / 0.0% |
| 25 | 55.6 / 44.5 | 184 / 228 | 1530 / 1839 | 1947 / 2383 | 0.0 / 0.0% |
| 50 | 51.7 / 49.0 | 412 / 401 | 3116 / 3459 | 4520 / 4969 | 0.0 / 0.0% |

Per request at 10 concurrent users:

| Request | p50 ms | p95 ms | p99 ms |
| --- | --- | --- | --- |
| Recommendations | 646 / 680 | 1189 / 1129 | 1209 / 1180 |
| Dashboard | 560 / 653 | 978 / 1023 | 1122 / 1059 |
| Similar books | 533 / 611 | 951 / 978 | 1094 / 1010 |
| Book list search | 383 / 387 | 709 / 591 | 855 / 1009 |
| Catalogue search | 365 / 416 | 614 / 677 | 857 / 814 |
| My loans | 84 / 93 | 187 / 248 | 208 / 295 |
| Return | 59 / 86 | 173 / 206 | 193 / 220 |
| Catalogue page | 57 / 74 | 147 / 172 | 238 / 247 |
| Overdue ledger | 39 / 48 | 129 / 125 | 156 / 194 |
| Lend | 60 / 96 | 117 / 241 | 160 / 309 |
| Book detail | 39 / 51 | 100 / 116 | 177 / 184 |
| Scan a copy | 32 / 42 | 96 / 113 | 164 / 189 |

## Reading the results

- Throughput stops rising somewhere between 5 and 25 users, at roughly 40 to 55 requests per second for this mix. Past that, extra requests wait and latency grows. Nothing failed.
- The database is the busiest part. Sampled during a run, it averaged 2.8 CPUs (peak 5.5) and the API 1.9 (peak 3.5); nginx was negligible.
- Suggestions are heavy because each request reads every title and loads a 7 MB file of vectors. Searches are heavy because they match with `LIKE '%...%'`, which cannot use an index.
- At the size of the demo catalogue none of this is noticeable. A library with many thousands of titles and many simultaneous users would want cached suggestions and a full-text index first.

## One change made from these measurements

The dashboard's "most borrowed" and "least borrowed" lists joined every title to the loan table. Counting the period's loans first returns the same rows: the two queries went from 107 ms and 124 ms to 50 ms and 39 ms. The dashboard's median at 10 users was 1132 ms in a run before the change and 492 to 653 ms in three runs after it.

## How far to trust this

Runs on this laptop differ by tens of percent. The first run straight after rebuilding the images was slower than the two reported here (p95 669 ms at 5 users). Unrelated containers were also running on the host. The load generator shares the processor with the system it measures.
