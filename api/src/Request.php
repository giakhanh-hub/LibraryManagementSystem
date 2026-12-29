<?php
declare(strict_types=1);

namespace Library;

final class Request
{
    private array $body;

    public function __construct()
    {
        if (str_starts_with($_SERVER['CONTENT_TYPE'] ?? '', 'application/json')) {
            $decoded = json_decode((string) file_get_contents('php://input'), true);
            if (!is_array($decoded)) {
                throw new HttpError(400, 'Dữ liệu gửi lên không đúng định dạng.');
            }
            $this->body = $decoded;
        } else {
            $this->body = $_POST;
        }
    }

    public function raw(string $key): mixed
    {
        return $this->body[$key] ?? null;
    }

    public function text(string $key): string
    {
        $value = $this->body[$key] ?? '';
        return is_scalar($value) ? trim((string) $value) : '';
    }

    /** Passwords are taken as typed, never trimmed or cast. */
    public function secret(string $key): string
    {
        $value = $this->body[$key] ?? '';
        return is_string($value) ? $value : '';
    }

    public function query(string $key, int $limit = 100): string
    {
        $value = $_GET[$key] ?? '';
        if (!is_string($value) || mb_strlen($value) > $limit) {
            throw new HttpError(422, 'Điều kiện tìm kiếm không hợp lệ.', [$key => "Nhập tối đa $limit ký tự."]);
        }
        return trim($value);
    }

    public function choices(string $key): array
    {
        return array_filter((array) ($_GET[$key] ?? []), 'is_string');
    }

    /** ?check=1: validate only, don't save. */
    public function checkOnly(): bool
    {
        if (!isset($_GET['check'])) {
            return false;
        }
        if ($_GET['check'] !== '1') {
            throw new HttpError(422, 'Yêu cầu không hợp lệ.', ['check' => 'Chỉ nhận giá trị 1.']);
        }
        return true;
    }

    public static function positive(mixed $value): ?int
    {
        return (is_int($value) || (is_string($value) && ctype_digit($value))) && $value > 0 ? (int) $value : null;
    }
}
