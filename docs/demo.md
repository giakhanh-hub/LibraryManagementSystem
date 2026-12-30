# Running a public demo

The demo is a separate copy of the library with invented data that anyone may try. Nothing here has been published yet, and nothing signs up for a service by itself.

## What the demo mode changes

`DEMO_MODE=1` is set by `deploy/compose.demo.yaml`.

| Concern | What happens |
| --- | --- |
| Data | only the seeded, invented people and books |
| Writes | only signing in and out, lending, returning, renewing, reserving, cancelling a reservation and reading notices. Everything else, including routes added later, is refused |
| Accounts | passwords, profiles, readers and settings cannot be changed, so nobody can take over `admin001`. Registration and password reset are closed |
| Uploads | none |
| Mail | written to a log, never sent |
| Activity log | does not keep what was typed into a failed sign-in |
| Reset | the database is rebuilt every `DEMO_RESET_HOURS` hours (6 by default); the site is briefly unavailable while it happens |
| Flooding | one address gets 20 requests per second with a burst of 60 |

The sign-in page shows the two demo accounts and `DEMO_PASSWORD`. Use a password that is used nowhere else.

## Starting it

On a machine with Docker, a domain name pointing at it and ports 80 and 443 open, set these in `.env`:

```sh
DB_PASSWORD=a-long-random-value
DEMO_PASSWORD=a-throwaway-password
DEMO_DOMAIN=library.example.org
```

```sh
docker compose -f compose.yaml -f deploy/compose.demo.yaml up -d --build --wait
```

Caddy obtains the certificate. The override uses its own project name, `library-demo`, so the reset cannot touch the volumes of a real installation on the same machine.

To reset at once:

```sh
docker compose -f compose.yaml -f deploy/compose.demo.yaml run --rm reset php /srv/app/docker/reset.php --now
```

To try the demo mode on your own computer without a domain, set `DEMO_DOMAIN=localhost` and `DEMO_URL=http://localhost:8080`, then start everything except `caddy`:

```sh
docker compose -f compose.yaml -f deploy/compose.demo.yaml up -d --build --wait db setup api scheduler reset web
```

## Where to host it

The stack wants an ordinary virtual machine. [Deployment](deployment.md) compares hosts and describes serving the pages from Vercel.

## Not yet verified

The demo mode, the reset, the request limit and Caddy with its own local certificate were run with Docker Desktop. A public certificate has not been obtained.
