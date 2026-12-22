// Ported from diagram-ui's docs-site bundle (module 43809). See README.md.
import { insetsOriginOf, unionBoundsWithPadding, type GraphReader } from "./node-tree-geometry"
import { ZERO_INSETS, rectsEqual } from "../motion/geometry"
import type { NodeId, Point, Rect } from "../types"

/** A node's geometry while a drag or resize holds it: its position in its parent, and its size when that changes too. */
export interface LiveOverride {
  x: number
  y: number
  width?: number
  height?: number
}

/** The store of live overrides, one per node being dragged or resized. */
export interface LiveOverridesStore {
  /** Sets a node's override; `undefined` or `null` clears it (listeners get what was passed). */
  set(id: NodeId, override: LiveOverride | null | undefined): void
  subscribeAll(
    listener: (id: NodeId, override: LiveOverride | null | undefined) => void,
  ): () => void
  active(): boolean
  get(id: NodeId): LiveOverride | undefined
  subscribe(id: NodeId, listener: (override: LiveOverride | null | undefined) => void): () => void
}

/** Each group's live bounds relative to its own live position, with a subscription per group. */
export interface GroupLiveBoundsStore {
  get(id: NodeId): Rect | undefined
  subscribe(id: NodeId, listener: (bounds: Rect | undefined) => void): () => void
}

// liveOverridesStoreCreate(): store of per-node live geometry overrides ({ x, y, width?, height? }) applied during a drag or resize: set(id, override|undefined), get, subscribe(id), subscribeAll, active() (export v)
export function liveOverridesStoreCreate(): LiveOverridesStore {
  const overrides = new Map<NodeId, LiveOverride>()
  const listeners = new Map<NodeId, Set<(override: LiveOverride | null | undefined) => void>>()
  const allListeners = new Set<(id: NodeId, override: LiveOverride | null | undefined) => void>()
  return {
    set(id, override) {
      if (override) overrides.set(id, override)
      else if (!overrides.delete(id)) return
      const forNode = listeners.get(id)
      if (forNode) for (const listener of forNode) listener(override)
      for (const listener of allListeners) listener(id, override)
    },
    subscribeAll: (listener) => {
      allListeners.add(listener)
      return () => {
        allListeners.delete(listener)
      }
    },
    active: () => overrides.size > 0,
    get: (id) => overrides.get(id),
    subscribe(id, listener) {
      let forNode = listeners.get(id)
      if (!forNode) {
        forNode = new Set()
        listeners.set(id, forNode)
      }
      const nodeListeners = forNode
      nodeListeners.add(listener)
      return () => {
        nodeListeners.delete(listener)
        if (nodeListeners.size === 0) listeners.delete(id)
      }
    },
  }
}

// liveAbsolutePositionOf(graph, live, id, depth = 0): the node's absolute position with live overrides applied up the parent chain (export x)
export function liveAbsolutePositionOf(
  graph: GraphReader,
  live: LiveOverridesStore,
  id: NodeId,
  depth = 0,
): Point | undefined {
  const node = graph.getNode(id)
  if (!node || depth > 64) return
  const override = live.get(id)
  const position: Point = override ? { x: override.x, y: override.y } : { x: node.x, y: node.y }
  if (node.parentId === undefined) return position
  const origin = liveContentOriginOf(graph, live, node.parentId, depth + 1)
  return (
    origin && {
      x: origin.x + position.x,
      y: origin.y + position.y,
    }
  )
}

// liveContentOriginOf(graph, live, parentId, depth = 0): where a child's coordinates start inside parentId (live position plus insets); { x: 0, y: 0 } for the top level (export s)
export function liveContentOriginOf(
  graph: GraphReader,
  live: LiveOverridesStore,
  parentId: NodeId | undefined,
  depth = 0,
): Point | undefined {
  if (parentId === undefined) return { x: 0, y: 0 }
  const position = liveAbsolutePositionOf(graph, live, parentId, depth)
  const origin = insetsOriginOf(graph.getNode(parentId))
  return (
    position && {
      x: position.x + origin.x,
      y: position.y + origin.y,
    }
  )
}

// isSelfOrDescendantOf(graph, ancestorId, id): id equals ancestorId or is inside it (walks parentId, max 64 levels) (export Y)
export function isSelfOrDescendantOf(
  graph: GraphReader,
  ancestorId: NodeId,
  id: NodeId | undefined,
): boolean {
  let current = id
  for (let depth = 0; current !== undefined && depth <= 64; depth++) {
    if (current === ancestorId) return true
    current = graph.getNode(current)?.parentId
  }
  return false
}

// liveAbsoluteBoundsOf(graph, live, id, depth = 0): absolute bounds with live overrides; a group's are the padded union of its children's live bounds; falls back to graph.getAbsoluteBounds when no overrides are active (export i)
export function liveAbsoluteBoundsOf(
  graph: GraphReader,
  live: LiveOverridesStore,
  id: NodeId,
  depth = 0,
): Rect | undefined {
  const node = graph.getNode(id)
  if (!node || depth > 64) return
  if (!live.active()) return graph.getAbsoluteBounds(id)
  if (node.group) {
    const memberBounds: Rect[] = []
    for (const childId of graph.childrenOf(id)) {
      const childBounds = liveAbsoluteBoundsOf(graph, live, childId, depth + 1)
      if (childBounds) memberBounds.push(childBounds)
    }
    return unionBoundsWithPadding(memberBounds, node.padding ?? ZERO_INSETS)
  }
  const bounds = graph.getAbsoluteBounds(id)
  const position = bounds && liveAbsolutePositionOf(graph, live, id)
  if (!bounds || !position) return
  const override = live.get(id)
  return {
    x: position.x,
    y: position.y,
    width: override?.width ?? bounds.width,
    height: override?.height ?? bounds.height,
  }
}

// groupLiveBoundsStoreCreate(graph, live): tracks each group's live bounds relative to its own live position (so a group follows its dragged members), recomputed on live changes up the parent chain and on graph geometry changes; get(id) / subscribe(id, fn) (export R)
export function groupLiveBoundsStoreCreate(
  graph: GraphReader,
  live: LiveOverridesStore,
): GroupLiveBoundsStore {
  const relativeBounds = new Map<NodeId, Rect>()
  const listeners = new Map<NodeId, Set<(bounds: Rect | undefined) => void>>()
  const recompute = (groupId: NodeId, force = false) => {
    let relative: Rect | undefined
    if (graph.getNode(groupId)?.group) {
      const bounds = liveAbsoluteBoundsOf(graph, live, groupId)
      const position = bounds && liveAbsolutePositionOf(graph, live, groupId)
      if (position && bounds) {
        relative = {
          x: bounds.x - position.x,
          y: bounds.y - position.y,
          width: bounds.width,
          height: bounds.height,
        }
      }
    }
    if (!force && rectsEqual(relative, relativeBounds.get(groupId))) return
    if (relative) relativeBounds.set(groupId, relative)
    else relativeBounds.delete(groupId)
    for (const listener of listeners.get(groupId) ?? []) listener(relative)
  }
  live.subscribeAll((id) => {
    let parentId = graph.getNode(id)?.parentId
    for (let depth = 0; parentId !== undefined && depth <= 64; depth++) {
      const parent = graph.getNode(parentId)
      if (!parent?.group) return
      recompute(parentId)
      parentId = parent.parentId
    }
  })
  graph.subscribe((change) => {
    for (const id of change.geometryChanged) if (graph.getNode(id)?.group) recompute(id)
    for (const id of change.nodes.added) if (graph.getNode(id)?.group) recompute(id, true)
    for (const id of change.nodes.removed) if (relativeBounds.has(id)) recompute(id)
  })
  return {
    get: (id) => relativeBounds.get(id),
    subscribe(id, listener) {
      let forGroup = listeners.get(id)
      if (!forGroup) {
        forGroup = new Set()
        listeners.set(id, forGroup)
      }
      const groupListeners = forGroup
      groupListeners.add(listener)
      return () => {
        groupListeners.delete(listener)
        if (groupListeners.size === 0) listeners.delete(id)
      }
    },
  }
}
