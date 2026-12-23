// Ported from diagram-ui's docs-site bundle (module 43809). See README.md.
import { anchorsEqual } from "./anchor"
import { plainValueEqual } from "../motion/edge-compare"
import { ZERO_INSETS, insetsEqual } from "../motion/geometry"
import type { Anchor, EdgeId, Insets, ItemId, NodeId, PortId } from "../types"

// The entries the engine's graph store holds, as far as the geometry and the diff read them.
// TODO(port): the store itself (in engine/engine.ts) owns the full shapes; these are the subsets this folder reads.

/** A registered node: position in its parent's coordinates, size, nesting, insets and padding, label and shape. */
export interface GraphNodeRecord {
  id: NodeId
  x: number
  y: number
  width?: number
  height?: number
  parentId?: NodeId
  insets?: Insets
  padding?: Insets
  group?: boolean
  label?: string
  shape?: unknown
}

/** A registered port: the node it sits on, where, and its label. */
export interface GraphPortRecord {
  id: PortId
  node: NodeId
  anchor: Anchor
  label?: string
}

/** A registered edge: its ends (null for a free point, held on the path), ports, label and path. */
export interface GraphEdgeRecord {
  id: EdgeId
  from: ItemId | null
  to: ItemId | null
  fromPort?: PortId
  toPort?: PortId
  label?: string
  path: unknown
}

/** One kind's part of a flush's change set. */
export interface EntryChanges<Id extends string = ItemId> {
  added: Id[]
  updated: Id[]
  removed: Id[]
}

/** What a flush of the graph store reports to its subscribers. */
export interface GraphChange {
  nodes: EntryChanges<NodeId>
  edges: EntryChanges<EdgeId>
  ports: EntryChanges<PortId>
  /** Nodes whose absolute position or bounds changed. */
  geometryChanged: NodeId[]
  /** Edges touched by a node change or their own. */
  affectedEdges: EdgeId[]
}

// shared empty Set returned by childrenOf / portsOf for ids with no entries
export const EMPTY_ID_SET: ReadonlySet<ItemId> = new Set<ItemId>()

// nodeGeometryEquals(a, b): same x, y, width, height, parentId, insets, group flag and padding
export function nodeGeometryEquals(left: GraphNodeRecord, right: GraphNodeRecord): boolean {
  return (
    left.x === right.x &&
    left.y === right.y &&
    left.width === right.width &&
    left.height === right.height &&
    left.parentId === right.parentId &&
    insetsEqual(left.insets ?? ZERO_INSETS, right.insets ?? ZERO_INSETS) &&
    left.group === right.group &&
    insetsEqual(left.padding ?? ZERO_INSETS, right.padding ?? ZERO_INSETS)
  )
}

// nodeEntriesEqual(a, b): nodeGeometryEquals plus label and deep-equal shape; the equality the graph diff uses for nodes
export function nodeEntriesEqual(left: GraphNodeRecord, right: GraphNodeRecord): boolean {
  return (
    nodeGeometryEquals(left, right) &&
    left.label === right.label &&
    plainValueEqual(left.shape, right.shape)
  )
}

// portPlacementEquals(a, b): same node and anchorsEqual
export function portPlacementEquals(left: GraphPortRecord, right: GraphPortRecord): boolean {
  return left.node === right.node && anchorsEqual(left.anchor, right.anchor)
}

// portPlacementEquals plus label; the graph diff's port equality
export function portEntriesEqual(left: GraphPortRecord, right: GraphPortRecord): boolean {
  return portPlacementEquals(left, right) && left.label === right.label
}

// edgeEntriesEqual(a, b): same from, to, fromPort, toPort, label and deep-equal path
export function edgeEntriesEqual(left: GraphEdgeRecord, right: GraphEdgeRecord): boolean {
  return (
    left.from === right.from &&
    left.to === right.to &&
    left.fromPort === right.fromPort &&
    left.toPort === right.toPort &&
    left.label === right.label &&
    plainValueEqual(left.path, right.path)
  )
}

// recordEntryChange(changes, id, prev, next, equals): pushes id onto changes.added / removed / updated as appropriate; returns whether anything changed
export function recordEntryChange<Id extends string, Entry>(
  changes: EntryChanges<Id>,
  id: Id,
  previous: Entry | undefined,
  next: Entry | undefined,
  equals: (previous: Entry, next: Entry) => boolean,
): boolean {
  if (!previous && !next) return false
  if (previous) {
    if (next) {
      if (equals(previous, next)) return false
      changes.updated.push(id)
    } else {
      changes.removed.push(id)
    }
  } else {
    changes.added.push(id)
  }
  return true
}

// multiMapAdd(map, key, value): add value to the Set under key, creating it
export function multiMapAdd<Key, Value>(map: Map<Key, Set<Value>>, key: Key, value: Value): void {
  let values = map.get(key)
  if (!values) {
    values = new Set()
    map.set(key, values)
  }
  values.add(value)
}

// multiMapDelete(map, key, value): remove value from the Set under key, dropping the key when empty
export function multiMapDelete<Key, Value>(
  map: Map<Key, Set<Value>>,
  key: Key,
  value: Value,
): void {
  const values = map.get(key)
  if (values) {
    values.delete(value)
    if (values.size === 0) map.delete(key)
  }
}
