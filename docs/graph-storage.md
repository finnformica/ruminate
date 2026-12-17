# Graph storage

The database-backed storage architecture Ruminate runs on, and the principles
it rests on: stable `blk_` ids, multi-homing by reference, the `src/data`
seam, and view state kept as UI state. The schema
itself — and the reasoning behind it — is
[graph-schema-v2.md](./graph-schema-v2.md); this document describes how the
app runs on it.

## The architecture: database-authoritative, blocks-first

**Built 2026-10-30: the cache of the log** ([events-log-cache.md](./events-log-cache.md)).
The browser pushes and pulls events only. The log is the truth, and the
one projection on the server and on every device is `events_log_cache`:
one row per key of every block and link, updated in the same transaction
as each batch and each pulled page. A conflict resolves per key by a
hybrid logical clock stamp, and `seq` is only the sync cursor. A new device
takes one snapshot of the replica's cache, then the log. The `nodes` and
`link` tables this document describes stay in D1, unwritten, until a later
migration drops them; the row endpoints are served from the cache to the
builds before this one. See also [event-only-sync.md](./event-only-sync.md).

**Database storage is THE app.** After GitHub sign-in — which is identity for
the Worker API and, since the multi-tenant cutover, names the tenant — data
loads from the user's server corpus (the authoritative cross-device copy), the
local SQL store is the runtime store, and saves write locally and push to the
replica through the replica queue. Signed out, the sample notes render. There
is no git anywhere in the data path.

**One database, scoped by column.** Every user's corpus lives in the same D1
database, in the rows whose `user_id` is theirs. That was a deliberate
reversal of the Durable-Object-per-user design, made for data visibility — the
D1 console lets the owner inspect and diagnose a real corpus, which a DO's
private SQLite has no way to offer — and paid for with structural mitigations
rather than hope: handlers receive a `TenantDb` minted only from a verified
identity, it binds `user_id` itself, it refuses unscoped statements at
runtime, and `npm run check:queries` fails CI on one. The full decision record,
including what is given up, is docs/multi-tenant-design.md §0.

**Nothing is hard-deleted.** Since schema v3, deleting a block or a note
stamps `deleted_at` (and bumps `updated_at`, so the tombstone replicates like
any edit). Reads discard tombstones at read time, so the app looks exactly as
it did; the rows survive, which is what makes a restore possible later.

**The graph is truth; markdown is a projection.** Since schema v2, both
databases hold typed `nodes` + containment `link` rows, not markdown. A note's
markdown is the _rollup_ — `rollup(pageId)` walks the page node's child links
in sort-key order and serializes each node by type — and every save is parsed
back into row diffs by `docToGraph`/`docToGraphParts`
(`src/data/graph.ts`). The round trip is a **one-step convergence**: a single
ingest+rollup pass may deliberately normalize the bytes (see "Data quality"
below), and its output is a strict byte-for-byte fixpoint of any further pass
— the most heavily tested invariant in the app (`src/data/graph.test.ts`).
Markdown already in normalized form round-trips byte-identically.

```
local SQLite runtime store (sqlite-wasm / OPFS)   ← the store the app runs on
    │  PUT /api/replica/events  (the device's events, src/data/replica-sync.ts)
    │  PUT /api/replica/notes   (row push: full pushes and older clients)
    │  GET /api/replica/notes   (boot + since-cursor row pulls, src/data/d1-note-source.ts)
    ▼
one D1 database behind the Worker                 ← the authoritative cross-device copy
    every corpus row carries `user_id`; a handler only ever holds a `TenantDb`
    bound to the server-verified GitHub id (worker/tenancy-db.ts —
    docs/multi-tenant-design.md §0)
```

### How the app is fed

Everything above `src/data` reads one atom: `graphSnapshotAtom`, the
`GraphSnapshot` of every live row (`nodes` by id, `childLinks` by parent, and
the same link rows again as `parentLinks` by child — the reverse index, a
by-product of building the snapshot rather than a scan of it).
`src/data/database-mode.ts` serves the store's cache of the fold of its
event log into `databaseGraphAtom` (docs/event-sourcing.md, "The client's
tables are a cache of the fold"), and
`graphSnapshotAtom` reads it whenever a user is
signed in. `notesAtom` is derived from it per page (`src/data/note-meta.ts`:
title, props, tasks, headings, memoized
by the page's row identities), search and the block index read those notes,
and the open note's editor walks its page straight off the snapshot
(`noteView` via `useNoteDoc` — lazily, descending only where the reader's
folds open a row, and in the directions the reader chose, upstream as well
as down by default; in focus, the same walk from the block, `blockView`). Markdown is a projection at the edges only —
the rollup for copy, share and export, `parse` for pasted or imported text.

A small XState machine (`src/global-state.ts`) handles the rest: auth
resolution at boot (`resolvingUser` → `signedIn` / `signedOut`) and
sign-in/sign-out. Signed out, `graphSnapshotAtom` reads `sampleGraphAtom`
(hard-coded sample blocks, `src/data/sample-graph.ts`), which the same
writers edit in memory. The write seam (`src/data/store.ts`) is one hook,
`useApplyOps`: every writer — the editor's diff (`docToOps`), rename, page
props, create, delete — hands it a batch of graph ops
(`src/data/ops.ts`), routed to `databaseApplyOps` signed in and to the sample
atom signed out.

### Boot, saves, and sync

**Decided 2026-10-20.** With event-only sync, boot opens the store and
reads the cache by index; a save appends events and updates the cache in
one transaction; the pull and the push carry events only, and there is no
row pull, row push or full push (revised 2026-10-21)
([event-only-sync.md](./event-only-sync.md)). The text below is the app
until then.

- **Boot:** open the SQL store (OPFS; per-tab fallback to memory) → serve
  the cache's live rows into the atoms immediately, with nothing to fold →
  pull rows from D1 (full corpus on first boot; `?since=<cursor>` after), kept
  only for the fold check → pull the events past the events cursor into the
  log and the cache, in one transaction per page, and from it into the
  atoms. The
  pull cursor persists in the store's `meta` table (`d1_pull_cursor`), so it
  can never outlive the data it describes. Two bindings are checked before any
  local row is read: the store's `store_owner` (a different signed-in identity
  wipes the cache) and its `cache_generation` — bumping `CACHE_GENERATION` in
  `database-mode.ts` makes every device discard its local copy once and
  re-pull, the escape hatch for a protocol change that leaves old caches
  holding rows nothing can correct.
- **Saves:** a batch of ops is applied to the graph atom synchronously (the
  UI never waits) and coalesced for 150 ms, then written to the SQL store
  verbatim — it is already the **row diff**: nodes whose type/text/props
  changed, links whose sort key changed, deletions — and that diff (not a
  whole-note replace) is queued for the replica — write-behind, coalesced by
  row, backoff-retried (`replica-sync.ts`). Pulls, repairs, ⌘S and hiding or
  closing the tab flush pending ops first; closing also flushes the replica
  queue with `fetch keepalive`.
  The push loop is not leader-gated: every tab pushes its own writes, and
  per-row last-writer-wins at the replica makes concurrent tab pushes safe.
- **Cross-device sync:** visibility change, window focus, and coming back
  online (plus a retry timer after a failed pull) re-run the since-cursor
  pull. Pulled events flow through the cache into the graph atom (pending
  local ops re-applied on top); the open editor re-walks its page from the
  new snapshot, so another device's edit shows the moment it lands.
- **Offline:** the OPFS store serves everything. While the browser says it
  is offline (`navigator.onLine === false` — a definite "no network"; `true`
  only means "not known to be offline") neither a push nor a pull is
  attempted: pushes queue, pulls wait, nothing is recorded as an error, and
  the `online` event runs both at once (a timer re-checks the flag as a
  backstop). The sidebar's sync status reads **Offline** in place of Synced /
  Saving / Sync failed, with a tooltip saying notes are saved on this
  device and will sync once the network is back; it is not a button, since
  a click could do nothing. A first-ever boot while offline shows an
  explanatory empty state; anything written then is kept locally and synced
  later. If a _second_ tab opens while another holds the OPFS database, the
  tab says so honestly ("open in another tab — temporary in-memory copy",
  with a reload action) instead of showing an empty corpus; detection is a
  Web Lock the owning tab holds.

### Conflict semantics: per-row last-writer-wins

**Decided 2026-10-20.** Per-row last-writer-wins on `updated_at` gives way
to per-field last-writer-wins on each event's hybrid logical clock stamp,
on the browser and in the server's projection alike
([event-only-sync.md](./event-only-sync.md), "The fold").

Sync is per-row LWW on `updated_at` in the browser. The replica resolves each
field of a row by the stamp of the event that set it (docs/event-sourcing.md,
"The projection resolves by stamp"). There is no merge machinery, but the
unit of conflict shrank from a note to a row:

- Two devices editing _different blocks_ of the same note now merge cleanly —
  each edit is its own node row. Concurrent sibling inserts are two distinct
  link rows that both survive. Only edits to the _same block_ collide, and the
  later push wins.
- A pull never touches rows belonging to a note with a queued or in-flight
  local push (`ReplicaSyncHandle.pendingNoteIds`, expanded to the page's
  subtree), so pull timing cannot revert an edit that is on its way out — and
  a locally created, not-yet-pushed note cannot be "deleted" for being unknown
  remotely.
- The editor's remote-change notice still protects **unsaved** local edits: a
  pulled change landing under uncommitted typing raises the non-blocking
  "updated on another device" notice, and a plain save stays blocked until the
  user picks a side ("Show latest" / "Save mine anyway").
- Known sharp edge — the cross-parent move (delete-link + insert-link, two
  rows) is not atomic under plain LWW; see graph-schema-v2.md. Accepted at
  current scale; the delete-rescue rule means a dropped listing resurfaces at
  the page root rather than disappearing.

### Since-pull fidelity (accepted limits)

Incremental pulls return rows with `updated_at >` the since-timestamp, per
table. Consequences, accepted and mitigated:

- Clock skew between devices could miss a change → the client pulls with a
  10-minute overlap window (`SINCE_OVERLAP_MS`); re-applying identical rows is
  a no-op under LWW.
- Deletions travel as ordinary rows carrying `deleted_at`, so a delete is just
  another change the since-pull returns and the client applies.
- **Silence means "unchanged", never "deleted".** A since-pull carries the
  changed rows and nothing else. It used to carry the full key list of both
  tables as well (`nodeIds`, `linkKeys`), and the client deleted local rows
  absent from them; tombstones made that channel redundant, and it cost
  O(corpus) rows read on _every_ pull — every focus, visibility change and
  `online` event, per device — which is what put a barely-touched app at 82%
  of the D1 free-tier daily read limit. It is gone.
- The one thing the key lists could still say is "this row was purged
  outright", and nothing purges: the query guard refuses a `DELETE` from
  `nodes`/`link` (`sql-tenancy-guard.ts`). Rows hard-deleted _before_ soft
  deletes existed left no tombstone, though, so a device could hold one
  forever once absence-detection went away — which is why removing the lists
  came with a bump of `CACHE_GENERATION` (`src/data/database-mode.ts`): every
  device discards its local copy once and re-pulls the corpus clean.

### History

The tables hold current state; history is the event log beside them
(docs/event-sourcing.md): every change to a block, link or view, appended on
the replica and held by each device. The calendar reads it — a day shows
what was written on it — and a note's version history and a restore from a
past day will read the same log. History begins where the log did: nothing
before it was recorded, and the calendar says so for those days.

- **File attachments**: uploads were a git-repo feature; legacy `/uploads`
  references in note content render as inert placeholders.

## The contract: `NoteStore`

`src/data/note-store.ts` is the whole storage seam: `getGraph` (the live
rows as a `GraphSnapshot`), `applyOps` (a batch of graph ops landed verbatim
as row upserts and tombstones, returning the row diff the replica pushes),
`getAllRows` / `applyPull` (the replica exchange, tombstones included),
`clear` (a cache reset), and `getMeta` / `setMeta` for the pull cursor and
owner. The store never sees markdown: what to write is decided above it
(`docToOps`, `deleteBlockOps` in `src/data/ops.ts`), and the markdown
projection is `rollup` over the snapshot. `src/data/sql-note-store.test.ts`
pins the row-level behaviour — diffs, one timestamp per delete, tombstones
that render as absent but travel on push, the migration ladder.

## Schema (`migrations/0001` → `0002` → `0004` → `0006`)

Wrangler d1 migration files, written in strictly shared SQLite dialect.
`0001` created the v1 markdown-as-truth tables; `0002` creates the v2 graph
and drops them; `0004` is v3 — soft deletes on both engines, plus the tenant
column on D1; `0006` is v4 — `notes_id` on nodes, the note a block was written
in, backfilled on D1 by a recursive walk from every page and, on the browser
store, added as a bare column and filled by the re-pull `CACHE_GENERATION` 4
forces. Since step 3 of docs/tenant-root.md nothing writes or reads it: the
one Unassigned basket is what the root does not reach. Full DDL
and rationale in
[graph-schema-v2.md](./graph-schema-v2.md); in brief:

`0008` is outside that ladder, like the control-plane `0003`: it is not DDL at
all but a one-off **data** rewrite on D1, the stored note-root `type` value
from `page` to `note`. The browser store does not migrate data — it is a cache
— so the rewrite reaches it the way every other change does, by advancing each
rewritten row's `seq` so the ordinary since-pull carries it (one row per
note). `updated_at` is deliberately left alone: 0005 separated delivery from
last-writer-wins intent, and stamping intent here would let a migration beat a
real edit a device wrote before the deploy and has not pushed yet.
`CACHE_GENERATION` 5 rides along as belt-and-braces — a store is served into
the atoms at boot before the first pull lands, and stale `page` rows in that
window would read as an empty corpus rather than a loading state. A client too
old to understand `note` roots is refused outright by the replica protocol gate
(`REPLICA_PROTOCOL` 2). The gate has to be closed first —
`MIN_REPLICA_PROTOCOL` raised in the dashboard — because `npm run deploy`
applies migrations before it uploads the bundle.

### One dialect, two shapes

The identical files no longer produce identical tables, and that divergence is
deliberate and documented in one place (`src/data/corpus-schema.ts`):

- **D1** applies `0004_tenant_columns.sql`: `user_id INTEGER NOT NULL` on
  `nodes`, `link`, and `meta`, leading every primary key and index
  (`(user_id, id)`, `(user_id, source_id, destination_id, kind)`,
  `(user_id, key)`). SQLite cannot ALTER a primary key, so `0004` rebuilds
  each table and copies the existing single-tenant rows in, stamped with the
  owner's id. The `link → nodes` foreign keys are dropped: nothing is
  hard-deleted, so `ON DELETE CASCADE` can never fire, and retaining links to
  tombstoned nodes is the point.
- **The browser store** gets `deleted_at` and nothing else — one user per
  browser profile, so a `user_id` column there would be a constant. Its v3
  step is two `ALTER TABLE … ADD COLUMN` statements, no rebuild.

`ensureCorpusSchema(driver, migrations, tenancy)` selects the step; the
`"columns"` mode exists so the worker test suites build the exact D1 shape
from the exact file D1 runs, which is what keeps the seam honest rather than
merely described.

### `deleted_at` (both tables, both shapes)

`NULL` = live. A delete stamps it — never a `DELETE` statement — and all rows
one delete operation retires share one timestamp, so a future restore is
"revive the rows stamped at T". Reads discard at read time
(`buildGraphSnapshot` drops tombstoned nodes and any link whose endpoint is
tombstoned), so deletes never cascade at write time and a link into a deleted
node survives as the position a restore would put it back into.

### `nodes` (id TEXT, type, text, props, updated_at, deleted_at)

One row per node. `id` is a minted TEXT id — `blk_…` for blocks **and** pages
alike, since a page is just a node whose `type` is `note`
(docs/graph-storage.md). (Notes made under a date key — `2026-08-31`,
`2026-W35` — when the calendar had daily and weekly notes keep it; the id is
only an id now, docs/event-sourcing.md.) A page's _name_ is not its id but its `text`: the title, which
rides the page's doc as `props.title` between the walk and the write
(`note-identity.ts`). `type` is stored, not derived — the registry in the
schema doc (`note`, `text`, `h1`–`h3`, `todo`, `done`, `ul`, `ol`, `quote`,
`code`); checked state is a type (`todo` ↔ `done`), so a checkbox toggle is a
generic type transition. `text` is marker-free. `props` is JSON: a page node
carries its metadata as **individual entries** (e.g.
`{"updated_at": "…", "width": "full"}`, docs/metadata.md). There is no
frontmatter: the rollup writes blocks only, and `parse` drops a leading YAML
block rather than reading it. A row still in the retired raw-YAML shape
(`{"frontmatter": "…"}`, written before entries existed) reads as no
properties. A code node carries `{"language": "…"}`. `updated_at` (ms epoch) drives per-row LWW
and since-cursor pulls.

### `link` (source_id, destination_id, kind, sort_key, updated_at, deleted_at)

Containment as rows: `kind = 'child'`, primary key
`(source_id, destination_id, kind)` — `(user_id, …)` on D1. Sibling
order is a fractional `sort_key` (the `fractional-indexing` package): inserts
touch one row, nothing renumbers, and ingest assigns fresh evenly-spaced keys
per note — which doubles as the rebalancing mechanism. The store's diffing
write path (`reconcileSortKeys`) keeps existing keys wherever the relative
order allows, so an unchanged sibling produces no row change. Multi-parent is
just two link rows pointing at one node; the same-parent duplicate is
unrepresentable by the primary key. `kind` reserves the slot for other edge
kinds. (Wikilinks and tags were removed as features; `[[...]]` and `#word` in
text are plain text.)

### `views` (id, root_id, filter, sort, pinned, sort_key, stack, updated_at, deleted_at)

**Decided 2026-10-20: a View saves a stack.** `root_id` is the root of the
**top** frame, the one on screen when the View opens, so a View is still
one per root and minted under that root's id. A new `stack` field holds the
frames below it, each with its root, filter and pivots, and the top frame's
own pivots and sections-only. The view event gains the same field. Opening
a View restores the whole stack; a path that no longer holds drops the
frames below the break and keeps the top. See
[graph-walk.md](./graph-walk.md), "Views save stacks".

**Removed 2026-10-28** ([removing-views.md](./removing-views.md)): `migrations/0030` drops the table, and view events in the log are history only. The record of the old design follows.

The entrypoints into the graph (`migrations/0015`):
a node to start at, what of its subgraph to keep, how to lay it out, whether
it is in the Views list (`pinned` — the list IS the rows that say so, for a
note, a board and a block alike; every note and board is created with one,
`migrations/0021` gave the existing ones theirs) and where it sits in it
(`sort_key`). `stack` (`migrations/0027`) holds the frames a View saves
below its top frame (docs/graph-walk.md, "Views save stacks"); NULL is a
one-frame View. Not part of the graph and not derivable from it — a
view may name a node another tenant owns (a share), which no prop on that
node could record — so a table of its own, replicated exactly as the other
two are: per-row last-writer-wins on `updated_at`, a delete as a row carrying
`deleted_at`, and a `seq` drawn from the same per-tenant sequence, so the one
pull cursor covers all three tables. `root_id` has no foreign key for the
same reason link targets have none. One view per root for now, minted under
the root's own id, so two devices making the same block a view apart converge
on one row. The client keeps the rows in `viewsAtom` (`src/data/views.ts`) beside
the graph atom, written through `databaseApplyViews` the way ops are written
through `databaseApplyOps`, and a delete op tombstones the view rooted at the
node it deletes. `migrations/0016` retired the props the three fields used to
be.

### `meta` (key/value)

`schema_version` (`3`),
`replica_cursor` (the last push a client confirmed), and, in the **local**
store only, `d1_pull_cursor` (the last replica cursor this device pulled
through) and `cache_generation` (see "Migrations" below). On D1 the table is per-tenant (`PRIMARY KEY (user_id, key)`), so
each user has their own cursor and their own versions; a new tenant's rows are
seeded on first request (`ensureTenantMeta`), because migration `0004` only
stamped the owner's. The Worker also writes `do_import_at` there — the marker
that this tenant's Durable-Object corpus has been imported
(docs/multi-tenant-design.md §0).

## Data quality: normalization + versioned data transforms

One deliberate departure from byte preservation (2026-W36 — before this,
ingest kept every near-miss marker spelling byte-for-byte):

- **Near-miss marker normalization.** Ingest types and canonicalizes the
  conservative near-miss set in `src/data/normalize-block-text.ts` (`[] x` →
  todo, `[X] x` → done, `* x`/`+ x` → ul, `2) x`/`01. x` → ol) instead of
  leaving them untyped `text` nodes invisible to `type:todo` search.
  Ambiguous spellings (`#word` — no space; tight markers; 4+ digit
  "ordered" numbers) stay verbatim text.

Page metadata never touches markdown at all: it is props on the page node,
the rollup writes none of it, and a leading YAML block in pasted text is
dropped (2026-W37; before this the rollup emitted canonical YAML frontmatter
with a projection-owned `title:` key, and ingest read it back).

**Existing rows** are migrated **server-side against D1, once** — not by the
client. A one-shot transform that lives permanently in the app and re-runs on
every store open is the wrong shape: it re-runs on every device, has to be
deterministic and idempotent forever, and — as it did in production on
2026-09-02 — races the sync protocol. The client migrated its local rows,
never told the push queue, and the next pull's deletion-by-absence removed
the rows it had just minted, emptying the note list.

The local store needs no data migration at all: it is a **cache** of D1, and
anything in it can be rebuilt by a full pull. So it carries a
`cache_generation` instead. When the stored generation does not match the one
the code expects, the runtime discards the local contents wholesale — cursor
included, so the next pull is a full one — rather than migrating them in
place. A device holding a copy from before a migration therefore starts
clean, instead of merging stale rows with migrated ones.

The ladder currently has two rungs, and they compose in one pass and one
write: **version 1** normalizes near-miss markers and upgrades legacy raw
frontmatter props; **version 2** mints page ids
(docs/graph-storage.md) — re-keying every page still named by its
title, moving that name into `text` (its `props` carry over unchanged), and
re-pointing every link row that named it. The old id is not preserved as an
address: a pre-migration `/notes/<title>` URL no longer resolves and falls
through to the new-note editor, like any unrecognized id. Version
2 is why the determinism above is load-bearing rather than merely tidy: it
mints from a hash of the old id, so the browser store and the D1 partition
independently arrive at the same new id instead of forking one page into two.
Its re-key is upserts plus tombstones — nothing is hard-deleted — so it
replicates like any other edit. An empty corpus does not stamp
the version, so rows arriving after first open (the DO import, a first pull)
are transformed next time. Tombstoned rows are skipped — a deleted row has
nothing to normalize.

### No view_state table

**Decided 2026-10-20.** Folds move off localStorage. They are frame state,
held in the URL as differences from the depth rule and keyed by the row's
path of block ids; a pushed frame starts with none and a pop restores them
([graph-walk.md](./graph-walk.md), "Folds"). The text below is the app until
then.

Collapse state is per-device ephemera. The default-expansion policy is a
standing rule by depth (`expandedByDepth`, `src/blocks/default-collapsed.ts`):
_n_ levels open beneath the top of the view, deeper starts folded, headings
counted like any other block — _n_ is a preference (Settings → Editor, two by
default), and it governs every row the reader has not touched, so moving it
moves every such row at once. Over the rule sit the reader's own folds:
the occurrence keys they closed and the ones they opened, each a difference
from the rule. They are frame state, in the URL (src/data/panes.ts,
docs/graph-walk.md section 5), not on the device; the folds a note once
kept in localStorage (`collapse:<noteId>`) seed its first frame once and
go. Nothing is pruned against the document: the walk is lazy
(graph-schema-v2.md, "Default expansion, and the lazy walk"), so the doc
does not hold the rows beneath a fold, and a fold on a row that has since
gone is inert. The rollup's hard depth cap doubles as the render guard
against corrupted (cyclic) graphs.

## Remove = unlink, delete is explicit (and, underneath, a tombstone)

Removing node X from the outline in the context of parent P retires the link
row P→X and nothing else: X lives on wherever else it is held, or, held
nowhere, in the Unassigned basket with everything beneath it
(graph-schema-v2.md, "Remove = unlink"). Only a blank X — whitespace for
text, nothing beneath it, no picture — is retired with its link. Deleting X
(the context menu's Delete; removing its row in the basket) retires X's row
and every link into it; what it held is left linked from it, out of reach,
for the basket. Deleting a _note_ retires the page, everything it alone
reaches, and its basket.

**"Retired" means tombstoned, not removed** — that is the only thing schema v3
changed here, and it is invisible from outside:

- A delete is `UPDATE … SET deleted_at = ?, updated_at = ?`. There is no
  `DELETE` statement in the app's write path at all, on either engine, and the
  query guard refuses one.
- **One timestamp per delete operation.** Every row a single delete touches
  shares its `deleted_at`, so a restore is "revive the rows stamped at T".
- **Read-time discard, never write-time cascade.** The rollup skips a link if
  either endpoint is tombstoned, and a tombstoned node never renders — so
  links to deleted nodes are _retained_, holding the position a restore would
  put the node back into, rather than being cascaded away.
- A tombstone replicates like any edit (fresh `updated_at`), which is how the
  delete reaches another device; re-creating the same id clears the stamp and
  revives the row.
- The user-visible rule above is deliberately unchanged by this: whether
  unlink-plus-rescue is still right once deletes are recoverable is a separate
  decision. The one restore there is puts a **note** back: Settings' Recently
  deleted (`src/data/deleted-notes.ts`) re-creates the note and the blocks
  stamped with it that the retained links reach from it (or from its basket's
  roots), and re-links them along those links — the reverse of
  `deleteNoteOps`. A block deleted on its own stays deleted, and a view the
  delete tombstoned (a pin) is not revived.

## Ordering notes

Sibling order for a block is a fractional `sort_key` on the `child` link from
its parent (graph-schema-v2.md). Notes had no such key, because a note is a
**root** — `noteIds` finds one by its `note` type, and nothing links to it —
so there was no edge to hang an order on. The notes lists ordered by
`updated_at` instead, which every edit stamps: the note you were typing in
climbed to the top of the sidebar while you were looking at it.

A **corpus root** supplies the missing edge. It is one node per corpus, typed
`corpus_root` at the fixed id `corpus_root`, whose `child` links hold the
notes the user has dragged into an order: a drag of a row in the Root frame
(docs/graph-walk.md, decision 5). Nothing about the mechanism is
note-specific: the keys are the same fractional indices from the same
`sortKeyBetween`, so moving a note rewrites one link row exactly as moving a
block does (`src/data/note-order.ts`).

**Since migrations/0035 the root holds every note** (docs/tenant-root.md,
step 1 of three): a note is a position, a block the root holds, and the
Promote and Demote gestures move a block to the top level and back. The
lists still read the type until step 2. The record of the ordering-only
root follows.

The root was **ordering-only**, and that was the whole of its contract:

- A note is still a note because its node is typed `note`. The root never
  decides what exists, only what sits where — so a note it does not hold is an
  ordinary note with no manual position, and there is nothing to backfill.
- It is minted on the first drag, not at boot. A corpus nobody has reordered
  carries no root row at all.
- The walk, the rollup, sharing, the replica and the MCP server are untouched.
  Reachability already starts _from_ the note ids, so the root is never walked
  into, and its rows replicate like any others.
- A delete needs no order bookkeeping: deletes do not cascade to links, so the
  root's link to a deleted note is retained (as every link to a tombstone is),
  and the order filters against the live nodes when it is read.

It is neither a note nor a block, so the three passes that sweep every node
looking for one or the other skip it — `isCorpusRoot` is that check, and these
are all of its call sites:

- `unassignedIds`: nothing reaches the root, so the Unassigned basket would
  claim it.
- `deleteBlockOps`: the root is parentless, so the delete-rescue would walk
  from it, reach every note, and conclude that nothing may be deleted.
- `walkGraph`'s upstream pass: the root would show above a note as its parent.

**The root's links order every list of notes** ([removing-views.md](./removing-views.md)):
the notes the root holds, in its order, then the ones it does not, by name.
A drag on the notes page writes them (`moveNoteOps`). There is no sort
preference any more.

The record of the Views era follows. The Views list was one
list of notes and block views (docs/metadata.md, "Views"), and one order
cannot live on links from the root — a block view's place among the notes
is not a link the graph should hold. So the order moved onto the view rows
themselves: `sort_key` (`orderViews`, `reorderedViews` in
`src/data/views.ts`), the same fractional keys, reconciled by the same
`reconcileSortKeys`, so a drag rewrites one view row and the first drag keys
the whole list — minting a row for every note that had none. The root's links
survive as the fallback band's order: a corpus dragged into an order before
the move still reads in it, until the first drag of the Views list keys every
row and the root stops mattering (`orderedNoteIds`, `src/data/note-order.ts`).

## Cross-file block-id dedup

`parse.ts` regenerates duplicate ids _within_ one document; across notes, a
persisted `id::` can legitimately appear twice (a note duplicated in an
external editor), and under v2 such a collision becomes a multi-parent node.
The store's ingest guards the important case — a block id colliding with a
page id is re-minted so it can never clobber the page row. (The seed-era
collision report, `findCrossNoteIdCollisions` + `scripts/seed-d1.ts`, was
retired along with the D1 corpus seeding path.)

## Worker replica API (`/api/replica/*`)

**Decided 2026-10-20.** The browser's row endpoints (`PUT` and
`GET /api/replica/notes`) retire with event-only sync; the row door
(`writeRows`) stays for MCP and shares
([event-only-sync.md](./event-only-sync.md), "The server").

`worker/handlers/replica.ts`, routed like every other API route via
`run_worker_first` in wrangler.jsonc. The handler is auth + dispatch: it
verifies the session, resolves the verified id against the control plane
(users, invites, feature flags — migrations `0003`, `0013` and `0014`), mints a `TenantDb`
from that id, and hands it to the engine-agnostic corpus code
(`worker/handlers/replica-corpus.ts`), which runs every query through the
shared `SqlDriver` seam.

- `PUT /api/replica/notes` — batch of row upserts + deletes
  (`{nodes, links, deleteNodes?, deleteLinks?, cursor?}`), executed as a
  single `db.batch` (one transaction). Upserts are per-row
  last-writer-wins (`WHERE excluded.updated_at >= …`), so replays are
  idempotent and a stale push cannot clobber a newer row; `deleted_at` rides
  along as an ordinary column, so a tombstone replicates — and a revive clears
  — under the same rule. Current clients push tombstoned rows in
  `nodes`/`links`; the older `deleteNodes`/`deleteLinks` channel is kept and
  turned into tombstone stamps (one timestamp for the whole push), never
  removals. Payloads are validated (`parseReplicaPayload`) and planned
  (`rowsToEvents`, `planEventAppend`) by pure, unit-tested functions.
- `PUT /api/replica/events` — the push a current client makes
  (`{events, cursor?}`, docs/event-sourcing.md): its own events, in the order
  made, validated whole (`parseEventsPayload`), appended and projected in one
  transaction (`appendClientEvents`). Answers `{ ok, appended, stale, seqs,
cursor }`: each event's `seq`, which the client stamps on its own copy, and
  the cursor the batch committed.
- `GET /api/replica/notes` — row pull, the read half:
  - Full: `{ nodes, links, cursor }` — every row of both tables, tombstones
    included.
  - `?since=<cursor>`: the same shape, carrying only the changed rows
    (`updated_at > since`, a tombstone being an ordinary change) — two index
    scans, so a quiet pull reads a handful of rows. A malformed `since` is a 400.
  - A successful `PUT` answers `{ ok, nodes, links, deletes, cursor }`, where
    `cursor` is the cursor that batch committed. The client confirms its
    cursor from that, so a save costs exactly one request.
- `GET /api/replica/status` — LIVE row counts (`nodes`, `links`, `pages` —
  tombstones and links into tombstoned nodes excluded, so these agree with the
  client's own counts), `schema_version`, `replica_cursor`. The link count
  **joins** `nodes` twice on its primary key rather than filtering with
  `IN (SELECT …)`, which re-scanned the node table per link row: measured on a
  442-node corpus, 188k rows read became 1.8k. It is diagnostics, so it is
  read once per session — never per save.
- `POST /api/admin/import-do-corpus` (`worker/handlers/admin.ts`, owner-only)
  — the DO→D1 import for the owner and every id in `users`; `?merge=1` to
  LWW-merge into a non-empty partition, `?force=1` to re-run a marked tenant.
  Read-only on the DOs and idempotent. The same import also runs lazily,
  before a user's first post-deploy request is served, so a since-pull can
  never answer from the stale pre-DO snapshot and trigger client-side
  deletion. Full runbook: docs/multi-tenant-design.md §0.
- **Auth & tenancy:** every route is guarded by `requireSession`: the
  `gh_refresh` HttpOnly cookie (set by `/github-auth`, rotated by
  `/github-refresh`; its presence proves the browser holds a session this
  Worker created, and SameSite=Lax blocks cross-site sends) plus the GitHub
  access token as `Authorization: Bearer`, verified against
  `GET https://api.github.com/user`. The **verified** id is then resolved
  against the control plane (`worker/handlers/tenancy.ts`): a `users` row
  admits (unless `blocked`), and a missing row is a signup decision per
  `SIGNUP_MODE` (`invite`: a live invite link or the `ALLOWED_GITHUB_ID`
  bootstrap; `open`: auto-provision; absent: bootstrap owner only —
  fail-closed, and also the fallback if the control-plane migration hasn't
  run). If the per-request GitHub round-trip ever matters, cache verification
  results in `caches.default` keyed by a token hash.
- **Tenant scoping (`worker/tenancy-db.ts`):** `forTenant(corpusDriver(env),
session)` is the only mint on the request path, and it takes the
  `VerifiedIdentity` only `requireSession` produces — no path segment, query
  param, header, or body field reaches it, so a client cannot name a tenant;
  it can only be one. The handle then binds `user_id` itself: statements name
  their tenant with a `:tenant` token that `TenantDb` rewrites to a positional
  placeholder and fills, so there is no parameter a caller could put a user id
  into. Any statement touching `nodes`/`link`/`meta` without `user_id` +
  `:tenant` throws before reaching the database, as does a read of
  `nodes`/`link` that says nothing about tombstones and any `DELETE` from
  them. The narrow, greppable opt-outs are `includingDeleted()` (replication,
  trash, audit), `-- tenant-exempt: <reason>`, and `controlPlaneDriver` for
  `users`/`invites`/`feature_flags`, which are not tenant data (the resolver has to look up
  an id that is not yet a tenant). `npm run check:queries` enforces the same
  rules over every SQL literal in `worker/**` and `src/data/**` in CI, and
  bans `env.DB` outside that module.

## Replication to D1 (`src/data/replica-sync.ts`)

**Decided 2026-10-20.** With event-only sync the push is the device's
unpushed events only. Row diffs, full pushes and the "Push full copy"
action go ([event-only-sync.md](./event-only-sync.md)).

The push half. **Write-behind, always:** the local write happens first and
never waits on the network; the push is queued afterwards and a push failure
can only ever produce a diagnostic and a retry, never a blocked or lost local
write.

- **Row diffs, coalesced.** Saves hand the store's row diff to the queue;
  diffs accumulate keyed by row (upserts and deletes cancel), and a push runs
  ~2s after the first dirty mark, so rapid saves coalesce into one request.
  `visibilitychange → hidden` / `pagehide` flush the queue immediately with
  `fetch keepalive`, so backgrounding the tab inside the debounce window
  doesn't strand the last save.
- **Full pushes** read every row from the store and chunk them with all node
  rows before any link rows (the link table's foreign keys); the cursor rides
  only the final chunk.
- **Byte cap (2026-12-16).** The events push cuts the queue into runs in
  order. A run closes at 500 events, or before the event that takes its JSON
  past 4 MB (`CHUNK_BYTES`, `chunkRuns`). The Worker refuses a body over
  16 MB (`MAX_BODY_BYTES`), so a run of large props values (a diagram scene
  of 30 to 300 KB) never earns a 413 on every retry. An event larger than
  4 MB goes alone in its run. An event larger than 16 MB still gets a 413.
- **Coalesced keys.** Before an event lands in the log, `coalesceTypingKeys`
  merges a run from one device, each event within 30 s of the last, into the
  last event with the first `base_seq`. `set text` has one run per block, and
  any other row on the block ends it. A props key under
  `COALESCED_PROP_PREFIXES` (now `props.xel.`, one key per diagram element)
  has one run per (block, key), of `set` and `unset` rows: a row of another
  `props.xel.` key leaves it open, and any other row on the block ends it.
  Every other props key (`props.xel_meta` too) keeps each event.
- **Every tab pushes its own edits.** Per-row last-writer-wins at the replica
  makes concurrent tab pushes safe.
- **Auth.** Same-origin fetch (the `gh_refresh` cookie rides along) plus the
  current GitHub access token as a Bearer header (`ensureFreshToken`
  proactively, `withAuthRetry` refreshing once and retrying on a 401). The
  pull side (`d1-note-source.ts`) uses the identical pattern. When the
  refresh token itself is dead (`/github-refresh` answers 401), the machine
  signs out cleanly — stale localStorage user cleared, the signed-out screen
  says "session expired — sign in again" — rather than showing the
  offline-database notice, which is reserved for genuine network failure.
- **Resilience.** A failed push merges its rows back into the pending diff
  (newer rows queued during the flight win) and retries with exponential
  backoff (2s doubling to a 60s cap); the browser's `online` event
  short-circuits the wait. Failures are recorded in the Settings diagnostics,
  never thrown.
- **Cursor.** Each push carries a monotonic ms-timestamp cursor (sent only
  with the final chunk, so it means "the replica reflects local state as of
  this push"), and the push's own response echoes the cursor it committed —
  the push loop marks it as confirmed. No second request.
- **Remote counts are diagnostics.** `GET /api/replica/status` is fetched once
  per session, after the first successful push; it used to run after _every_ push, which is how ~10 saves
  consumed millions of D1 row reads. If the counts show the replica
  drastically behind (empty, or missing >10% of the pages), a full push is
  scheduled automatically (cooldown-guarded) — that is a fact about history,
  not about the save that just landed, so once a session is enough. A repair
  after a failed local write schedules one too. There is no manual action:
  the "Push full copy to the cloud now" button went with the Settings →
  Storage section (2026-10-22).
- **Known gap, accepted:** pending rows live only in memory, so a change made
  while the replica was unreachable can be lost remotely if the tab closes
  before the retry lands (the keepalive flush narrows this to actual network
  failure). The next since-pull then resurrects the stale rows locally —
  visible, correctable by editing again, and bounded by the push backoff
  window. A durable pending queue closes this properly if it ever bites.

## Mirroring (paste as link)

Within Ruminate, **paste means "put this block here"**. Copy embeds the
selected blocks' ids in the private clipboard payload (`rich-clipboard.ts` —
the visible `text/plain`/`text/html` flavors are unchanged), and a select-mode
paste of ids the corpus knows LINKS those nodes downstream of the target
instead of duplicating content: the target note's markdown gains the subtree
under its original `id::` lines, so the next save turns it into a second
inbound link on the same node. The node then genuinely lives in both places —
an edit in either reflects in both, which is just per-row LWW through the
store. Cut+paste is thereby a true move (the same ids travel).

The rules, per pasted root (`embeddedPasteFragment` in `block-editor.tsx`):

- **Link** (ids unknown in this doc, i.e. cross-note): insert with original
  ids, using the node's LIVE content resolved from the corpus
  (`resolve-blocks.ts`, wired by `BlockNoteEditor`; the open note's own file
  is excluded — it lags the editor by the ops flush). A node that no longer
  exists anywhere falls back to the clipboard-embedded content, still under
  its original ids — that fallback is what makes cut+paste a robust move
  regardless of flush timing.
- **Same-doc** (an id already lives in this doc): link too — the node goes
  under the target as well, mirrored from the doc's own copy. The note then
  holds it in two places; the view renders one row per place, keyed by
  occurrence, so each row selects and edits on its own while the text is
  shared. (Until the editor addressed rows by occurrence this case had to
  duplicate.)
- **Twin** (the id is already a direct child of the insertion parent): skip
  that block — no duplicate, no error, it's already there. The DB's
  `(source, destination, kind)` primary key backstops the invariant.
- **Self** (the root IS the paste target): refused with a toast — a block
  can't be put inside itself.
- **Loop** (the subtree to link contains the paste target or an ancestor):
  link it — a loop is a shape the graph holds (graph-schema-v2.md, "Loops"),
  shown where it closes and no further.
- A node the linked subtree shares with the rest of the doc, or with another
  pasted root, is the same node in one more place — never reminted.

A block held in more than one place can't be split: Enter with text after
the caret is refused with a toast, since cutting the text here would cut it
everywhere it shows (the tail landing only here). Enter at its end still adds
a block below — the text is untouched.

Edit-mode (textarea) paste is unchanged — a caret splice is textual. On the
store side, `docToOps` has the required property (pinned in `ops.test.ts`): a
save whose diff drops a node that is still linked from another note only
unlinks it — the node row and the other note's link survive; and a node
that fell out of the note with no other parent is unlinked, not deleted,
unless it is blank. Nothing cascades: a removed block, and what a deleted
block held, show in the Unassigned basket beneath the notes page
(`basket.ts`), from which a paste links them back.

### Linking by name

A paste needs a clipboard and a select-mode paste, which a phone has
neither of (docs/mobile.md). The block menu — the right-click popup and the
long-press sheet alike — offers the same link by name instead, one row at a
time, in a section of its own after the arranging entries: **Add downstream
link** puts a block picked from the
corpus beneath the row, and **Add upstream link** puts the row's block
beneath the pick. Both open the ⌘K palette as a picker (`usePalettePicker`,
`src/components/palette.ts`): before anything is typed it lists what is on
screen under **Suggested** — the note's top rows, or in focus the focused
block and its children, the row's own block left out — in place of Recent
and Views, each row opening into its blocks; typing searches the whole
corpus. A downstream pick lands as a paste of the block would
(`linkFragment` → `placeUnder` in `block-editor.tsx`: the doc's own copy,
or the live subtree; self refused with a toast, a twin left as it is, a
loop linked), as one undo step, the row selected. An upstream pick is one
`link` op written straight to the graph (`linkBlockOps`, `src/data/ops.ts`):
the parent may be a block or a note — where the block joins the top level,
last — in this note or any other, which the open doc cannot express, so it
is not an undo step; a toast says where the block went. Only a note of the
reader's own offers the entries, and a note someone shared is never a pick,
since a block cannot live in a shared note and one of your own at once
(`src/data/store.ts`).

## History: the git era, and schema v1

Until this architecture landed, Ruminate was a git app: notes were markdown
files in a GitHub repository cloned into the browser (isomorphic-git +
lightning-fs), synced by a pull/commit/push state machine, with version
history, merge drivers, conflicted-copy notes, and a repo-selection screen.
That architecture survives only in git history (`main` holds the git app until this branch merges). The
database architecture was built alongside it in phases — the `NoteStore`
contract and shared schema first, then the local
sqlite-wasm store validated by a dual-write/shadow-read mirror while git
stayed canonical, then write-behind D1 replication, then the cutover — and
the git path, the storage flag, and the mirror were deleted once the database
became the app.

Schema v1 (`migrations/0001_init.sql`) stored markdown as truth
(`notes.content`, byte-for-byte) with derived `blocks`/`links` rows and a
`view_state` table, and synced whole notes with per-note LWW. Schema v2
(`migrations/0002_nodes.sql`) inverted it the same week, before any
production data existed; the v1 rationale survives in git history and the
inversion's rationale in [graph-schema-v2.md](./graph-schema-v2.md).
