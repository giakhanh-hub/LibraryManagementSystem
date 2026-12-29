<?php
declare(strict_types=1);

namespace Library;

use RuntimeException;

final class HttpError extends RuntimeException
{
    public function __construct(public int $status, string $message, public array $errors = [])
    {
        parent::__construct($message);
    }

    /** Throws when any field has a message. */
    public static function check(array $errors, string $message = 'Vui lòng kiểm tra lại các ô được đánh dấu.'): void
    {
        $errors = array_filter($errors);
        if ($errors !== []) {
            throw new self(422, $message, $errors);
        }
    }
}
