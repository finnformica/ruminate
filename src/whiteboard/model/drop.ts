// Ported from the docs site's bundle: module 19619 (c5 applyDrop, aL removeFromBoard, the
// body of onNodeResizeEnd, the inner function of onEdgeMove, aA applyEdgeMoves). What a drag,
// a resize, a delete or a connector move does to the board.
import { isPoint } from "diagram-ui"
import type { DropTarget, EdgeMoveRequest, NodeChange, NodeResizeChange, Point } from "diagram-ui"
import { endInSet } from "./connectors"
import { roundPoint } from "./kinds"
import { pruneGroups, treeOf, withDescendants } from "./tree"
import type { Board, BoardNodes, Connector, Rect } from "./types"

/**
 * Applies a drag's end: each moved item takes its change; an item dropped on a frame (`target`)
 * takes the frame's relative change and becomes its child; one dragged out of its frame moves
 * to the board with the frame's position added. Groups follow their top-level member. Groups
 * left with fewer than two members are dissolved.
 */
export function applyDrop(
  nodes: BoardNodes,
  changes: readonly NodeChange[],
  target: DropTarget | null,
  ids: readonly string[],
  getBounds: (id: string) => Rect | null,
): BoardNodes {
  const tree = treeOf(nodes)
  const byId = new Map(changes.map((change) => [change.id, change]))
  const frame = target?.kind === "node" ? target : null
  const relative = new Map((frame?.relativeChanges ?? []).map((change) => [change.id, change]))
  const dragged = new Set(ids)
  // The dragged ancestor an item moves with (itself when it was dragged directly)
  const topOf = (id: string) => tree.groupPath(id).find((step) => dragged.has(step)) ?? id
  const leavesFrame = (id: string) => tree.frameAround(id) !== frame?.id
  return pruneGroups({
    items: nodes.items.map((item) => {
      const change = byId.get(item.id)
      if (!change) return item
      const top = topOf(item.id)
      const parentFrame = tree.frameAround(top)
      if (parentFrame !== undefined && byId.has(parentFrame)) return { ...item, ...change }
      if (!leavesFrame(top))
        return { ...item, ...(frame ? (relative.get(item.id) ?? change) : change) }
      const frameBounds = parentFrame === undefined ? null : getBounds(parentFrame)
      const moved = frame
        ? (relative.get(item.id) ?? change)
        : { x: change.x + (frameBounds?.x ?? 0), y: change.y + (frameBounds?.y ?? 0) }
      return { ...item, ...moved, ...(top === item.id ? { parent: frame?.id } : {}) }
    }),
    groups: nodes.groups.map((group) =>
      dragged.has(group.id) && topOf(group.id) === group.id && leavesFrame(group.id)
        ? { ...group, parent: frame?.id }
        : group,
    ),
  })
}

/**
 * Removes items (with their descendants) and connectors, plus every connector that joined a
 * removed item; groups left with fewer than two members are dissolved.
 */
export function removeFromBoard(
  board: Board,
  nodeIds: readonly string[],
  edgeIds: readonly string[],
): Board {
  const gone = withDescendants(board, nodeIds)
  return {
    ...pruneGroups({
      items: board.items.filter((item) => !gone.has(item.id)),
      groups: board.groups.filter((group) => !gone.has(group.id)),
    }),
    connectors: board.connectors.filter(
      (connector) =>
        !edgeIds.includes(connector.id) &&
        !endInSet(connector.from, gone) &&
        !endInSet(connector.to, gone),
    ),
  }
}

/** Applies a resize: a text item that sized itself now keeps its width and sizes its height only. */
export function resizeItems(board: Board, changes: readonly NodeResizeChange[]): Board {
  return {
    ...board,
    items: board.items.map((item) => {
      const change = changes.find((change) => change.id === item.id)
      const resized = change ? { ...item, ...change } : item
      return resized === item
        ? item
        : resized.fit
          ? { ...resized, fit: "height" as const }
          : resized
    }),
  }
}

/** Moves a free connector's corners by `delta` (both ends free, or both attached). */
export function moveConnectorPoints(
  board: Board,
  { edgeId, delta }: { edgeId: string; delta: Point },
): Board {
  return {
    ...board,
    connectors: board.connectors.map((connector) =>
      connector.id === edgeId &&
      connector.points &&
      isPoint(connector.from) === isPoint(connector.to)
        ? {
            ...connector,
            points: connector.points.map((point) => ({
              x: point.x + delta.x,
              y: point.y + delta.y,
            })),
          }
        : connector,
    ),
  }
}

/** Writes the ends the editor reports after a move: free ends land on whole numbers. */
export function applyEdgeMoves(board: Board, moves: readonly EdgeMoveRequest[]): Board {
  if (moves.length === 0) return board
  const endOf = (end: Connector["from"]) => (isPoint(end) ? roundPoint(end) : end)
  const byId = new Map(moves.map((move) => [move.edgeId, move]))
  return {
    ...board,
    connectors: board.connectors.map((connector) => {
      const move = byId.get(connector.id)
      return move ? { ...connector, from: endOf(move.from), to: endOf(move.to) } : connector
    }),
  }
}
