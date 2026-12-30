# LibraryManagementSystem

A full-stack library management system built with Vue 3, PHP and MariaDB. It handles physical book inventory, lending operations, reader accounts, reservations and library analytics.

## Live Demo

Try it at **https://library-management-demo-peach.vercel.app**. Choose the librarian or the reader; no account or password is needed. It runs in Browser Demo Mode on Vercel ([how it is deployed](docs/browser-demo.md#deploy-to-vercel)).

## Browser Demo Mode

The same screens with no server behind them: sample data is kept in your browser with IndexedDB, and the library operations, recommendations and search by meaning are simulated on your computer. It is a demonstration, not the PHP and MariaDB system running online, and its sign-in protects nothing.

## Full-stack Mode

The real application: a PHP REST API, MariaDB, a scheduler and an optional Python search service, run with Docker Compose. Apart from the first command, everything under Getting Started refers to this mode.

## Main features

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
| Browser demo | IndexedDB, Web Workers, ONNX Runtime Web |
| Deployment | Docker Compose for the full stack, Vercel for the browser demo |
| CI | GitHub Actions |

## Getting Started

To try the browser demo locally:

```bash
cd web && npm ci && npm run dev:demo
```

For the full stack, clone the repository:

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

The project includes business logic, API, security, concurrency, migration and browser tests, with automated checks through GitHub Actions. The browser demo has its own tests, including one that sends the same requests to the PHP API and to the demo and expects the same answers.

## Documentation

- [Installation and configuration](docs/operations.md)
- [System architecture](docs/architecture.md)
- [Database design](docs/database.md)
- [Recommendation algorithm](docs/recommendations.md)
- [Performance benchmarks](docs/performance.md)
- [Search by meaning](docs/semantic-search.md)
- [Browser demo](docs/browser-demo.md)
- [Hosted full-stack demo](docs/demo.md)
- [Full-stack deployment with Vercel](docs/deployment.md)
- [Dashboard metrics](docs/metrics.md)

## Credits and Licence

Inspired by an earlier team library project. This repository is a separate implementation with its own source code, database design and tests.

Third-party dependencies and their licences are listed in [third-party notices](web/public/third-party-notices.txt).

No licence has been selected for this project.
