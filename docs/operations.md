# Running the library

## Install with Docker

You need Docker with Compose. Copy `.env.example` to `.env`, set `DB_PASSWORD`, then:

```sh
docker compose up -d --build --wait
```

Open <http://localhost:8080>. Set `SEED_DEMO=1` and `DEMO_PASSWORD` before the first start to get demo data. Without it the library is empty; create the first librarian with:

```sh
docker compose exec api php /srv/app/api/bin/staff.php admin001
```

| Service | Does |
| --- | --- |
| `web` | serves the client and passes API requests on |
| `api` | PHP on Apache |
| `db` | MariaDB |
| `scheduler` | runs the scheduled jobs below |
| `semantic` | optional embedding service for [search by meaning](semantic-search.md), profile `ai` |
| `setup` | runs before the API: installs into an empty database, or backs up and migrates an older one, then exits |

Data lives in the volumes `database`, `uploads`, `logs` and `backups`; `docker compose down` keeps them. Signed-in sessions do not survive recreating the `api` container.

The site listens on this computer only. To serve other machines, put HTTPS in front, then set `APP_URL` to the public address, `COOKIE_SECURE=1` and, if the proxy is elsewhere, `WEB_BIND`. A proxy in front of `web` also has to be trusted for the visitor's address, as `deploy/nginx-demo.conf` shows; otherwise the sign-in limits treat everyone as one client. For a public demo see [demo](demo.md).

## Install without Docker

Follow [Run it](../README.md#run-it). `php db/install.php` creates the database named by `DB_NAME`; add `--fresh` to drop and rebuild it, or `--no-seed` for an empty library. Then create a librarian, or set a new password for one, with:

```sh
php api/bin/staff.php admin001
```

## Settings

Environment variables, or `api/.env` without Docker (see `api/.env.example`).

| Name | Default | Meaning |
| --- | --- | --- |
| `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASS` | local server, user `root` | database connection |
| `APP_URL`, `API_URL` | `http://localhost:5173`, `:8000` | the only origins allowed to call the API; also used in emails |
| `COOKIE_SECURE` | follows the request | `1` sends the session cookie over HTTPS only |
| `SESSION_IDLE_SECONDS` | 7200 | signed out after this long without use |
| `SESSION_MAX_SECONDS` | 43200 | signed out after this long in any case |
| `MAIL_TRANSPORT` | `file` | `file` writes messages to disk, `smtp` sends them |
| `MAIL_*` | | server, sender and account for `smtp` |
| `SEMANTIC_URL`, `SEMANTIC_KEY` | empty | where the embedding service is and the key shared with it; empty means keyword search only |
| `SEMANTIC_RATE_LIMIT` | 20 | searches by meaning allowed per minute from one address |
| `BATCH_LOG_DIR` | `api/storage/logs` | log of the scheduled jobs |
| `MYSQLDUMP` | `mysqldump` | program used to back up before migrating |

The application's time zone is UTC+7.

## Password reset

A reader asks on the sign-in page; the librarian sends the link from the reader list. The link opens `APP_URL`, works once and expires after an hour, and a newer one replaces it. Only a hash of its token is stored. Locking the account, or changing its password or email, cancels the link.

## Upgrade an existing database

```sh
php db/migrate.php --backup=library-before.sql
```

The script dumps the database with `mysqldump`, then applies the files in `db/migrations` that have not run yet. Set `MYSQLDUMP` in `api/.env` if the program is not on your `PATH`.

The upgrade turns each title's copy count into that many copies with their own codes. Past loans keep no copy, because nothing records which physical book they were; they are matched when the book comes back or stay as history.

Accounts that registered themselves and have no reader code yet become students, since registration used to make them teachers. A librarian can change the type afterwards.

To go back, load the dump into an empty database and run the previous version of the code:

```sh
mysql -u USER -p DB_NAME < library-before.sql
```

## Serving it yourself

For an installation without Docker, serve `web/dist` (from `npm run build --prefix web`) and point a web server at `api/public`, sending `/api`, `/files` and `/activate` to `index.php`. Nothing else under the project should be reachable from the web. Use HTTPS; the session cookie is then marked secure.

## Scheduled jobs

| Script | How often | What it does |
| --- | --- | --- |
| `api/bin/notify.php` | every 15 minutes | expires uncollected holds, passes copies to the next reader, sends due, overdue and pickup reminders and queued email |
| `api/bin/delete-pending-accounts.php` | hourly | removes accounts never activated, old sign-in attempts and expired reset links |

Both can be run by hand and from any directory, and both are safe to run twice at the same time. They write to `api/storage/logs` (or `BATCH_LOG_DIR`). `notify.php` exits with 0 on success, 2 when some email could not be sent and 1 on failure. A message that fails is retried later, at most five times.

On Linux, with `crontab -e`:

```cron
*/15 * * * * /usr/bin/php /var/www/LibraryManagementSystem/api/bin/notify.php
0 * * * * /usr/bin/php /var/www/LibraryManagementSystem/api/bin/delete-pending-accounts.php
```

On Windows, in a Command Prompt:

```bat
schtasks /Create /TN "Library reminders" /SC MINUTE /MO 15 /TR "C:\xampp\php\php.exe C:\LibraryManagementSystem\api\bin\notify.php"
schtasks /Create /TN "Library account cleanup" /SC HOURLY /TR "C:\xampp\php\php.exe C:\LibraryManagementSystem\api\bin\delete-pending-accounts.php"
```

Email is only a second channel: every notice is also shown in the reader's account. With `MAIL_TRANSPORT=file` messages are written to `MAIL_DIR` and nothing is sent.

## Barcodes and scanning

- A copy has a barcode (`C` followed by digits by default) and a reader has a card code (`M` followed by digits). An ISBN identifies a title, not a copy, and the desk says so when one is scanned.
- Labels and cards are printed from the browser as Code 39, on A4 sheets of 21 or 14 labels or a 50 × 30 mm roll. You can start part way down a used sheet. Print at 100% scale.
- A USB scanner that types like a keyboard needs no setup: the scan box has focus, and rapid scans are queued. The same box accepts typed codes.
- The camera button uses the browser's own `BarcodeDetector` where it exists. Chrome and Edge on Windows have none, so there a copy of ZXing served by this site reads the picture. The camera stays on between reads; a label counts again after it has left the view. Browsers allow the camera only over HTTPS or on `localhost`.

Camera reading has been tested in Chromium with a generated video in place of a camera. It has not been tried with a physical camera, a handheld scanner or a printed label.

## Reports

Catalogue, stock, copies, damaged and lost, current loans, overdue, transaction history and reservations can be downloaded as CSV (UTF-8) or XLSX. Text that a spreadsheet could read as a formula is prefixed with an apostrophe. A file holds at most 20,000 rows.
