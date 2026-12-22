// Ported from diagram-ui's docs-site bundle (module 48670). See README.md.
import type {
  Direction,
  EdgeEnd,
  EdgeId,
  ItemId,
  NodeId,
  Point,
  PortId,
  Rect,
  ResolvedAnchor,
} from "../types"
import type { Engine } from "./types"

type Store = Engine["store"]

// The fields of the store's records that navigation reads. TODO(port): use the engine's record types once engine.ts declares them.
interface PortRecord {
  node: NodeId
  anchor: ResolvedAnchor
}
interface EdgeRecord {
  from: NodeId | null
  to: NodeId | null
  fromPort?: PortId | null
  toPort?: PortId | null
  path: { fromPoint?: Point | null; toPoint?: Point | null }
}

// Unit vectors for left/right/up/down
export const DIRECTION_VECTORS: Record<Direction, Point> = {
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
  up: { x: 0, y: -1 },
  down: { x: 0, y: 1 },
}

// Centre of a rect
export const rectCentre = (rect: Rect): Point => ({
  x: rect.x + rect.width / 2,
  y: rect.y + rect.height / 2,
})

// Maps ArrowLeft/Right/Up/Down to a Direction (undefined for any other key)
export const ARROW_KEY_DIRECTIONS: Partial<Record<string, Direction>> = {
  ArrowLeft: "left",
  ArrowRight: "right",
  ArrowUp: "up",
  ArrowDown: "down",
}

// A candidate scored against the origin: inside the 45° cone, forward distance + 2x lateral offset, and the lateral offset
interface ScoredCandidate {
  id: ItemId
  inCone: boolean
  score: number
  side: number
}

// True when `candidate` ranks before `best`: in the cone first, then by score, then by lateral offset, then by id
function beats(candidate: ScoredCandidate, best: ScoredCandidate): boolean {
  if (candidate.inCone !== best.inCone) return candidate.inCone
  if (candidate.score !== best.score) return candidate.score < best.score
  if (candidate.side !== best.side) return candidate.side < best.side
  return candidate.id < best.id
}

// Spatial navigation: among {id, rect} candidates, the best one in a direction from a rect (in-cone first, then forward distance + 2x lateral, then id); null when none
export function nearestInDirection(
  origin: Rect,
  candidates: Iterable<{ id: ItemId; rect: Rect }>,
  direction: Direction,
): ItemId | null {
  const centre = rectCentre(origin)
  const vector = DIRECTION_VECTORS[direction]
  let best: ScoredCandidate | null = null
  for (const candidate of candidates) {
    const candidateCentre = rectCentre(candidate.rect)
    const dx = candidateCentre.x - centre.x
    const dy = candidateCentre.y - centre.y
    const forward = dx * vector.x + dy * vector.y
    if (forward <= 0) continue
    const lateral = Math.abs(dx * vector.y - dy * vector.x)
    const scored: ScoredCandidate = {
      id: candidate.id,
      inCone: lateral <= forward,
      score: forward + 2 * lateral,
      side: lateral,
    }
    if (!best || beats(scored, best)) best = scored
  }
  return best?.id ?? null
}

// Three-way string comparison for stable id ordering
export function compareIds(a: string, b: string): number {
  return a === b ? 0 : a < b ? -1 : 1
}

// Of {id, point} entries, the id with the smallest y, then x, then id (the first item to enter)
export function topLeftmostId(entries: Iterable<{ id: ItemId; point: Point }>): ItemId | null {
  let first: { id: ItemId; point: Point } | null = null
  for (const entry of entries) {
    if (
      !first ||
      entry.point.y < first.point.y ||
      (entry.point.y === first.point.y &&
        (entry.point.x < first.point.x || (entry.point.x === first.point.x && entry.id < first.id)))
    ) {
      first = entry
    }
  }
  return first?.id ?? null
}

// A port's absolute position from the store: node bounds plus anchor fraction and offset
export function portAbsolutePoint(store: Store, id: ItemId): Point | undefined {
  const port: PortRecord | undefined = store.getPort(id)
  const bounds: Rect | undefined = port ? store.getAbsoluteBounds(port.node) : undefined
  if (!port || !bounds) return undefined
  const { anchor } = port
  return {
    x: bounds.x + anchor.x * bounds.width + (anchor.offsetX ?? 0),
    y: bounds.y + anchor.y * bounds.height + (anchor.offsetY ?? 0),
  }
}

// The rect spatial navigation uses for an item: a zero-size rect at a port's point or a free edge's midpoint, else the node's absolute bounds
export function navigationRectOf(store: Store, id: ItemId): Rect | undefined {
  const point = store.getPort(id) ? portAbsolutePoint(store, id) : freeEdgeMidpoint(store, id)
  return point ? { ...point, width: 0, height: 0 } : store.getAbsoluteBounds(id)
}

// Midpoint of an edge whose both ends are free points (undefined otherwise or when unresolved)
export function freeEdgeMidpoint(store: Store, id: ItemId): Point | undefined {
  const edge: EdgeRecord | undefined = store.getEdge(id)
  const fromPoint = edge?.path.fromPoint
  const toPoint = edge?.path.toPoint
  if (
    edge &&
    edge.from === null &&
    edge.to === null &&
    fromPoint &&
    toPoint &&
    store.isEdgeResolved(id)
  ) {
    return {
      x: (fromPoint.x + toPoint.x) / 2,
      y: (fromPoint.y + toPoint.y) / 2,
    }
  }
  return undefined
}

// Centre of an item id for navigation (a non-string argument is already a point and is returned as is)
export function navigationCentreOf(store: Store, target: ItemId | Point): Point | undefined {
  if (typeof target !== "string") return target
  const rect = navigationRectOf(store, target)
  return rect ? rectCentre(rect) : undefined
}

/** A resolved edge at a node or port, with `other` the far end: a port or node id, or a free point. */
export interface Connection {
  id: EdgeId
  outgoing: boolean
  incoming: boolean
  other: EdgeEnd | null | undefined
}

// The resolved edges at a node or port as {id, outgoing, incoming, other}, `other` being the far end (port, node or point)
export function connectionsOf(store: Store, id: ItemId): Connection[] {
  const port: PortRecord | undefined = store.getPort(id)
  const connections: Connection[] = []
  const farEnd = (edge: EdgeRecord, end: "from" | "to"): EdgeEnd | null | undefined =>
    end === "from"
      ? (edge.fromPort ?? edge.from ?? edge.path.fromPoint)
      : (edge.toPort ?? edge.to ?? edge.path.toPoint)
  for (const edgeId of store.edgesOf(port ? port.node : id)) {
    const edge: EdgeRecord | undefined = store.getEdge(edgeId)
    if (!edge || !store.isEdgeResolved(edgeId)) continue
    if (port) {
      const outgoing = edge.fromPort === id
      const incoming = edge.toPort === id
      if (!outgoing && !incoming) continue
      connections.push({
        id: edgeId,
        outgoing,
        incoming,
        other: farEnd(edge, outgoing ? "to" : "from"),
      })
    } else {
      const outgoing = edge.from === id
      const other = outgoing ? (edge.to ?? farEnd(edge, "to")) : (edge.from ?? farEnd(edge, "from"))
      connections.push({
        id: edgeId,
        outgoing,
        incoming: edge.to === id,
        other,
      })
    }
  }
  return connections
}

// Sorts item ids into reading order: rows by vertical overlap, left to right within a row (Enter into a node's ports and children)
export function readingOrderOf(store: Store, ids: Iterable<ItemId>): ItemId[] {
  const items: { id: ItemId; rect: Rect }[] = []
  for (const id of ids) {
    const rect = navigationRectOf(store, id)
    if (rect) items.push({ id, rect })
  }
  return inReadingOrder(items)
}

// Rows top to bottom (an item joins the row whose first item spans its centre), left to right within a row
function inReadingOrder(items: readonly { id: ItemId; rect: Rect }[]): ItemId[] {
  const sorted = [...items].sort(
    (a, b) => a.rect.y - b.rect.y || a.rect.x - b.rect.x || compareIds(a.id, b.id),
  )
  const order: ItemId[] = []
  let row: { id: ItemId; rect: Rect }[] = []
  const flushRow = () => {
    row.sort((a, b) => a.rect.x - b.rect.x || compareIds(a.id, b.id))
    for (const item of row) order.push(item.id)
    row = []
  }
  for (const item of sorted) {
    const rowStart = row[0]
    const centreY = item.rect.y + item.rect.height / 2
    if (
      rowStart &&
      (centreY < rowStart.rect.y || centreY > rowStart.rect.y + rowStart.rect.height)
    ) {
      flushRow()
    }
    row.push(item)
  }
  flushRow()
  return order
}
