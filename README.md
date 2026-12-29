# LibraryManagementSystem

A web app for a small school library. Every physical copy is tracked, the lending desk works from barcodes, readers can queue for books that are out, and the librarian sees what needs attention. The interface is in Vietnamese.

![Lending desk](docs/screenshots/lend.png)

## What it does

**At the desk**

- Scan a reader card, scan the books, confirm once, print the slip
- Scan returned books one after another; record wear, damage or loss; get told when to set a copy aside for the next reader
- Look up a card, a copy or a title from the top bar
- Use a keyboard-style scanner, the camera, or type the code

**Collection**

- Only the librarian decides whether an account is a teacher or a student; anyone registering gets a student account
- Copies with barcode, shelf, condition, maintenance, loss, withdrawal and history
- Barcode labels and reader cards on A4 label sheets or a label roll
- Search by title, author, ISBN, keyword, shelf or copy code, with or without Vietnamese accents

**Readers**

- Public catalogue with availability, expected return date and similar books
- Reservations with a queue, a 48-hour pickup window and in-app notices
- Password reset through a single-use link that the librarian sends on request
- Current loans, renewal, history and [suggestions](docs/recommendations.md) based on past reading

**Oversight**

- Dashboard over any date range, CSV and XLSX reports, an activity log
- Lending rules editable in the app (defaults: students 5 books for 14 days, teachers 10 for 30, one renewal of 7 days)

One copy cannot be lent twice: the desk locks what it changes and the database enforces it. Changing a password signs the account out elsewhere.

## Screenshots

| Dashboard | Return with a reader waiting |
| --- | --- |
| ![Dashboard](docs/screenshots/dashboard.png) | ![Return](docs/screenshots/return.png) |

| Book details | Reader home |
| --- | --- |
| ![Book details](docs/screenshots/catalog.png) | ![Reader home](docs/screenshots/reader-home.png) |

<img src="docs/screenshots/reader-mobile.png" alt="Reader's loans on a phone" width="260">

## Run it

With Docker:

```sh
cp .env.example .env    # set DB_PASSWORD; for demo data also SEED_DEMO=1 and DEMO_PASSWORD
docker compose up -d --build --wait
```

Open <http://localhost:8080>.

Without Docker you need PHP 8.0 or later (`pdo_mysql`, `mbstring`, `fileinfo`, `openssl`), Node.js 20 or later and MariaDB.

```sh
cp api/.env.example api/.env    # set the database connection and DEMO_PASSWORD
php db/install.php
php -S 127.0.0.1:8000 -t api/public api/public/index.php
```

In a second terminal, then open <http://localhost:5173>:

```sh
npm ci --prefix web
npm run dev --prefix web
```

Demo accounts are `admin001` (librarian) and `minh.anh@example.com` (reader), both with your `DEMO_PASSWORD`. The demo library has about a hundred books and a year of loans. All its people, books, publishers and ISBN-like numbers are invented.

## Built with

Vue 3, Vue Router and Vite; a PHP JSON API using PDO, with no framework or Composer packages; MariaDB; Node's test runner and Playwright.

## Documentation

- [Installing and running](docs/operations.md): Docker, settings, upgrades, scheduled jobs, scanning
- [Architecture](docs/architecture.md) and [database](docs/database.md)
- [Book suggestions](docs/recommendations.md): how they work and how they were measured
- [Performance](docs/performance.md): load test with 5,000 titles
- [Public demo](docs/demo.md): demo mode and hosting options
- [Dashboard figures](docs/metrics.md)

## Tests

The tests create their own databases (names starting with `library_`) using the connection in `api/.env`.

```sh
npm ci --prefix web
npm exec --prefix web -- playwright install chromium
php tests/rules.php
node --test tests/api.test.mjs
node --test tests/library.test.mjs
node --test tests/security.test.mjs
node --test tests/account-security.test.mjs
node --test tests/upgrade.test.mjs
node --test tests/e2e.test.mjs
```

One password reset test reads InnoDB's lock tables, so a database user other than root also needs the `PROCESS` privilege.

Set `PHP_BIN` if `php` is not on your `PATH`, and `MYSQL` and `MYSQLDUMP` for the upgrade test if those programs are not.

## Credits and licence

The idea comes from a library system first built as a team project with [DangTAnh](https://github.com/DangTAnh), [anhzxje](https://github.com/anhzxje) and others. This repository is a separate implementation with its own database design, server code and tests, and includes none of that project's source code or history.

Fonts and libraries shipped to the browser are listed with their licences in [third-party notices](web/public/third-party-notices.txt).

No licence has been chosen for the project itself, so the code is not offered for reuse.
