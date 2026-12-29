<?php
// The only public entry point. Development: php -S 127.0.0.1:8000 -t api/public api/public/index.php
declare(strict_types=1);

require __DIR__ . '/../src/bootstrap.php';

use Library\Application;

(new Application())->handle();
