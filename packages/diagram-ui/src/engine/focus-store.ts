// Ported from diagram-ui's docs-site bundle (module 48670). See README.md.
// The focus store (the inner IIFE at 4851 of the original): the focused item, the roving tab
// stop, where an edge was reached from, and where focus goes when the focused item disappears.
import type { GraphStore } from "./graph-store"
import { sameFocusState } from "./modifier-keys"
import type { SelectionStore } from "./selection-store"
import { rectCentre, topLeftmostId } from "./spatial-navigation"
import type { EdgeId, ItemId, NodeId, Point } from "../types"

/** An item's focus state: it is the diagram's tab stop, it has focus. */
export interface FocusState {
  tabStop: boolean
  focused: boolean
}

interface SetFocusedOptions {
  /** For an edge: the node or port it was reached from. */
  from?: ItemId
  /** Focus went into the item's content (a node keeps focus, but not as its own). */
  content?: boolean
  /** With a null id: focus is on the viewport itself (no tab stop then). */
  viewport?: boolean
}

export interface FocusStore {
  getFocused(): ItemId | null
  getTabStop(): ItemId | null
  getState(id: ItemId): FocusState
  setFocused(id: ItemId | null, options?: SetFocusedOptions): void
  /** The node or port an edge was reached from, else its from end (port, then node), then its to end. */
  originOf(edgeId: EdgeId): ItemId | undefined
  subscribe(id: ItemId, listener: (state: FocusState) => void): () => void
  subscribeAll(listener: () => void): () => void
  /** The focused item went away: the listener gets where focus should go (a neighbour), or null. */
  subscribeLost(listener: (fallback: ItemId | null) => void): () => void
  dispose(): void
}

/** What was around the focused item, to pick a neighbour when it disappears. */
interface Neighbourhood {
  near: ItemId[]
  centre: Point | null
}

// Builds the focus store: focused item, tab stop (last focused item, else the first selected, else the top-left node), edge origins, and the fallback when the focused item is removed
export function createFocusStore(store: GraphStore, selection: SelectionStore): FocusStore {
  let focused: ItemId | null = null
  /** The last item focused as itself (not through its content): the tab stop while it exists. */
  let lastItemFocused: ItemId | null = null
  let edgeOrigin: { edge: EdgeId; node: ItemId } | null = null
  let tabStop: ItemId | null = null
  /** The top-leftmost top-level node: the tab stop when nothing else is. */
  let firstItem: NodeId | null = null
  let viewportFocused = false
  const itemListeners = new Map<ItemId, Set<(state: FocusState) => void>>()
  const listeners = new Set<() => void>()
  const lostListeners = new Set<(fallback: ItemId | null) => void>()
  let neighbourhood: Neighbourhood | null = null
  const has = (id: ItemId): boolean => store.has(id)
  const stateOf = (id: ItemId | null): FocusState => ({
    tabStop: id !== null && id === tabStop && !viewportFocused,
    focused: id !== null && id === focused,
  })

  function rememberNeighbourhood(): void {
    if (focused === null) {
      neighbourhood = null
      return
    }
    const near: ItemId[] = []
    let centre: Point | null = null
    const edge = store.getEdge(focused)
    const port = store.getPort(focused)
    if (port) {
      near.push(port.node)
      const bounds = store.getAbsoluteBounds(port.node)
      centre = bounds ? rectCentre(bounds) : null
    } else if (edge) {
      const origin = originOf(focused)
      const originNode = origin === undefined ? undefined : (store.getPort(origin)?.node ?? origin)
      if (originNode !== undefined) near.push(originNode)
      const other = edge.from === originNode ? edge.to : edge.from
      if (other !== null) near.push(other)
      const bounds = originNode === undefined ? undefined : store.getAbsoluteBounds(originNode)
      centre = bounds ? rectCentre(bounds) : null
    } else {
      for (const edgeId of store.edgesOf(focused)) {
        const connected = store.getEdge(edgeId)
        if (!connected) continue
        const other: NodeId | null = connected.from === focused ? connected.to : connected.from
        if (other !== null && other !== focused && !near.includes(other)) near.push(other)
      }
      const bounds = store.getAbsoluteBounds(focused)
      centre = bounds ? rectCentre(bounds) : null
    }
    neighbourhood = { near, centre }
  }

  const originOf = (edgeId: EdgeId): ItemId | undefined => {
    if (edgeOrigin?.edge === edgeId) return edgeOrigin.node
    const edge = store.getEdge(edgeId)
    return edge?.fromPort ?? edge?.from ?? edge?.toPort ?? edge?.to ?? undefined
  }

  /** The tab stop: the last item focused while it exists, else the first selected item that does, else the first node. */
  function nextTabStop(): ItemId | null {
    if (lastItemFocused !== null && has(lastItemFocused)) return lastItemFocused
    for (const id of selection.get()) if (has(id)) return id
    return firstItem
  }

  /** Applies a change, recomputes the tab stop and notifies every item whose state changed. */
  function update(mutate?: () => void): void {
    const before = new Map<ItemId, FocusState>()
    for (const id of [tabStop, focused]) if (id !== null) before.set(id, stateOf(id))
    mutate?.()
    tabStop = nextTabStop()
    for (const id of [tabStop, focused]) {
      if (id !== null && !before.has(id)) before.set(id, { tabStop: false, focused: false })
    }
    let changed = false
    for (const [id, previous] of before) {
      const next = stateOf(id)
      if (!sameFocusState(previous, next)) {
        changed = true
        for (const listener of itemListeners.get(id) ?? []) listener(next)
      }
    }
    if (changed) for (const listener of listeners) listener()
  }

  /** The top-leftmost top-level node that exists. */
  function firstItemOf(): NodeId | null {
    const candidates: { id: NodeId; point: Point }[] = []
    for (const id of store.itemIds()) {
      const node = store.getNode(id)
      if (!node || node.parentId !== undefined || !has(id)) continue
      const position = store.getAbsolutePosition(id)
      if (position) candidates.push({ id, point: position })
    }
    return topLeftmostId(candidates)
  }

  /** Where focus goes when the focused item is gone: a remembered neighbour, else the nearest node to where it was. */
  function fallbackFor(context: Neighbourhood | null): ItemId | null {
    for (const id of context?.near ?? []) if (store.getNode(id) && has(id)) return id
    let best: { id: ItemId; distance: number } | null = null
    for (const id of store.itemIds()) {
      const bounds = store.getNode(id) && has(id) ? store.getAbsoluteBounds(id) : undefined
      if (!bounds) continue
      const centre = rectCentre(bounds)
      const distance = context?.centre
        ? Math.hypot(centre.x - context.centre.x, centre.y - context.centre.y)
        : 0
      if (!best || distance < best.distance) best = { id, distance }
    }
    return best?.id ?? null
  }

  const unsubscribeStore = store.subscribe((diff) => {
    if (
      diff.nodes.added.length > 0 ||
      diff.nodes.removed.length > 0 ||
      diff.nodes.updated.length > 0 ||
      diff.geometryChanged.length > 0
    ) {
      firstItem = firstItemOf()
    }
    if (focused === null || has(focused)) update()
    else {
      const fallback = fallbackFor(neighbourhood)
      update(() => {
        focused = null
      })
      neighbourhood = null
      for (const listener of lostListeners) listener(fallback)
    }
    rememberNeighbourhood()
  })
  const unsubscribeSelection = selection.subscribeAll(() => update())

  return {
    getFocused: () => focused,
    getTabStop: () => tabStop,
    getState: (id) => stateOf(id),
    setFocused(id, options = {}) {
      if (id !== null && store.getEdge(id) !== undefined && options.from !== undefined) {
        edgeOrigin = { edge: id, node: options.from }
      } else if (id !== null && edgeOrigin?.edge !== id) edgeOrigin = null
      const onItem = id !== null && !options.content
      const onViewport = id === null && options.viewport === true
      if (onViewport !== viewportFocused) {
        update(() => {
          viewportFocused = onViewport
          focused = id
          if (onItem) lastItemFocused = id
        })
        rememberNeighbourhood()
        return
      }
      if (id !== focused || (onItem && id !== lastItemFocused)) {
        update(() => {
          focused = id
          if (onItem) lastItemFocused = id
        })
      }
      rememberNeighbourhood()
    },
    originOf,
    subscribe(id, listener) {
      let set = itemListeners.get(id)
      if (!set) {
        set = new Set()
        itemListeners.set(id, set)
      }
      set.add(listener)
      return () => {
        set.delete(listener)
        if (set.size === 0) itemListeners.delete(id)
      }
    },
    subscribeAll: (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    subscribeLost: (listener) => {
      lostListeners.add(listener)
      return () => {
        lostListeners.delete(listener)
      }
    },
    dispose() {
      unsubscribeStore()
      unsubscribeSelection()
    },
  }
}
