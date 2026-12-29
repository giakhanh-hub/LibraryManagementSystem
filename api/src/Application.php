<?php
declare(strict_types=1);

namespace Library;

use Library\Controllers\AccountController as Account;
use Library\Controllers\BookController as Books;
use Library\Controllers\CategoryController as Categories;
use Library\Controllers\CopyController as Copies;
use Library\Controllers\RecommendationController as Suggestions;
use Library\Controllers\ReservationController as Reservations;
use Library\Controllers\LoanController as Loans;
use Library\Controllers\MemberController as Members;
use Library\Controllers\ReportController as Reports;
use Throwable;

final class Application
{
    public function handle(): void
    {
        ini_set('display_errors', '0');
        header('X-Content-Type-Options: nosniff');
        header('X-Frame-Options: DENY');
        header('Referrer-Policy: same-origin');
        $path = rawurldecode((string) parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH));
        $method = $_SERVER['REQUEST_METHOD'];
        try {
            if ($method === 'GET' && preg_match('#^/files/(avatar|cover)/([A-Za-z0-9-]+\.(jpg|png|gif))$#D', $path, $file)) {
                $this->file(Uploads::path($file[1], $file[2]), $file[3]);
                return;
            }
            // for container and uptime checks: PHP and the database answer, no session
            if ($method === 'GET' && $path === '/health') {
                Database::value('SELECT 1');
                $this->json(200, ['message' => 'ok', 'data' => null]);
                return;
            }
            $this->cors();
            if ($method === 'OPTIONS') {
                http_response_code(204);
                return;
            }
            Session::start();
            if ($method === 'GET' && $path === '/activate') {
                header('Location: ' . Account::activate(), true, 302);
                return;
            }
            if (!str_starts_with($path, '/api/')) {
                throw new HttpError(404, 'Không tìm thấy nội dung.');
            }
            if ($method !== 'GET' && !hash_equals($_SESSION['csrf'], $_SERVER['HTTP_X_CSRF_TOKEN'] ?? '')) {
                throw new HttpError(403, 'Phiên làm việc đã đổi. Hãy tải lại trang.');
            }
            if ($method !== 'GET' && Demo::on() && !Demo::allows($method, substr($path, 5))) {
                throw new HttpError(403, 'Bản demo không cho phép thao tác này.');
            }
            [$status, $data, $message] = $this->routes()->dispatch($method, substr($path, 5), new Request()) + [2 => ''];
            if (isset($data['download'])) {
                $this->download(...$data['download']);
                return;
            }
            $this->json($status, ['message' => $message, 'data' => $data]);
        } catch (HttpError $error) {
            $this->json($error->status, ['message' => $error->getMessage(), 'errors' => (object) $error->errors]);
        } catch (Throwable $error) {
            error_log((string) $error);
            $this->json(500, ['message' => 'Hệ thống gặp lỗi, vui lòng thử lại.', 'errors' => (object) []]);
        }
    }

    private function json(int $status, array $payload): void
    {
        http_response_code($status);
        header('Content-Type: application/json; charset=utf-8');
        header('Cache-Control: no-store');
        echo json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    }

    private function file(string $path, string $extension): void
    {
        if (!is_file($path)) {
            http_response_code(404);
            return;
        }
        header('Content-Type: image/' . ($extension === 'jpg' ? 'jpeg' : $extension));
        header('Content-Length: ' . filesize($path));
        readfile($path);
    }

    private function download(string $name, string $type, string $content): void
    {
        header("Content-Type: $type");
        header("Content-Disposition: attachment; filename=\"$name\"");
        header('Cache-Control: no-store');
        echo $content;
    }

    private function cors(): void
    {
        $origin = $_SERVER['HTTP_ORIGIN'] ?? '';
        if ($origin === '') {
            return;
        }
        $allowed = [rtrim(Config::get('APP_URL', 'http://localhost:5173'), '/'), rtrim(Config::get('API_URL', 'http://localhost:8000'), '/')];
        if (!in_array($origin, $allowed, true)) {
            throw new HttpError(403, 'Nguồn truy cập không được phép.');
        }
        header("Access-Control-Allow-Origin: $origin");
        header('Access-Control-Allow-Credentials: true');
        header('Access-Control-Allow-Headers: Content-Type, X-CSRF-Token');
        header('Access-Control-Allow-Methods: GET, POST, DELETE, OPTIONS');
        header('Vary: Origin');
    }

    private function routes(): Router
    {
        $router = new Router();
        foreach (self::table() as $route) {
            $router->add(...$route);
        }
        return $router;
    }

    /** Every API route with the role it needs; the tests walk this list. */
    public static function table(): array
    {
        $staff = 'admin';
        $member = 'user';
        return [
            ['GET', 'session', null, [Account::class, 'current']],
            ['POST', 'session', null, [Account::class, 'signIn']],
            ['DELETE', 'session', null, [Account::class, 'signOut']],
            ['POST', 'register', null, [Account::class, 'register']],
            ['POST', 'password-requests', null, [Account::class, 'requestPassword']],
            ['POST', 'password-resets', null, [Account::class, 'resetPassword']],
            ['GET', 'profile', $member, [Account::class, 'profile']],
            ['POST', 'profile', $member, [Account::class, 'saveProfile']],
            ['POST', 'profile/password', $member, [Account::class, 'changePassword']],

            ['GET', 'dashboard', $staff, [Reports::class, 'dashboard']],
            ['GET', 'reports', $staff, [Reports::class, 'export']],
            ['GET', 'audit', $staff, [Reports::class, 'audit']],
            ['GET', 'library', null, [Reports::class, 'rules']],
            ['GET', 'settings', $staff, [Reports::class, 'settings']],
            ['POST', 'settings', $staff, [Reports::class, 'saveSettings']],

            ['GET', 'scan', $staff, [Copies::class, 'scan']],
            ['GET', 'copies', $staff, [Copies::class, 'index']],
            ['GET', 'copies/{id}', $staff, [Copies::class, 'show']],
            ['POST', 'copies/{id}', $staff, [Copies::class, 'update']],
            ['POST', 'copies/{id}/status', $staff, [Copies::class, 'move']],
            ['POST', 'books/{id}/copies', $staff, [Copies::class, 'create']],

            ['GET', 'reservations', $staff, [Reservations::class, 'index']],
            ['DELETE', 'reservations/{id}', $staff, [Reservations::class, 'cancel']],
            ['POST', 'reservations', $member, [Reservations::class, 'reserve']],
            ['GET', 'my-reservations', $member, [Reservations::class, 'mine']],
            ['DELETE', 'my-reservations/{id}', $member, [Reservations::class, 'cancelMine']],
            ['GET', 'notifications', $member, [Reservations::class, 'notifications']],
            ['GET', 'notifications/unread', $member, [Reservations::class, 'unreadCount']],
            ['POST', 'notifications/read-all', $member, [Reservations::class, 'readAll']],
            ['POST', 'notifications/{id}/read', $member, [Reservations::class, 'read']],
            ['GET', 'recommendations', $member, [Suggestions::class, 'mine']],
            ['GET', 'catalogue/{id}/similar', null, [Suggestions::class, 'similar']],
            ['GET', 'history', $staff, [Reports::class, 'history']],

            ['GET', 'categories', $staff, [Categories::class, 'index']],
            ['GET', 'categories/{id}', $staff, [Categories::class, 'show']],
            ['POST', 'categories', $staff, [Categories::class, 'create']],
            ['POST', 'categories/{id}', $staff, [Categories::class, 'update']],
            ['DELETE', 'categories/{id}', $staff, [Categories::class, 'delete']],

            ['GET', 'catalogue', null, [Books::class, 'catalogue']],
            ['GET', 'catalogue/{id}', null, [Books::class, 'catalogueEntry']],
            ['GET', 'books', $staff, [Books::class, 'index']],
            ['GET', 'books/{id}', $staff, [Books::class, 'show']],
            ['POST', 'books', $staff, [Books::class, 'create']],
            ['POST', 'books/{id}', $staff, [Books::class, 'update']],
            ['DELETE', 'books/{id}', $staff, [Books::class, 'delete']],

            ['GET', 'members', $staff, [Members::class, 'index']],
            ['GET', 'members/{id}', $staff, [Members::class, 'show']],
            ['POST', 'members', $staff, [Members::class, 'create']],
            ['POST', 'members/{id}', $staff, [Members::class, 'update']],
            ['POST', 'members/{id}/lock', $staff, [Members::class, 'lock']],
            ['POST', 'members/{id}/unlock', $staff, [Members::class, 'unlock']],
            ['POST', 'members/{id}/reset-password', $staff, [Members::class, 'resetPassword']],
            ['DELETE', 'members/{id}', $staff, [Members::class, 'delete']],

            ['GET', 'lending/members', $staff, [Loans::class, 'findMembers']],
            ['GET', 'lending/members/{id}', $staff, [Loans::class, 'member']],
            ['GET', 'returns/lookup', $staff, [Loans::class, 'lookupReturn']],
            ['GET', 'loans', $staff, [Loans::class, 'ledger']],
            ['POST', 'loans', $staff, [Loans::class, 'lend']],
            ['POST', 'loans/{id}/return', $staff, [Loans::class, 'receive']],
            ['POST', 'loans/{id}/renew', $staff, [Loans::class, 'renew']],
            ['GET', 'my-loans', $member, [Loans::class, 'mine']],
            ['POST', 'my-loans/{id}/renew', $member, [Loans::class, 'renewMine']],
        ];
    }
}
