CREATE TABLE staff (
    id            INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    username      VARCHAR(30)  NOT NULL UNIQUE,
    password_hash VARCHAR(255) NOT NULL
) ENGINE=InnoDB;

CREATE TABLE lending_policies (
    member_type   ENUM('teacher', 'student') NOT NULL PRIMARY KEY,
    max_open      SMALLINT UNSIGNED NOT NULL,
    loan_days     SMALLINT UNSIGNED NOT NULL,
    renewal_days  SMALLINT UNSIGNED NOT NULL,
    max_renewals  TINYINT UNSIGNED  NOT NULL,
    CHECK (max_open > 0 AND loan_days > 0)
) ENGINE=InnoDB;

INSERT INTO lending_policies VALUES ('teacher', 10, 30, 7, 1), ('student', 5, 14, 7, 1);

CREATE TABLE members (
    id                    INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    member_type           ENUM('teacher', 'student') NOT NULL,
    member_code           VARCHAR(10)  NULL UNIQUE,
    full_name             VARCHAR(250) NOT NULL,
    email                 VARCHAR(100) NOT NULL UNIQUE,
    password_hash         VARCHAR(255) NOT NULL,
    state                 ENUM('pending', 'active', 'locked') NOT NULL DEFAULT 'pending',
    photo                 VARCHAR(80)  NULL,
    about                 VARCHAR(1000) NULL,
    activation_digest     CHAR(64)     NULL UNIQUE,
    activation_expires_at DATETIME     NULL,
    password_requested_at DATETIME     NULL,
    last_login_at         DATETIME     NULL,
    created_at            DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    KEY members_by_state (state, created_at)
) ENGINE=InnoDB;

CREATE TABLE categories (
    id       INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    code     VARCHAR(10)  NOT NULL UNIQUE,
    title    VARCHAR(100) NOT NULL UNIQUE,
    position SMALLINT UNSIGNED NOT NULL DEFAULT 0
) ENGINE=InnoDB;

CREATE TABLE books (
    id             INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    category_id    INT UNSIGNED NOT NULL,
    isbn           VARCHAR(13)  NULL UNIQUE,
    title          VARCHAR(250) NOT NULL,
    authors        VARCHAR(250) NOT NULL,
    publisher      VARCHAR(100) NULL,
    published_year SMALLINT UNSIGNED NULL,
    shelf          VARCHAR(20)  NULL,
    copies         SMALLINT UNSIGNED NOT NULL,
    cover          VARCHAR(80)  NULL,
    summary        VARCHAR(2000) NULL,
    CHECK (copies BETWEEN 1 AND 999),
    FOREIGN KEY (category_id) REFERENCES categories (id)
) ENGINE=InnoDB;

-- returned_on IS NULL = still out; stock is counted from these rows
CREATE TABLE loans (
    id          INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    book_id     INT UNSIGNED NOT NULL,
    member_id   INT UNSIGNED NOT NULL,
    lent_on     DATE NOT NULL,
    due_on      DATE NOT NULL,
    returned_on DATE NULL,
    renewals    TINYINT UNSIGNED NOT NULL DEFAULT 0,
    note        VARCHAR(500) NULL,
    lent_by     INT UNSIGNED NOT NULL,
    received_by INT UNSIGNED NULL,
    CHECK (returned_on IS NULL OR returned_on >= lent_on),
    KEY loans_open_by_member (member_id, returned_on),
    KEY loans_open_by_book (book_id, returned_on),
    KEY loans_by_date (lent_on),
    FOREIGN KEY (book_id) REFERENCES books (id),
    FOREIGN KEY (member_id) REFERENCES members (id),
    FOREIGN KEY (lent_by) REFERENCES staff (id),
    FOREIGN KEY (received_by) REFERENCES staff (id)
) ENGINE=InnoDB;

CREATE TABLE throttle (
    id     BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    bucket CHAR(64) NOT NULL,
    at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    KEY throttle_by_bucket (bucket, at)
) ENGINE=InnoDB;

-- a mailed link to choose a new password; only the hash of its token is kept
CREATE TABLE password_resets (
    member_id    INT UNSIGNED NOT NULL PRIMARY KEY,
    token_digest CHAR(64)     NOT NULL UNIQUE,
    expires_at   DATETIME     NOT NULL,
    FOREIGN KEY (member_id) REFERENCES members (id) ON DELETE CASCADE
) ENGINE=InnoDB;
