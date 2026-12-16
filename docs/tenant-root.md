# The tenant root: a note is a position

Status: **step 2 of 3, 2026-12-15** (step 1 on 2026-12-13). Finn asked for the notion of a note as
a special block type to go. A note is a **position**: a block is top level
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

- `notes_id` is not written or read. The register stays in the log as
  history, and in the cache as rows nothing reads, until a later migration
  drops the rows.
- `isNoteType` goes. Where it meant "top level" the check is "the root holds
  it"; where it meant "a board" or "a tracker" the check is the display
  kind.
- One Unassigned basket, under the notes page: every live block the root
  does not reach through any chain of links. The per-note baskets go.
- `NOTE_TYPE` (`note`) is a type with no meaning of its own. Whether it
  stays as the type of a plain page, or such a block becomes `text`, is an
  open question (section 6).

## 6. Open questions, with the default taken

| #   | Question                                                       | Default                                                                                                                                               |
| --- | -------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Root id: a constant, or derived from the user id?              | The constant `corpus_root`. The tenant column scopes it; a derived id adds a function every reader must agree on and buys nothing.                    |
| 2   | Where a promoted block sits in the root's order.               | Last. A drag on the notes page moves it.                                                                                                              |
| 3   | The type Promote writes in step 1.                             | `note`, only when the type is not a note kind. Temporary: step 2 stops it.                                                                            |
| 4   | The type Demote writes in step 1.                              | `text`, only on a `note`. The block's old type is not remembered: a remembered type is a special case for a transition.                               |
| 5   | A demoted note that nothing else holds.                        | It lands in the root's Unassigned basket (3.4), not deleted and not invisible.                                                                        |
| 6   | Demote on a board or a tracker in step 1.                      | Not offered: without the root on the read side it changes nothing. Step 2 offers it on every top-level row (done).                                    |
| 7   | Notes the MCP server makes between step 1 and step 2.          | Step 2's migration runs the backfill again; the Worker's row door writes the root link from then on.                                                  |
| 8   | A note held by a block and by the root.                        | Both links stay. The block is in two places, as any multi-parent block is. The notes page lists it once.                                              |
| 9   | The order the migration gives the notes the root did not hold. | Title order, after the held ones: the order the notes page shows today, so the page does not change on the day.                                       |
| 10  | The stamp and clock of the migration's events.                 | The migration's own clock, so a revived root link wins over its tombstone. The calendar shows every note as changed on that day, once.                |
| 11  | The `note` type after step 3.                                  | Stays as the type of a plain page, so the type registry and the markdown export are unchanged. Reopen if a plain page needs no type of its own.       |
| 12  | Whether a device needs a new local ladder step.                | No. The events arrive by the ordinary pull and fold into the cache; a data migration on D1 has no local step (migrations/0016, 0020 set the pattern). |
| 13  | Key events validation for the root block.                      | None beyond the general rules: the root is a block with a type and empty text. `validateProps` is per block type and the root has no props.           |
