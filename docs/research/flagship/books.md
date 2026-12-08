# Books: flagship research

Apps: `apps/reading-log.utopia.json` (A1), `apps/book-notes.utopia.json` (A2).

Method: rivals as first picked (git 7199ea6), each re-checked on its own App Store listing (one source each, Dec 2026). A feature counts when the listing shows it; "k" gaps (listing silent, general knowledge) are mostly StoryGraph, Hardcover and Literal. Unclear cells (Fable and Hardcover ISBN, Kindle ratings, Hardcover streaks) were not counted. Marks: H = Has (checked in app JSON), C = Can with today's blocks, N:<block> = needs a new block. Sync and CSV import/export are shell features (H).

## App notes

- A1 reading-log: shelves (Want to read, Reading, Read, Did not finish) with genre and mood tags; book page with progress, page updates that finish the book, star rating and review; Open Library search and ISBN scan; cover photo; reading sessions with streak, today's minutes against a goal, trend and heatmap; year card you can share; goals; AI recommendations; reminder; quotes from Book Notes.
- A2 book-notes: quotes and thoughts per book (page, kind, tags, favourite) with search; the same shelves, book page, Open Library search and ISBN scan; shuffled review with a reminder; favourites; goals and year stats; AI recommendations; "reading now" from Reading Log.

## 10 rivals

| # | Rival | Platforms | Source |
|---|---|---|---|
| 1 | Goodreads | iOS, Android, web | https://apps.apple.com/us/app/goodreads-book-reviews/id355833469 |
| 2 | The StoryGraph | iOS, Android, web | https://apps.apple.com/us/app/id1570489264 |
| 3 | Fable | iOS, Android, web | https://apps.apple.com/us/app/fable-books-tv/id1488170618 |
| 4 | Bookly | iOS, Android | https://apps.apple.com/us/app/id1085047737 |
| 5 | Libby | iOS, Android, web | https://apps.apple.com/app/id1076402606 |
| 6 | Kindle | iOS, Android, web | https://apps.apple.com/app/kindle/id302584613 |
| 7 | Literal | iOS, web | https://apps.apple.com/us/app/literal-club/id1566119883 |
| 8 | Hardcover | iOS, Android, web | https://apps.apple.com/us/app/hardcover-app/id1663379893 |
| 9 | Readwise | iOS, Android, web | https://apps.apple.com/us/app/readwise/id1476885528 |
| 10 | Book Tracker: Bookshelf & TBR | iOS | https://apps.apple.com/us/app/book-tracker-bookshelf-tbr/id1491660771 |

## Common features (3+ rivals)

| Feature | #rivals | Which | A1 | A2 | Block if Needs |
|---|---|---|---|---|---|
| Sync across devices | 10 | all | H (shell) | H (shell) | |
| Progress tracking (page or %) | 9 | all but 9 | H | H | |
| Notes / quotes / highlights | 9 | all but 1 | H (review, Book Notes quotes) | H | |
| Book catalog search | 9 | all but 9 | H (Open Library) | H (Open Library) | |
| Goals / challenges | 8 | 1,2,3,4,6,7,8,10 | H | H | |
| Import / export | 8 | all but 5, 6 | H (shell CSV) | H (shell CSV) | |
| Custom lists / tags | 8 | 1,2,3,4,5,8,9,10 | H (genre and mood tags) | H | |
| Shelves (want / reading / read) | 7 | 1,2,3,4,7,8,10 | H | H | |
| Stats and charts | 7 | 1,2,3,4,7,8,10 | H | H | |
| Ratings and reviews | 7 | 1,2,3,4,7,8,10 | H | H | |
| Recommendations | 7 | 1,2,3,4,6,7,8 | H (AI) | H (AI) | |
| Streaks / reminders | 6 | 2,3,4,6,9,10 | H | H (streak, review reminder) | |
| ISBN / barcode add | 5 | 1,2,4,7,10 | H (scan; phones only) | H (scan; phones only) | |
| Friends / social | 5 | 1,2,3,7,8 | N | N | Shared spaces |
| Book clubs / buddy reads | 5 | 1,2,3,7,8 | N | N | Shared spaces |
| Year in review | 5 | 1,2,3,8,10 | H (year card, share) | H (year stats) | |
| Home-screen widget | 4 | 3,4,5,10 | N (in-app widget H) | N (in-app widget H) | Phone widgets |
| Read or borrow books in the app | 4 | 3,5,6,7 | N | N | Ebook reader / store |
| Did-not-finish shelf | 3 | 1,2,3 | H | H | |
| Browse by mood | 3 | 2,3,8 | H (mood tag chips) | H (mood tag chips) | |

## Coverage (20 common)

- Before (old 13-row table): reading-log Has 2/13 = 15%, reachable 77%; book-notes Has 3/13 = 23%, reachable 77%.
- reading-log: Has 16/20 = 80%; doable (Has + Can) 16/16 = 100%; Needs 4.
- book-notes: Has 16/20 = 80%; doable 16/16 = 100%; Needs 4.

## Top missing blocks

- Shared spaces (friends, book clubs)
- Phone widgets
- Ebook reader / store (out of scope for a tracker)
