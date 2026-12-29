<?php
declare(strict_types=1);

namespace Library;

/** Settings from the process environment, then from api/.env. */
final class Config
{
    private static ?array $file = null;

    public static function get(string $key, string $default = ''): string
    {
        $value = getenv($key);
        if ($value === false) {
            self::$file ??= self::read(__DIR__ . '/../.env');
            $value = self::$file[$key] ?? '';
        }
        return $value === '' ? $default : $value;
    }

    private static function read(string $path): array
    {
        $values = [];
        foreach (is_file($path) ? file($path, FILE_IGNORE_NEW_LINES) : [] as $line) {
            if (preg_match('/^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/', $line, $match)) {
                $values[$match[1]] = trim($match[2], "\"'");
            }
        }
        return $values;
    }
}
