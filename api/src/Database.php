<?php
declare(strict_types=1);

namespace Library;

use PDO;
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
        $pdo->exec("SET time_zone = '+07:00'");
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

    /** READ COMMITTED, so that a row read after waiting for a lock is the committed one. */
    public static function transaction(callable $work): mixed
    {
        $pdo = self::pdo();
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
            throw $error;
        }
    }

    /** A LIKE pattern that matches the text literally. */
    public static function contains(string $text): string
    {
        return '%' . addcslashes($text, '\\%_') . '%';
    }
}
