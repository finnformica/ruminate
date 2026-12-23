import type { Board } from "../whiteboard/model/types"
import type { Block, BlockProps } from "./types"

/**
 * **A diagram block's board** (docs/whiteboard.md): the whole whiteboard
 * model — items, connectors, groups — held as ONE props key, `diagram`. A
 * save writes the key again, so every save is one value change in the event
 * log, as any block edit is. The figure layout (`align`, `size`,
 * `src/blocks/figure.ts`) sits beside it as the other figures' does.
 */
export const DIAGRAM_PROP = "diagram"

/** A blank board: what a new diagram block holds until it is drawn on. */
const EMPTY: Board = { items: [], connectors: [], groups: [] }

const isRecordArray = (value: unknown): value is Record<string, unknown>[] =>
  Array.isArray(value) && value.every((entry) => entry !== null && typeof entry === "object")

/** The board a block holds: its `diagram` prop when that is a board's
 * shape (three arrays of objects), else a blank board. A value from a newer
 * build or an agent that is not a board draws as blank, never throws. */
export function diagramOf(block: Pick<Block, "props">): Board {
  const value = block.props?.[DIAGRAM_PROP]
  if (value === null || typeof value !== "object") return EMPTY
  const { items, connectors, groups } = value as Partial<Record<keyof Board, unknown>>
  if (!isRecordArray(items) || !isRecordArray(connectors) || !isRecordArray(groups)) return EMPTY
  return value as Board
}

/** Whether a board has nothing on it. */
export const isBlankDiagram = (board: Board): boolean =>
  board.items.length === 0 && board.connectors.length === 0

/** A block's props with its board replaced, every other key kept. */
export function withDiagram(block: Pick<Block, "props">, board: Board): BlockProps {
  return { ...block.props, [DIAGRAM_PROP]: board }
}
