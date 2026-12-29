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

The stack is four long-running containers (nginx, PHP, MariaDB, the scheduler), so it wants an ordinary virtual machine rather than a platform for a single web process. Figures were read from the providers' pages on 30 December 2026; check them again before signing up.

| Option | Cost | Fit |
| --- | --- | --- |
| [Oracle Cloud Always Free](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm), Ampere A1 | free: up to 2 OCPUs and 12 GB | Best free fit. An idle instance may be reclaimed, and a quiet demo can count as idle. ARM, so the images must build on arm64 (not tried here) |
| A small paid VPS with 2 GB or more | a few US dollars a month | Least surprising. Prices not checked |
| [Google Cloud free tier](https://docs.cloud.google.com/free/docs/free-cloud-features), e2-micro in three US regions | free within limits | Tight on memory for this stack; the trial needs a payment card |
| [Railway](https://docs.railway.com/reference/pricing/plans) | Free plan, or Hobby at $5 a month | The free plan caps a service at 0.5 GB of memory; needs a service per container |
| [Render free](https://render.com/docs/free) | free | Not suitable: sleeps after 15 minutes, keeps no files and offers no MariaDB |
| [Cloudflare quick tunnel](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/do-more-with-tunnels/trycloudflare/) to your own computer | free | For a short showing only: no uptime promise and a new address each time |

Recommended: the Oracle free machine if signing up works for you, otherwise a small VPS. Creating the account, giving payment details and pointing a domain are for the project owner to do.

## Not yet verified

The demo mode, the reset and the request limit were run with Docker Desktop. The Caddy service and a real certificate have not been run.
