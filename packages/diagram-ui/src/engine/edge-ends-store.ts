// Ported from diagram-ui's docs-site bundle (module 48670). See README.md.
// The edge-end state (the inner IIFE at 5021 of the original): per edge, which of its ends sit
// on a selected node and which on the focused node or port (`data-end-selected`, `data-end-focused`).
import type { FocusStore } from "./focus-store"
import type { GraphStore } from "./graph-store"
import type { SelectionStore } from "./selection-store"
import { whichEdgeEnds } from "../motion/geometry"
import type { EdgeId, ItemId, NodeId, PortId } from "../types"

/** Which ends: both, one, or none. */
type EdgeEndsFlag = ReturnType<typeof whichEdgeEnds>

interface EdgeEndsState {
  selected: EdgeEndsFlag
  focused: EdgeEndsFlag | null
}

export interface EdgeEndsStore {
  getState(id: EdgeId): EdgeEndsState
  subscribe(id: EdgeId, listener: (state: EdgeEndsState) => void): () => void
}

// Builds the edge-end state: which ends of an edge are on a selected node / the focused node or port, kept up to date from the selection, focus and graph stores
export function createEdgeEndsStore(
  store: GraphStore,
  selection: SelectionStore,
  focus: FocusStore,
): EdgeEndsStore {
  function stateOf(id: EdgeId): EdgeEndsState {
    const edge = store.getEdge(id)
    const focused = focus.getFocused()
    const isSelected = (nodeId: NodeId | null | undefined): boolean =>
      nodeId != null && selection.isSelected(nodeId)
    const isFocused = (nodeId: NodeId | null, portId: PortId | undefined): boolean =>
      focused !== null && (nodeId === focused || portId === focused)
    return {
      selected: whichEdgeEnds(isSelected(edge?.from), isSelected(edge?.to)),
      focused: edge
        ? whichEdgeEnds(isFocused(edge.from, edge.fromPort), isFocused(edge.to, edge.toPort))
        : null,
    }
  }

  const listeners = new Map<EdgeId, Set<(state: EdgeEndsState) => void>>()

  function notify(ids: Iterable<EdgeId>): void {
    for (const id of new Set(ids)) {
      const set = listeners.get(id)
      if (!set) continue
      const state = stateOf(id)
      for (const listener of set) listener(state)
    }
  }

  /** The edges at the given nodes or ports. */
  function* edgesAt(ids: Iterable<ItemId | null>): Generator<EdgeId> {
    for (const id of ids) if (id !== null) yield* store.edgesOf(store.getPort(id)?.node ?? id)
  }

  selection.subscribeAll((change) => notify(edgesAt([...change.added, ...change.removed])))
  let lastFocused = focus.getFocused()
  focus.subscribeAll(() => {
    const previous = lastFocused
    lastFocused = focus.getFocused()
    if (lastFocused !== previous) notify(edgesAt([previous, lastFocused]))
  })
  store.subscribe((diff) => notify([...diff.edges.added, ...diff.edges.updated]))

  return {
    getState: stateOf,
    subscribe(id, listener) {
      const set = listeners.get(id) ?? new Set()
      listeners.set(id, set)
      set.add(listener)
      return () => {
        set.delete(listener)
        if (set.size === 0 && listeners.get(id) === set) listeners.delete(id)
      }
    },
  }
}
