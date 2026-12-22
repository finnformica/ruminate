// Ported from diagram-ui's docs-site bundle (module 25461). See README.md.
import {
  createContext,
  useContext,
  useLayoutEffect,
  useRef,
  type ComponentPropsWithoutRef,
  type CSSProperties,
  type MouseEvent,
  type MutableRefObject,
  type RefObject,
} from "react"
import { withRef } from "../compat/with-ref"
import { useEngine } from "../engine/contexts"
import { chainHandler, useMergedRefs } from "../engine/react-utils"
import type { routeAnchorOf } from "../paths/path-points"
import type {
  EdgeId,
  EdgeRoute,
  PathConfig,
  PathHandleMove,
  PathHandlePosition,
  PathHandleRemove,
  Point,
} from "../types"
import { Slot } from "./slot"

/** The modifier keys of a pointer or keyboard event, as `PathHandleMove.modifiers` carries them. */
export type PathHandleModifiers = PathHandleMove["modifiers"]

/** The props a registered handle exposes to the gesture, read live through a ref. */
export interface PathHandleEntryProps {
  position: PathHandlePosition
  onMove?: (drag: PathHandleMove) => PathConfig | null
  onRemove?: (remove: PathHandleRemove) => PathConfig | null
}

/** Where a handle's point sits along the settled route, so it can follow the route as it moves. */
interface PathHandleAnchor {
  /** The settled route points the anchor was computed against. */
  settled: readonly Point[]
  /** The handle's `position` point the anchor was computed for. */
  point: Point
  value: ReturnType<typeof routeAnchorOf>
}

/** A handle registered in its `EdgePathHandles` view. */
export interface PathHandleEntry {
  element: HTMLElement
  props: MutableRefObject<PathHandleEntryProps>
  /** Where the handle is placed now, in diagram coordinates; null while its position function hides it. */
  at: Point | null
  anchor?: PathHandleAnchor | null
}

/** The per-edge handles view `EdgePathHandles` builds and each `EdgePathHandle` registers into. */
export interface EdgePathHandlesView {
  edge: EdgeId
  attach(element: HTMLElement | null): void
  element(): HTMLElement | null
  register(entry: PathHandleEntry): () => void
  place(entry?: PathHandleEntry): void
  /** The placed, connected handles in document order. */
  handles(): PathHandleEntry[]
  setActive(entry: PathHandleEntry | null, at?: Point | null): void
  route(): EdgeRoute | null
  subscribe(listener: () => void): () => void
}

// Picks shiftKey/altKey/metaKey/ctrlKey off a pointer or keyboard event for PathHandleMove.modifiers
export const modifierKeysOf = (event: PointerEvent | KeyboardEvent): PathHandleModifiers => ({
  shiftKey: event.shiftKey,
  altKey: event.altKey,
  metaKey: event.metaKey,
  ctrlKey: event.ctrlKey,
})

// ['fromAnchor','toAnchor','fromGap','toGap']: the edge end keys re-applied onto a path returned by a handle's onMove before it is drafted
export const PATH_END_KEYS = ["fromAnchor", "toAnchor", "fromGap", "toGap"] as const

// Set of the ready-made handles' data-kind values: segment, point, insert
const PATH_HANDLE_KINDS = new Set(["segment", "point", "insert"])

/** A handle's kind for announcements: a ready-made kind, or "handle" for one of your own. */
export type PathHandleKind = "segment" | "point" | "insert" | "handle"

// Reads a registered handle's data-kind, falling back to 'handle' for custom ones (used for the announcement 'segment handle 2 of 3')
export const pathHandleKindOf = (entry: PathHandleEntry): PathHandleKind => {
  const kind = entry.element.getAttribute("data-kind") ?? ""
  return PATH_HANDLE_KINDS.has(kind) ? (kind as PathHandleKind) : "handle"
}

// Context carrying the per-edge handles view (register/place/setActive/route) from EdgePathHandles to each EdgePathHandle
export const EdgePathHandlesContext = createContext<EdgePathHandlesView | null>(null)

// 'Diagram.EdgePathHandle' display name
const EDGE_PATH_HANDLE_NAME = "Diagram.EdgePathHandle"

/**
 * One handle inside `Diagram.EdgePathHandles`, placed by the library at `position` and styled by
 * you. While it's dragged it has `data-active` and follows the route; on `P`, `Tab` visits the
 * handles in the order you render them. `preventDefault()` in `onPointerDown` or `onDoubleClick`
 * cancels the drag or the removal.
 */
export interface EdgePathHandleProps extends ComponentPropsWithoutRef<"div"> {
  position: PathHandlePosition
  /**
   * Called on every frame of a drag and every arrow step with the move so far: returns the path
   * to draw, or null for the edge's own. The last one is what `onEdgePathChange` gets. Without
   * it, the handle doesn't move.
   */
  onMove?: (drag: PathHandleMove) => PathConfig | null
  /** Called on double-click and `Delete`: returns the path without what the handle stands for, or null. */
  onRemove?: (remove: PathHandleRemove) => PathConfig | null
  asChild?: boolean
}

// Registers the handle in the view while mounted, and re-places it when its position prop changes; returns the entry ref
function useRegisteredPathHandle(
  view: EdgePathHandlesView | null,
  elementRef: RefObject<HTMLDivElement>,
  propsRef: MutableRefObject<PathHandleEntryProps>,
): MutableRefObject<PathHandleEntry | null> {
  const entryRef = useRef<PathHandleEntry | null>(null)
  useLayoutEffect(() => {
    const element = elementRef.current
    if (!view || !element) return
    const entry: PathHandleEntry = { element, props: propsRef, at: null }
    entryRef.current = entry
    const unregister = view.register(entry)
    return () => {
      unregister()
      if (entryRef.current === entry) entryRef.current = null
    }
  }, [view, elementRef, propsRef])
  const { position } = propsRef.current
  const positionKey = typeof position === "function" ? position : `${position.x},${position.y}`
  useLayoutEffect(() => {
    const entry = entryRef.current
    if (view && entry && positionKey !== undefined) view.place(entry)
  }, [view, positionKey])
  return entryRef
}

// A handle placed by `position` (point or function) with onMove/onRemove; registers itself in the handles view and removes on double-click
export const EdgePathHandle = withRef<HTMLDivElement, EdgePathHandleProps>(
  EDGE_PATH_HANDLE_NAME,
  function EdgePathHandle({
    position,
    onMove,
    onRemove,
    asChild = false,
    style,
    onDoubleClick,
    ref,
    ...rest
  }) {
    const view = useContext(EdgePathHandlesContext)
    if (!view) {
      throw Error(
        `[diagram-ui] ${EDGE_PATH_HANDLE_NAME} must be rendered inside Diagram.EdgePathHandles.`,
      )
    }
    const engine = useEngine(EDGE_PATH_HANDLE_NAME)
    const elementRef = useRef<HTMLDivElement>(null)
    const mergedRef = useMergedRefs(ref, elementRef)
    const propsRef = useRef<PathHandleEntryProps>({ position })
    propsRef.current = {
      position,
      ...(onMove ? { onMove } : {}),
      ...(onRemove ? { onRemove } : {}),
    }
    const entryRef = useRegisteredPathHandle(view, elementRef, propsRef)
    const handleStyle: CSSProperties = { position: "absolute", left: 0, top: 0, ...style }
    const Component = asChild ? Slot : "div"
    return (
      <Component
        ref={mergedRef}
        data-diagram-path-handle=""
        {...rest}
        style={handleStyle}
        onDoubleClick={chainHandler(onDoubleClick, (_event: MouseEvent<HTMLDivElement>) => {
          const entry = entryRef.current
          if (entry) engine.pathEdit.current?.remove(view.edge, entry)
        })}
      />
    )
  },
)
