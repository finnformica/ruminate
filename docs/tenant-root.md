# The tenant root: a note is a position

Status: **done: step 3 of 3, 2026-12-17** (step 1 on 2026-12-13, step 2 on
2026-12-15). Finn asked for the notion of a note as a special block type to go. A note is a **position**: a block is top level
when the tenant root holds it with a `child` link. This document is the
model, the root id rule, what step 1 ships, what steps 2 and 3 will do, and
the open questions with the default taken for each.

The three steps ship on their own, in this order. Each keeps every current
code path working, so a device on the build before can sync with one on the
build after.

## 1. The model

Today a note is a block whose node is typed `note`, `board` or `tracker`
(`NOTE_TYPES`, `src/data/graph.ts`), and `isNoteType` is the one question
every pass asks to list, count, order, delete, share or stop at a note. A
block carries the id of the note it was written in (`notes_id`), and a
block no note reaches shows in that note's Unassigned basket.

After the three steps:

- **A note is a block the root holds.** The tenant root is one node per
  tenant. Its `child` links, in `sort_key` order, are the notes page, the
  sidebar's Notes list, the scope of search, the calendar, the MCP server and
  sharing. Nothing else says what a note is.
- **A block is a block.** It has a type, text, props and children, wherever
  it sits. A block the root holds and a block three levels down are the same
  kind of row. A block can be held by the root and by another block at once:
  that is a block in two places, as any multi-parent block is.
- **Board and tracker stay as display kinds.** The root does not know them.
  A board is a block the root holds that opens as a wall of its pictures; a
  tracker, as a month grid. The kind is the block's `type` (`board`,
  `tracker`) today and stays there, or moves to a prop later (section 6).
- **Title, font, width and metadata stay in the block's props**, and the
  title stays the block's `text`. A promoted block keeps all of them.
- **One Unassigned basket.** A block no root reaches, through any chain of
  links, is unassigned. There is one basket, under the notes page.
- **Promote and Demote are the two gestures.** Promote adds a root link to a
  block; the block keeps its id, content, children and its other parents.
  Demote removes the root link; the block stays wherever else it is held, or
  lands in Unassigned.

What this buys: the folders Finn keeps as deep `h1` subtrees (Customers,
Candidates, Calls) become notes with one gesture and lose nothing. A note
pasted under a block is one block in two places, not a note with a parent.
The 23 `isNoteType` checks and the 21 `notes_id` uses go. Moving a block to
the top level and back is two gestures, with no special move command: a
select-mode paste already links blocks by id, and cut + paste is already a
true move (docs/graph-storage.md, "Mirroring").

## 2. The root id rule

**The root is the block with id `corpus_root`, of type `corpus_root`, in
the tenant's partition.** `CORPUS_ROOT_ID` and `ROOT_TYPE` in
`src/data/graph.ts` are the one spelling.

The id is a constant, not minted and not derived from the user id, because
the tenant column already scopes it. On D1 the primary key of every row is
`(user_id, …)`, so one `corpus_root` per `user_id` collides with nothing. In
the browser the store is one user per profile and has no tenant column, so
one `corpus_root` per store is the same rule. Every device and the Worker
know the id with no coordination, as they know any constant. A block can
never take the id: `docToParts` re-mints a row that claims a reserved id,
and a minted id is `blk_…`.

A shared slice (docs/sharing.md) is cut from a root note down and never
carries the owner's `corpus_root`, so merging slices into the reader's graph
never puts two roots in one graph. The node's `text` is `""` and its props
are null: the root has nothing of its own to say.

The root is not new. `src/data/note-order.ts` made it on the first drag of
the notes page, **ordering-only**: a note the root did not hold was a note
all the same, and the lists fell back to the type for the rest
(`rootChildIds`). Step 1 keeps the id and the type and gives the root its
full meaning: it holds every note.

## 3. Step 1: the root holds every note

Nothing reads the root as the truth yet. Every list, search, the calendar,
the MCP server and sharing still read the type. What changes:

### 3.1 Migration 0035

`migrations/0035_tenant_root_links.sql`, on D1, through the event log, so
every device's `events_log_cache` converges by the ordinary pull
(docs/events-log-cache.md, docs/event-only-sync.md):

1. For every tenant with a live note and no live `corpus_root` block: a
   `create` and a `set` of `type`, `text` and `notes_id`, the four events
   `opsToKeyEvents` writes for a create.
2. For every live note (type `note`, `board` or `tracker`, `deleted` null)
   the root does not hold with a live link: a `create` of the link and a
   `set` of `source_id`, `destination_id`, `kind` and `sort_key`, the five
   events a `link` op writes. The notes the root already holds keep their
   keys and their order. The new links come after them, in title order (the
   order the notes page shows them in today), so the page does not change.
3. The cache rows of those events, and the tenant's `cache_seq` watermark.

Every event carries the migration's own stamp: the migration's clock, counter
0, device `migration:0035`. A tombstoned root link from a note that was
dragged and later left the order is revived by the create, under a stamp
above the tombstone's. The migration is re-runnable: a second pass finds
nothing to write. No compound SELECT has more than two terms (D1 allows
five).

A link is a link. A note held by a block as well (a note pasted into another
note) is linked under the root too. A deleted note is left alone, as is its
retained root link. A loop in a note's blocks is not walked, so it does not
matter. The subtree held by two notes whose home note is gone is not a note
and is not touched. The `h1` folders are not notes and are not touched.

### 3.2 New notes

A new note is created in several places (a title typed on an empty page,
the New menu, a board, a tracker, the MCP server). On the client every batch
goes through one seam (`useApplyOps`, `src/data/store.ts`), which adds the
root link for every note a batch creates, at the end of the root's order
(`withRootLinks`, `src/data/tenant-root.ts`). The MCP server writes on the
Worker and does not; step 2's migration runs the backfill of 3.1 again
before it reads the root (it is re-runnable), and the row door gains the
same rule then.

### 3.3 Promote and Demote

Two entries in the block menu, the right-click popup and the long-press
sheet alike (`block-context-menu.tsx`), in the section with Pin and Share:

- **Promote to note**, on a row the root does not hold: one `link` op from
  the root, at the end of its order. The block keeps its id, content,
  children and its other parents, so it is now a note AND a row where it
  was. Until step 2 the lists read the type, so the batch also sets the
  block's `type` to `note` when it is not a note kind already. **This type
  change is temporary**: step 2 reads the root and the gesture stops
  writing it. A board or a tracker promoted from inside a note keeps its
  kind.
- **Demote**, on a row the root holds whose type is `note`: one `unlink`
  op, and, for the same reason and as temporarily, a `setType` to `text`.
  The block stays reachable where another parent holds it. Held by nothing,
  it lands in Unassigned (3.4). A board or a tracker is not offered Demote
  in step 1: its type is its kind, the lists read the type, so removing its
  root link alone would change nothing on screen. Step 2 offers it on every
  top-level row.

The sidebar shows a promoted block at once: its row is a root link with a
note type, which is what `rootChildIds` and `notesAtom` list today.

### 3.4 The root's Unassigned basket

A former note has no `notes_id`, so until now a block with none that nothing
reached had no basket to show in. The notes page (the Root frame) gains the
basket a note page has: the blocks no note reaches whose `notes_id` names no
live note. It is the first slice of step 3's one basket, and it is where a
demoted note that nothing else holds lands.

### 3.5 `deleteNoteOps`

Deleting a note took with it every block written in it that no other note
reached. A promoted block was written in some note and is a note itself; it
is no longer that note's to take. `deleteNoteOps` leaves notes alone.

## 4. Step 2: the read side

Shipped 2026-12-15, with migration 0036. A note is a root child: the
lists, the first screen, search, the calendar, the MCP server, token
scopes and the share dialog read the root, and `isRootHeld`
(`src/data/graph.ts`) is the one question. What it took:

- `rootChildIds` is the root's live children, with no fallback to the type.
  `noteIds`, `notesAtom`, `sortedNotesAtom`, `reservedNoteIds`, the first
  screen (`readFirstScreenRows`), the MCP server's list of notes and the
  share dialog's choice of roots read the same. A note is a root child.
- Search's `type:` qualifier reads the stored type, so `type:note` becomes
  "held by the root" and a promoted `todo` is found by `type:todo`. The
  calendar folds a day over root children. The MCP scope is the root's
  subgraph.
- Promote and Demote stop writing the type. A promoted `h1` stays an `h1`
  and opens as a page; its row elsewhere is still a heading.
- The note page opens any block the root holds, whatever its type; a board
  or a tracker opens its own page by its kind.
- The Worker's row door (MCP) writes the root link for a note it creates.
  Migration 0036 runs the backfill of 3.1 again first.
- `deleteNoteOps` becomes the delete of a root child: the block, every block
  only it reaches, and nothing by `notes_id`.

Where the code made step 2 differ from the plan:

- **Shared notes: the merged graph names the slice roots.** A shared slice
  carries no root, so `publish` (src/data/shared-mode.ts) puts each slice's
  root in `GraphSnapshot.sharedRoots`, and `opensAsNote` is "the root holds
  it, or it is a slice root" — never the type. The notes map still picks the
  shared ids by type (`createNotesBuilder`): `asNotes` types a slice root as
  a note.
- **`reservedNoteIds`** holds only the root's children of a note kind. A
  promoted heading is a block as well, and is a row in its old note under
  its own id: reserving it would make `docToParts` re-mint that row.
- **The calendar** reads a note as a root child only. A day folds the log
  as it stood then, and 0035's links carry its stamp, so a fold before
  2026-12-15 has none. The fold gives each live node of a note kind that
  no root link row names (live or deleted) the link 0035 wrote for it. A
  demoted note has a deleted root link row, and gets none.
- **Recently deleted** reads a deleted node's root link row: live, a note;
  deleted (a demoted note), not one. A node no root link row names was
  deleted before 0035, which links no deleted note: its type decides, and
  its restore puts it under the root, last.
- **An edit in an up-pivot view** no longer unlinks a note from the root.
  The walk never shows the root upstream, and the diff took its absence for
  a removal (`partsToOps`).
- **A demoted note keeps its type**, so it still draws as a note row where
  another block holds it. It does not open as a page: it focuses in its
  note as any block does (`blockView` focuses any block), Delete removes it
  as a block, and rename and the calendar do not count it. Held by nothing,
  it is in the root's basket. Step 3 makes it a plain row.
- **Migration 0036 must not run again later.** After step 2, a demoted
  `note` is a live note-typed block the root does not hold; the backfill
  would promote it again. The ledger runs 0036 once.

## 5. Step 3: one kind of block

Shipped 2026-12-17, with migration 0037. The root link is the only notion
of a page. What it took:

- **The `note` type is gone** from the type list (`BlockType`,
  `BLOCK_TYPES`), the registry and the block kinds. A stored `note` reads as
  `text` (`asBlockType`), so an older build's write still draws. A new plain
  page is made with type `h1` (`PAGE_TYPE`, `src/data/graph.ts`), its title
  its text: a page is a header section, not a paragraph (section 5.3).
  Migration 0037 wrote `type` = `text` for every live `note` block through
  the event log (section 5.1); migration 0038 made those pages `h1`.
- **`notes_id` is not written or read.** A create writes three key events,
  not four. The register stays in the log as history, in the cache as rows
  nothing reads, and in the validators, which still accept it from a build
  before step 3. The schema ladder keeps migration 0006 as it is.
- **`isNoteType` is gone from every file.** "Top level" is `isRootHeld`
  (or `opensAsNote`, which adds a shared slice's root). A board and a
  tracker are display kinds by type (`isBoard`, `isTracker`,
  `isNoteFamily`). The only reads of the old note types are history, through
  `wasNoteType`, and only for a time before `ROOT_LINKS_SINCE` (the start of
  2026-12-15 UTC, the day 0035 ran in production): a calendar day folded
  before it, and the restore of a delete made before it (Recently deleted).
  From that time on only a live root link makes a page, so the calendar, the
  notes page and the basket agree. A restore writes `text` (or `board`, for a
  board from before migrations/0020), never `note`.
- **A board or a tracker opens its own page only when it is a page**: the
  root holds it, or it is a shared slice's root (`kindPageOf`,
  `src/hooks/open-note.ts`). A demoted board or tracker is a block, and
  focuses in the outline that holds it.
- **A page is made by its root link** (`rootLinkOps`,
  `src/data/tenant-root.ts`), which every maker writes with its `create`: a
  title typed on an empty page (`docToOps`), New note, New board, a tracker,
  a restore and the MCP server's `create_note`. `withRootLinks` at the write
  seam is gone: a type no longer says a create is a page. (New note and New
  board went with the New menu on 2026-12-23: section 5.4.)
- **One Unassigned basket**, beneath the notes page: every live block the
  root does not reach through any chain of links (`unassignedIds`,
  `basketRootIds`, `src/data/basket.ts`). The per-note baskets are gone. A
  note page draws no basket.
- **A paste or a drop at the top level of the notes page makes a page.**
  The Root frame's editor takes `pasteRoots`: a select-mode paste onto a
  top-level row puts the blocks beside it, at the top level, and an
  edit-mode paste or a picture dropped there adds top-level rows. Each new
  top-level row is a page where it landed (`rootLinksAt`, `rootToOps`). A
  block Ruminate's clipboard carries keeps its id, so a cut and a paste
  moves a block to the top level; a copy and a paste puts it in two
  places. No other edit adds or removes a top-level row there. Promote and
  Demote stay. (Superseded on 2026-12-23: every edit adds and removes
  top-level rows there, section 5.4.)
- **MCP**: `promote_block` and `demote_block` reshape the tree as the two
  gestures do, and only they and `create_note` make or unmake a page: a
  block tool refuses `corpus_root` as a parent or as the block.
- **Search**: `type:<block type>` matches blocks of that stored type, a page
  among them. A page's own block is a hit only under a `type:` or a `root:`
  filter (`searchBlocks`, `src/utils/block-search.ts`); elsewhere a page is
  found by its title, as a note, and is not listed twice. `root:yes` is a
  block the tenant's root holds; in the app it is also the root of a slice
  shared with the reader, who has no root of theirs to hold it. The MCP
  server reads one tenant and has no slices, so its `root:yes` is the root's
  alone. `type:note` stays as the old spelling of `root:yes`, so saved
  queries keep working; the query box offers `root:` with `yes` and `no`.
- **Shared slices**: a slice carries no root of the owner's, so its rule is
  its own: the slice's root is a page (`GraphSnapshot.sharedRoots`), whatever
  its type, and its kind is its type, as for a page of one's own. The
  owner's rows are never retyped: `asNotes` and `Slice.rootTypes` are gone
  (docs/sharing.md).
- **Icons**: a board and a tracker keep their kind's icon by type. A plain
  page draws as its type's row, as any block does. Icons by block type are a
  later change.

### 5.1 Migration 0037

`migrations/0037_note_type_goes.sql`, on D1, through the event log, the
pattern of 0035 and 0036 (re-runnable, appends only, two-term compound
SELECTs, its own stamp, device `migration:0037`):

1. One `set` of `type` = `text` for every live block of type `note` — or
   `board`, for a board from before migrations/0020 (a `note` whose props
   carry `board: true`). A deleted `note` keeps its type: Recently deleted
   reads it for a delete made before 0035.
2. A link from its board for every picture a board added that no value has
   taken (a live image whose `notes_id` names a live board, held by no live
   block): the five events a `link` op writes, after the board's last
   child. Before step 3 such a picture was found in the board's Unassigned
   basket by `notes_id`; from step 3 the board holds it itself
   (docs/boards.md).
3. The cache rows, by stamp, and the `cache_seq` watermark.

**A tenant whose cache is behind is not written.** Steps 1 and 2 read the
cache, and a cache behind its log can say what the log no longer does. So
only a tenant whose `cache_seq` is at or above the highest seq of its log
rows that 0037 did not write is retyped and relinked. A tenant that is behind
keeps its live `note` blocks until a later pass; the app reads a stored
`note` as `text`, so nothing breaks meanwhile.

**The watermark moves forward only.** It moves to the last row of the pass,
and only when the first 0037 row above the current watermark is
`cache_seq` + 1: the cache was up to date before this pass's rows. A pass
that wrote nothing for a tenant leaves its watermark as it is, and a second
pass never moves a watermark back or past a row that no append projected.

**Each block and each board link is written once.** A block or a board link
that already has a 0037 event is skipped. Where a stamp in the future (a
device clock ahead) beat this migration's, the later stamp stands, as it
does for any edit, and a re-run does not append a second losing event.

Rehearsed on the local copy of production from 2026-10-30: 17 `set` events
over 5 tenants (5 for Finn's tenant), 0 board links, 0 live `note` blocks
after it, the root's live links unchanged (20), every new cache row equal to
its event, no watermark behind, and 0 events on a second pass. On the
preview clone of production (2026-12-17, the first version of 0037): 18 live
`note` blocks and 21 root links before; 0 and 21 after, 18 events, 0
unexpected.

### 5.3 Pages are headings: migration 0038

Finn's ruling (2026-12-19), on what 0037 did: "the notes blocks have been
converted to paragraph tags where they should actually be header
sections". A page is a header section, not a paragraph. So:

- **A new plain page is an `h1`** (`PAGE_TYPE`): New note, a title typed on
  an empty page (`docToOps`), the MCP server's `create_note`, a restore of a
  `note` from before 0035, and **Make this a note** on a board. Promote,
  Demote and a paste at the top level keep the block's own type.
- **Migration 0038** (`migrations/0038_pages_are_headings.sql`), the
  pattern of 0037 (device `migration:0038`, append and batch
  `migration_0038`, event ids `evt_root_0038_<seq>`): one `set` of `type` =
  `h1` for every live `text` block that the root holds through a live
  `child` link, then the cache rows by stamp and the `cache_seq`
  watermark. Only a tenant whose cache is up to date is written. A board, a
  tracker, a page of any other type, a deleted block and a `text` block the
  root does not hold stay as they are. It appends only, writes each block
  once, and a second pass writes nothing.
- **Nothing reads a page as a paragraph.** The notes page draws each page
  as an `h1` row. An open page draws its title once, above its rows (the
  page block is not a row of its own doc); a focused `h1` page in an
  outline is the frame's title (`titlesFocus`).

Tested on invented tenants (`worker/handlers/pages-heading-migration.test.ts`).
Expected on production (read 2026-12-19, every tenant's cache up to date):
18 `set` events of `type` over 5 tenants (2, 5, 9, 1 and 1), the same 18
blocks that 0037 made `text`, and 0 events on a second pass.

### 5.2 Where the code made step 3 differ from the plan

- **Boards needed a home for untagged pictures.** A board found its
  untagged pictures in its own basket by `notes_id`. With one basket and no
  `notes_id`, a picture added from a board is a child of the board; a value
  takes it from the board (`setValueOps` unlinks the board), and clearing its
  last value, or deleting the value, puts it back under the board. The
  board's Unassigned section is the pictures it holds itself, at its top
  level. The place is the one difference the data keeps: a picture a person
  puts under any other block in the outline is an outline picture, and a
  value never takes it from that block. A picture a person puts at the
  board's top level with no value is Unassigned, which is what it is.
- **Known gap: a board picture from a build before step 3.** Such a device
  adds a picture from the board with `notes_id` and no link. Migration 0037
  linked the pictures there were when it ran; one added later by an old build
  is a loose block in the Unassigned basket, not on its board. Accepted: the
  window is the few days Finn's devices take to update. If it ever matters,
  the fix is a client-side adoption on board load: a loose image whose
  `notes_id` names the board is linked under it.
- **`reservedNoteIds` is gone.** It kept a row from taking another note's id.
  A page is a block now, so a row with a page's id is that page in one more
  place. `docToParts` still re-mints a row that claims the doc's own id.
- **A restore made before step 2 found the note's basket by `notes_id`.**
  It now takes the blocks of the delete's stamp that no live block holds,
  when no other note shares the stamp.
- **A pinned block opens in the first page that reaches it.** One no page
  reaches is in the basket and is not in the Pinned list. A fresh device
  lists a pinned block when its page is in the graph, not at the first
  screen: the first screen carried the block's `notes_id`.
- **Search does not repeat a page's title.** A page of any type is found
  by title as a note. Its own block is a hit only under a `type:` or a
  `root:` filter, so `type:h1` lists the plain pages (`h1` since 0038) with
  the headings inside them. A page is not inside itself: `type:heading
in:X` lists the headings of X, not X.

### 5.4 The notes page edits as any page: no New menu

Finn's ruling (2026-12-23): "the root render the SAME component as the rest
of the app and clicking on a new row just mints a new block which i can
interact with and automatically links it to the block, no special-casing."
So:

- **The New menu is gone**: the **+** in the sidebar's header, in the page
  header with the sidebar closed, and in a phone's page header, the phone
  nav bar's compose button, and the New board and New tracker dialogs. A
  page is a row typed at the top level of the notes page. A board and a
  tracker are made with `/board` and `/tracker` in any row
  (docs/boards.md, "A board in a note").
- **The Root frame's editor has no guard of its own.** It took
  `fixedRoots`, `movableRoots` and `pasteRoots`, which refused every edit to
  the top-level rows except a move, a paste and a drop. Now it takes only
  `listed`, which draws a heading at the body's scale. It keeps a starter
  row when the root holds nothing, and the page's foot adds a row at the
  end, as on any page. A select-mode paste onto a page row goes into it,
  as on any page.
- **A new top-level row is a page where it lands.** Enter, the page's foot,
  a paste, a drop and an outdent add a row to the doc; the save
  (`rootToOps`, `src/hooks/results-doc.ts`) creates the block and writes
  the root's `link` to it at the row's place (`rootLinksAt`). No other path
  makes the link.
- **A row taken out of the top level lets go of the root.** Backspace, a
  cut, a delete and an indent remove a row from the top level; the save
  writes the root's `unlink` (`demoteOps`), as a note lets go of a row. A
  row the doc still holds (an indent) stays where it went. A row the doc no
  longer holds stays in the Unassigned basket, unless it is blank or an
  undo takes it back, which is deleted. Before this, the editor refused the
  edit and drew the row again.
- **A top-level row's type is the edit's to change.** `partsToOps` keeps a
  page's own type, and `rootToOps` reads each top-level row as a page, so a
  bullet stripped or a row turned into a to-do on the notes page was lost.
  `rootToOps` now writes the type of each top-level row the edit changed.
- **<kbd>⌘</kbd> <kbd>⇧</kbd> <kbd>O</kbd>** opens the notes page with a new
  row at its end (`useNewRootRow`, `src/hooks/new-root-row.ts`), as a click
  on the page's foot. <kbd>⌘</kbd> <kbd>⇧</kbd> <kbd>B</kbd> (New board) is
  gone.
- **Make this a board** and **Make this a tracker** are gone from the
  note's menu: unused, and the slash commands do the job. **Make this a
  note** stays.

The link model is the same: a page is a block the root holds with a
`child` link. No migration, no new op, no new link kind.

## 6. Open questions, with the default taken

| #   | Question                                                       | Default                                                                                                                                                 |
| --- | -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Root id: a constant, or derived from the user id?              | The constant `corpus_root`. The tenant column scopes it; a derived id adds a function every reader must agree on and buys nothing.                      |
| 2   | Where a promoted block sits in the root's order.               | Last. A drag on the notes page moves it.                                                                                                                |
| 3   | The type Promote writes in step 1.                             | `note`, only when the type is not a note kind. Temporary: step 2 stops it.                                                                              |
| 4   | The type Demote writes in step 1.                              | `text`, only on a `note`. The block's old type is not remembered: a remembered type is a special case for a transition.                                 |
| 5   | A demoted note that nothing else holds.                        | It lands in the root's Unassigned basket (3.4), not deleted and not invisible.                                                                          |
| 6   | Demote on a board or a tracker in step 1.                      | Not offered: without the root on the read side it changes nothing. Step 2 offers it on every top-level row (done).                                      |
| 7   | Notes the MCP server makes between step 1 and step 2.          | Step 2's migration runs the backfill again; the Worker's row door writes the root link from then on.                                                    |
| 8   | A note held by a block and by the root.                        | Both links stay. The block is in two places, as any multi-parent block is. The notes page lists it once.                                                |
| 9   | The order the migration gives the notes the root did not hold. | Title order, after the held ones: the order the notes page shows today, so the page does not change on the day.                                         |
| 10  | The stamp and clock of the migration's events.                 | The migration's own clock, so a revived root link wins over its tombstone. The calendar shows every note as changed on that day, once.                  |
| 11  | The `note` type after step 3.                                  | Gone (Finn, 2026-12-15). A plain page is an `h1` block the root holds (per 0038); 0037 retypes the live `note` blocks. A stored `note` reads as `text`. |
| 12  | Whether a device needs a new local ladder step.                | No. The events arrive by the ordinary pull and fold into the cache; a data migration on D1 has no local step (migrations/0016, 0020 set the pattern).   |
| 13  | Key events validation for the root block.                      | None beyond the general rules: the root is a block with a type and empty text. `validateProps` is per block type and the root has no props.             |
| 14  | How a block becomes a page without a menu.                     | By position: any row added at the top level of the notes page (section 5.4). Promote stays.                                                             |
| 15  | Where a board's untagged picture lives.                        | Under the board itself; a value takes it, and clearing the last value puts it back (section 5.2).                                                       |
| 16  | What a page is in a shared slice.                              | The slice's root, whatever its type; its kind is its type (section 5).                                                                                  |
| 17  | The MCP search `type:` qualifier.                              | The block's stored type, as the client's; `root:yes` / `root:no` asks whether the root holds it.                                                        |
