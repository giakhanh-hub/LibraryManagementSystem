# Running the library

## Install

See the steps in the [README](../README.md#getting-started). `php db/install.php` creates the database named by `DB_NAME`; add `--fresh` to drop and rebuild it, or `--no-seed` for an empty library. An empty library has no accounts, so create the first librarian with a hash from `password_hash()`:

```sh
php -r 'echo password_hash("choose-a-password", PASSWORD_DEFAULT), PHP_EOL;'
```

```sql
INSERT INTO staff (username, password_hash) VALUES ('admin001', 'paste-the-hash');
```

## Upgrade an existing database

```sh
php db/migrate.php --backup=library-before.sql
```

The script dumps the database with `mysqldump`, then applies the files in `db/migrations` that have not run yet. Set `MYSQLDUMP` in `api/.env` if the program is not on your `PATH`.

The upgrade turns each title's copy count into that many copies with their own codes. Past loans keep no copy, because nothing records which physical book they were; they are matched when the book comes back or stay as history.

To go back, load the dump into an empty database and run the previous version of the code:

```sh
mysql -u USER -p DB_NAME < library-before.sql
```

## Start and stop

The two development servers in the README stop with `Ctrl+C`. For a real installation, serve `web/dist` (from `npm run build --prefix web`) and point a web server at `api/public`, sending `/api`, `/files` and `/activate` to `index.php`. Nothing else under the project should be reachable from the web. Use HTTPS; the session cookie is then marked secure.

## Scheduled jobs

| Script | How often | What it does |
| --- | --- | --- |
| `api/bin/notify.php` | every 15 minutes | expires uncollected holds, passes copies to the next reader, sends due, overdue and pickup reminders and queued email |
| `api/bin/delete-pending-accounts.php` | hourly | removes accounts never activated |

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
- Labels and cards are printed from the browser as Code 39.
- A USB scanner that types like a keyboard needs no setup: the scan box has focus, and rapid scans are queued. The same box accepts typed codes.
- Camera scanning uses the browser's `BarcodeDetector`, which Chrome on Windows does not provide. The screen then says so and typing or a scanner works as usual.

The application has been tested with keyboard input, not with a physical scanner or a printed label.

## Reports

Catalogue, stock, copies, damaged and lost, current loans, overdue, transaction history and reservations can be downloaded as CSV (UTF-8) or XLSX. Text that a spreadsheet could read as a formula is prefixed with an apostrophe. A file holds at most 20,000 rows.
