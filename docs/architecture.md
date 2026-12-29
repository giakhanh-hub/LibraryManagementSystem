# Architecture

## Parts

```mermaid
flowchart LR
  browser["Browser<br>Vue 3 single-page app"]
  subgraph server["Server"]
    web["nginx<br>static files, proxy, security headers"]
    api["PHP JSON API<br>one front controller"]
    jobs["Scheduler<br>reminders, expired holds, mail"]
    db[("MariaDB")]
    files[("Uploads, logs, backups")]
  end
  mail["SMTP server (optional)"]
  browser -- "pages and assets" --> web
  browser -- "/api, /files, /activate" --> web
  web --> api
  api --> db
  api --> files
  jobs --> db
  jobs --> mail
```

This is the Docker Compose layout. For development, the Vite server replaces nginx for the client and PHP's built-in server runs the API.

## A request

1. `api/public/index.php` hands every request to `Application`.
2. The origin is checked, the session is loaded, and a write needs the CSRF token.
3. `Application::table()` lists every route with the role it needs. The router applies the role before the controller runs.
4. Controllers validate input and call the lending rules in `api/src/Lending`. All SQL uses prepared statements.
5. Answers have one shape: `message`, `data`, `errors`.

## Keeping the desk consistent

- Lending, returning and reserving run in transactions that lock the rows they depend on. A deadlock is retried.
- The database itself allows one open loan and one hold per copy, through unique keys on generated columns.
- A lending request carries an id. Sending it twice returns the first slip instead of making a second loan.
- How many copies are free is always counted from the copies, loans and holds; it is never stored.

## Sessions

A session ends after 2 hours without use or 12 hours in total. It records which password it was opened with, so changing or resetting the password ends the other sessions of that account.

A forgotten password is reset through a mailed link: a random 32-byte token, of which the database keeps only the SHA-256 hash, valid once and for one hour.

## Where things are

| Path | Contents |
| --- | --- |
| `api/public` | the only directory a web server should expose |
| `api/src` | routing, sessions, controllers, lending rules, suggestions |
| `api/bin` | scheduled jobs and the librarian account tool |
| `db` | schema, migrations, installer, demo data |
| `web/src` | pages, components and the scanner |
| `docker`, `deploy` | container files and the public demo |
