// Ported from diagram-ui's docs-site bundle (module 81244). See README.md.
import type { Engine } from "../engine/types"
import { isSelfOrDescendantOf } from "../geometry/live-geometry"
import { absoluteContentOriginOf } from "../geometry/node-tree-geometry"
import { closestPointOnPath } from "../motion/path-geometry"
import { shapeGeometryOf } from "../shapes/shape-geometry"
import type {
  CollisionDetection,
  ItemId,
  NodeChange,
  NodeId,
  Point,
  Rect,
  ShapeSpec,
} from "../types"

type Store = Engine["store"]
type EdgeGeometryStore = Engine["edges"]

/** What a CollisionDetection strategy gets. */
type CollisionInput = Parameters<CollisionDetection>[0]
/** A node under the drag: id, absolute bounds and shape. */
type NodeCandidate = CollisionInput["candidates"][number]
/** An edge near the drag, with its nearest point to the pointer. */
export type EdgeCandidate = CollisionInput["edges"][number]

// sizesEqual(a, b): same width and height
export const sizesEqual = (
  a: { width: number; height: number },
  b: { width: number; height: number },
): boolean => a.width === b.width && a.height === b.height

// the 8 valid data-position values of a [data-diagram-resize-handle]: top, right, bottom, left and the four corners
export const RESIZE_HANDLE_POSITIONS = new Set<string>([
  "top",
  "right",
  "bottom",
  "left",
  "top-left",
  "top-right",
  "bottom-right",
  "bottom-left",
])

// Area of a candidate's bounds, for the smallest-first sorts
const areaOf = (candidate: NodeCandidate): number =>
  candidate.bounds.width * candidate.bounds.height

// CollisionDetection pointerWithin({ pointer, candidates }) from diagram-ui/collisions: candidates whose bounds contain the pointer, smallest area first
export const pointerWithin: CollisionDetection = ({ pointer, candidates }) =>
  candidates
    .filter(
      ({ bounds }) =>
        pointer.x >= bounds.x &&
        pointer.x <= bounds.x + bounds.width &&
        pointer.y >= bounds.y &&
        pointer.y <= bounds.y + bounds.height,
    )
    .sort((a, b) => areaOf(a) - areaOf(b))
    .map((candidate) => candidate.id)

// dropCandidatesOf(store, draggedIds, queryRect, zOrder?): nodes from the spatial index inside queryRect that are not the dragged nodes or their descendants, as { id, bounds, shape }, sorted by descending zOrder.get(id) when a zOrder map is given
export function dropCandidatesOf(
  store: Store,
  draggedIds: readonly NodeId[],
  queryRect: Rect,
  zOrder?: ReadonlyMap<NodeId, number>,
): NodeCandidate[] {
  const candidates: NodeCandidate[] = []
  for (const id of store.queryNodes(queryRect)) {
    if (draggedIds.some((dragged) => isSelfOrDescendantOf(store, dragged, id))) continue
    const bounds: Rect | undefined = store.getAbsoluteBounds(id)
    const shape: ShapeSpec | undefined = store.getNode(id)?.shape
    if (bounds && shape) candidates.push({ id, bounds, shape })
  }
  if (zOrder) candidates.sort((a, b) => (zOrder.get(b.id) ?? 0) - (zOrder.get(a.id) ?? 0))
  return candidates
}

// edgeDropCandidatesOf(store, edgeGeometryStore, draggedIds, queryRect, pointer): edges near the drag whose ends are not on a dragged node, each with its nearest point to the pointer { id, point, at, distance }
export function edgeDropCandidatesOf(
  store: Store,
  edges: EdgeGeometryStore,
  draggedIds: readonly NodeId[],
  queryRect: Rect,
  pointer: Point,
): EdgeCandidate[] {
  const candidates: EdgeCandidate[] = []
  for (const edgeId of edges.queryEdges(queryRect)) {
    const edge: { from: NodeId | null; to: NodeId | null } | undefined = store.getEdge(edgeId)
    if (!edge) continue
    const onDragged = (end: NodeId | null): boolean =>
      end !== null && draggedIds.some((dragged) => isSelfOrDescendantOf(store, dragged, end))
    if (onDragged(edge.from) || onDragged(edge.to)) continue
    const segments = edges.get(edgeId)?.segments
    const nearest = segments && closestPointOnPath(segments, pointer)
    if (nearest) {
      candidates.push({
        id: edgeId,
        point: nearest.point,
        at: nearest.at,
        distance: nearest.distance,
      })
    }
  }
  return candidates
}

/** The Editor's `canDrop` prop. */
type CanDrop = (args: { dragged: NodeId[]; target: ItemId; kind: "node" | "edge" }) => boolean

/** The drop target a drag is over: accepted by `canDrop`, or shown as `data-drag-over="rejected"`. */
export interface DropPick {
  id: ItemId
  kind: "node" | "edge"
  accepted: boolean
}

// pickDropTarget(ids, dragged, canDrop, kindOf = () => 'node'): the first collision canDrop({ dragged, target, kind }) accepts as { id, kind, accepted: true }; with none accepted the first id with accepted: false (shown as data-drag-over='rejected'); null with no ids
export function pickDropTarget(
  ids: readonly ItemId[],
  dragged: NodeId[],
  canDrop: CanDrop | undefined,
  kindOf: (id: ItemId) => "node" | "edge" = () => "node",
): DropPick | null {
  const first = ids[0]
  if (first === undefined) return null
  if (!canDrop) return { id: first, kind: kindOf(first), accepted: true }
  for (const id of ids) {
    const kind = kindOf(id)
    if (canDrop({ dragged, target: id, kind })) return { id, kind, accepted: true }
  }
  return { id: first, kind: kindOf(first), accepted: false }
}

// relativeChangesOf(store, changes, targetId): each { id, x, y } change (in its parent's coordinates) re-expressed relative to targetId's content origin: DropTarget.relativeChanges
export function relativeChangesOf(
  store: Store,
  changes: readonly NodeChange[],
  targetId: NodeId,
): NodeChange[] {
  const targetOrigin: Point = absoluteContentOriginOf(store, targetId) ?? { x: 0, y: 0 }
  return changes.map(({ id, x, y }) => {
    const parentId: NodeId | undefined = store.getNode(id)?.parentId
    const parentOrigin: Point = (parentId !== undefined &&
      absoluteContentOriginOf(store, parentId)) || { x: 0, y: 0 }
    return {
      id,
      x: parentOrigin.x + x - targetOrigin.x,
      y: parentOrigin.y + y - targetOrigin.y,
    }
  })
}

// pointerOnEdge({ threshold = 12 }) from diagram-ui/collisions: a CollisionDetection returning edges whose nearest point is within threshold screen px (threshold / zoom) of the pointer, nearest first
export function pointerOnEdge(options: { threshold?: number } = {}): CollisionDetection {
  const threshold = options.threshold ?? 12
  return ({ edges, zoom }) =>
    edges
      .filter((edge) => edge.distance <= threshold / zoom)
      .sort((a, b) => a.distance - b.distance)
      .map((edge) => edge.id)
}

// CollisionDetection shapeIntersection({ pointer, candidates }) from diagram-ui/collisions: candidates whose shape outline contains the pointer (pointer no farther from the centre than the outline crossing in that direction), smallest area first
export const shapeIntersection: CollisionDetection = ({ pointer, candidates }) =>
  candidates
    .filter(({ bounds, shape }) => {
      const centre: Point = {
        x: bounds.x + bounds.width / 2,
        y: bounds.y + bounds.height / 2,
      }
      const dx = pointer.x - centre.x
      const dy = pointer.y - centre.y
      if (dx === 0 && dy === 0) return bounds.width > 0 && bounds.height > 0
      const crossing: Point | null = shapeGeometryOf(shape).intersect(bounds, centre, pointer)
      return (
        crossing !== null &&
        Math.hypot(dx, dy) <= Math.hypot(crossing.x - centre.x, crossing.y - centre.y) + 1e-9
      )
    })
    .sort((a, b) => areaOf(a) - areaOf(b))
    .map((candidate) => candidate.id)
