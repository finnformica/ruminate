// Ported from diagram-ui's docs-site bundle (module 18700). See README.md.
import { useCallback, useContext, useLayoutEffect, useRef, useSyncExternalStore } from "react"
import { useEffectEvent } from "./compat/use-effect-event"
import { EngineContext } from "./engine/contexts"
import type { Engine } from "./engine/types"
import type { EdgeId, ItemId, NodeId, ResolvedEnd, Viewport } from "./types"

/** What `useSelection()` returns: every selected id, and the nodes and the edges among them. */
export interface SelectionState {
  ids: ItemId[]
  nodes: NodeId[]
  edges: EdgeId[]
}

/** What `useEdgeGeometry` reports: an edge's ends and its path's `d`. */
export interface EdgeGeometry {
  from: ResolvedEnd
  to: ResolvedEnd
  d: string
}

// `translate(xpx, ypx) scale(zoom)` for a viewport state; used by the Viewport module (L14823, L15515)
export function viewportTransformCss(viewport: Viewport): string {
  return `translate(${viewport.x}px, ${viewport.y}px) scale(${viewport.zoom})`
}

// Reads the Diagram.Root context and throws `${hookName}() must be called inside Diagram.Root` when absent; every public hook passes its own name
export function useDiagramContext(hookName: string): Engine {
  const engine = useContext(EngineContext)
  if (!engine) throw Error(`[diagram-ui] ${hookName}() must be called inside Diagram.Root.`)
  return engine
}

// useSyncExternalStore over subscribe/get with an optional selector whose result is cached by input and selector identity
function useStoreSelector<Input, Result>(
  subscribe: (listener: () => void) => () => void,
  get: () => Input,
  selector?: (input: Input) => Result,
): Input | Result {
  const cache = useRef<{
    input: Input
    selector: (input: Input) => Result
    result: Result
  } | null>(null)
  const getSnapshot = (): Input | Result => {
    const input = get()
    if (!selector) return input
    const cached = cache.current
    if (cached && cached.input === input && cached.selector === selector) return cached.result
    const result = selector(input)
    cache.current = { input, selector, result }
    return result
  }
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
}

// Public hook: the viewport state (settled only when no selector; live when a selector is given), through useStoreSelector
export function useViewport(): Viewport
export function useViewport<Result>(selector: (viewport: Viewport) => Result): Result
export function useViewport<Result>(selector?: (viewport: Viewport) => Result): Viewport | Result {
  const { viewport } = useDiagramContext("useViewport")
  const live = selector !== undefined
  return useStoreSelector(
    useCallback(
      (listener: () => void) =>
        live ? viewport.subscribe(listener) : viewport.subscribeSettled(listener),
      [viewport, live],
    ),
    live ? viewport.get : viewport.getSettled,
    selector,
  )
}

// Public hook: calls the listener with the viewport now and on every change, via useEffectEvent
export function useViewportListener(listener: (viewport: Viewport) => void): void {
  const { viewport } = useDiagramContext("useViewportListener")
  const onViewport = useEffectEvent(listener)
  useLayoutEffect(() => {
    onViewport(viewport.get())
    return viewport.subscribe((next: Viewport) => onViewport(next))
    // eslint-disable-next-line react-hooks/exhaustive-deps -- onViewport is a stable useEffectEvent
  }, [viewport])
}

// Public hook: whether an item id is selected, subscribed per id
export function useIsSelected(id: ItemId): boolean {
  const { selection } = useDiagramContext("useIsSelected")
  const subscribe = useCallback(
    (listener: () => void) => selection.subscribe(id, listener),
    [selection, id],
  )
  const getSnapshot = () => selection.isSelected(id)
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
}

// Public hook: calls the listener with { from, to, d } of an edge now and whenever its geometry changes
export function useEdgeGeometry(id: EdgeId, listener: (geometry: EdgeGeometry) => void): void {
  const { edges } = useDiagramContext("useEdgeGeometry")
  const onGeometry = useEffectEvent(listener)
  useLayoutEffect(() => {
    const current = edges.get(id)
    if (current) onGeometry({ from: current.from, to: current.to, d: current.d })
    return edges.subscribe(id, (next: EdgeGeometry | undefined) => {
      if (next) onGeometry({ from: next.from, to: next.to, d: next.d })
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- onGeometry is a stable useEffectEvent
  }, [edges, id])
}

// Public hook: the imperative diagram api from the Root context
export function useDiagram(): Engine["api"] {
  return useDiagramContext("useDiagram").api
}

// Public hook: { ids, nodes, edges } of the selection, memoised against the selection array and store version, with an optional selector
export function useSelection(): SelectionState
export function useSelection<Result>(selector: (selection: SelectionState) => Result): Result
export function useSelection<Result>(
  selector?: (selection: SelectionState) => Result,
): SelectionState | Result {
  const { selection, store } = useDiagramContext("useSelection")
  const cache = useRef<{ ids: ItemId[]; version: number; value: SelectionState } | null>(null)
  return useStoreSelector(
    useCallback(
      (listener: () => void) => {
        const unsubscribeSelection = selection.subscribeAll(listener)
        const unsubscribeStore = store.subscribe(listener)
        return () => {
          unsubscribeSelection()
          unsubscribeStore()
        }
      },
      [selection, store],
    ),
    (): SelectionState => {
      const ids: ItemId[] = selection.get()
      const version: number = store.getVersion()
      const cached = cache.current
      if (cached && cached.ids === ids && cached.version === version) return cached.value
      // Keeps the previous array when it holds the same ids, so consumers see a stable reference
      const sameOrNext = (next: ItemId[], previous: ItemId[] | undefined): ItemId[] =>
        previous &&
        previous.length === next.length &&
        previous.every((id, index) => id === next[index])
          ? previous
          : next
      const nodes = sameOrNext(
        ids.filter((id) => store.getNode(id) !== undefined),
        cached?.value.nodes,
      )
      const edges = sameOrNext(
        ids.filter((id) => store.getEdge(id) !== undefined),
        cached?.value.edges,
      )
      if (
        cached &&
        cached.ids === ids &&
        cached.value.nodes === nodes &&
        cached.value.edges === edges
      ) {
        cache.current = { ids, version, value: cached.value }
        return cached.value
      }
      const value: SelectionState = { ids: [...ids], nodes, edges }
      cache.current = { ids, version, value }
      return value
    },
    selector,
  )
}
