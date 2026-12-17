# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

Ruminate is a note-taking web application built with React and TypeScript. Notes are outlines of typed blocks (a Logseq-style block editor) held in a graph: nodes plus child links, stored in SQLite in the browser and replicated to Cloudflare D1 behind a Worker. GitHub is used for identity only. Features include block search with a query language, a calendar whose days show what was written on them, maths, links (inline, and as cards with a page preview), and (behind a switch) images.

## Development Commands

### Core Development

- `npm run dev` - Start the Vite dev server (frontend only)
- `npm run dev:worker` - Build and serve the full app + API via `wrangler dev`
- `npm run build` - Build for production (includes TypeScript compilation; regenerates the route tree)
- `npm run preview` - Preview production build locally
- `npm run deploy` - Deploy the Worker
- `npm run migrate:remote` - Apply D1 migrations remotely
- `npm run preview:deploy` - The Workers Builds preview command: clones production D1 per pull request, migrates the clone, uploads the version against it (docs/preview-databases.md)

### Testing

- `npm test` - Run all tests once
- `npm run test:watch` - Run tests in watch mode
- `npm run test:vr` - Visual regression against the committed baselines (CI's platform is authoritative; see docs/visual-regression.md)
- `npm run test:fold` / `npm run test:select` - The fold's motion, and the multi-block selection's keys, in a real browser over the Storybook build (`e2e/`)

### Screenshots

- `npm run shots:serve` - The app signed in with demo data, under Vite only (no Worker, no database), for `orca-shot` of signed-in pages. UI workers: follow docs/screenshots.md. Never post a `--data profile` shot in a PR

### Code Quality

- `npm run lint` - Run ESLint on source files
- `npm run format` - Format code with Prettier
- `npm run knip` - Find unused files, dependencies and exports
- `npm run check:queries` / `npm run check:worker` - Worker-side checks
- `npm run check:changelog` - Check every file under `changelog/`

### Storybook

- `npm run dev:storybook` - Start Storybook development server
- `npm run build:storybook` - Build Storybook for production
- `npm run test:storybook` - Run Storybook tests
- `npm run test:storybook:watch` - Run Storybook tests in watch mode

## Architecture

### Data

- **The graph is truth** (docs/graph-schema-v2.md, docs/graph-storage.md): `nodes` (id, type, text, props) and `link` rows (source, destination, fractional sort key). A page is a block of any type that the tenant root (`corpus_root`) holds with a `child` link (docs/tenant-root.md); its title is its `text` and its metadata is its `props` (docs/metadata.md). Blocks the root does not reach are in the one Unassigned basket beneath the notes page. There is no frontmatter: markdown is only an import/export format (`src/blocks/parse.ts`, `src/blocks/serialize.ts`).
- **Store** (`src/data/note-store.ts`, `sql-note-store.ts`, docs/events-log-cache.md): the event log (`events_log`) and its cache (`events_log_cache`, one row per key of every block and link, the same shape the replica holds), over a `SqlDriver` (sqlite-wasm with OPFS in the browser, `node:sqlite` in tests) — `applyEvents` / `applyPulledEvents` (append and upsert the cache rows by stamp in one transaction), `getGraph` (one grouped read of the live graph), `liveEntitiesOf` (what a patch of the graph reads), `foldOfLog` / `cacheRowsOf` for the fold check, `importCacheRows` for a new device's snapshot, `getAllRows` for Recently deleted, and `meta`. The row shapes are assembled from cache rows in `src/data/cache-rows.ts`, shared with the Worker. The store never sees markdown.
- **Ops** (`src/data/ops.ts`): every edit is a batch of ops (`create`, `setText`, `setType`, `setProps`, `link`, `unlink`, `delete`) applied to the in-memory `GraphSnapshot` and persisted verbatim. `docToOps` diffs an edited doc against the snapshot; `deleteBlockOps` / `deletePageOps` carry the delete-rescue rules.
- **Runtime** (`src/data/database-mode.ts`): holds the live graph atom, read from the store's cache, coalesces pending ops, pushes the log's unpushed tail and pulls the replica's log through the Worker (`worker/handlers/replica.ts`). Sync is the log and nothing else: a device whose cache is empty takes one keyset-paged snapshot of the replica's cache (`GET /api/replica/cache`), then pulls the log from 0 behind the screen. The graph atom is loaded lazily (`GraphSnapshot.loaded`, `src/data/sql-lazy-reads.ts`): boot reads the first screen (the notes, their order, one preview child each, the pinned nodes), a note is read whole when it opens (`databaseEnsureNote`), a subtree when a row opens (`databaseEnsureBlocks`), the whole corpus only for search and the calendar (`databaseEnsureAll`). After each batch and each pulled page only the touched entities are read again and patched into the graph (`src/data/graph-patch.ts`); the fold check (`src/data/fold-check.ts`) compares, in the background, the touched cache rows with the fold of the log, key by key, and reports a difference with `console.error`. There is no Settings → Storage section.
- **Event log** (docs/event-sourcing.md): every change to a block or link is an event (old view events stay as history), one row per KEY of the entity (`src/data/key-events.ts`; the old whole-entity shape in `src/data/events.ts` is still read at the rows door and from builds before key events, never written). The browser turns each batch of ops into key events (`opsToKeyEvents`), keeps them in its own `events_log` table beside the rows they project to (`sql-note-store.ts`), pushes the unpushed tail (`PUT /api/replica/events`), and pulls everyone else's into the same table (`GET /api/replica/events-log`) beside the pull of rows. The calendar folds a day from that log (`src/data/day-changes.ts`, `components/day-changes.tsx`): there are no daily or weekly notes; a day or week (`/calendar/<id>`) shows each note changed on it in the block editor's read-only mode with its rows marked (`BlockEditor.diff`). On the replica `events_log` is the truth (`migrations/0028`); `events_log_cache` is its one projection (`migrations/0032`, docs/events-log-cache.md): the current value of every key of every block and link, written only by `worker/handlers/event-log.ts` — `appendClientKeyEvents` for a client's key events, `appendClientEvents` for a build before them, `writeRows` for rows (MCP, shares, full pushes) — and read by everything else through `worker/handlers/cache-reads.ts` and the walks in `worker/mcp/graph-load.ts` and `worker/shares/slice.ts`. `nodes`, `link` and `delta_mat_values` stay in place, unwritten, until a later migration drops them (the `views` table went with `migrations/0031`); the old `events` table is read-only history. Never `INSERT`/`UPDATE` the cache anywhere else: the fold of the log and the cache must agree (`GET /api/replica/verify`).
- **Notes as metadata** (`src/data/note-meta.ts`): `Note` objects (title, dates, props) are derived from the graph for lists, search and the calendar.
- **Pins** (`src/data/pins.ts`, docs/removing-views.md): there are no views. The notes page (the Root frame, `src/data/root-frame.ts`, the outline from the root) is the one list of notes, in the root's order (`sortedNotesAtom`). A pin is the `pinned_at` prop of a note or a block, written with **Pin** in its menu; the sidebar's and the palette's **Pinned** list (`pinnedEntriesAtom`) is the pinned nodes, oldest first; the sidebar's **Notes** list (`rootNotesAtom`) is the notes page's rows (`rootChildIds`), in its order. A filter, a sort and a pane's stack live in the address only. View events in the log are history: nothing writes, caches or projects them.
- **Shared notes** (`src/data/shared-mode.ts`, docs/sharing.md): slices of other users' corpora, fetched whole and held in memory, merged into `graphSnapshotAtom`; the write seam (`src/data/store.ts`) routes a batch of ops to the share it names.

### State

- **Global state** is Jotai atoms (`src/global-state.ts`). The GitHub identity is resolved at boot by the auth atoms there (`signInAtom`, `signOutAtom`, `githubUserAtom`); signed out, the app serves the in-memory sample graph.

### Editor

- **Block editor** (`src/components/block-editor/`, `src/blocks/`): each note is a `BlockDoc` walked out of the graph (`pageDoc`). Block types are declared once in `src/blocks/registry.ts` (markers, markdown lines, slash-menu and search entries) with their presentation in `block-editor/block-kinds.tsx`. Block bodies render through `block-content.tsx`: inline markdown only (bold, italic, links, code spans, `$$…$$` maths), with the stored text otherwise shown as is. Images and link blocks are **figures** (`src/blocks/figure.ts`, `figure-frame.tsx`): one shared layout (`align`/`size`) and frame, with the picture (`image-figure.tsx`) or the card (`link-card.tsx`) inside it.
- **Boards** (`src/data/boards.ts`, `src/routes/_appRoot.boards.$.tsx`, docs/boards.md): a page (a block the tenant root holds, docs/tenant-root.md) whose type is `board` (`BOARD_TYPE` in `src/data/graph.ts`; the type is its display kind), opened on its own page as a wall of its pictures, with a form to caption and tag each one; the note's kind is `board` (`NoteType`). Beneath that one type nothing is new in the data: a feature is a block on the page named by its text, its values are that block's children, a picture's value is a parent link, and an untagged picture is a child of the board itself (Unassigned). A board can sit inside a note (`/board`, then the board picker at the row): its own node linked under a block, drawn as a block row with the board's icon in its key slot, which removing the row only unlinks.
- **Trackers** (`src/data/tracker.ts`, `src/hooks/tracker.ts`, `src/components/trackers/`, `src/routes/_appRoot.trackers.$.tsx`, docs/trackers.md): a page whose type is `tracker` (`TRACKER_TYPE`, a display kind), opened on its own page as a month grid with a Today strip. A series is a child block whose props carry `kind` (`check` or `number`) and its settings (`colour`, `unit`, `min`, `max`, `step`, `target`, `period`, `rollup`); an entry is a child of a series, one per day, and its text is the truth: a `todo`/`done` block whose text is the day under a check series, a text block `YYYY-MM-DD · 5 km` under a number series. No new tables: the config is props keys, held per key in the event log and validated per block type in `src/data/key-events.ts`; the log reads as text in the outline. All the arithmetic (grid from Monday, streak, rollup, target progress) is pure, in `tracker.ts`, with tests.
- **Search** (`src/utils/search.ts`, `block-search.ts`, `search-notes.ts`): the query language in docs/query-language.md, over notes and blocks, with the one query box (input, qualifier popover, scope pills) in `components/query-box.tsx` and the results block in `components/results-list.tsx`, used by the ⌘K palette.

### Routing and Worker

- **Changelog** (docs/changelog.md): a folder of per-change files rather than one document, collated at read time by `src/utils/changelog.ts` — the same module the CI gate uses. The `/changelog` page and the what's-new card are both built from it.
- **Routing**: TanStack Router, file-based under `src/routes/` (`routeTree.gen.ts` is generated by the Vite plugin; never edit it by hand). The home page (`/`) opens the Root frame (`/notes/corpus_root`), the list of every note. A note opens at `/notes/<id>` (`/views/<id>` redirects there, for old links).
- **Worker** (`worker/`): serves the SPA and the API routes — GitHub OAuth (`/github-auth`, `/github-refresh`), the replica (`/api/replica/*`), sharing (`/api/shares/*`, docs/sharing.md), the MCP server (`/mcp`, docs/mcp-server.md), images (`/api/images`, R2, behind `VITE_IMAGES_ENABLED`), link previews for link blocks (`/api/unfurl`, docs/links.md), habit reminders (`/api/reminders`, and a Cron Trigger every 15 minutes that sends a Web Push; docs/reminders.md).

### Core Technologies

- **Frontend**: React 18, TypeScript, Vite, Tailwind CSS
- **State**: Jotai
- **Storage**: sqlite-wasm (OPFS) locally, Cloudflare D1 remotely — an append-only event log and its cache, one row per key, the same two tables on every device; conflicts resolve per key by a hybrid logical clock stamp
- **Routing**: TanStack Router (file-based)
- **UI**: Base UI (headless) under the app's own primitives in `src/components/ui/` — every raised surface is `Surface` (docs/design-principles.md, Elevation)
- **Markdown**: react-markdown with remark-gfm and remark-math/rehype-katex, inline-only, for block bodies

### File Structure

- `src/blocks/` - Block types (`registry.ts`), parse/serialize, doc operations, keymap and commands
- `src/components/ui/` - The primitives everything else is built from: `Surface` (every card, popup and modal), `Sheet` (the phone's drawers), the Base UI wrappers (Dialog, DropdownMenu, Tooltip, HoverCard, Checkbox), `ConfirmDialog` (every "are you sure?", with a `danger` or `primary` confirm; docs/design-principles.md, Confirmation), the atoms (Button, AsyncButton, IconButton, PillButton, TextInput, SearchField, Keys, Skeleton, Details), `Toaster` (sonner in the app's colours: red for a failure, green for a confirmation the page cannot show, plain for a notice; docs/design-principles.md, Notices) and the list recipes (`listRow`, `listHeading`). Variants are `cva`, and the axis is always `variant`/`size`. Nothing outside `ui/` spells out a control's own classes. A control that starts a request is busy until it settles: `loading` on Button and IconButton, `AsyncButton` for a click that is the request, `usePending` (`src/hooks/pending.ts`) to hold a flight (docs/design-principles.md, Busy controls).
- `src/components/settings/` - The Settings pages: the registry and sidebar rows (`settings-nav.tsx`), the cards each page draws (`settings-pages.tsx`), one file per card (docs/settings.md)
- `src/components/block-editor/` - The block/outline editor
- `src/components/` - React components with Storybook stories
- `src/data/` - Graph, ops, store, database runtime, note metadata
- `src/hooks/` - Custom React hooks
- `src/routes/` - TanStack Router route definitions
- `src/shortcuts/` - The keyboard shortcut registry (docs/keyboard-shortcuts.md)
- `src/utils/` - Utility functions and helpers
- `src/styles/` - CSS files and styling
- `worker/` - Cloudflare Worker (serves the SPA + API routes)
- `changelog/` - The changelog: one file per change, under the week it was written in (docs/changelog.md)
- `migrations/` - D1 migrations, shared with the local store's schema ladder
- `docs/` - Living design and reference docs
- `e2e/` - Visual regression baselines and runner

## Development Notes

### Testing

- Uses Vitest for unit tests (jsdom where a test needs the DOM: `// @vitest-environment jsdom`)
- Storybook for component testing and documentation; visual regression baselines come from CI
- Test files should be co-located with source files using `.test.ts` / `.test.tsx` suffix

### Code Style

- Prettier configuration: no semicolons, trailing commas, 100 character line length
- ESLint rules enforced for TypeScript, React, and accessibility
- A setting is a label and nothing under it. Never add or change descriptive copy on a setting without the owner's sign-off: propose the line and wait (docs/settings.md, Copy)
- Never use an ellipsis (`…` or `...`) in user-facing copy: a menu item, a button, a title, a toast, a progress word ("Saving", not "Saving…"). "Edit values", not "Edit values…". A text input's placeholder may end in one, and clipping a long name to fit is not copy

### Before Committing

- Run `npm run format` to format code
- Run `npm run lint` to check for errors
- Run `npm run knip` to check for dead code (unused files, dependencies, exports)
- Record user-facing changes in `changelog/<week>/<branch>.md`, one file per branch (docs/changelog.md, `.claude/skills/changelog`)
- Run `npm run check:changelog` to check every changelog file

### Performance

- Bundle analysis available via `npm run build` (generates stats.html in the repo root — kept out of `dist/` so it is never deployed or precached)
- PWA configuration for offline functionality
- Lazy loading and code splitting implemented
