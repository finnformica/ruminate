# Query block

A **query block** is a block whose text is a query in the app's own query language ([query-language.md](./query-language.md)), and which shows the live result list where it sits.

```
Backlog
  type:todo in:Customers -type:done
```

The second row is one block of type `query`. Its text is the query. Under the text, the block shows each open to-do in the Customers note, as the block it is: its key (the box, the dot, the `#`), its text, and its note's name as a small suffix. Each row has an open button at its right end, shown while the pointer is over the row (at all times on a phone); a click on it opens the block in its note. A click on the row itself does not open it. When a to-do is ticked anywhere, it leaves the list. When one is written anywhere in Customers, it joins the list. The list never goes stale, because nothing is copied.

Requested by Finn: a Backlog heading held hand-made links to open asks, and the links went stale (2026-12-13).

## What it is

- **An ordinary block.** Its type is `query` in the type registry (`src/blocks/registry.ts`, `src/blocks/types.ts`), beside `todo` and `quote`. It is made as any type is made: `/query` in the slash menu, or **Turn into** › Query. Backspace at the start of its text turns it back into text, as for a quote.
- **The query is its text.** It edits as any text block does: the textarea, the caret, undo, copy, paste. Its children are its own children, not the results: a query block can hold notes under it like any row.
- **The results are a projection.** They are computed on the client from the local store's read model (the block index the ⌘K palette searches, `blockIndexAtom` in `src/global-state.ts`) and drawn under the text. They are never stored: no row, no prop, no event, no table.
- **The same engine as search.** The block calls `parseQuery` and `searchBlocks` (`src/utils/search.ts`, `src/utils/block-search.ts`) through one pure function, `runQueryBlock` (`src/utils/query-block.ts`). A query means in the block what it means in the palette, on the day it means it there.
- **Found by `type:query`.** The value works typed. The `type:` picker does not offer it, because a query block is rarely what a search is for.

## What it is not

- Not an editor of the results. A result row is read-only in this step: its open button opens it in its note. To tick a to-do, open it.
- Not a saved view or a filter of the note it sits in. A note's Filter narrows the note in place; a query block lists blocks from the whole corpus.
- Not stored output. Markdown export, the rollup, copy and the MCP server's `read_note` and `get_block` write the query text only, as a plain line, because a block's markdown is its type marker and its text (docs/graph-storage.md) and the query type has no marker. A markdown round trip reads the line back as a text block; the graph, not the markdown, holds the type.
- Not a new search language. The block adds no qualifier and changes no qualifier.

## Rules

### Path chips

A scope id is gibberish to read (`in:blk_212aph7w5f`), so the block at rest draws each `in:`, `under:` or `parent:` qualifier whose values are ids as a chip with the path each id names, as the ⌘K box draws a scope as a pill (`query-pill.tsx`). One pure function cuts the text into pieces: `queryParts` (`src/utils/query-block.ts`), drawn by `QueryText` (`src/components/block-editor/query-results.tsx`) as the query kind's `body`.

- A block id shows its note's title, the headings above it, and its own text: `in: DeltaVision › Bugs`. Each step is plain text (`inlineText`: bold, italic and code lose their marks, a link is its text) and is clipped to 32 characters.
- A note id shows the note's title.
- A value shaped as an id (`blk_…`) that names nothing shows the id itself, in a muted, dashed chip.
- A value that is a name (`in:Customers`, `under:Bugs`) stays text. A comma list is one chip, and only when every value is an id.
- The text stays the truth. While the caret is in the block, the textarea shows the raw text to edit. The chips are a view, never stored.
- The chip is not a control: a click on it selects or edits the block, as a click on its text does.

### The open button

A click on a result row does not open it: in a backlog, a click by mistake took the reader away (Finn, 2026-12-13). Each row has an open button at its top right, in the copy button's idiom (`copy-code.tsx`): the small icon button on the same floating surface as the code panel's copy button (`HoverTools`), shown while the pointer is over the row or the button has focus. A phone has no hover, so there the button shows at all times, and the row keeps room for it at its right end. A phone is a coarse pointer (`coarse:`, the copy toolbar's rule) or the phone layout, below `sm` (`max-sm:`, as `new-menu.tsx`): a phone-sized browser that reports a fine pointer still has no hover to rely on. A click on the row itself is the query block's, as on any part of the block.

### Which blocks it lists

The query always resolves at block granularity, as a picker over rows does (`useSearchResults(query, { blocks: true })`): `in:"Flow Test"` alone lists every block in Flow Test, not the note.

- A block reached by two paths is listed once (the first path in index order). A backlog wants each ask once.
- The query block is never one of its own results.
- Another query block in the results is drawn as its text, with no results under it. Results never nest, so a loop of query blocks cannot happen.
- Order is the search's order: document order grouped by note, or the `sort:` keys.

### When it re-runs

- When the block's text changes: 250 ms after the last keystroke.
- When the store changes: the block index is a derived atom over the graph atom, so every batch of ops and every pulled page from another device makes a new index. The block takes the new index 250 ms after the last change, so a burst of edits runs the query once.
- Not while nothing changes. A block that is off screen still runs, as the palette's index does; the cost is one filter pass over the index.

### The cap

The block draws the first 200 rows. When there are more, a quiet foot line says `N more`. Open the palette with the same query to see them all.

### Empty and invalid queries

A query that cannot give a useful list shows one quiet line with the reason, in place of the results:

- Empty text: `Type a query, like type:todo -type:done`.
- A quote is not closed (`in:"Flow Test`): `A quote is not closed`.
- No filter and no text (only `sort:`): `Add a filter, like type:todo`.
- An `in:` value that names no note and no block: `No note or block named "Customers". For a heading, use under:Customers`. A heading is a block, and `in:` names a block by its id only; `under:` names it by its text.
- A valid query that matches nothing: `No matching blocks`.

## Cost

- No server work and no new request. The index already exists for the palette and is kept current by the store.
- One `searchBlocks` pass per run: a linear filter over the block hits, plus a fuzzy pass when the query has free text. At Finn's scale (thousands of blocks) this is under a few milliseconds.
- Each query block runs on its own. Ten query blocks on one page are ten passes per store change, after the 250 ms debounce.
- Rows render as plain list items with one small open button each, not as a nested block editor, so 200 rows cost 200 small DOM rows.

## MCP

The Worker needs no change. A query block is a block with type `query` in `read_note` and `get_block`. `create_blocks` and `update_block` take every non-note type in `BLOCK_TYPES` (`WRITABLE_TYPES`, `worker/mcp/tools.ts`), so they take `query`.

## Open questions, with defaults

1. **Edit a result in place** (tick a to-do from the backlog). Default: no, in this step. A later step can draw the rows with the block editor's own row and route the edit to the block's note.
2. **Fold the results.** Default: the results always show. The block's own chevron folds its children, not the results.
3. **A per-block cap.** Default: 200 for every block. A `limit:` qualifier is a change to the language, so it waits.
4. **Run off screen.** Default: yes. If many query blocks prove slow, run only the ones in view.
5. **Duplicates by path.** Default: one row per block. If a reader wants each path, a later step can show the paths in the row.
