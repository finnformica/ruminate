// Ported from diagram-ui's docs-site bundle (module 1668). See README.md.
import type { HeldChangeOf } from "./held-bounds"
import { heldGroupOffset } from "../components/drag-handle"
import { edgeEndName, itemNameOf } from "../engine/messages"
import { ARROW_KEY_DIRECTIONS, DIRECTION_VECTORS } from "../engine/spatial-navigation"
import type { Engine } from "../engine/types"
import { nonGroupParentOf } from "../geometry/node-tree-geometry"
import type { Direction, ItemId, NodeChange, NodeId, Point } from "../types"

type Store = Engine["store"]

// { x: 0, y: 0 }
export const NO_OFFSET: Point = {
  x: 0,
  y: 0,
}

// Where a node drag starts: a group's held offset, else the node's x/y
export function dragStartPosition(
  store: Store,
  id: NodeId,
  held: HeldChangeOf | undefined,
): Point | undefined {
  const node = store.getNode(id)
  if (node) {
    return node.group
      ? heldGroupOffset(store, id, held)
      : {
          x: node.x,
          y: node.y,
        }
  }
}

// Start positions map plus a delta, as NodeChange-like { id, x, y } list
export function positionsShiftedBy(starts: ReadonlyMap<NodeId, Point>, delta: Point): NodeChange[] {
  return [...starts].map(([id, start]) => ({
    id,
    x: start.x + delta.x,
    y: start.y + delta.y,
  }))
}

// Splits reported changes into dragged nodes, their ancestors/frames (others) and ignored ids
export function splitDragChanges(
  store: Store,
  ids: readonly NodeId[],
  changes: readonly NodeChange[],
): { dragged: NodeChange[]; others: NodeChange[]; ignored: NodeId[] } {
  const draggedIds = new Set(ids)
  const ancestorIds = new Set<NodeId>()
  for (const id of ids) {
    let ancestorId = store.getNode(id)?.parentId
    for (let depth = 0; ancestorId !== undefined && depth <= 64; depth++) {
      ancestorIds.add(ancestorId)
      ancestorId = store.getNode(ancestorId)?.parentId
    }
  }
  const dragged: NodeChange[] = []
  const others: NodeChange[] = []
  const ignored: NodeId[] = []
  for (const change of changes) {
    const { id, x, y } = change
    const frameId = nonGroupParentOf(store, id)
    if (draggedIds.has(id)) {
      dragged.push({
        id,
        x,
        y,
      })
    } else if (ancestorIds.has(id)) {
      others.push({
        ...change,
      })
    } else if (frameId !== undefined && ancestorIds.has(frameId)) {
      others.push({
        id,
        x,
        y,
      })
    } else {
      ignored.push(id)
    }
  }
  return {
    dragged,
    others,
    ignored,
  }
}

// Sum of the displacement of a node's ancestors in a change list (zero if an excluded ancestor is met)
export function ancestorsShift(
  store: Store,
  id: NodeId,
  changes: readonly NodeChange[],
  held: HeldChangeOf = () => undefined,
  excluded: ReadonlySet<NodeId> = new Set(),
): Point {
  const changesById = new Map(changes.map((change) => [change.id, change]))
  let dx = 0
  let dy = 0
  let ancestorId = store.getNode(id)?.parentId
  for (let depth = 0; ancestorId !== undefined && depth <= 64; depth++) {
    if (excluded.has(ancestorId)) {
      return {
        x: 0,
        y: 0,
      }
    }
    const ancestor = store.getNode(ancestorId)
    const change = changesById.get(ancestorId)
    const from = held(ancestorId) ?? ancestor
    if (from && change) {
      dx += change.x - from.x
      dy += change.y - from.y
    }
    ancestorId = ancestor?.parentId
  }
  return {
    x: dx,
    y: dy,
  }
}

// Returns a closure that, after changes, yields the ' X grew' message for groups whose size changed
export function groupGrowthSuffix(
  store: Store,
  others: readonly NodeChange[],
  grewMessage: () => (label: string, count: number) => string,
): () => string {
  const sizeKeyOf = (id: NodeId) => {
    const node = store.getNode(id)
    return `${node?.width},${node?.height}`
  }
  const sized = others.filter((change) => change.width !== undefined || change.height !== undefined)
  const sizeKeys = sized.map((change) => sizeKeyOf(change.id))
  return () => {
    const grown = sized.filter((change, index) => sizeKeyOf(change.id) !== sizeKeys[index])
    const first = grown[0]
    return first
      ? ` ${grewMessage()(store.getNode(first.id)?.label ?? first.id, grown.length)}`
      : ""
  }
}

// Arrow key to a nudge delta of one grid step (four with Shift)
export function nudgeDeltaForKey(key: string, shift: boolean, gridSize: number): Point | null {
  const direction = (ARROW_KEY_DIRECTIONS as Partial<Record<string, Direction>>)[key]
  if (!direction) return null
  const step = shift ? 4 * gridSize : gridSize
  const vector = DIRECTION_VECTORS[direction]
  return {
    x: vector.x * step,
    y: vector.y * step,
  }
}

// setTimeout returning its clear function (default setTimer)
export const timerAfter = (callback: () => void, ms: number): (() => void) => {
  const timer = setTimeout(callback, ms)
  return () => clearTimeout(timer)
}

// requestAnimationFrame (dropping the timestamp) with a 16 ms setTimeout fallback (default nextFrame)
export const onNextFrame = (callback: () => void): void => {
  if (typeof requestAnimationFrame === "function") requestAnimationFrame(() => callback())
  else setTimeout(callback, 16)
}

// A node's label, an edge's label or generated edge name, or a port's spoken name
export function itemAccessibleName(engine: Pick<Engine, "store" | "messages">, id: ItemId): string {
  const { store, messages } = engine
  const node = store.getNode(id)
  if (node) return node.label
  const edge = store.getEdge(id)
  if (edge) {
    if (edge.label) return edge.label
    return messages.current.edgeName(
      edgeEndName(store, messages.current, edge, "from"),
      edgeEndName(store, messages.current, edge, "to"),
    )
  }
  return itemNameOf(store, messages.current, id)
}
