# Query language

Search your notes with Ruminate's [GitHub-style](https://docs.github.com/en/search-github/searching-on-github/searching-issues-and-pull-requests) query language. Here's how it works:

- A search query can contain any combination of qualifiers, which are key-value pairs separated by spaces. For example, `type:board date:2021-07-11` matches boards with the date `2021-07-11`.
- To exclude notes matching a qualifier, prefix the qualifier with a hyphen. For example, `-type:board` matches notes that are not boards.
- To include multiple values in a qualifier, separate the values with commas. For example, `genre:article,book` matches notes whose `genre` property is either `article` OR `book`.
- Qualifiers can also be used to filter notes based on numerical ranges. To do this, use one of the following operators before the qualifier value: `>`, `<`, `>=`, `<=`. For example, `dates:>1` matches notes with more than one date; `date:>=2021-01-01` matches notes with a date on or after `2021-01-01`.
- Text outside of qualifiers is used to fuzzy search the note's title and body. For example, `genre:recipe cookie` matches notes with the `recipe` genre that also contain the word "cookie" in the title or body.
- To search for a value that contains spaces, wrap the value in quotes. For example, `genre:"science fiction"` matches notes with `genre: science fiction` in their [properties](/docs/metadata.md).
- Use `sort:` to order results. For example, `sort:title`, `sort:id:desc`, or multiple keys `sort:title,updated_at:desc`. Direction can be `asc` or `desc`. Default is `asc` for `id` and `title`. `updated_at` defaults to `desc`.

## Qualifiers

| Key      | Example                                                                                                                                                                                                                                                                                                       |
| :------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `id`     | `id:1652342106359` matches the note with ID `1652342106359`.                                                                                                                                                                                                                                                  |
| `date`   | `date:2021-07-11` matches notes with the date `2021-07-11`.                                                                                                                                                                                                                                                   |
| `dates`  | `dates:>1` matches notes with more than one date.                                                                                                                                                                                                                                                             |
| `tasks`  | `tasks:>0` matches notes with at least one open task.                                                                                                                                                                                                                                                         |
| `no`     | `no:dates` matches notes without a date. `no` can be used with any filter qualifier key or property key.                                                                                                                                                                                                      |
| `has`    | `has:dates` matches notes with one or more date. `has` can be used with any filter qualifier key or property key.                                                                                                                                                                                             |
| `type`   | `type:todo` matches _blocks_ by their stored type, a page too (a promoted to-do, a plain page is `type:text`) — see below. `type:board` and `type:tracker` match the pages of that kind; `type:note`, from before the note type went (docs/tenant-root.md), matches every page.                               |
| `root`   | `root:yes` matches the blocks the tenant root holds — the pages, at the top level of the notes page; `root:no` the rest. `type:todo root:yes` is every to-do made a page.                                                                                                                                     |
| `in`     | `in:1652342106359` scopes the query to what is _inside_ a note (by id, or by name: `in:"Reading list"`); with a block id, to the blocks under that block. See "Scoping with `in:`" below.                                                                                                                     |
| `under`  | `under:alice` matches the blocks beneath every block whose text contains "alice", in any note, at any depth (`under:<block id>` names one block). See "Under a block, by what it says" below.                                                                                                                 |
| `parent` | `parent:alice` matches the direct children of every block whose text contains "alice" — `under:` kept to one level down. Takes a block id too. `parent:a,b` is under either; `parent:a parent:b` is under both.                                                                                               |
| `sort`   | `sort:title`, `sort:id:desc`, `sort:updated_at,title:desc`. Supports `text` and `type` (a block's own), `id`, `title`, `updated_at`, and any property key. Use `:asc` or `:desc`. Default is `asc` for `id` and `title`. `updated_at` defaults to `desc`. Multiple comma-separated sorts apply left-to-right. |

Unrecognized qualifier keys are assumed to be [property](/docs/metadata.md) keys. For example, `read:true` matches notes whose `read` property is `true`.

## Results are blocks

Any query with text in it — or a block-scoped `type:` (below) — resolves at _block_ granularity: the results are the individual blocks that match, at any depth, each shown with the note and ancestor path it came from. Searching `nvidia` returns the heading three levels down that says "nvidia", not just the file it lives in.

- **Expand a result in place** with the chevron or <kbd>→</kbd> to see the blocks inside it; <kbd>←</kbd> closes it again (and, from a revealed child, jumps to the block it sits under). Only the level you open is fetched, and it's remembered.
- <kbd>↵</kbd> **on a highlighted result** opens its note, focused on that block.
- <kbd>↵</kbd> **on the query itself** in <kbd>⌘</kbd> <kbd>K</kbd> — straight after typing, with no item highlighted — opens the full results view. That view is just a URL — `/?query=type:todo+in:%22Reading+list%22` — so any filter is bookmarkable and back/forward behave.
- A note whose **title** matches the text is a result row too, ranked among the blocks **purely by score** — both are fast-fuzzy matches at the one threshold, so a title that matched well sits beside the blocks that matched as well, never in a bucket of its own. Ties keep the note above the block. A query that names a block type or an `in:`, `under:` or `parent:` scope asks for blocks, so it lists no note rows; an explicit `sort:` orders the notes and then the blocks by the sort instead. <kbd>⌘</kbd> <kbd>K</kbd> ranks this way.
- The result count is the number of **matched blocks**, alongside how many notes they live in, and how many notes matched by title. Blocks revealed by expanding are context, not matches, so they never change the count.

A query that names only notes — a date, a bare property qualifier, or an empty query — still lists notes: every block of every matching note isn't a search result, it's your corpus.

## Scoping with `in:`

`in:` limits a query to what is downstream of a note or a block — the blocks inside it.

- `in:<note>` names a note by its id or by its name (quote a name with spaces: `in:"Reading list"`). `type:todo in:"Reading list"` is every open to-do in that note; `in:"Reading list"` on its own lists just that note.
- `in:<block id>` names a block; the query then runs over the blocks under it (the block itself is not inside itself). `type:heading in:blk_a1b2c3` lists the headings within that section.
- It composes like any qualifier: `-in:` excludes, `in:a,b` means either, and it stacks with `type:`, a property and text.

**It is never set for you.** <kbd>⌘</kbd> <kbd>K</kbd> searches everything wherever it opens; inside a note, type `in:` and the open note leads the suggestions, so scoping to it is one pick. <kbd>⌘</kbd> <kbd>P</kbd> is the one preset: the palette with `type:heading` and `in:` the open note (or the focused block) already set — its headings, narrowed as you type.

## Under a block, by what it says: `under:` and `parent:`

`in:` names one block, by id — and a block id is minted per note, so it never spans notes. A row that repeats across notes does: the "Alice" row in every day's standup, the "Decisions" heading in every meeting, the "Quotes" section in every book note. `under:` and `parent:` scope by what the block **says**, across every note.

- `under:alice` is everything beneath every block whose text contains "alice", at any depth: each of Alice's actions, in every standup, each shown under its note and the row it sits under. The text is matched case-insensitively, as a plain substring — a scope wants precision, so it is never fuzzy — and quoted when it has spaces (`under:"Alice Smith"`).
- `parent:alice` keeps to the **direct children**: the actions, not the notes indented beneath them. It is `under:` one level down.
- Both take a block id too, so `parent:<block id>` is one block's direct children, and `under:<block id>` means what `in:<block id>` means.
- The block matched is the scope, never a result — it is not under itself, the way `in:` is "inside".
- They compose like any qualifier: `under:alice type:todo` is Alice's open actions, `under:alice deploy` her actions mentioning a deploy, `-under:Parked` hides everything under a "Parked" row, `under:alice,bob` is either, and `under:Decisions in:"Project X"` narrows to one note. A query with `under:` or `parent:` asks for blocks, so it lists no note rows, whatever else it says.
- **Repeat the key for both.** A comma list within one qualifier is _either_; the key written twice is two qualifiers, and both must hold: `parent:a parent:b` is the blocks directly under a _and_ under b, `under:a under:b` the blocks beneath both. A block can be under both: one held by two parents (a board's picture under a Location and a Fixture — see [boards.md](./boards.md)) is reached by two paths, and `parent:` is tested against every parent the block has, `under:` against every ancestor on any of its paths within the note — not against the one path a row was found by. So the conjunction holds, `-parent:a` hides a block with a as one of its parents whichever path shows it, and a block with one parent means exactly what it did. Such a block is listed once per path, as it is for any query, each row showing its own path; `in:` alone keeps to the path, since it names a place rather than a block.

They work wherever the query language does: the ⌘K palette, a note's own **Filter** (where the menu's **Parent** and **Under** pick them — see "Filtering a note in place"), and the MCP server's `search`.

## Filters as pills

The query box in <kbd>⌘</kbd> <kbd>K</kbd> keeps the qualifiers out of the line. A `key:value` you finish typing (a space after it, or a pick from the suggestions) is lifted out as a **pill** beneath the box: an `in:` named as the note (or note › block), anything else as typed (`type: todo`, `-type: done`, `sort: updated`). The line holds only the words you are searching for, and the query the app runs is the pills and the words together, pills first; <kbd>↵</kbd> opens its top result. Click a pill to take it out; <kbd>⌫</kbd> on an empty line takes the last pill back into the line to edit; Clear (or <kbd>Esc</kbd> in the palette) empties both.

## Suggestions as you type

Typing a qualifier whose values are a known set opens a popover beside the token in <kbd>⌘</kbd> <kbd>K</kbd> (`src/components/query-box.tsx`):

- `type:` — the block types below, each beside its markdown glyph, then the note types. Headings are offered as the one `heading` and lists as `bullet` and `ordered`; `h1`…`h3` and `list` still work typed.
- `in:` — your notes, by name, most recent first (the open note leads, even before it exists).
- `has:` / `no:` — `dates`, `tasks`, `title`.
- `sort:` — in two steps: the key (Text, Type, Title, Updated at), then, once the key and its colon are there, Ascending or Descending, written in full (`sort:title:asc`, `sort:updated_at:desc`). Typing `sort:title:` goes straight to the second step. (`sort:id` still works typed; an id is opaque, so it is not offered.) `text` and `type` sort blocks by their own text and their own type; the rest sort by the containing note.
- `date:` — the slash menu's date shortcuts (Today, Tomorrow, Yesterday, Next week, Last week — `dateShortcuts` in `src/blocks/slash-menu.ts`, the one source for both). The day is what lands in the query (`date:2026-09-14`), exactly as the slash menu writes a day into a note; type a word (`date:tomorrow`) to keep a query relative.

The rows are just the values, capitalised (a block type beside its glyph): no header, no glosses, no key hints. ↑/↓ move, ↵ or Tab pick, Esc closes.

Focus never leaves the box: keep typing to narrow the list, <kbd>↑</kbd>/<kbd>↓</kbd> to move, <kbd>↵</kbd> or <kbd>Tab</kbd> to pick (a note lands as its id; a value with spaces is quoted), <kbd>Esc</kbd> to leave what you typed. `-type:` and comma lists (`type:todo,done`) work the same way. On a phone, or in a narrow box, the popover takes the box's full width instead of hanging at the token.

## Filtering a note in place

The query language also narrows a note **where it stands**, rather than resolving to a list of results elsewhere. **Filter** and **Sort** sit beside the **⋯** menu at the top right of a note (and of a focused block):

- The rows that match stay. The rows above a match are kept as **context** and drawn dimmed — so you can see which heading a to-do lives under without that heading pretending to be a result. A branch holding no match is dropped.
- Everything beneath a match is kept as context too: a to-do you filtered to is still the to-do with its notes underneath.
- A narrowed note opens fully, whatever folds you have on the note: you asked for the matches, and a match behind a fold would be a riddle. You can still fold rows while it is narrowed — those folds are the narrowed view's own, kept on the frame beside its folds of the note (`narrowFolds`, src/data/panes.ts), so a change of filter or sort opens fully again, and the note's own folds are untouched underneath.
- It is drawn by the block editor, from the note's own doc, so the markers, the typography, the folds and the keys are the note page's — a filtered note is the note, shorter, never a second kind of list.
- The filter and the sort live in the URL (`?filter=type:todo&sort=text:desc`), so a narrowed view is a link, and the back button takes the narrowing off.

**What a filter may say: everything.** A note's filter is run by the same engine that runs a search — `searchBlocks`, scoped to the note (`src/utils/view-narrowing.ts`) — so every qualifier above works here on the day it works in the box: `type:` on the block, `in:` on its ancestry, `under:` / `parent:` on what its ancestors say, `has:` / `no:` / `date:` / a property on the containing note, `-` to exclude, comma lists to OR, and free text fuzzy-matched over the block's own text. Nothing is reimplemented, so the two cannot drift.

A note-level qualifier behaves honestly rather than being ignored: inside one note it holds for every row or for none, so `area:work` shows the whole note or nothing at all — which is exactly what the same query means in a search.

**The menu offers `type:`, `parent:`, `under:` and the text**, each a submenu, so the top of the menu is a list of what can be filtered rather than of values. A submenu opens flush beside the menu, its first row level with the row that opened it, on whichever side has the room (to the left, under the header's buttons at the right edge) — never beneath the row, over the menu it came from. With a mouse, resting on a row opens its submenu and moving off it closes it; on a phone a tap opens it, a second tap on the row closes it, a tap on another row opens that one instead, and the menu keeps to a narrow column so the two fit side by side (`DropdownMenu`, `src/components/ui/dropdown-menu.tsx`). **Type** ticks block types. **Parent** and **Under** list what is chosen and offer **Choose a block**, which opens the <kbd>⌘</kbd> <kbd>K</kbd> palette as a picker over this note's rows (or the focused block's) that have children: pick a row and the filter names it, so the note narrows to what sits beneath that row; or take the typed text, offered as the first row ("Contains “alice”"), and the filter names every row containing it — `parent:"alice"`, the same query as typed. A surface may put branches of its own ahead of these — a board's features ([boards.md](./boards.md)) — each writing a `parent:` qualifier of its own, told from the others by the values it offers: ticks within one branch are a comma list (either), and two branches are two qualifiers (both), `parent:<mauritius>,<lisbon> parent:<lamp>`; the Parent branch beneath lists everything chosen across them. **Text** holds the words the filter searches for — fuzzy-matched over each row's own text, as in the box — and **Type words** opens the same palette with the typed words as its one row. The rest of the vocabulary is note-level, and inside a single note a note-level qualifier holds for every row or for none — so as a menu item it is not a filter but a switch between the whole note and a blank page. `in:` is left out for a different reason: it names the view's **root**, which is what focusing already does (<kbd>f</kbd>, the edit bar, the breadcrumb). All of it still works typed into a filter by hand, and means there exactly what it means in a search.

The block types the menu lists are the query box's own picker vocabulary (`STATIC_QUALIFIER_OPTIONS`), so a block type added to the registry appears in the note header with it.

**What a sort may say.** The **Sort** menu offers the keys that order a block by something of its own — `text` and `type` — each `:asc` (the default) or `:desc`, taken from the same two-step `sort:` picker the query box walks through. Several comma-separated keys apply left to right. `title` and `updated_at` remain in the language and in the box, but belong to the containing note, so inside one note they tie and reorder nothing; the menu does not offer them for that reason. Ordering is the search's own comparator (`compareBlockHits`), so `sort:text:desc` orders a note's rows exactly as it orders results.

A sort reorders each parent's **children** and leaves the nesting alone: a filtered outline is still an outline, and a single order over a tree is not something a reader can follow. Document order is the default, and the absence of a sort.

The filter and the sort act on **down rows** only. An up region — the holders a pivot shows beneath a row, and everything beneath them (docs/graph-walk.md, 3.9) — is kept whole and in holder order. The pivot row stays whatever the filter says of it, as the place its region hangs from, and the region's rows are drawn dimmed unless they match (`filteredView`, `src/data/filter-view.ts`).

**A narrowed view edits as the note does.** Tick a to-do, retype a line, press <kbd>↵</kbd> for a new row, indent, move, remove — every edit lands in the note exactly as it would with the filter cleared, through the same editor and the same save. What makes that safe is how the save reads the edit: not as "make the note look like this doc" but as "this is what changed between what the view showed and what it shows now" (`docToOps`, `shown`, in `src/data/ops.ts`). So the rows the filter hid are never taken for removed, a row you add beneath a match follows it in the note — ahead of whatever the filter hid after it — and a sort is never written into the note: a row that keeps its place among the rows on screen keeps its place in the note, whatever order the screen had them in.

A row is subject to the filter like any other, but it is judged when you leave it, not on every keystroke: the row being edited stays whatever the filter says of it (`filteredView`, `keep`), drawn as a match, and is hidden — if it no longer matches — once the editing moves off it. So a bullet can be made a to-do, a line retyped or a row outdented and typed into under the caret without vanishing from under it, and a row can be made that does not match from its first character. A to-do split off a to-do stays, since it matches; a plain line typed under a text filter goes when you leave it, unless its text matches by then. That is also why a narrowed view has no trailing blank row to type into, and a filter that matches nothing shows an empty page rather than a starter row: a blank line is a plain text row, which most filters would hide the moment it was left.

Any note or block can save a filter and a sort of its own, so that it opens the way it was left — see [metadata.md](./metadata.md), "Saved views".

## Block types

`type:` with a block-type value resolves the query at _block_ granularity. For example, `type:todo` finds every unchecked checkbox in your notes.

| Value           | Matches                                                   |
| :-------------- | :-------------------------------------------------------- |
| `text`          | plain paragraph                                           |
| `todo`          | unchecked checkbox                                        |
| `done`          | checked checkbox                                          |
| `task`          | any checkbox, checked or not                              |
| `heading`       | any heading                                               |
| `h1`…`h3`       | a specific heading type                                   |
| `list`          | bullet or ordered list item                               |
| `bullet` / `ul` | bullet list item                                          |
| `ordered`/ `ol` | ordered list item                                         |
| `quote`         | quote                                                     |
| `code`          | a code block (or a fenced line in old notes)              |
| `image`         | an image block (docs/images.md); text matches its caption |
| `link`          | a link block (docs/links.md); text matches its title      |
| `query`         | a query block (docs/query-block.md); text is its query    |

Block queries compose with everything else: note-level qualifiers filter by the containing note (`type:todo area:work` = open todos in notes whose `area` property is `work`), `in:` scopes to a note or a block's subtree, fuzzy text matches the block's own text (`type:todo milk`), `-type:done` excludes, and `sort:updated` orders blocks by their note's last update, most recent first.

Each result is drawn exactly as the block is in its note — by the block editor itself, so the same marker (dot, `#`, number, checkbox, `>`), the same type scale, the same collapse chevron in the marker slot, the same guide lines under an opened result, and the same keys. The `type:` vocabulary above is the block registry's: a query value names stored block types, so `type:ul` and the row's bullet mean the same thing.
