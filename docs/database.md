# Database

`db/schema.sql` is the first version and `db/migrations` brings it to the current one. `db/install.php` runs both.

```mermaid
erDiagram
  categories ||--o{ books : groups
  books ||--o{ book_copies : "exists as"
  books ||--o{ loans : "is lent in"
  book_copies |o--o{ loans : "is lent as"
  members ||--o{ loans : borrows
  staff ||--o{ loans : lends
  staff |o--o{ loans : receives
  books ||--o{ reservations : "is queued for"
  members ||--o{ reservations : queues
  book_copies |o--o{ reservations : "is held for"
  book_copies ||--o{ copy_events : "has history"
  members ||--o{ notifications : receives
  notifications ||--o| email_outbox : "may be mailed"

  categories {
    int id PK
    string code UK
    string title UK
  }
  books {
    int id PK
    int category_id FK
    string isbn UK
    string title
    string authors
    string keywords
    string summary
    string cover
  }
  book_copies {
    int id PK
    int book_id FK
    string copy_code UK
    string barcode UK
    string shelf
    enum item_condition
    enum service "in service, maintenance, lost, withdrawn"
  }
  copy_events {
    int id PK
    int copy_id FK
    int staff_id
    string reason
  }
  members {
    int id PK
    enum member_type "student or teacher"
    string member_code UK
    string email UK
    string password_hash
    enum state "pending, active, locked"
  }
  staff {
    int id PK
    string username UK
    string password_hash
  }
  loans {
    int id PK
    int book_id FK
    int copy_id FK "empty for loans older than copies"
    int member_id FK
    date lent_on
    date due_on
    date returned_on "empty while open"
    int renewals
    int lent_by FK
    int received_by FK
    int open_copy UK "generated: one open loan per copy"
  }
  reservations {
    int id PK
    int book_id FK
    int member_id FK
    int copy_id FK
    enum state
    datetime expires_at
    int held_copy UK "generated: one hold per copy"
  }
  notifications {
    int id PK
    int member_id FK
    string kind
    string dedupe_key UK
  }
  email_outbox {
    int notification_id PK
    int attempts
    datetime sent_at
  }
```

Tables with no relationships:

| Table | Holds |
| --- | --- |
| `lending_policies` | limits per member type |
| `settings` | other adjustable numbers |
| `audit_log` | who did what, and whether it was allowed |
| `requests` | answers to lending requests, so a repeat does not lend twice |
| `throttle` | recent attempts, for rate limits |
| `password_resets` | hash and expiry of a mailed reset link, at most one per member |
| `schema_migrations` | migrations already applied |

Only the columns that explain the design are drawn. "Overdue" is not stored: it is an open loan whose due date has passed.
