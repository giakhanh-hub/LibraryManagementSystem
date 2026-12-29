<?php
declare(strict_types=1);

namespace Library;

use RuntimeException;

final class Mailer
{
    public static function send(string $to, string $subject, string $body): void
    {
        $from = Config::get('MAIL_FROM', 'library@example.com');
        $message = implode("\r\n", [
            "From: $from",
            "To: $to",
            'Subject: =?UTF-8?B?' . base64_encode($subject) . '?=',
            'Date: ' . date(DATE_RFC2822),
            'MIME-Version: 1.0',
            'Content-Type: text/plain; charset=UTF-8',
            'Content-Transfer-Encoding: base64',
            '',
            chunk_split(base64_encode($body)),
        ]);
        if (Config::get('MAIL_TRANSPORT', 'file') !== 'smtp') {
            $folder = Config::get('MAIL_DIR', __DIR__ . '/../storage/logs/mail');
            if (!is_dir($folder)) {
                mkdir($folder, 0700, true);
            }
            if (file_put_contents($folder . '/' . date('Ymd-His-') . bin2hex(random_bytes(3)) . '.eml', "$message\r\n") === false) {
                throw new RuntimeException('Could not write the mail file.');
            }
            return;
        }
        self::smtp($from, $to, $message);
    }

    private static function smtp(string $from, string $to, string $message): void
    {
        $encryption = Config::get('MAIL_ENCRYPTION', 'tls');
        $address = ($encryption === 'ssl' ? 'ssl://' : '') . Config::get('MAIL_HOST') . ':' . Config::get('MAIL_PORT', '587');
        $socket = @stream_socket_client($address, $code, $reason, 10);
        if ($socket === false) {
            throw new RuntimeException("SMTP connection failed: $reason");
        }
        stream_set_timeout($socket, 10);
        $talk = static function (?string $line, int $expected) use ($socket): void {
            if ($line !== null) {
                fwrite($socket, "$line\r\n");
            }
            do {
                $reply = (string) fgets($socket, 1024);
            } while (($reply[3] ?? '') === '-');
            if ((int) substr($reply, 0, 3) !== $expected) {
                throw new RuntimeException('SMTP server answered: ' . trim($reply));
            }
        };
        try {
            $talk(null, 220);
            $talk('EHLO localhost', 250);
            if ($encryption === 'tls') {
                $talk('STARTTLS', 220);
                if (!stream_socket_enable_crypto($socket, true, STREAM_CRYPTO_METHOD_TLS_CLIENT)) {
                    throw new RuntimeException('STARTTLS failed.');
                }
                $talk('EHLO localhost', 250);
            }
            if (Config::get('MAIL_USER') !== '') {
                $talk('AUTH LOGIN', 334);
                $talk(base64_encode(Config::get('MAIL_USER')), 334);
                $talk(base64_encode(Config::get('MAIL_PASS')), 235);
            }
            $talk("MAIL FROM:<$from>", 250);
            $talk("RCPT TO:<$to>", 250);
            $talk('DATA', 354);
            $talk(preg_replace('/^\./m', '..', $message) . "\r\n.", 250);
            fwrite($socket, "QUIT\r\n");
        } finally {
            fclose($socket);
        }
    }
}
