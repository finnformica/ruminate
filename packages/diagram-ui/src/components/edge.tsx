// Ported from diagram-ui's docs-site bundle (module 1668). See README.md.
import {
  Children,
  createContext,
  isValidElement,
  memo,
  useCallback,
  useContext,
  useId,
  useLayoutEffect,
  useRef,
  type ReactNode,
  type RefObject,
  type Ref,
} from "react"
import { createPortal } from "react-dom"
import { pointAlongPathWithSide } from "./edge-content-placement"
import { createSvgElement, edgeContentBoxes, rectPathD, type EdgeContentEntry } from "./edge-cutout"
import { transitionVarsOf, useEdgeGeometrySubscription } from "./edge-dom-hooks"
import { useItemFocusAttrs, useItemSelectionAttrs } from "./item-state-attrs"
import { MarkerDef } from "./marker-def"
import { Slot, type AsChild } from "./slot"
import { EdgesLayerContext, EditorContext, useEngine } from "../engine/contexts"
import type { EdgeGeometry, EdgeGeometryStore, MarkerLengths } from "../engine/edge-geometry-store"
import { memoComparator } from "../engine/memo-compare"
import { itemNameOf } from "../engine/messages"
import { useMergedRefs, useSubscription } from "../engine/react-utils"
import type { Engine } from "../engine/types"
import { inflateRect, unionOfRects } from "../motion/geometry"
import { segmentsBounds } from "../motion/path-geometry"
import { isPointEnd } from "../paths/path-data"
import type {
  Anchor,
  EdgeContentPosition,
  EdgeId,
  MarkerSpec,
  NodeId,
  PathConfig,
  PathType,
  Point,
  PortId,
  Rect,
  Transition,
} from "../types"
import { numberOrDefault } from "../util/number-guards"

/** What an Edge provides to its children. */
export interface EdgeContextValue {
  id: EdgeId
  /** The Diagram.Edges layer the edge renders in. */
  layer: string
  zIndex: number
  /** The marker element ids, when the edge has markers. */
  markerStart: string | undefined
  markerEnd: string | undefined
  /** Re-cuts the edge's paths around its on-line content. */
  cut: () => void
}

/** The props an edge registers with the store (what `store.registerEdge` and `update` take). */
interface EdgeRegistration {
  from: NodeId | PortId | Point
  to: NodeId | PortId | Point
  fromAnchor: Anchor | undefined
  toAnchor: Anchor | undefined
  fromGap: number | undefined
  toGap: number | undefined
  path: PathConfig | PathType
  label: string | undefined
}

/** An edge's registration handle from the store. */
interface RegisteredEdge {
  update(registration: EdgeRegistration): void
  unregister(): void
}

/**
 * Diagram.Edge. Other props are passed to the `<g>` element: `className`, `strokeDasharray`,
 * `aria-*`. TODO(port): the docs do not print this interface; it is read from the code and the
 * Edge and Edges pages.
 */
export interface EdgeProps extends Omit<
  React.ComponentPropsWithoutRef<"g">,
  "id" | "from" | "to" | "path" | "markerStart" | "markerEnd"
> {
  id: EdgeId
  /** A node or port id, or a point on the board (a free end). */
  from: NodeId | PortId | Point
  to: NodeId | PortId | Point
  fromAnchor?: Anchor
  toAnchor?: Anchor
  /** A gap between the node's border and the edge's end, in diagram units. */
  fromGap?: number
  toGap?: number
  /** The path config, or its type as a shorthand. @default "straight" */
  path?: PathConfig | PathType
  /** The edge's accessible name; without it, the name comes from its ends. */
  label?: string
  markerStart?: MarkerSpec
  markerEnd?: MarkerSpec
  /** Width of the invisible hit area, in CSS px on screen at any zoom. @default 24 */
  hitWidth?: number
  /** Stacks the edge against every node and edge in the Viewport. @default 0 */
  zIndex?: number
  /** @default true */
  selectable?: boolean
  /** Lets the editor move the edge (its free ends) with the nodes. @default false */
  draggable?: boolean
  /** How the edge follows a change of its route. */
  transition?: Transition
  children?: ReactNode
  "aria-description"?: string
}

// Context an Edge provides to its children: id, layer, zIndex, marker ids, cut()
const EdgeContext = createContext<EdgeContextValue | null>(null)

// Reads EdgeContext or throws 'must be rendered inside Diagram.Edge'
export function useEdgeContext(name: string): EdgeContextValue {
  const context = useContext(EdgeContext)
  if (!context) throw Error(`[diagram-ui] ${name} must be rendered inside Diagram.Edge.`)
  return context
}

// Hook: registers the edge with the store, its marker lengths and transition with the edges store, and its id with the editor's draggable set
function useEdgeRegistration(
  store: Engine["store"],
  edges: EdgeGeometryStore,
  id: EdgeId,
  registration: EdgeRegistration,
  markerLengths: MarkerLengths,
  transition: Transition | undefined,
  elementRef: RefObject<SVGGElement | null>,
  draggableEdges: Set<EdgeId> | undefined,
  draggable = false,
): void {
  const { from, to, fromAnchor, toAnchor, fromGap, toGap, path, label } = registration
  const { start, end } = markerLengths
  const registered = useRef<RegisteredEdge | null>(null)
  const currentRegistration = (): EdgeRegistration => ({
    from,
    to,
    fromAnchor,
    toAnchor,
    fromGap,
    toGap,
    path,
    label,
  })
  useLayoutEffect(() => {
    edges.setMarkerLengths(id, { start, end })
  }, [edges, id, start, end])
  useLayoutEffect(() => {
    edges.setTransition(id, transition ?? null, () => transitionVarsOf(elementRef.current))
    const draggableSet = draggableEdges && draggable ? draggableEdges : null
    draggableSet?.add(id)
    return () => {
      draggableSet?.delete(id)
    }
  }, [edges, id, transition, elementRef, draggableEdges, draggable])
  useLayoutEffect(
    () => {
      const handle: RegisteredEdge = store.registerEdge(id, currentRegistration())
      registered.current = handle
      return () => {
        handle.unregister()
        if (registered.current === handle) registered.current = null
        edges.setMarkerLengths(id, null)
        edges.setTransition(id, null)
      }
    },
    // The registration reads the props of the mount; the next effect updates it when they change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [store, edges, id],
  )
  useLayoutEffect(
    () => {
      registered.current?.update(currentRegistration())
    },
    // Re-registers on every registered prop, which `currentRegistration` closes over.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [from, to, fromAnchor, toAnchor, fromGap, toGap, path, label],
  )
}

// Merges every pair of overlapping rects until none overlap
function mergeOverlappingRects(rects: Rect[]): Rect[] {
  const merged: Rect[] = []
  for (let rect of rects) {
    for (let index = merged.length - 1; index >= 0; index--) {
      const other = merged[index]
      const overlaps =
        rect.x < other.x + other.width &&
        other.x < rect.x + rect.width &&
        rect.y < other.y + other.height &&
        other.y < rect.y + rect.height
      if (overlaps) {
        const union: Rect | null = unionOfRects([rect, other])
        rect = union ?? rect
        merged.splice(index, 1)
        index = merged.length
      }
    }
    merged.push(rect)
  }
  return merged
}

// Cuts the edge's paths around its on-line content: a clipPath (evenodd) of the path's bounds minus the content boxes, applied to every [data-diagram-edge-path]
function cutEdgePathsAround(
  group: SVGGElement | null,
  clipId: string,
  geometry: EdgeGeometry | undefined,
  entries: Set<EdgeContentEntry> | undefined,
): void {
  if (!group) return
  const boxes = mergeOverlappingRects(edgeContentBoxes(geometry, entries, true))
  const bounds: Rect | undefined = geometry && segmentsBounds(geometry.segments)
  let clip: Element | null = group.querySelector(":scope > clipPath[data-diagram-edge-cut]")
  const clipUrl = boxes.length && bounds ? `url(#${clipId})` : null
  for (const path of group.querySelectorAll("[data-diagram-edge-path]")) {
    if (path.getAttribute("clip-path") !== clipUrl) {
      if (clipUrl) path.setAttribute("clip-path", clipUrl)
      else path.removeAttribute("clip-path")
    }
  }
  if (!clipUrl || !bounds) {
    clip?.remove()
    return
  }
  if (!clip) {
    clip = createSvgElement("clipPath", { id: clipId, "data-diagram-edge-cut": "" })
    clip.append(createSvgElement("path", { "clip-rule": "evenodd" }))
    group.prepend(clip)
  }
  const outer: Rect = inflateRect(unionOfRects([bounds, ...boxes]) ?? bounds, 128, 128)
  clip.firstElementChild?.setAttribute("d", [outer, ...boxes].map(rectPathD).join(""))
}

// Diagram.Edge: registers the edge, renders markers, hit path and default EdgePath in the layer's SVG via a portal; cuts the path around on-line content with a clipPath
export const Edge = memo(
  function Edge({ ref, ...rest }: EdgeProps & { ref?: Ref<SVGGElement> }) {
    const {
      id,
      from,
      to,
      fromAnchor,
      toAnchor,
      fromGap,
      toGap,
      path = "straight",
      label,
      markerStart,
      markerEnd,
      hitWidth,
      zIndex = 0,
      selectable = true,
      draggable = false,
      transition,
      children,
      ...groupProps
    } = rest
    const hitStrokeWidth = numberOrDefault(hitWidth, "positive", 24, "")
    const { store, edges, culler, layers, messages, ends, contents }: Engine =
      useEngine("Diagram.Edge")
    const layerId: string | null = useContext(EdgesLayerContext)
    if (layerId === null) {
      throw Error("[diagram-ui] Diagram.Edge must be rendered inside Diagram.Edges.")
    }
    const groupRef = useRef<SVGGElement>(null)
    const editor = useContext(EditorContext)
    useEdgeRegistration(
      store,
      edges,
      id,
      { from, to, fromAnchor, toAnchor, fromGap, toGap, path, label },
      { start: markerStart?.length ?? 0, end: markerEnd?.length ?? 0 },
      transition,
      groupRef,
      editor?.draggableEdges,
      draggable,
    )
    const markerIdBase = `diagram-marker${useId().replace(/[^\w-]/g, "")}`
    const markerStartId = markerStart ? `${markerIdBase}-start` : undefined
    const markerEndId = markerEnd ? `${markerIdBase}-end` : undefined
    const cut = useCallback(
      () =>
        cutEdgePathsAround(
          groupRef.current,
          `${markerIdBase}-cut`,
          edges.get(id),
          contents.get(id),
        ),
      [markerIdBase, edges, id, contents],
    )
    useLayoutEffect(() => layers.retainZ(layerId, zIndex), [layers, layerId, zIndex])
    const visible: boolean = useSubscription(
      useCallback((listener: () => void) => culler.subscribeEdge(id, listener), [culler, id]),
      () => culler.isEdgeVisible(id),
    )
    const layerGroup: Element | null = useSubscription(layers.subscribe, () =>
      layers.group(layerId, zIndex),
    )
    const hitPathRef = useRef<SVGPathElement>(null)
    useEdgeGeometrySubscription(edges, id, visible && !!layerGroup, (geometry) => {
      hitPathRef.current?.setAttribute("d", geometry.hitD)
    })
    const shown = visible && !!layerGroup
    useLayoutEffect(() => {
      if (shown) cut()
    }, [cut, shown])
    const mergedRef = useMergedRefs(ref, groupRef)
    const selectionAttrs = useItemSelectionAttrs(
      "Diagram.Edge",
      id,
      selectable,
      groupRef,
      shown,
      groupProps["aria-description"],
      ends,
      layerGroup,
    )
    const focusAttrs = useItemFocusAttrs(
      "Diagram.Edge",
      id,
      groupRef,
      shown,
      groupProps["aria-describedby"],
      false,
    )
    if (!visible || !layerGroup) return null
    const geometry: EdgeGeometry | undefined = edges.get(id)
    const name: string =
      label ??
      messages.current.edgeName(
        isPointEnd(from) ? messages.current.pointEnd : itemNameOf(store, messages.current, from),
        isPointEnd(to) ? messages.current.pointEnd : itemNameOf(store, messages.current, to),
      )
    const hasOwnPath = Children.toArray(children).some(
      (child) => isValidElement(child) && child.type === EdgePath,
    )
    return createPortal(
      <EdgeContext.Provider
        // eslint-disable-next-line react/jsx-no-constructed-context-values -- the bundle builds this value on every render; its readers subscribe to the stores, not to the context
        value={{
          id,
          layer: layerId,
          zIndex,
          markerStart: markerStartId,
          markerEnd: markerEndId,
          cut,
        }}
      >
        <g
          ref={mergedRef}
          role="group"
          aria-roledescription="edge"
          aria-label={groupProps["aria-labelledby"] ? undefined : name}
          data-id={id}
          data-diagram-edge=""
          data-draggable={draggable && editor?.enabled && editor.moveEdge ? "" : undefined}
          stroke="currentColor"
          {...groupProps}
          {...selectionAttrs}
          {...focusAttrs}
        >
          {markerStart || markerEnd ? (
            <defs>
              {markerStart && markerStartId ? (
                <MarkerDef id={markerStartId} spec={markerStart} />
              ) : null}
              {markerEnd && markerEndId ? <MarkerDef id={markerEndId} spec={markerEnd} /> : null}
            </defs>
          ) : null}
          <path
            ref={hitPathRef}
            d={geometry?.hitD}
            fill="none"
            stroke="transparent"
            style={{ strokeWidth: `calc(${hitStrokeWidth}px / var(--diagram-zoom, 1))` }}
            strokeDasharray="none"
            pointerEvents="stroke"
            data-diagram-edge-hit=""
          />
          {hasOwnPath ? null : <EdgePath />}
          {children}
        </g>
      </EdgeContext.Provider>,
      layerGroup,
    )
  },
  memoComparator("Diagram.Edge", [
    "from",
    "to",
    "fromAnchor",
    "toAnchor",
    "path",
    "markerStart",
    "markerEnd",
  ]),
)
Edge.displayName = "Diagram.Edge"

// id -> url(#id) or undefined
const urlRef = (id: string | undefined): string | undefined => (id ? `url(#${id})` : undefined)

/** Diagram.EdgePath: the visible `<path>`. With `asChild`, your element is the path. */
export interface EdgePathProps extends React.ComponentPropsWithoutRef<"path">, AsChild {}

// Diagram.EdgePath: the visible <path>, following the edge geometry without re-rendering
export function EdgePath({
  asChild = false,
  ref,
  ...props
}: EdgePathProps & { ref?: Ref<SVGPathElement> }) {
  const edge = useEdgeContext("Diagram.EdgePath")
  const { edges }: Engine = useEngine("Diagram.EdgePath")
  const pathRef = useRef<SVGPathElement>(null)
  const mergedRef = useMergedRefs(ref, pathRef)
  useEdgeGeometrySubscription(edges, edge.id, true, (geometry) => {
    pathRef.current?.setAttribute("d", geometry.d)
  })
  const geometry: EdgeGeometry | undefined = edges.get(edge.id)
  const pathProps = {
    ref: mergedRef,
    d: geometry?.d,
    fill: "none",
    markerStart: urlRef(edge.markerStart),
    markerEnd: urlRef(edge.markerEnd),
    pointerEvents: "none",
    "data-diagram-edge-path": "",
    ...props,
  }
  return asChild ? <Slot {...pathProps} /> : <path {...pathProps} />
}
EdgePath.displayName = "Diagram.EdgePath"

// CSS translate string centring an element on a diagram point
export function centeredTranslate(point: Point): string {
  return `calc(${point.x}px - 50%) calc(${point.y}px - 50%)`
}

// CSS translate placing content at a position along the path and on its side
export function edgeContentTranslate(
  geometry: Pick<EdgeGeometry, "segments"> | undefined,
  position: EdgeContentPosition,
): string | undefined {
  const placement =
    geometry && pointAlongPathWithSide(geometry.segments, position.at, position.side)
  if (!placement) return undefined
  const { point, shift } = placement
  return `calc(${point.x}px - ${50 - 50 * shift.x}%) calc(${point.y}px - ${50 - 50 * shift.y}%)`
}
