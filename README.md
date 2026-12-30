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
- Content-based book recommendations using TF-IDF and cosine similarity
- Dashboard, CSV/XLSX reports and activity logs
- Secure authentication and single-use password reset links

## Tech Stack

| Layer | Technology |
| --- | --- |
| Frontend | Vue 3, Vue Router, Vite |
| Backend | PHP, PDO, REST API |
| Database | MariaDB |
| Testing | PHP, Node.js, Playwright |
| Deployment | Docker Compose |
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
- [Demo deployment](docs/demo.md)
- [Dashboard metrics](docs/metrics.md)

## Credits and Licence

Inspired by an earlier team library project. This repository is a separate implementation with its own source code, database design and tests.

Third-party dependencies and their licences are listed in [third-party notices](web/public/third-party-notices.txt).

No licence has been selected for this project.
# Tìm theo ngữ nghĩa

Trang tra cứu có chế độ tìm theo mô tả tiếng Việt, dùng mô hình embedding local qua PHP. Bật tùy chọn bằng Docker Compose profile `ai`; xem [kiến trúc, cách chạy và kết quả thực nghiệm](docs/semantic-search.md). Khi AI chưa sẵn sàng, hệ thống tự dùng tìm kiếm thông thường.

