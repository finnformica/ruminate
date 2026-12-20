import { useAtomValue } from "jotai"
import { selectAtom } from "jotai/utils"
import React from "react"
import { typeGlyph } from "../blocks/registry"
import type { BlockType } from "../blocks/types"
import { graphSnapshotAtom } from "../global-state"
import type { NoteType } from "../schema"
import { cx } from "../utils/cx"
import { BlockKey, hasBlockKey } from "./block-editor/block-key"
import { kindOf } from "./block-editor/block-kinds"
import { NoteFavicon } from "./note-favicon"

/**
 * The glyph a listed block's row leads with: the block's KEY — the very glyph
 * the block editor sets in the block's key slot (`BlockKey`: a bullet's
 * dot, a to-do's box, a heading's `#`, a paragraph's `¶`) — in the slot a
 * favicon takes, so the row says what kind of block it opens on the
 * way the row in the note does, and the sidebar and the palette never draw
 * a type two ways. The key takes the icon's ink (`[&_.block-glyph]`
 * below hands the glyphs `currentColor`, where in a row they carry their
 * own), so it leans with the label when the row is current, as a favicon
 * does. A figure has no key, its frame being its mark; in a list it has no
 * frame either, so its row falls back to the markdown that stands for it
 * (`typeGlyph`: a code fence, `![]`, `[]()`), mono and quiet.
 */
export function BlockGlyph({ type }: { type: BlockType }) {
  if (!hasBlockKey(type)) {
    const glyph = typeGlyph(type)
    return (
      <span
        aria-hidden
        data-key={type}
        className="grid size-icon place-items-center overflow-visible whitespace-nowrap font-mono text-xs leading-none tracking-tight"
      >
        {glyph}
      </span>
    )
  }
  return (
    <span
      aria-hidden
      data-key={type}
      className={cx(
        "grid size-icon place-items-center font-content text-base leading-none [&_.block-glyph]:text-current [&_.block-glyph-fill]:bg-current",
        kindOf(type).slot === "hash" && "font-bold",
      )}
    >
      <BlockKey type={type} />
    </span>
  )
}

/** A node's block type in the graph, or undefined while it is not read. */
function useNodeType(id: string): BlockType | undefined {
  const typeAtom = React.useMemo(
    () => selectAtom(graphSnapshotAtom, (graph) => graph.nodes.get(id)?.type as BlockType),
    [id],
  )
  return useAtomValue(typeAtom)
}

/**
 * **A page's icon**: the key its row has on the notes page, so a page reads
 * the same in the sidebar, in its header and in the list (docs/tenant-root.md,
 * section 5). A board, a tracker and the corpus root keep their kind's icon
 * (`NoteFavicon`); any other page draws its type's key (`BlockGlyph`: a
 * heading's `#`, a bullet's dot). A type with no key (a figure) keeps the
 * note icon. A shared root follows the same rule by its type.
 */
export function PageIcon({
  note,
  filled = false,
}: {
  note: { id: string; type: NoteType | "root" }
  /** The filled variant, for the current row. A key has none, so it draws
   * as it is and takes the row's selected ink. */
  filled?: boolean
}) {
  const type = useNodeType(note.id)
  if (note.type === "note" && type && hasBlockKey(type)) return <BlockGlyph type={type} />
  return <NoteFavicon note={note} filled={filled} />
}
