import type { Board } from "@finnformica/whiteboard"
import type { Block, BlockProps } from "./types"

/**
 * **A diagram block's board** (docs/whiteboard.md): ONE props key, `diagram`,
 * whose value is `{ version, board }` — the schema version, and the
 * whiteboard's own board model (`Board` of `@finnformica/whiteboard`: items,
 * connectors, groups) as plain JSON. Nothing in it is diagram-ui's own: the
 * library under the whiteboard can be swapped with no change to stored data.
 * A save writes the key again, so every save is one value change in the
 * event log, as any block edit is. The figure layout (`align`, `size`,
 * `src/blocks/figure.ts`) sits beside it as the other figures' does.
 */
export const DIAGRAM_PROP = "diagram"

/** The shape this build writes. A later change to the shape takes the next
 * number, and reads the values before it by theirs. */
export const DIAGRAM_VERSION = 1

/** What `props.diagram` holds. */
interface StoredDiagram {
  version: typeof DIAGRAM_VERSION
  board: Board
}

/** A blank board: what a new diagram block holds until it is drawn on. */
const EMPTY: Board = { items: [], connectors: [], groups: [] }

/** A block's diagram as this build reads it: its board, or `newer` when a
 * later build wrote it in a shape this one does not know — drawn as a notice
 * and never saved over. */
export type DiagramRead = { board: Board; newer: false } | { board: null; newer: true }

const isRecordArray = (value: unknown): value is Record<string, unknown>[] =>
  Array.isArray(value) && value.every((entry) => entry !== null && typeof entry === "object")

const isBoard = (value: unknown): value is Board => {
  if (value === null || typeof value !== "object") return false
  const { items, connectors, groups } = value as Partial<Record<keyof Board, unknown>>
  return isRecordArray(items) && isRecordArray(connectors) && isRecordArray(groups)
}

/** Read a block's `diagram` prop. Absent, or not a diagram's shape (a value
 * an agent wrote by hand), it is a blank board: it never throws. */
export function readDiagram(block: Pick<Block, "props">): DiagramRead {
  const value = block.props?.[DIAGRAM_PROP]
  if (value === null || typeof value !== "object") return { board: EMPTY, newer: false }
  const { version, board } = value as Partial<Record<keyof StoredDiagram, unknown>>
  if (typeof version === "number" && version > DIAGRAM_VERSION) return { board: null, newer: true }
  if (version !== DIAGRAM_VERSION || !isBoard(board)) return { board: EMPTY, newer: false }
  return { board, newer: false }
}

/** The board a block holds; blank for a newer shape (check `readDiagram`'s
 * `newer` before writing). */
export const diagramOf = (block: Pick<Block, "props">): Board => readDiagram(block).board ?? EMPTY

/** Whether a board has nothing on it. */
export const isBlankDiagram = (board: Board): boolean =>
  board.items.length === 0 && board.connectors.length === 0

/** A block's props with its board replaced, at this build's version, every
 * other key kept. */
export function withDiagram(block: Pick<Block, "props">, board: Board): BlockProps {
  const stored: StoredDiagram = { version: DIAGRAM_VERSION, board }
  return { ...block.props, [DIAGRAM_PROP]: stored }
}
