// Ported from diagram-ui's docs-site bundle (module 47814). See README.md.
import {
  createContext,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ComponentPropsWithoutRef,
  type Dispatch,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type RefObject,
  type SetStateAction,
} from "react"
import { useEffectEvent } from "../compat/use-effect-event"
import { withRef } from "../compat/with-ref"
import { InsideViewportContext, useEngine } from "../engine/contexts"
import { chainHandler, useMergedRefs } from "../engine/react-utils"
import type { Engine } from "../engine/types"
import { wheelDeltaToPixels, wheelZoomFactor } from "../engine/wheel-interpreter"
import { unionOfRects } from "../motion/geometry"
import { defaultAnimationEnv, runTransition } from "../motion/transitions"
import { SHAPE_OUTLINES } from "../shapes/shape-primitives"
import type { EdgeId, MinimapNodeInfo, NodeId, Point, Rect, ShapeSpec, Transition } from "../types"
import { numberOrDefault } from "../util/number-guards"

/** An overview of the whole diagram, drawn from the store. `aria-hidden`: a pointer shortcut. */
export interface MinimapRootProps extends ComponentPropsWithoutRef<"svg"> {
  children: ReactNode
  /**
   * Click to centre the view there, drag the indicator to pan, wheel to zoom, each reported
   * with `reason: 'minimap'`. `false` for display only.
   * @default true
   */
  interactive?: boolean
  /** Animates click-to-centre. Without it, the view jumps. */
  transition?: Transition
  /**
   * Space around the content and the visible area, as a fraction of the content's larger side.
   * @default 0.1
   */
  padding?: number
}

export interface MinimapNodesProps extends Omit<ComponentPropsWithoutRef<"g">, "children"> {
  /**
   * Your own SVG per node, from geometry only, drawn inside a `<g>` with `data-id`,
   * `data-selected`, `data-focused` and, for a `Diagram.Group`'s box, `data-group`. Without it
   * each node is a `<path>` of its `shape`, with the same attributes.
   */
  children?: (node: MinimapNodeInfo) => ReactNode
}

export type MinimapEdgesProps = ComponentPropsWithoutRef<"g">
export type MinimapMaskProps = ComponentPropsWithoutRef<"path">
export type MinimapViewportIndicatorProps = ComponentPropsWithoutRef<"rect">

/** The framing the Minimap.Root shares with its parts: the viewBox frame, the visible area, and a listener list written on every frame update. */
interface MinimapState {
  /** The current viewBox, in diagram coordinates; null until there is content or a visible area. */
  frame: Rect | null
  /** The viewport's visible bounds, in diagram coordinates. */
  visible: Rect | null
  padding: number
  /** True while the indicator is dragged: the frame holds still. */
  frozen: boolean
  listen(listener: () => void): () => void
  /** Reads the visible bounds and reframes; `animate` eases the viewBox when the content changed it. */
  update(animate: boolean): void
  stop(): void
}

/** An easing of the viewBox from the frame it had towards the new one. */
interface FrameEasing {
  from: Rect
  progress: number
  running: { stop(): void } | null
}

/** A pointer press on the minimap: a drag of the indicator when `last` is set, else a click-to-centre candidate. */
interface MinimapDrag {
  pointerId: number
  start: Point
  box: DOMRect
  /** The last diagram point of an indicator drag; null when the press was not on the indicator. */
  last: Point | null
  moved: boolean
}

// Rounds to 2 decimals for SVG path data.
const roundToHundredth = (value: number): number => Math.round(100 * value) / 100
// SVG path data of a rect: M x y h w v h h -w Z
const rectPathOf = (rect: Rect): string =>
  `M${roundToHundredth(rect.x)} ${roundToHundredth(rect.y)}h${roundToHundredth(rect.width)}v${roundToHundredth(rect.height)}h${roundToHundredth(-rect.width)}Z`
// SVG path data for a node shape in its bounds: ellipse, diamond, custom (64 outline points), registry shapes, roundedRect/pill/rect.
function minimapShapePath(shape: ShapeSpec, bounds: Rect): string {
  const { x, y, width, height } = bounds
  if ("ellipse" === shape.kind) {
    const rx = width / 2
    const ry = height / 2
    return `M${roundToHundredth(x)} ${roundToHundredth(y + ry)}a${roundToHundredth(rx)} ${roundToHundredth(ry)} 0 1 0 ${roundToHundredth(width)} 0a${roundToHundredth(rx)} ${roundToHundredth(ry)} 0 1 0 ${roundToHundredth(-width)} 0Z`
  }
  if ("diamond" === shape.kind)
    return `M${roundToHundredth(x + width / 2)} ${roundToHundredth(y)}L${roundToHundredth(x + width)} ${roundToHundredth(y + height / 2)}L${roundToHundredth(x + width / 2)} ${roundToHundredth(y + height)}L${roundToHundredth(x)} ${roundToHundredth(y + height / 2)}Z`
  if ("custom" === shape.kind) {
    const points = Array.from(
      {
        length: 64,
      },
      (_, index) => {
        const point = shape.shape.pointAt(bounds, index / 64)
        return `${roundToHundredth(point.x)} ${roundToHundredth(point.y)}`
      },
    )
    return `M${points.join("L")}Z`
  }
  if (shape.kind in SHAPE_OUTLINES) {
    // Outline coordinates are percentages: odd indexes are y, even are x
    const scale = (value: number, index: number) =>
      roundToHundredth(index % 2 ? y + (value * height) / 100 : x + (value * width) / 100)
    const outline = SHAPE_OUTLINES[shape.kind as keyof typeof SHAPE_OUTLINES]
    const commands = outline.map(
      (coordinates: readonly number[], index: number) =>
        (2 === coordinates.length ? (index ? "L" : "M") : "C") + coordinates.map(scale).join(" "),
    )
    return `${commands.join("")}Z`
  }
  let radius = 0
  if ("roundedRect" === shape.kind) radius = Math.min(shape.radius, width / 2, height / 2)
  else if ("pill" === shape.kind) radius = Math.min(width, height) / 2
  if (radius <= 0)
    return `M${roundToHundredth(x)} ${roundToHundredth(y)}h${roundToHundredth(width)}v${roundToHundredth(height)}h${roundToHundredth(-width)}Z`
  const roundedRadius = roundToHundredth(radius)
  const corner = (dx: number, dy: number) =>
    `a${roundedRadius} ${roundedRadius} 0 0 1 ${roundToHundredth(dx)} ${roundToHundredth(dy)}`
  return `M${roundToHundredth(x + radius)} ${roundToHundredth(y)}h${roundToHundredth(width - 2 * radius)}${corner(radius, radius)}v${roundToHundredth(height - 2 * radius)}${corner(-radius, radius)}h${roundToHundredth(-(width - 2 * radius))}${corner(-radius, -radius)}v${roundToHundredth(-(height - 2 * radius))}${corner(radius, -radius)}Z`
}
// MinimapNodeInfo for a node id: bounds from edges.nodeGeometry, shape, selected, focused; null when unknown.
function minimapNodeInfoOf(engine: Engine, id: NodeId): MinimapNodeInfo | null {
  const node = engine.store.getNode(id)
  const geometry = engine.edges.nodeGeometry(id)
  return node && geometry
    ? {
        id,
        bounds: geometry.bounds,
        shape: node.shape,
        selected: engine.selection.isSelected(id),
        focused: engine.focus.getFocused() === id,
      }
    : null
}
// The [from, to] centre points of a resolved edge (free ends use the path's fromPoint/toPoint); null otherwise.
function minimapEdgeEndpoints(
  store: Engine["store"],
  edges: Engine["edges"],
  edgeId: EdgeId,
): [Point, Point] | null {
  const edge = store.getEdge(edgeId)
  if (!edge || !store.isEdgeResolved(edgeId)) return null
  const centreOf = (end: NodeId | null, freePoint: Point | undefined): Point | null => {
    if (null === end)
      return freePoint
        ? {
            x: freePoint.x,
            y: freePoint.y,
          }
        : null
    const geometry = edges.nodeGeometry(end)
    if (!geometry) return null
    const { bounds } = geometry
    return {
      x: bounds.x + bounds.width / 2,
      y: bounds.y + bounds.height / 2,
    }
  }
  const from = centreOf(edge.from, edge.path.fromPoint)
  const to = centreOf(edge.to, edge.path.toPoint)
  return from && to ? [from, to] : null
}
// Runs the callback once and on every minimap frame update (via useEffectEvent + minimap.listen).
function useMinimapFrameListener(minimap: MinimapState, callback: () => void): void {
  const onFrame = useEffectEvent(callback)
  useLayoutEffect(() => {
    onFrame()
    return minimap.listen(onFrame)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- onFrame is an effect event (stable)
  }, [minimap])
}
// Tween (200ms easeOut) that eases the minimap's viewBox to a new framing.
const MINIMAP_FRAME_TRANSITION: Transition = {
  kind: "tween",
  duration: 200,
  ease: "easeOut",
}
const MinimapContext = createContext<MinimapState | null>(null)
// Reads the minimap context (throws "must be rendered inside Diagram.Minimap.Root") and the diagram context for a named part.
function useMinimapPart(name: string): { minimap: MinimapState; context: Engine } {
  const minimap = useContext(MinimapContext)
  if (!minimap)
    throw Error(
      `[diagram-ui] Diagram.Minimap.${name} must be rendered inside Diagram.Minimap.Root.`,
    )
  return {
    minimap,
    context: useEngine(`Diagram.Minimap.${name}`),
  }
}
// useSyncExternalStore on the store's version so a minimap part re-renders on every store change.
function useStoreVersion(engine: Engine): number {
  const { store } = engine
  return useSyncExternalStore(
    (onChange) => store.subscribe(() => onChange()),
    store.getVersion,
    store.getVersion,
  )
}
// The frame around the content and the visible area: their union, padded by `padding` × the content's (or the union's) larger side; null when there is neither.
function framedBounds(content: Rect | null, visible: Rect | null, padding: number): Rect | null {
  const union = unionOfRects([content, visible].filter((rect): rect is Rect => null !== rect))
  if (!union) return null
  const reference = content ?? union
  const margin = Math.max(reference.width, reference.height) * Math.max(0, padding)
  return {
    x: union.x - margin,
    y: union.y - margin,
    width: union.width + 2 * margin,
    height: union.height + 2 * margin,
  }
}
// The Minimap.Root's framing state: reframes from the store's content bounds and the viewport's visible bounds, writes the <svg> viewBox, eases content changes, and notifies the parts.
function createMinimapState(
  store: Engine["store"],
  viewport: Engine["viewport"],
  padding: number,
  svgRef: RefObject<SVGSVGElement>,
): MinimapState {
  const listeners = new Set<() => void>()
  let easing: FrameEasing | null = null
  const targetFrame = () => framedBounds(store.getContentBounds(), state.visible, state.padding)
  const render = () => {
    const target = targetFrame()
    if (easing && target) {
      const { from, progress } = easing
      state.frame = {
        x: from.x + (target.x - from.x) * progress,
        y: from.y + (target.y - from.y) * progress,
        width: from.width + (target.width - from.width) * progress,
        height: from.height + (target.height - from.height) * progress,
      }
    } else state.frame = target
    const frame = state.frame
    if (svgRef.current && frame)
      svgRef.current.setAttribute("viewBox", `${frame.x} ${frame.y} ${frame.width} ${frame.height}`)
    for (const listener of listeners) listener()
  }
  const state: MinimapState = {
    frame: null,
    visible: null,
    padding,
    frozen: false,
    listen: (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    update(animate) {
      state.visible = viewport.getVisibleBounds()
      if (state.frozen) {
        for (const listener of listeners) listener()
        return
      }
      const previous = state.frame
      const target = targetFrame()
      if (
        animate &&
        previous &&
        target &&
        (previous.x !== target.x ||
          previous.y !== target.y ||
          previous.width !== target.width ||
          previous.height !== target.height)
      ) {
        easing?.running?.stop()
        const next: FrameEasing = {
          from: previous,
          progress: 0,
          running: null,
        }
        easing = next
        next.running = runTransition(
          MINIMAP_FRAME_TRANSITION,
          0,
          1,
          (progress: number) => {
            next.progress = progress
            render()
          },
          () => {
            if (easing === next) easing = null
            render()
          },
          defaultAnimationEnv,
        )
        if (!next.running) easing = null
      }
      render()
    },
    stop() {
      easing?.running?.stop()
      easing = null
    },
  }
  return state
}
// Diagram.Minimap.Root: aria-hidden <svg> whose viewBox frames content plus visible area with padding (eased on content change); click centres (panTo with transition), dragging the indicator pans, wheel zooms, all with reason "minimap".
export const MinimapRoot = withRef<SVGSVGElement, MinimapRootProps>(
  "Diagram.Minimap.Root",
  function MinimapRoot({ ref, ...props }) {
    const {
      children,
      interactive = true,
      transition,
      padding,
      onPointerDown,
      onPointerMove,
      onPointerUp,
      onPointerCancel,
      style,
      ...rest
    } = props
    const engine = useEngine("Diagram.Minimap.Root")
    if (useContext(InsideViewportContext))
      throw Error(
        "[diagram-ui] Diagram.Minimap.Root must be rendered outside Diagram.Viewport, inside Diagram.Root.",
      )
    const { store, viewport } = engine
    const paddingFraction: number = numberOrDefault(padding, "finite", 0.1, "")
    const svgRef = useRef<SVGSVGElement>(null)
    const mergedRef = useMergedRefs(ref, svgRef)
    const [minimap] = useState(() => createMinimapState(store, viewport, paddingFraction, svgRef))
    useLayoutEffect(() => {
      minimap.padding = paddingFraction
      minimap.update(false)
      const unsubscribeViewport = viewport.subscribe(() => minimap.update(false))
      const unsubscribeStore = store.subscribe(() => minimap.update(true))
      return () => {
        unsubscribeViewport()
        unsubscribeStore()
        minimap.stop()
      }
    }, [minimap, store, viewport, paddingFraction])
    const dragRef = useRef<MinimapDrag | null>(null)
    const settleTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
    useLayoutEffect(() => {
      const svg = svgRef.current
      if (!svg || !interactive) return
      const onWheel = (event: WheelEvent) => {
        event.preventDefault()
        const size = viewport.getSize()
        const centre = size
          ? {
              x: size.width / 2,
              y: size.height / 2,
            }
          : undefined
        const factor = wheelZoomFactor(wheelDeltaToPixels(event.deltaY, event.deltaMode))
        // The bundle passed a "minimap" reason here too, which the viewport store ignores; the settle below reports it
        viewport.zoomBy(factor, centre)
        clearTimeout(settleTimerRef.current)
        settleTimerRef.current = setTimeout(() => viewport.settle("minimap"), 150)
      }
      svg.addEventListener("wheel", onWheel, {
        passive: false,
      })
      return () => {
        svg.removeEventListener("wheel", onWheel)
        clearTimeout(settleTimerRef.current)
      }
    }, [svgRef, interactive, viewport])
    // The diagram point under a client position, through the frame's fit (xMidYMid meet) in the svg's box
    const diagramPointAt = (
      event: { clientX: number; clientY: number },
      box: DOMRect,
    ): Point | null => {
      if (!minimap.frame) return null
      const client = {
        x: event.clientX,
        y: event.clientY,
      }
      const frame = minimap.frame
      const scale = Math.min(box.width / frame.width, box.height / frame.height)
      const offsetX = (box.width - frame.width * scale) / 2
      const offsetY = (box.height - frame.height * scale) / 2
      return {
        x: frame.x + (client.x - box.left - offsetX) / scale,
        y: frame.y + (client.y - box.top - offsetY) / scale,
      }
    }
    function endDrag(event: ReactPointerEvent<SVGSVGElement>) {
      const drag = dragRef.current
      if (!drag || drag.pointerId !== event.pointerId) return
      dragRef.current = null
      if (drag.last) {
        minimap.frozen = false
        delete event.currentTarget.dataset.dragging
        viewport.settle("minimap")
        minimap.update(false)
        return
      }
      if ("pointerup" !== event.type || drag.moved) return
      const point = diagramPointAt(event, drag.box)
      if (point)
        viewport.panTo(point, {
          reason: "minimap",
          transition: transition ?? null,
          whole: true,
        })
    }
    return (
      <MinimapContext.Provider value={minimap}>
        <svg
          ref={mergedRef}
          aria-hidden="true"
          data-diagram-minimap=""
          data-interactive={interactive ? "" : undefined}
          {...rest}
          style={
            interactive
              ? {
                  touchAction: "none",
                  ...style,
                }
              : style
          }
          onPointerDown={chainHandler(onPointerDown, function (event) {
            if (!interactive || 0 !== event.button || !minimap.frame) return
            const box = event.currentTarget.getBoundingClientRect()
            const point = diagramPointAt(event, box)
            const visible = minimap.visible
            const onIndicator =
              !!point &&
              !!visible &&
              point.x >= visible.x &&
              point.x <= visible.x + visible.width &&
              point.y >= visible.y &&
              point.y <= visible.y + visible.height
            dragRef.current = {
              pointerId: event.pointerId,
              start: {
                x: event.clientX,
                y: event.clientY,
              },
              box,
              last: onIndicator ? point : null,
              moved: false,
            }
            if (onIndicator) {
              minimap.frozen = true
              event.currentTarget.dataset.dragging = ""
              try {
                event.currentTarget.setPointerCapture?.(event.pointerId)
              } catch {
                // pointer capture is best effort
              }
            }
          })}
          onPointerMove={chainHandler(onPointerMove, function (event) {
            const drag = dragRef.current
            if (!drag || drag.pointerId !== event.pointerId) return
            if (Math.hypot(event.clientX - drag.start.x, event.clientY - drag.start.y) > 3)
              drag.moved = true
            if (!drag.last) return
            const point = diagramPointAt(event, drag.box)
            if (!point) return
            const current = viewport.get()
            // The bundle passed a "minimap" reason here too, which the viewport store ignores; the settle at the drag's end reports it
            viewport.update({
              x: current.x - (point.x - drag.last.x) * current.zoom,
              y: current.y - (point.y - drag.last.y) * current.zoom,
              zoom: current.zoom,
            })
            drag.last = point
          })}
          onPointerUp={chainHandler(onPointerUp, endDrag)}
          onPointerCancel={chainHandler(onPointerCancel, endDrag)}
        >
          {children}
        </svg>
      </MinimapContext.Provider>
    )
  },
)
// Keeps the minimap's node elements in step without re-rendering: transform/path on motion (the moved node, its descendants and its enclosing groups), data-selected and data-focused on selection and focus changes (re-rendering when a render prop draws the nodes).
function useMinimapNodeUpdates(
  engine: Engine,
  elementsRef: { readonly current: Map<NodeId, SVGElement> },
  hasRenderProp: boolean,
  rerender: Dispatch<SetStateAction<number>>,
): void {
  const { store, motion, selection, focus } = engine
  useLayoutEffect(() => {
    const redraw = (id: NodeId) => {
      const element = elementsRef.current.get(id)
      const info = element ? minimapNodeInfoOf(engine, id) : null
      if (element && info)
        if (hasRenderProp) {
          const settled = store.getAbsoluteBounds(id)
          const dx = settled ? info.bounds.x - settled.x : 0
          const dy = settled ? info.bounds.y - settled.y : 0
          if (0 === dx && 0 === dy) element.removeAttribute("transform")
          else element.setAttribute("transform", `translate(${dx} ${dy})`)
        } else element.setAttribute("d", minimapShapePath(info.shape, info.bounds))
    }
    const unsubscribeMotion = motion.subscribeAll((id: NodeId) => {
      const ids: NodeId[] = []
      const collect = (nodeId: NodeId, depth: number) => {
        ids.push(nodeId)
        if (depth < 64)
          for (const childId of engine.store.childrenOf(nodeId)) collect(childId, depth + 1)
      }
      collect(id, 0)
      for (const nodeId of ids) redraw(nodeId)
      let groupId: NodeId | undefined = store.getNode(id)?.parentId
      for (
        let depth = 0;
        undefined !== groupId && depth < 64 && store.getNode(groupId)?.group;
        depth++
      ) {
        redraw(groupId)
        groupId = store.getNode(groupId)?.parentId
      }
    })
    const unsubscribeSelection = selection.subscribeAll(() => {
      if (hasRenderProp) rerender((count) => count + 1)
      for (const [id, element] of elementsRef.current)
        element.toggleAttribute("data-selected", selection.isSelected(id))
    })
    const unsubscribeFocus = focus.subscribeAll(() => {
      if (hasRenderProp) rerender((count) => count + 1)
      const focused = focus.getFocused()
      for (const [id, element] of elementsRef.current)
        element.toggleAttribute("data-focused", id === focused)
    })
    return () => {
      unsubscribeMotion()
      unsubscribeSelection()
      unsubscribeFocus()
    }
  }, [engine, store, motion, selection, focus, elementsRef, hasRenderProp, rerender])
}
// Diagram.Minimap.Nodes: a <path> per node (or a <g> around the children render-prop), with data-id/data-selected/data-focused/data-group, updated through direct DOM writes on motion, selection and focus changes.
export function MinimapNodes({ children, ...rest }: MinimapNodesProps) {
  const { context: engine } = useMinimapPart("Nodes")
  useStoreVersion(engine)
  const { store } = engine
  const elementsRef = useRef(new Map<NodeId, SVGElement>())
  const hasRenderProp = undefined !== children
  const [, rerender] = useState(0)
  useMinimapNodeUpdates(engine, elementsRef, hasRenderProp, rerender)
  const refFor = (id: NodeId) => (element: SVGElement | null) => {
    if (element) elementsRef.current.set(id, element)
    else elementsRef.current.delete(id)
  }
  const nodes = store
    .itemIds()
    .map((id: NodeId) => minimapNodeInfoOf(engine, id))
    .filter((info): info is MinimapNodeInfo => null !== info)
  return (
    <g data-diagram-minimap-nodes="" {...rest}>
      {nodes.map((node) =>
        undefined !== children ? (
          <g
            key={node.id}
            ref={refFor(node.id)}
            data-id={node.id}
            data-selected={node.selected ? "" : undefined}
            data-focused={node.focused ? "" : undefined}
            data-group={store.getNode(node.id)?.group ? "" : undefined}
          >
            {children(node)}
          </g>
        ) : (
          <path
            key={node.id}
            ref={refFor(node.id)}
            d={minimapShapePath(node.shape, node.bounds)}
            data-id={node.id}
            data-selected={node.selected ? "" : undefined}
            data-focused={node.focused ? "" : undefined}
            data-group={store.getNode(node.id)?.group ? "" : undefined}
            vectorEffect="non-scaling-stroke"
          />
        ),
      )}
    </g>
  )
}
MinimapNodes.displayName = "Diagram.Minimap.Nodes"
// Diagram.Minimap.Edges: a <line> per resolved edge between node centres, stroke currentColor, moved by direct DOM writes on edge geometry changes.
export function MinimapEdges(props: MinimapEdgesProps) {
  const { context: engine } = useMinimapPart("Edges")
  useStoreVersion(engine)
  const { store, edges } = engine
  const linesRef = useRef(new Map<EdgeId, SVGLineElement>())
  useLayoutEffect(
    () =>
      edges.subscribeChanges((changed: Iterable<EdgeId>) => {
        for (const edgeId of changed) {
          const line = linesRef.current.get(edgeId)
          const endpoints = line ? minimapEdgeEndpoints(store, edges, edgeId) : null
          if (line && endpoints) {
            line.setAttribute("x1", String(endpoints[0].x))
            line.setAttribute("y1", String(endpoints[0].y))
            line.setAttribute("x2", String(endpoints[1].x))
            line.setAttribute("y2", String(endpoints[1].y))
          }
        }
      }),
    [edges, store, linesRef],
  )
  const lines = store
    .itemIds()
    .filter((id: EdgeId) => store.getEdge(id))
    .map((id: EdgeId): [EdgeId, [Point, Point] | null] => [
      id,
      minimapEdgeEndpoints(store, edges, id),
    ])
  return (
    <g data-diagram-minimap-edges="" {...props}>
      {lines.map(([id, endpoints]) =>
        endpoints ? (
          <line
            key={id}
            ref={(element) => {
              if (element) linesRef.current.set(id, element)
              else linesRef.current.delete(id)
            }}
            data-id={id}
            x1={endpoints[0].x}
            y1={endpoints[0].y}
            x2={endpoints[1].x}
            y2={endpoints[1].y}
            stroke="currentColor"
            vectorEffect="non-scaling-stroke"
          />
        ) : null,
      )}
    </g>
  )
}
MinimapEdges.displayName = "Diagram.Minimap.Edges"
// Diagram.Minimap.Mask: an evenodd <path> of the frame minus the visible area, dimming what is off screen.
export function MinimapMask(props: MinimapMaskProps) {
  const { minimap } = useMinimapPart("Mask")
  const pathRef = useRef<SVGPathElement>(null)
  useMinimapFrameListener(minimap, () => {
    const { frame, visible } = minimap
    if (pathRef.current && frame && visible)
      pathRef.current.setAttribute("d", rectPathOf(frame) + rectPathOf(visible))
  })
  return <path ref={pathRef} data-diagram-minimap-mask="" fillRule="evenodd" {...props} />
}
MinimapMask.displayName = "Diagram.Minimap.Mask"
// Diagram.Minimap.ViewportIndicator: a <rect> at the visible bounds, written on every frame update.
export function MinimapViewportIndicator(props: MinimapViewportIndicatorProps) {
  const { minimap } = useMinimapPart("ViewportIndicator")
  const rectRef = useRef<SVGRectElement>(null)
  useMinimapFrameListener(minimap, () => {
    const { visible } = minimap
    if (rectRef.current && visible) {
      rectRef.current.setAttribute("x", String(visible.x))
      rectRef.current.setAttribute("y", String(visible.y))
      rectRef.current.setAttribute("width", String(visible.width))
      rectRef.current.setAttribute("height", String(visible.height))
    }
  })
  return (
    <rect
      ref={rectRef}
      data-diagram-minimap-indicator=""
      vectorEffect="non-scaling-stroke"
      {...props}
    />
  )
}
MinimapViewportIndicator.displayName = "Diagram.Minimap.ViewportIndicator"
