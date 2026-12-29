<?php
// Prints the route table for the Node tests.
declare(strict_types=1);

require __DIR__ . '/../api/src/bootstrap.php';

echo json_encode(array_map(static fn (array $route): array => array_slice($route, 0, 3), Library\Application::table()), JSON_THROW_ON_ERROR);
