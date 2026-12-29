# LibraryManagementSystem

A full-stack library management system for book cataloging, reader management, and borrowing operations.

## Current features

- Sign-in, sign-out and role-based access for librarians and readers
- Book category management: search, paginated list, add, and delete (blocked while a category still has books)
- Loan creation with a confirmation step, enforcing per-role borrowing limits, loan periods, overdue blocking and stock availability
- Borrowing history by book or by reader, with search, date filtering and detail views

Other parts of the system, including full book and reader management, returns and renewals, are not implemented yet.

## Technology

- **Frontend:** Vue 3, Vue Router, Vite
- **Backend:** PHP JSON API with PDO
- **Database:** MySQL 8.4 (also tested on MariaDB 10.4)
- **Testing:** Playwright, Node.js and PHP test scripts

## Repository status

This repository currently holds this overview only. The source code will be added once permission to publish it has been confirmed.

## Maintainer and credits

This extended version is developed and maintained independently by **Nông Gia Khánh**.

It builds on source code originally developed collaboratively in a repository maintained by [DangTAnh](https://github.com/DangTAnh). Earlier contributions came from [DangTAnh](https://github.com/DangTAnh), [anhzxje](https://github.com/anhzxje) and [giakhanhcb05-cpu](https://github.com/giakhanhcb05-cpu). Rights to earlier contributions remain with their respective authors.
