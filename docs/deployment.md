# Public demo: pages on Vercel, everything else on one machine

This is for running the full stack in public. The demo that needs no backend is described in [browser demo](browser-demo.md), and `web/vercel.json` is set up for that one.

Nothing described here has been deployed yet. The setup was rehearsed with Docker Desktop from a clean clone, with a small local server standing in for Vercel's routing. Vercel itself, a public certificate and a cloud machine have not been used.

## Architecture

```text
browser ── HTTPS ──> Vercel          static Vue build (web/)
                       │  /api, /files, /activate are forwarded with a shared secret
                       v
                     Caddy  ──> nginx ──> PHP API ──> MariaDB
                     (your machine)          ├──> embedding service (FastAPI, multilingual-e5-small)
                                             scheduler and demo reset
```

The browser only talks to the Vercel address, so the session cookie stays first-party and no CORS setup is needed. MariaDB and the embedding service publish no port. Vercel cannot run this backend: it needs a database, files that persist, a scheduler and about 700 MB of memory for the model.

## What it costs

Vercel's Hobby plan is free for a personal, non-commercial project. The backend needs a machine with at least 2 GB of memory. Figures below were read from the providers' pages on 30 December 2026; check them again before signing up.

| Machine | Card needed | Cost | Notes |
| --- | --- | --- | --- |
| [Azure for Students](https://learn.microsoft.com/en-us/azure/education-hub/about-azure-for-students) | no | $100 credit a year | Full-time university students, 18 or older, verified by school email. A B1ms (2 GB) in Southeast Asia is about $19 a month, plus a disk and a public address: the credit lasts roughly four months of continuous running |
| [Oracle Cloud Always Free](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm) Ampere A1 | yes, usually | free, up to 2 OCPUs and 12 GB | Idle machines may be reclaimed. ARM; the images have not been built for it |
| A paid VPS with 2 GB or more | depends on the seller | a few US dollars a month | Some sellers in Vietnam take bank transfer; prices and payment methods were not verified |
| [Render](https://render.com/pricing), 2 GB | yes | $25 a month per service | The free plan has 512 MB, sleeps and keeps no files |

Prices of Azure machines come from the [retail prices API](https://prices.azure.com/api/retail/prices). Without the embedding service about 1 GB of memory is enough, and search uses keywords.

## Start the backend

On an Ubuntu machine with Docker, with ports 80 and 443 open and a host name pointing at it (an Azure machine can be given one ending in `cloudapp.azure.com`):

```sh
git clone https://github.com/giakhanh-hub/LibraryManagementSystem.git
cd LibraryManagementSystem
cp .env.example .env
```

Fill in `.env`:

| Name | Value |
| --- | --- |
| `DB_PASSWORD` | a long random value |
| `DEMO_PASSWORD` | a throwaway password; visitors see it |
| `DEMO_DOMAIN` | the machine's host name |
| `DEMO_URL` | the Vercel address, exactly, without a trailing slash |
| `ORIGIN_SECRET` | `openssl rand -hex 32` |
| `COMPOSE_PROFILES` | `ai` |
| `SEMANTIC_KEY` | `openssl rand -hex 24` |

```sh
docker compose -f compose.yaml -f deploy/compose.demo.yaml -f deploy/compose.vercel.yaml up -d --build --wait --wait-timeout 600
docker compose -f compose.yaml -f deploy/compose.demo.yaml -f deploy/compose.vercel.yaml exec api php /srv/app/api/bin/semantic-index.php
```

The first build downloads PyTorch and the model, about 3 GB of image in all. The demo database is filled with invented data on the first start and put back every `DEMO_RESET_HOURS` hours.

Check it: `https://HOST/api/session` without the secret must answer 403, and with `-H "X-Origin-Secret: …"` it must answer 200.

## Create the Vercel project

1. Replace `web/vercel.json` with `deploy/vercel-proxy.json` on the branch you deploy, which builds the front end for the PHP API and forwards requests to it. Import the GitHub repository and set **Root Directory** to `web`.
2. Add two environment variables for **Production only**:
   - `BACKEND_ORIGIN`: `https://HOST`
   - `ORIGIN_SECRET`: the same value as on the machine
3. Deploy, then put the address Vercel assigned into `DEMO_URL` on the machine and run the `up` command again.

Preview deployments get neither variable, so they cannot reach the demo data. Keep the `ORIGIN_SECRET` out of the repository and of any `VITE_` variable, which would be published in the JavaScript.

## Security at the edges

- Caddy refuses any request without the secret, and only then believes the visitor's address that Vercel states in `X-Real-IP`. Sign-in limits and search limits count that address.
- Session cookies are `HttpOnly`, `SameSite=Lax` and `Secure`; changes need a CSRF token and an `Origin` equal to `DEMO_URL`.
- API answers carry `Cache-Control: no-store`, and `vercel.json` turns off Vercel's caching of forwarded requests.
- A request forwarded by Vercel is cut off after 120 seconds.
- The demo refuses every write except signing in and out, lending, returning, renewing, reserving and reading notices, and does not keep typed notes. See [demo](demo.md).

## Scheduled work

The `scheduler` container runs every 15 minutes: expired holds, the reservation queue, reminders, queued mail (written to a log in the demo) and the search index. Once an hour it removes accounts never activated. `reset` rebuilds the demo database. All of them can run twice without harm.

## Updating and going back

```sh
git pull
docker compose -f compose.yaml -f deploy/compose.demo.yaml -f deploy/compose.vercel.yaml up -d --build --wait
```

`setup` backs the database up and applies new migrations before the API starts. It never drops an existing database. To go back, check out the earlier commit and run the same command; if a migration ran, load the backup first. On Vercel, promote the previous deployment.

## Backup and restore

The demo needs none, because its data is rebuilt. For a real installation (without the demo files):

```sh
docker compose exec -T db sh -c 'mariadb-dump -ulibrary -p"$MARIADB_PASSWORD" library' > library.sql
docker compose cp api:/srv/app/api/storage/uploads ./uploads-backup
```

```sh
docker compose exec -T db sh -c 'mariadb -ulibrary -p"$MARIADB_PASSWORD" library' < library.sql
docker compose cp ./uploads-backup/. api:/srv/app/api/storage/uploads
```

## When something is wrong

| Sign | Look at |
| --- | --- |
| Every request answers 403 | `ORIGIN_SECRET` differs between Vercel and the machine |
| Pages load, the API answers 404 | `BACKEND_ORIGIN` is missing for this Vercel environment |
| Signing in is refused with an origin error | `DEMO_URL` is not exactly the address in the browser |
| Search says it fell back to keywords | `docker compose logs semantic`; the model may still be loading, or memory ran out |
| No certificate | ports 80 and 443, and that the host name points at the machine |
