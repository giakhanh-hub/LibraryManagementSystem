# Dashboard figures

All figures are computed from the database when the page is opened. Dates use the library's time zone (UTC+7).

## Right now

| Figure | Definition |
| --- | --- |
| Titles | books in the catalogue |
| Copies | physical copies that are not withdrawn |
| On the shelf | copies in circulation that are neither on loan nor held for a reservation. A loan recorded before copies existed still takes one of its title's copies |
| On loan | loans without a return date |
| Due soon | open loans due between today and today plus the "due soon" setting (3 days by default) |
| Overdue | open loans with a due date before today. Overdue is never stored as a status |
| Damaged, in maintenance, lost | copies marked as in maintenance or lost |
| Reservations | requests that are waiting or ready for pickup |

## In the chosen period

Both end dates are included. The default is the last 30 days.

| Figure | Definition |
| --- | --- |
| Loans | loans whose lending date falls in the period |
| Returns | loans returned in the period, not counting books recorded as lost |
| Readers who borrowed | distinct readers with a loan in the period |
| Late return rate | returns after the due date divided by all returns, as a percentage with one decimal. Shown as a dash when there are no returns |
| Chart | loans and returns per day for ranges up to two months, per month beyond that |

## Lists

| List | Definition |
| --- | --- |
| Most borrowed | titles by number of loans in the period, up to 8 |
| Least borrowed | titles with a copy in circulation, fewest loans in the period first, up to 8 |
| Categories | loans in the period per category |
| Demand | titles that have readers waiting, with the number waiting and the copies in circulation |
| Longest overdue | the 5 open loans with the oldest due dates |
