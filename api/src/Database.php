<?php
declare(strict_types=1);

namespace Library;

use PDO;
use PDOException;
use PDOStatement;
use Throwable;

final class Database
{
    private static ?PDO $shared = null;

    public static function connect(?string $name): PDO
    {
        $dsn = sprintf('mysql:host=%s;port=%d;charset=utf8mb4', Config::get('DB_HOST', '127.0.0.1'), (int) Config::get('DB_PORT', '3306'));
        $pdo = new PDO($name === null ? $dsn : "$dsn;dbname=$name", Config::get('DB_USER', 'root'), Config::get('DB_PASS'), [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
            PDO::ATTR_EMULATE_PREPARES => false,
        ]);
        $pdo->exec("SET time_zone = '+07:00', innodb_lock_wait_timeout = 5");
        return $pdo;
    }

    public static function pdo(): PDO
    {
        return self::$shared ??= self::connect(Config::get('DB_NAME', 'library_management_system'));
    }

    public static function run(string $sql, array $values = []): PDOStatement
    {
        $statement = self::pdo()->prepare($sql);
        $statement->execute($values);
        return $statement;
    }

    public static function all(string $sql, array $values = []): array
    {
        return self::run($sql, $values)->fetchAll();
    }

    public static function one(string $sql, array $values = []): ?array
    {
        return self::run($sql, $values)->fetch() ?: null;
    }

    public static function value(string $sql, array $values = []): mixed
    {
        return self::run($sql, $values)->fetchColumn();
    }

    public static function insert(string $table, array $row): int
    {
        $columns = array_keys($row);
        self::run(
            "INSERT INTO $table (" . implode(', ', $columns) . ') VALUES (' . implode(', ', array_fill(0, count($row), '?')) . ')',
            array_values($row),
        );
        return (int) self::pdo()->lastInsertId();
    }

    public static function update(string $table, int $id, array $row): void
    {
        $set = implode(', ', array_map(static fn (string $column): string => "$column = ?", array_keys($row)));
        self::run("UPDATE $table SET $set WHERE id = ?", [...array_values($row), $id]);
    }

    /**
     * Runs $work in a READ COMMITTED transaction: after waiting on a lock we need the latest rows.
     * A deadlock is retried, so $work must be safe to run again.
     */
    public static function transaction(callable $work): mixed
    {
        $pdo = self::pdo();
        for ($attempt = 1; ; $attempt++) {
            $pdo->exec('SET TRANSACTION ISOLATION LEVEL READ COMMITTED');
            $pdo->beginTransaction();
            try {
                $result = $work();
                $pdo->commit();
                return $result;
            } catch (Throwable $error) {
                if ($pdo->inTransaction()) {
                    $pdo->rollBack();
                }
                $code = $error instanceof PDOException ? ($error->errorInfo[1] ?? null) : null;
                if ($code === 1213 && $attempt < 3) {
                    continue;
                }
                if ($code === 1205 || $code === 1213) {
                    throw new HttpError(409, 'Có người đang cập nhật cùng dữ liệu. Vui lòng thử lại sau giây lát.');
                }
                throw $error;
            }
        }
    }

    public static function lockBook(int $id): void
    {
        self::one('SELECT id FROM books WHERE id = ? FOR UPDATE', [$id]);
    }

    /** Escapes % and _ for LIKE. */
    public static function contains(string $text): string
    {
        return '%' . addcslashes($text, '\\%_') . '%';
    }
}
