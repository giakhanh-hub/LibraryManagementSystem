<?php
declare(strict_types=1);

/** Applies schema.sql and the numbered files in db/migrations, each once. */
final class Migrator
{
    public static function runFile(PDO $db, string $file): void
    {
        foreach (preg_split('/;\s*$/m', (string) file_get_contents($file)) as $statement) {
            $statement = trim((string) preg_replace('/^--.*$/m', '', $statement));
            if ($statement !== '') {
                $db->exec($statement);
            }
        }
    }

    /** @return string[] names of the migrations that were applied now */
    public static function migrate(PDO $db): array
    {
        $db->exec('CREATE TABLE IF NOT EXISTS schema_migrations (name VARCHAR(100) NOT NULL PRIMARY KEY, applied_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP) ENGINE=InnoDB');
        $done = $db->query('SELECT name FROM schema_migrations')->fetchAll(PDO::FETCH_COLUMN);
        $applied = [];
        foreach (glob(__DIR__ . '/migrations/*.sql') as $file) {
            $name = basename($file, '.sql');
            if (in_array($name, $done, true)) {
                continue;
            }
            // MariaDB commits DDL at once, so a failure here needs the backup restored.
            self::runFile($db, $file);
            $db->prepare('INSERT INTO schema_migrations (name) VALUES (?)')->execute([$name]);
            $applied[] = $name;
        }
        return $applied;
    }
}
