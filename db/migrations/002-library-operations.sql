-- Physical copies, reservations, notifications and the activity log.
-- Old loans keep copy_id NULL: nothing records which physical copy they were.

CREATE TABLE book_copies (
    id             INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    book_id        INT UNSIGNED NOT NULL,
    copy_code      VARCHAR(20)  NOT NULL UNIQUE,
    barcode        VARCHAR(32)  NOT NULL UNIQUE,
    shelf          VARCHAR(20)  NULL,
    acquired_on    DATE         NULL,
    item_condition ENUM('unknown', 'good', 'worn', 'damaged') NOT NULL DEFAULT 'good',
    service        ENUM('in_service', 'maintenance', 'lost', 'withdrawn') NOT NULL DEFAULT 'in_service',
    note           VARCHAR(500) NULL,
    created_at     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    KEY copies_by_book (book_id, service),
    FOREIGN KEY (book_id) REFERENCES books (id)
) ENGINE=InnoDB;

INSERT INTO book_copies (book_id, copy_code, barcode, shelf, item_condition)
WITH RECURSIVE numbers (n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM numbers WHERE n < 999)
SELECT b.id, CONCAT(LPAD(b.id, 5, '0'), '-', LPAD(numbers.n, 3, '0')), CONCAT(b.id, '-', numbers.n), b.shelf, 'unknown'
  FROM books b JOIN numbers ON numbers.n <= b.copies
 ORDER BY b.id, numbers.n;

UPDATE book_copies SET barcode = CONCAT('C', LPAD(id, 7, '0'));

ALTER TABLE books DROP CONSTRAINT CONSTRAINT_1;

ALTER TABLE books DROP COLUMN copies, ADD COLUMN keywords VARCHAR(250) NULL AFTER summary;

ALTER TABLE loans
    ADD COLUMN copy_id INT UNSIGNED NULL AFTER book_id,
    ADD COLUMN outcome ENUM('normal', 'damaged', 'lost') NOT NULL DEFAULT 'normal' AFTER returned_on,
    ADD COLUMN open_copy INT UNSIGNED AS (IF(returned_on IS NULL, copy_id, NULL)) PERSISTENT,
    ADD UNIQUE KEY loans_one_open_per_copy (open_copy),
    ADD KEY loans_by_copy (copy_id),
    ADD KEY loans_open_by_due (returned_on, due_on),
    ADD KEY loans_by_due (due_on),
    ADD FOREIGN KEY (copy_id) REFERENCES book_copies (id);

-- waiting -> ready (a copy is held) -> collected, or cancelled / expired
CREATE TABLE reservations (
    id         INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    book_id    INT UNSIGNED NOT NULL,
    member_id  INT UNSIGNED NOT NULL,
    state      ENUM('waiting', 'ready', 'collected', 'cancelled', 'expired') NOT NULL DEFAULT 'waiting',
    copy_id    INT UNSIGNED NULL,
    created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    ready_at   DATETIME NULL,
    expires_at DATETIME NULL,
    closed_at  DATETIME NULL,
    active_key VARCHAR(24) AS (IF(state IN ('waiting', 'ready'), CONCAT(member_id, ':', book_id), NULL)) PERSISTENT,
    held_copy  INT UNSIGNED AS (IF(state = 'ready', copy_id, NULL)) PERSISTENT,
    UNIQUE KEY reservations_one_active (active_key),
    UNIQUE KEY reservations_one_hold_per_copy (held_copy),
    KEY reservations_queue (book_id, state, created_at, id),
    KEY reservations_by_member (member_id, state),
    KEY reservations_expiry (state, expires_at),
    FOREIGN KEY (book_id) REFERENCES books (id),
    FOREIGN KEY (member_id) REFERENCES members (id),
    FOREIGN KEY (copy_id) REFERENCES book_copies (id)
) ENGINE=InnoDB;

CREATE TABLE notifications (
    id         INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    member_id  INT UNSIGNED NOT NULL,
    kind       VARCHAR(30)  NOT NULL,
    message    VARCHAR(500) NOT NULL,
    dedupe_key VARCHAR(80)  NOT NULL UNIQUE,
    created_at DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    read_at    DATETIME     NULL,
    KEY notifications_by_member (member_id, read_at, id),
    FOREIGN KEY (member_id) REFERENCES members (id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE email_outbox (
    notification_id INT UNSIGNED NOT NULL PRIMARY KEY,
    attempts        TINYINT UNSIGNED NOT NULL DEFAULT 0,
    next_attempt_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    sent_at         DATETIME NULL,
    last_error      VARCHAR(250) NULL,
    KEY outbox_due (sent_at, next_attempt_at),
    FOREIGN KEY (notification_id) REFERENCES notifications (id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE copy_events (
    id               INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    copy_id          INT UNSIGNED NOT NULL,
    staff_id         INT UNSIGNED NULL,
    happened_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    service_before   VARCHAR(12) NOT NULL,
    service_after    VARCHAR(12) NOT NULL,
    condition_before VARCHAR(8)  NOT NULL,
    condition_after  VARCHAR(8)  NOT NULL,
    reason           VARCHAR(500) NULL,
    KEY events_by_copy (copy_id, id),
    FOREIGN KEY (copy_id) REFERENCES book_copies (id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- no foreign keys: entries outlive the things they describe
CREATE TABLE audit_log (
    id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    happened_at DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    actor_type  ENUM('staff', 'member', 'guest', 'system') NOT NULL,
    actor_id    INT UNSIGNED NULL,
    actor_name  VARCHAR(100) NULL,
    action      VARCHAR(40)  NOT NULL,
    target_type VARCHAR(20)  NULL,
    target_id   INT UNSIGNED NULL,
    outcome     ENUM('ok', 'denied', 'failed') NOT NULL DEFAULT 'ok',
    details     VARCHAR(1000) NULL,
    KEY audit_by_time (happened_at),
    KEY audit_by_action (action, happened_at)
) ENGINE=InnoDB;

CREATE TABLE settings (
    name  VARCHAR(30) NOT NULL PRIMARY KEY,
    value INT UNSIGNED NOT NULL
) ENGINE=InnoDB;

INSERT INTO settings VALUES ('hold_hours', 48), ('max_reservations', 3), ('due_soon_days', 3);

-- remembers finished lending requests, so a repeated submit returns the first result
CREATE TABLE requests (
    request_key CHAR(64)  NOT NULL PRIMARY KEY,
    created_at  DATETIME  NOT NULL DEFAULT CURRENT_TIMESTAMP,
    response    MEDIUMTEXT NOT NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS throttle (
    id     BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    bucket CHAR(64) NOT NULL,
    at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    KEY throttle_by_bucket (bucket, at)
) ENGINE=InnoDB;
