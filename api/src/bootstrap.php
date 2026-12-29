<?php
declare(strict_types=1);

date_default_timezone_set('Asia/Ho_Chi_Minh');

spl_autoload_register(static function (string $class): void {
    if (str_starts_with($class, 'Library\\')) {
        require __DIR__ . '/' . str_replace('\\', '/', substr($class, 8)) . '.php';
    }
});
