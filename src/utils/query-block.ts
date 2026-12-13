import type { Note } from "../schema"
import { searchBlocks, type BlockHit, type BlockIndex } from "./block-search"
import { inlineText } from "./inline-text"
import { parseQualifierToken, parseQuery, splitQuery } from "./search"
import { matchesNoteScope } from "./search-notes"

/**
 * **A query block's results** (docs/query-block.md): the block's text read
 * as a query in the search language and run by the search's own engine
 * (`parseQuery`, `searchBlocks`) over the block index the palette searches.
 * Pure: the row (`query-results.tsx`) hands in the index and draws what
 * comes back. Nothing here is stored.
 *
 * The query always resolves to blocks, as a picker over rows does: a bare
 * `in:"Flow Test"` lists the blocks in it, not the note. A block reached by
 * two paths is listed once, and the query block is never its own result.
 */

/** The most rows a query block draws; the rest are counted in its foot. */
export const QUERY_BLOCK_CAP = 200

export type QueryBlockResult =
  /** One quiet line in place of the results: why there are none. */
  | { kind: "message"; message: string }
  /** The first `QUERY_BLOCK_CAP` hits, and how many there are in all. */
  | { kind: "results"; hits: BlockHit[]; total: number }

export const EMPTY_QUERY_MESSAGE = "Type a query, like type:todo -type:done"
export const NO_MATCHES_MESSAGE = "No matching blocks"

/** Run a query block's text. `selfId` is the block's own id, kept out of
 * its results; `notes` are the notes an `in:` may name, to say which name
 * named nothing when nothing matched. */
export function runQueryBlock(
  text: string,
  { index, notes }: { index: BlockIndex; notes: readonly Note[] },
  selfId?: string,
): QueryBlockResult {
  if (text.trim() === "") return { kind: "message", message: EMPTY_QUERY_MESSAGE }
  // An open quote is not a qualifier to the parser: `in:"Flow Test` would
  // be searched as the words `in:"Flow` and `Test`, which is never meant.
  if ((text.match(/"/g)?.length ?? 0) % 2 === 1) {
    return { kind: "message", message: "A quote is not closed" }
  }
  const query = parseQuery(text)
  if (query.filters.length === 0 && query.fuzzy.trim() === "") {
    return { kind: "message", message: "Add a filter, like type:todo" }
  }

  const seen = new Set<string>()
  const hits: BlockHit[] = []
  for (const hit of searchBlocks(query, index)) {
    if (hit.blockId === selfId || seen.has(hit.blockId)) continue
    seen.add(hit.blockId)
    hits.push(hit)
  }
  if (hits.length === 0) {
    const unknown = unknownScope(query.filters, index, notes)
    return { kind: "message", message: unknown ? unknownScopeMessage(unknown) : NO_MATCHES_MESSAGE }
  }
  return { kind: "results", hits: hits.slice(0, QUERY_BLOCK_CAP), total: hits.length }
}

/** The first `in:` value that names no note (by id or name) and no block
 * (by id), or null. `-in:` is left out: excluding nothing is no mistake. */
function unknownScope(
  filters: ReturnType<typeof parseQuery>["filters"],
  index: BlockIndex,
  notes: readonly Note[],
): string | null {
  for (const filter of filters) {
    if (filter.key !== "in" || filter.exclude) continue
    for (const value of filter.values) {
      if (notes.some((note) => matchesNoteScope(value, note))) continue
      if (index.getBlock(value)) continue
      return value
    }
  }
  return null
}

/** `in:` names a block by its id only; a heading named by its text is what
 * `under:` is for, so the message says so. */
function unknownScopeMessage(value: string): string {
  const quoted = /\s/.test(value) ? `"${value}"` : value
  return `No note or block named "${value}". For a heading, use under:${quoted}`
}

/** The qualifiers whose value can be an id: a note's, or a block's. */
const SCOPE_KEYS = new Set(["in", "under", "parent"])

/** A value shaped as a minted id (`src/blocks/id.ts`): one that names
 * nothing is still shown as a chip, muted, rather than as text. */
const MINTED_ID = /^blk_[0-9a-z]+$/

/** The longest one step of a chip's path is drawn; longer is clipped. */
export const PATH_STEP_MAX = 32

/** One target of a scope chip: the id as typed, and the path it names
 * (note title › ancestor headings › the block's own text), or null when it
 * names nothing. */
interface ScopeTarget {
  value: string
  path: string[] | null
}

/** A piece of a query block's text as the block shows it at rest. */
export type QueryPart =
  /** Text as typed: the free text, the spaces, any other qualifier. */
  | { kind: "text"; text: string }
  /** An `in:`, `under:` or `parent:` qualifier whose values are ids, drawn
   * as a chip with each id's path in place of the id. */
  | { kind: "scope"; token: string; key: string; exclude: boolean; targets: ScopeTarget[] }

/**
 * **A query block's text at rest** (docs/query-block.md, Path chips): the
 * text cut into pieces, each scope qualifier that names a note or a block
 * by id lifted out as a chip with the path it names, as the ⌘K box lifts a
 * scope into a pill (`query-pill.tsx`). The text stays the truth: joining
 * the pieces' text and tokens gives it back, and the editor shows the raw
 * text while the block is being edited. A value that is a name, not an id
 * (`in:Customers`, `under:Bugs`), stays text.
 */
export function queryParts(
  text: string,
  { index, notes }: { index: BlockIndex; notes: readonly Note[] },
): QueryPart[] {
  const parts: QueryPart[] = []
  let from = 0
  const pushText = (piece: string) => {
    if (piece === "") return
    const last = parts[parts.length - 1]
    if (last?.kind === "text") last.text += piece
    else parts.push({ kind: "text", text: piece })
  }
  for (const token of splitQuery(text).qualifiers) {
    const start = text.indexOf(token, from)
    if (start < 0) continue
    const filter = parseQualifierToken(token)
    const targets =
      filter && SCOPE_KEYS.has(filter.key)
        ? filter.values.map((value) => scopeTarget(value, index, notes))
        : null
    if (!filter || !targets || targets.some((target) => target === undefined)) continue
    pushText(text.slice(from, start))
    parts.push({
      kind: "scope",
      token,
      key: filter.key,
      exclude: filter.exclude,
      targets: targets as ScopeTarget[],
    })
    from = start + token.length
  }
  pushText(text.slice(from))
  return parts
}

/** What one scope value names: a note by its id (its title), a block by
 * its id (its path), a minted id that names nothing (no path), or, for a
 * name rather than an id, undefined. */
function scopeTarget(
  value: string,
  index: BlockIndex,
  notes: readonly Note[],
): ScopeTarget | undefined {
  const note = notes.find((candidate) => candidate.id === value)
  if (note) return { value, path: [clip(note.displayName)] }
  const block = index.getBlock(value)
  if (block) return { value, path: blockPath(block, index) }
  return MINTED_ID.test(value) ? { value, path: null } : undefined
}

/** A block's path: its note's title, the headings above it, its own text,
 * each as plain text. */
function blockPath(block: BlockHit, index: BlockIndex): string[] {
  const headings = block.ancestors.filter((ancestor) => {
    const type = index.getBlock(ancestor.id)?.type
    return type === "h1" || type === "h2" || type === "h3"
  })
  // Each step is one plain line: its markdown marks go (`inlineText`), as
  // in the focus trail and the sidebar.
  return [block.note.displayName, ...headings.map((heading) => heading.text), block.text].map(
    (step) => clip(inlineText(step) || "…"),
  )
}

/** One step of a path, clipped to `PATH_STEP_MAX` characters. */
function clip(step: string): string {
  return step.length > PATH_STEP_MAX ? `${step.slice(0, PATH_STEP_MAX - 1).trimEnd()}…` : step
}
