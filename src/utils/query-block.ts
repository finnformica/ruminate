import type { Note } from "../schema"
import { searchBlocks, type BlockHit, type BlockIndex } from "./block-search"
import { parseQuery } from "./search"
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
