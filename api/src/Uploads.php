<?php
declare(strict_types=1);

namespace Library;

use finfo;

final class Uploads
{
    private const TYPES = ['image/jpeg' => 'jpg', 'image/png' => 'png', 'image/gif' => 'gif'];

    public static function path(string $folder, string $name = ''): string
    {
        return __DIR__ . "/../storage/uploads/$folder/$name";
    }

    /** @return array{0: ?string, 1: ?array} error message and the accepted file */
    public static function inspect(string $field, array $extensions, bool $required = false): array
    {
        $file = $_FILES[$field] ?? null;
        if ($file === null || $file['error'] === UPLOAD_ERR_NO_FILE) {
            return [$required ? 'Chưa chọn ảnh.' : null, null];
        }
        $message = 'Chỉ nhận ảnh ' . implode(', ', $extensions) . ', dung lượng không quá 2MB.';
        if (!is_string($file['name']) || $file['error'] !== UPLOAD_ERR_OK || $file['size'] > 2 * 1024 * 1024) {
            return [$message, null];
        }
        $extension = strtolower(pathinfo($file['name'], PATHINFO_EXTENSION));
        $type = (new finfo(FILEINFO_MIME_TYPE))->file($file['tmp_name']);
        $detected = self::TYPES[$type] ?? null;
        if (!in_array($extension, $extensions, true) || $detected === null || !in_array($detected, $extensions, true)) {
            return [$message, null];
        }
        // the header must decode as an image of a sensible size
        $size = @getimagesize($file['tmp_name']);
        if ($size === false || $size[0] < 1 || $size[1] < 1 || $size[0] > 8000 || $size[1] > 8000) {
            return [$message, null];
        }
        return [null, ['tmp' => $file['tmp_name'], 'extension' => $detected]];
    }

    public static function store(string $folder, array $file): string
    {
        $name = bin2hex(random_bytes(16)) . '.' . $file['extension'];
        if (!move_uploaded_file($file['tmp'], self::path($folder, $name))) {
            throw new HttpError(500, 'Không lưu được ảnh tải lên.');
        }
        return $name;
    }

    public static function delete(string $folder, ?string $name): void
    {
        if ($name !== null && $name !== '' && is_file(self::path($folder, basename($name)))) {
            unlink(self::path($folder, basename($name)));
        }
    }
}
