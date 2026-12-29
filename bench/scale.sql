-- Multiplies the demo data: 50 copies of every book, with its copies and returned loans.
-- Run once, on a freshly seeded database used only for measuring.
CREATE TEMPORARY TABLE k (n INT) ENGINE=MEMORY;
INSERT INTO k WITH RECURSIVE s (n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM s WHERE n < 50) SELECT n FROM s;
CREATE TEMPORARY TABLE b0 AS SELECT * FROM books;
CREATE TEMPORARY TABLE c0 AS SELECT * FROM book_copies;
CREATE TEMPORARY TABLE l0 AS SELECT * FROM loans WHERE returned_on IS NOT NULL;
INSERT INTO books (id, category_id, isbn, title, authors, publisher, published_year, shelf, cover, summary, keywords)
SELECT b.id + k.n * 1000, b.category_id, NULL, CONCAT(b.title, ' ', k.n), b.authors, b.publisher, b.published_year, b.shelf, b.cover, b.summary, b.keywords FROM b0 b JOIN k;
INSERT INTO book_copies (id, book_id, copy_code, barcode, shelf, acquired_on, item_condition, service)
SELECT c.id + k.n * 1000, c.book_id + k.n * 1000, CONCAT(LPAD(c.book_id + k.n * 1000, 5, '0'), '-', SUBSTRING_INDEX(c.copy_code, '-', -1)),
       CONCAT('P', c.id + k.n * 1000), c.shelf, c.acquired_on, c.item_condition, c.service FROM c0 c JOIN k;
INSERT INTO loans (book_id, copy_id, member_id, lent_on, due_on, returned_on, lent_by, received_by)
SELECT l.book_id + k.n * 1000, l.copy_id + k.n * 1000, l.member_id, l.lent_on, l.due_on, l.returned_on, 1, 1 FROM l0 l JOIN k;
SELECT (SELECT COUNT(*) FROM books) AS books, (SELECT COUNT(*) FROM book_copies) AS copies, (SELECT COUNT(*) FROM loans) AS loans;
