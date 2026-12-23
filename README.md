# Virtual Library

Choose **Tour the demo** to browse sample books by shelf or walk through the furnished Reading Nook with **Explore**. Return to **Demo library**, then choose **Start my library** or **Resume my library**. The sample books and placements never enter your collection.

Start a guest catalog of finished books. Choose **Place on shelf** beside a completed book, select an open position in the Reading Nook by touch, click or arrow keys, then confirm or cancel. Data stays in this browser profile on this origin. Clearing site data erases the catalog and arrangement. The [PRD](PRD.md) describes the planned library experience.

## Combine reading logs

Choose **Import CSV** and give each log a consistent source name. Map the title, author and finish date, then expand **Editions, ratings and record IDs** for optional columns. Use Print, Ebook or Audiobook with an edition name or ISBN. Map a rating scale for scores outside the default five-star scale. A record ID should identify one read in that log. Without an ID, repeat detection uses the source, title, author, format, edition and finish date.

Review the rows before confirming completions. For matching titles and authors, the same named edition and exact day across sources can link to a saved read. Check nearby dates or different formats before linking. Choose **Separate reread** for another completion of the same work, or **Different work** for a separate book.

Open **Reading history** → **Source records** to compare original dates and scores or separate a mistaken match. Repeating the same import respects these choices. Keep the same source name and column mapping when re-importing.

When a rating changes, compare the saved and incoming scores and check **Update source rating** to accept that revision. An empty cell in a mapped rating column means unrated. Leave the column unmapped to skip rating updates. Missing records stay in the library. **Source records** keeps the original score, scale and later revisions.

In **Reading history**, edit a read to choose its **Preferred source**. Changing the rating yourself protects it, including a choice of **Unrated**. Clear **Keep my rating on re-import** to follow imported scores again. Conflicts without a preference keep the displayed rating. Only quarter-star ratings out of five can set it automatically.

### Resume an import

**Review rows** saves one CSV, including unmapped columns, in this browser. **Pause review** keeps the last group of checked rows. Once you see the books, choose **Save & close** to keep your selections too. **Cancel** or **Discard file** removes the pending file without changing the catalog.

After an interruption, choose **Import CSV** → **Resume review**. Check your selection and confirm again. If the catalog changed in a way that affects your choices, select the rows again. A successful import removes the temporary file and adds one entry to **Import history** in **Import CSV**. This log and pending files stay in the browser and are excluded from catalog exports.

### Audible library exports

Choose **Import CSV** for a comma-separated [audible-cli library export](https://github.com/mkb79/audible-cli/blob/274539eba80a63ddccb79a9ec4f59b2fe911e232/src/audible_cli/cmds/cmd_library.py) (choose CSV instead of the default TSV) or the [Audible Library Extractor](https://joonaspaakko.gitbook.io/audible-library-extractor/gallery/csv-export) default CSV. Keep **ASIN**, **Title**, **Authors** and either **is_finished** or **Progress**. These two library formats are supported. Amazon account archives and listening event logs are outside this importer.

**Select marked finished** selects new titles with an explicit True or Finished flag. Purchases and progress percentages alone stay unconfirmed. Choose **Unconfirmed**, search by title or author, then confirm the visible new titles you finished. Uncheck exceptions and review matches individually. Clear the search and choose **Selected** to check your whole batch before importing.

The library keeps purchase dates separately and leaves completion dates unknown. The same ASIN identifies one library item across both files. To count a second listen, add a reread in **Reading history**. Ratings, descriptions and URLs stay out of the import.

### StoryGraph exports

Choose **Import CSV** and select your StoryGraph library export. Check each reading status and date before saving. Each dated reread has its own checkbox. The single star rating on a row goes to the latest read. Earlier scores from prior imports stay intact. Books without an ISBN or format are still usable.

Only **read** counts as finished. Planned, currently reading and abandoned entries go to the reading list. If the read count disagrees with the dates, check the flagged row in your file. For multiple reads, give each a distinct finish date in **Dates Read**, separated by commas. Leave a single unknown date blank. Use year-first dates or ranges such as `2024/01/15-2024/02/03`. Older **Last Date Read** values with a trailing year use day/month/year.

The file stays on this device. Reviews and tags are excluded. Each batch supports up to 500 entries including rereads, within the 256 KB file limit.

## Track a book in progress

Enter a title and author and choose **Plan to read**. In the reading list, open **Track reading** → **Start reading**. Save progress as a whole percentage. Even 100% leaves the book in the reading list until you choose **Mark finished** → **Confirm completion**.

**Abandon** keeps the percentage where you stopped. **Start again** begins at zero. After finishing, open **Reading history** to edit dates and editions, start tracking a reread or record one you already finished. Rereading preserves previous reads and the book’s shelf position.

## Write in your private reading journal

Choose **Journal** beside a book, then **Write a review** or **Reflect**. Select text and use the formatting controls, or type `**bold**`, `*italic*`, `[link](https://example.com)` or `||spoiler||`. Spoilers stay folded until you open them. Wait for **Saved in this browser** or choose **Done** to save immediately. If saving fails, copy your text before leaving.

Open **History** under an edited entry to read and restore an earlier version, including its event date. The version you replace stays in History. **Trash** removes an entry from both journals and the open book. Open **Trash** in either journal and choose **Recover entry** within 30 days. Private exports include revisions and recoverable trash. Restoring an export keeps the original deadline. Older downloaded files can still contain the text.

Choose **Journal** beside a book, then **Write a note**. Attach it to the whole work, a saved edition or a particular read. Use **Reading history** to record editions and rereads. The event date can be a day (`2004-09-18`), month (`2004-09`), year (`2004`), approximate year (`~2004`) or blank. Choose **Save note** before leaving the editor.

To save a passage, record an edition in **Reading history** first. Choose **Journal** → **Add a quote**, select the source edition and enter a page or range, chapter, ebook location, percentage, audio timestamp (`12:30` or `1:12:30`) or custom reference. Choose **Unknown** if you don’t remember the location. Enter the quotation and choose **Save quote**. When you browse another edition in the open book, each quote still names its original edition.

Open **Reading journal** near the top of My library to find entries across books, most recently edited first. Either journal lets you edit the same entry. Its original writing time stays separate from its event date. Entries stay in this browser and are included in private catalog exports. Undo keeps a book for review if an entry would lose its book, edition or read.

## Rate a read

Open **Reading history** and edit a read or add a reread. Choose **Unrated** or a score from 0 to 5 in quarter stars. Zero counts as a rating. The catalog and Inspect show the latest rated read. Finish dates take priority when they distinguish reads. For ties, overlapping dates or unknown dates, the last recorded eligible read wins.

To keep a separate score through future rereads, choose **Edit** next to **Overall**, pick a score and save. Select **Use latest rated read** and save to return to automatic ratings. Neither choice changes the individual scores.

## Choose which copies to display

Each finished book starts with one copy. Record the editions you used in **Reading history**, then choose **Display options** → **Add copy** beside another completed edition. Close the dialog and use **Place on shelf** beside that edition. Each copy has its own position. Your reads and ratings stay together.

**Unshelve** frees a shelf or desk position and keeps the copy waiting, even when the bookcase is full. Placed and waiting copies both count toward your intended display. **Remove copy** drops an extra copy from that count and keeps its edition in your history.

**Archive book** takes all its copies off display. You can still search, inspect and edit the book. Choose **Restore book** in Display options to return its copies unshelved. Archiving and removing extra copies reset the session’s shelf undo history. Display changes never add or remove completions.

## Back up a guest library

After the production app has loaded and installed its offline files, reopen the same address in the same browser to work offline. Choose **Export & restore** → **Export catalog** to download a private JSON file with your saved books, private notes, and shelf and desk positions. Keep it outside browser storage. The file is unencrypted.

In an empty guest library, choose **Export & restore** → **Choose file**. Check the book and display counts, then choose **Restore catalog**. The app checks the version, checksum, records and arrangement before saving them together. Restore never merges with or replaces an existing catalog.

If saving a book fails, leave the form open and free up device space without clearing site data. Retry or choose **Export with unsaved book** in the form. That download includes the pending book alongside your saved catalog. A regular export includes only saved books.

## Explore the Reading Nook

Choose **Explore** to enter the furnished room. Its three shelves show the same saved copies as the organizer. Select a spine to read the title, author and position. **Organizer** returns to the 2D library, which also works without WebGL 2.

- Walk with **WASD** and turn with the arrow keys or by dragging. **Free look** captures the mouse. Press **Esc** to release it.
- Tap a destination or use the four movement buttons. Travel keeps your view direction. Choose **Face bookcase** at the case to look straight at the shelves. Use **Zoom in** for smaller lettering.
- Open **Controls** to change the walking keys, turn without dragging, show a joystick or switch to instant travel. Reduced motion uses instant travel automatically.

## Move a bookcase

Choose **Floor plan** in the organizer, or **Arrange** inside Explore. Tap the plan, pick a place from the list, step or type the position, or turn the case by 90°. Both views show a preview and save nothing until you choose **Confirm move**. Books, locks, reserved gaps and groups stay exactly where they are on their shelves.

A bookcase can't block the Entrance, the inner door, or the walking route to a stop or another bookcase, even with instant travel on. A tight passage shows a warning that you can accept.

Choose **Add bookcase** for another case, then switch between them above the shelves. Before **Remove** takes a loaded case away, choose whether its books transfer to another bookcase or become unshelved. The preview says how many keep their position, move or don't fit. Every book, reading history and journal stays in the catalog. **Undo** and **Redo** cover all these changes during the same session.

## Customize a bookcase

Choose **Customize bookcase** in the organizer, or **Arrange** and then **Customize** inside Explore. Change the finish, width, depth, number of shelves and the height of each shelf, or add dividers. The drawing shows the new case with your books in it, and nothing is saved until you apply.

A new finish never moves a book. When the size changes, every book that still fits keeps its exact place. The preview lists each book that no longer fits, why, and where it would go. Choose **Reflow to open space** to move those books to the nearest place they fit, or **Unshelve displaced books** to keep them only in the catalog. **Cancel** leaves the case and its books exactly as they were, and **Undo** restores both during the same session.

A larger case still has to leave the doors and walking routes clear.

## Browse and inspect

Choose **Focus shelf** from the organizer or Explore. If you picked a spine in the room, Shelf Focus starts on that book. Use the up and down buttons to change shelves, zoom in, then scroll sideways or use the arrows beside the title to browse individual copies. Select a spine or its caption to inspect it.

Drag to turn the book, or use the rotate, tilt and zoom buttons. **Return book** or **Esc** restores the shelf. The close button exits directly, and another **Esc** from the shelf also returns to the previous view. Inspection leaves the saved position untouched, even if you close the browser. All shelf and book controls work without WebGL.

## Carry a book to the desk

Inspect a shelved book from the catalog or **Focus shelf**, then choose **Carry to desk**. In Explore you can keep walking or choose **Armchair** and **View desk** to see the surface beside the lamp. The original shelf position stays reserved until you choose **Confirm move to desk**. Cancelling or closing the page keeps the original placement.

The reading desk holds one book. Choose **Move** in the catalog to put it back on a shelf, or use **Undo** and **Redo** during the same session.

## Local development

Use Node.js 24 and npm. Run `npm ci`, then `npm run dev` and open the localhost address Vite prints.

## Verification

Install the test browser once with `npx playwright install chromium`. Run `npm run check` for the catalog tests, type checking, production build and Chromium tests. On Linux, install browser system dependencies with `npx playwright install --with-deps chromium`.

For a manual offline check, run `npm run build` and `npm run preview`. Open the preview on localhost while online, wait for service worker installation, disconnect, add a book, place it on a shelf and reopen the same address. Production requires HTTPS. The development server skips service worker registration.
