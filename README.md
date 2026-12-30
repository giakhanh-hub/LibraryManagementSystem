# LibraryManagementSystem

A full-stack library management system built with Vue 3, PHP and MariaDB. It handles physical book inventory, lending operations, reader accounts, reservations and library analytics.

## Features

- Book cataloguing and individual copy tracking
- Barcode-based lending, returns and renewals
- Reader management and role-based access control
- Book reservations with automated waiting queues
- Overdue reminders and in-app notifications
- Inventory maintenance and lost or damaged book tracking
- Advanced search with Vietnamese accent-insensitive matching
- Optional search by meaning in Vietnamese with a self-hosted embedding model, falling back to keywords
- Content-based book recommendations using TF-IDF and cosine similarity
- Dashboard, CSV/XLSX reports and activity logs
- Secure authentication and single-use password reset links

## Tech Stack

| Layer | Technology |
| --- | --- |
| Frontend | Vue 3, Vue Router, Vite |
| Backend | PHP, PDO, REST API |
| Database | MariaDB |
| Semantic search | Python, FastAPI, multilingual-e5-small |
| Testing | PHP, Node.js, Playwright |
| Deployment | Docker Compose, with a Vercel front end for the public demo |
| CI | GitHub Actions |

## Getting Started

Clone the repository:

```bash
git clone https://github.com/giakhanh-hub/LibraryManagementSystem.git
cd LibraryManagementSystem
```

Configure the environment and start the application:

```bash
cp .env.example .env
docker compose up -d --build --wait
```

Set the required database credentials in `.env`. To enable demo data, set `SEED_DEMO=1` and configure `DEMO_PASSWORD`.

Open http://localhost:8080.

Search by meaning is off by default. To turn it on, set `COMPOSE_PROFILES=ai` and a random `SEMANTIC_KEY` in `.env`. It needs about 1 GB of extra memory and downloads the model during the first build.

### Demo Accounts

| Role | Account |
| --- | --- |
| Librarian | `admin001` |
| Reader | `minh.anh@example.com` |

Both accounts use the configured `DEMO_PASSWORD`.

## Testing

The project includes business logic, API, security, concurrency, migration and browser tests, with automated checks through GitHub Actions.

## Documentation

- [Installation and configuration](docs/operations.md)
- [System architecture](docs/architecture.md)
- [Database design](docs/database.md)
- [Recommendation algorithm](docs/recommendations.md)
- [Performance benchmarks](docs/performance.md)
- [Search by meaning](docs/semantic-search.md)
- [Public demo](docs/demo.md)
- [Deployment with Vercel](docs/deployment.md)
- [Dashboard metrics](docs/metrics.md)

## Credits and Licence

Inspired by an earlier team library project. This repository is a separate implementation with its own source code, database design and tests.

Third-party dependencies and their licences are listed in [third-party notices](web/public/third-party-notices.txt).

No licence has been selected for this project.
