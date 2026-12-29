<?php
declare(strict_types=1);

namespace Library;

/** {id} matches digits only. */
final class Router
{
    private array $routes = [];

    public function add(string $method, string $pattern, ?string $role, array $handler): void
    {
        $regex = '#^' . str_replace('\{id\}', '(\d{1,9})', preg_quote($pattern, '#')) . '$#D';
        $this->routes[] = [$method, $regex, $role, $handler];
    }

    public function dispatch(string $method, string $path, Request $request): array
    {
        $known = false;
        foreach ($this->routes as [$verb, $regex, $role, $handler]) {
            if (!preg_match($regex, $path, $match)) {
                continue;
            }
            $known = true;
            if ($verb !== $method) {
                continue;
            }
            $user = $role === null ? null : Session::require(...explode('|', $role));
            Audit::actor($user ?? Session::user());
            return $handler($request, $user, ...array_map('intval', array_slice($match, 1)));
        }
        throw $known ? new HttpError(405, 'Phương thức không được hỗ trợ.') : new HttpError(404, 'Không tìm thấy nội dung.');
    }
}
