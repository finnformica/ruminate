/**
 * The block model for Ruminate's editor — a slice of the graph
 * (docs/graph-schema-v2.md), not a markdown document.
 *
 * A block is a row: a `type` from the type registry, marker-free `text`, and
 * optional `props`. Containment lives in each block's ordered `children`. The
 * same block can be reached from several parents (in the graph, and — once
 * the view builder hands the editor a DAG — in one doc); the map holds it
 * once and each parent's `children` names it.
 *
 * Markdown is an interchange format at the edges only: `parse` turns pasted
 * or imported markdown into typed blocks (import), `serialize` turns blocks
 * back into the canonical `<id>.md` shape (export). Nothing between the
 * store and the screen carries a marker: what a block looks like is drawn
 * from its `type` (`src/components/block-editor/block-marker.tsx`).
 */

/**
 * The type registry (docs/graph-schema-v2.md). Stored as-is; the serializer
 * is a pure type → marker map. A page is a block the tenant root holds, of
 * any type (docs/tenant-root.md): its `text` is the title and its `props`
 * the metadata. `board` and `tracker` are the two display kinds of a page.
 * The old `note` type is gone: a stored `note` reads as `text`.
 */
export type BlockType =
  | "text"
  | "h1"
  | "h2"
  | "h3"
  | "todo"
  | "done"
  | "ul"
  | "ol"
  | "quote"
  | "code"
  | "image"
  | "link"
  | "query"
  | "diagram"
  | "board"
  | "tracker"

export const BLOCK_TYPES: readonly BlockType[] = [
  "text",
  "h1",
  "h2",
  "h3",
  "todo",
  "done",
  "ul",
  "ol",
  "quote",
  "code",
  "image",
  "link",
  "query",
  "diagram",
  "board",
  "tracker",
]

const BLOCK_TYPE_SET: ReadonlySet<string> = new Set(BLOCK_TYPES)

/** Is `value` a type the registry knows? Unknown stored types (a newer
 * client's) render as plain text, marker-free — forward compatibility. */
export function isBlockType(value: string): value is BlockType {
  return BLOCK_TYPE_SET.has(value)
}

/** The registry type for a stored `nodes.type`, `text` for anything unknown. */
export function asBlockType(value: string): BlockType {
  return isBlockType(value) ? value : "text"
}

export type BlockProps = Record<string, unknown>

export interface Block {
  id: string
  type: BlockType
  /** Marker-free content. Inline markdown (bold, links, code spans) is
   * content and renders as such; a leading marker never is. */
  text: string
  /** Notes: metadata entries; code: `{ language }`; images: where the
   * picture is (`src/blocks/image.ts`); link blocks: the address and
   * its preview (`src/blocks/link.ts`). Absent for most. */
  props?: BlockProps | null
  /** Ordered ids of child blocks. */
  children: string[]
  /**
   * The ids of the blocks holding this one — its parents, in the graph's
   * order — when the view was walked upstream as well as down
   * (`walkGraph`, `directions.up`). Drawn as rows beneath the block after
   * its children, each an upstream occurrence (`src/blocks/view.ts`), and
   * diffed on save into links the other way round (parent → this block).
   * Absent when the view does not show upstream; never carried by a parsed
   * or copied doc.
   */
  upstream?: string[]
}

/**
 * What a doc change means beyond the doc itself, for the save to act on.
 * `discard`: blocks the change takes out of the doc that should be deleted
 * rather than kept — an undo taking back the step that created them (a
 * duplicate, a paste, a new line), where an unlink would strand the copies
 * in the note's Unassigned basket. Ids not in the doc's own removal are
 * ignored, so the hint can only ever name what this change removed.
 */
export interface ChangeHint {
  discard?: string[]
}

export interface BlockDoc {
  /**
   * The note's props — its metadata (`title`, `pinned`, `updated_at`…)
   * as the entries the note node holds — or null for a doc that is not a
   * note's (a clipboard fragment, a subtree, anything parsed from text).
   * There is no frontmatter: `parse` drops a leading YAML block and
   * `serialize` writes none; metadata lives on the note node only.
   */
  props: BlockProps | null
  /** Top-level block ids, in order. */
  rootBlockIds: string[]
  /**
   * The parents of the doc's own root, when that root is not a block in the
   * doc (a note's doc: the blocks holding the note), walked upstream — rows
   * at the top level after the roots. Absent otherwise; a focused doc's root
   * is a block, and carries its own `upstream`.
   */
  upstream?: string[]
  /** Every block in the doc, keyed by id — each once, however many parents. */
  blocks: Record<string, Block>
}
