<?php
declare(strict_types=1);

namespace Library;

/** CSV and a minimal XLSX writer, enough for flat tables. */
final class Spreadsheet
{
    public static function csv(array $header, array $rows): string
    {
        $stream = fopen('php://temp', 'w+b');
        fwrite($stream, "\xEF\xBB\xBF"); // so Excel reads it as UTF-8
        foreach ([$header, ...$rows] as $row) {
            fputcsv($stream, array_map([self::class, 'safe'], $row), ',', '"', '');
        }
        rewind($stream);
        return (string) stream_get_contents($stream);
    }

    /** A cell starting like a formula is kept as text by a leading apostrophe. */
    public static function safe(mixed $value): string
    {
        $text = (string) $value;
        return preg_match('/^[\s]*[=+\-@]|^[\t\r\n]/', $text) && !is_int($value) && !is_float($value) ? "'$text" : $text;
    }

    public static function xlsx(array $header, array $rows): string
    {
        $sheet = '';
        foreach ([$header, ...$rows] as $row) {
            $sheet .= '<row>';
            foreach ($row as $value) {
                if (is_int($value) || is_float($value)) {
                    $sheet .= "<c><v>$value</v></c>";
                } else {
                    // inline strings are never evaluated as formulas
                    $text = preg_replace('/[^\x09\x0A\x0D\x20-\x{D7FF}\x{E000}-\x{FFFD}\x{10000}-\x{10FFFF}]/u', '', (string) $value);
                    $sheet .= '<c t="inlineStr"><is><t xml:space="preserve">' . htmlspecialchars((string) $text, ENT_XML1 | ENT_QUOTES, 'UTF-8') . '</t></is></c>';
                }
            }
            $sheet .= '</row>';
        }
        $xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
        $main = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
        $rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
        $package = 'http://schemas.openxmlformats.org/package/2006';
        return self::zip([
            '[Content_Types].xml' => "$xml<Types xmlns=\"$package/content-types\">"
                . '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
                . '<Default Extension="xml" ContentType="application/xml"/>'
                . '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
                . '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>',
            '_rels/.rels' => "$xml<Relationships xmlns=\"$package/relationships\"><Relationship Id=\"rId1\" Type=\"$rel/officeDocument\" Target=\"xl/workbook.xml\"/></Relationships>",
            'xl/workbook.xml' => "$xml<workbook xmlns=\"$main\" xmlns:r=\"$rel\"><sheets><sheet name=\"Data\" sheetId=\"1\" r:id=\"rId1\"/></sheets></workbook>",
            'xl/_rels/workbook.xml.rels' => "$xml<Relationships xmlns=\"$package/relationships\"><Relationship Id=\"rId1\" Type=\"$rel/worksheet\" Target=\"worksheets/sheet1.xml\"/></Relationships>",
            'xl/worksheets/sheet1.xml' => "$xml<worksheet xmlns=\"$main\"><sheetData>$sheet</sheetData></worksheet>",
        ]);
    }

    /** A zip archive with uncompressed entries; needs no PHP extension. */
    private static function zip(array $files): string
    {
        $data = $directory = '';
        foreach ($files as $name => $content) {
            // version, flags, method, time, date (1980-01-01), crc, sizes, name length, extra length
            $common = pack('vvvvvVVVvv', 20, 0, 0, 0, 33, crc32($content), strlen($content), strlen($content), strlen($name), 0);
            $directory .= "PK\x01\x02" . pack('v', 20) . $common . pack('vvvVV', 0, 0, 0, 0, strlen($data)) . $name;
            $data .= "PK\x03\x04" . $common . $name . $content;
        }
        return $data . $directory . "PK\x05\x06" . pack('vvvvVVv', 0, 0, count($files), count($files), strlen($directory), strlen($data), 0);
    }
}
