-- A mailed link to choose a new password; only the hash of its token is kept.
CREATE TABLE IF NOT EXISTS password_resets (
    member_id    INT UNSIGNED NOT NULL PRIMARY KEY,
    token_digest CHAR(64)     NOT NULL UNIQUE,
    expires_at   DATETIME     NOT NULL,
    FOREIGN KEY (member_id) REFERENCES members (id) ON DELETE CASCADE
) ENGINE=InnoDB;
