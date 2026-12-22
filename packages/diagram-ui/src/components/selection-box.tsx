// Ported from diagram-ui's docs-site bundle (module 25461). See README.md.
import {
  useContext,
  useLayoutEffect,
  useRef,
  type ComponentPropsWithoutRef,
  type CSSProperties,
} from "react"
import { createPortal } from "react-dom"
import { withRef } from "../compat/with-ref"
import { onEscapeCapture } from "../editor/editor-dom-utils"
import { rectBetweenPoints, rectContainsRect, segmentIntersectsRect } from "../editor/editor"
import { InsideViewportContext, useEngine } from "../engine/contexts"
import type { Engine } from "../engine/types"
import { useMergedRefs, useSubscription } from "../engine/react-utils"
import { diagramToScreenPoint, rectsIntersect, screenToDiagramPoint } from "../motion/geometry"
import { flattenSegments } from "../motion/path-geometry"
import type { ItemId, Point, Rect, SelectionBoxStartEvent } from "../types"
import { Slot } from "./slot"

type SelectionBoxMode = "contain" | "intersect"

/**
 * Drag-to-select. Render it inside `Diagram.Viewport`: with it, a drag on empty canvas draws this
 * rectangle instead of panning, and selects the nodes and edges lying wholly inside (or touching
 * it, with `mode="intersect"`), previewed with `data-selection-preview` and reported once on
 * release with `reason: 'box'`. `Shift` held at the start adds to the selection; `Esc` cancels.
 */
export interface SelectionBoxProps extends ComponentPropsWithoutRef<"div"> {
  /**
   * Which items the box takes: `'contain'`, those lying wholly inside it, or `'intersect'`, those
   * it touches at all. A function picks per item; it's asked at most once per item in each drag.
   * @default 'contain'
   */
  mode?: SelectionBoxMode | ((item: { id: ItemId; kind: "node" | "edge" }) => SelectionBoxMode)
  /**
   * Called when a press on empty canvas would start the box. Call `event.preventDefault()` to
   * leave that press to the viewport instead, which pans.
   */
  onBoxStart?: (event: SelectionBoxStartEvent) => void
  asChild?: boolean
}

/** The mode of one item, asked once per drag. */
type BoxModeOf = (id: ItemId, kind: "node" | "edge") => SelectionBoxMode

/** A marquee in progress: the viewport feeds it screen points and tells it when the pointer lifts. */
export interface SelectionBoxGesture {
  move(point: Point): void
  /** `commit`: whether the pointer lifted (true) or the gesture was cancelled (false). */
  end(commit: boolean): void
}

/** What `engine.selectionBox.current` holds while a SelectionBox is mounted: the viewport's marquee claim. */
export interface SelectionBoxClaim {
  claim(event: PointerEvent, point: Point): SelectionBoxGesture | null
}

// Screen-reader-only style (1px clipped box); used by another module's live region (L15883), not within this module
export const VISUALLY_HIDDEN_STYLE: CSSProperties = {
  position: "absolute",
  width: 1,
  height: 1,
  padding: 0,
  margin: -1,
  overflow: "hidden",
  clip: "rect(0, 0, 0, 0)",
  whiteSpace: "nowrap",
  border: 0,
}

// 'Diagram.SelectionBox' display name
const SELECTION_BOX_NAME = "Diagram.SelectionBox"

// Turns the `mode` prop into a per-item lookup, memoised per item for the drag; a throwing function counts as 'contain'
function boxModeResolver(mode: NonNullable<SelectionBoxProps["mode"]>): BoxModeOf {
  if (typeof mode !== "function") {
    const fixed: SelectionBoxMode = mode === "intersect" ? "intersect" : "contain"
    return () => fixed
  }
  const cache = new Map<ItemId, SelectionBoxMode>()
  return (id, kind) => {
    let resolved = cache.get(id)
    if (resolved === undefined) {
      resolved = ((itemId: ItemId, itemKind: "node" | "edge"): SelectionBoxMode => {
        try {
          return mode({ id: itemId, kind: itemKind }) === "intersect" ? "intersect" : "contain"
        } catch {
          return "contain"
        }
      })(id, kind)
      cache.set(id, resolved)
    }
    return resolved
  }
}

// Whether any line of a flattened path crosses the rect (a single point counts as a zero-length line)
function polylineIntersectsRect(points: Point[], rect: Rect): boolean {
  if (points.length === 1) return segmentIntersectsRect(points[0], points[0], rect)
  for (let index = 1; index < points.length; index++) {
    if (segmentIntersectsRect(points[index - 1], points[index], rect)) return true
  }
  return false
}

// Whether the box takes an edge: by its path touching the rect (intersect) or its bounds lying inside it (contain)
function edgeInBox(rect: Rect, edgeId: ItemId, edges: Engine["edges"], modeOf: BoxModeOf): boolean {
  const geometry = edges.get(edgeId)
  if (!geometry || !rectsIntersect(rect, geometry.bounds)) return false
  return modeOf(edgeId, "edge") === "intersect"
    ? polylineIntersectsRect(flattenSegments(geometry.hitSegments), rect)
    : rectContainsRect(rect, geometry.bounds)
}

// The nodes and edges the box takes: nodes by their (moving) bounds through the spatial query when nothing moves, edges by their path or bounds
function itemsInBox(
  rect: Rect,
  store: Engine["store"],
  edges: Engine["edges"],
  motion: Engine["motion"],
  {
    include = () => true,
    mode = "contain",
  }: { include?: (id: ItemId) => boolean; mode?: SelectionBoxMode | BoxModeOf } = {},
): ItemId[] {
  const picked: ItemId[] = []
  const modeOf: BoxModeOf = typeof mode === "function" ? mode : () => mode
  // While nothing moves the spatial index answers; otherwise every node's live bounds are checked
  const nearby = motion.active() ? null : new Set<ItemId>(store.queryNodes(rect))
  const edgeIds: ItemId[] = []
  for (const id of store.itemIds()) {
    if (store.getEdge(id)) {
      edgeIds.push(id)
      continue
    }
    if ((nearby && !nearby.has(id)) || !include(id)) continue
    const bounds: Rect | undefined = edges.nodeGeometry(id)?.bounds ?? store.getAbsoluteBounds(id)
    if (
      bounds &&
      rectsIntersect(rect, bounds) &&
      (modeOf(id, "node") === "intersect" || rectContainsRect(rect, bounds))
    ) {
      picked.push(id)
    }
  }
  for (const edgeId of edgeIds) {
    if (include(edgeId) && edgeInBox(rect, edgeId, edges, modeOf)) picked.push(edgeId)
  }
  return picked
}

// The selection the box requests: in multiple mode, the picked ids, added to the current ones when Shift was held
function boxSelection(
  current: ItemId[],
  picked: ItemId[],
  additive: boolean,
  selectionMode: string,
): ItemId[] {
  if (selectionMode !== "multiple") return current
  if (!additive) return picked
  const seen = new Set(current)
  return [...current, ...picked.filter((id) => !seen.has(id))]
}

// The Diagram.SelectionBox component: installs the marquee claim (onBoxStart cancelable CustomEvent, contain/intersect mode per item, preview, Shift adds) and portals a hidden box into the overlay
export const SelectionBox = withRef<HTMLDivElement, SelectionBoxProps>(
  SELECTION_BOX_NAME,
  function SelectionBox({ asChild = false, mode = "contain", onBoxStart, style, ref, ...rest }) {
    const engine = useEngine(SELECTION_BOX_NAME)
    if (!useContext(InsideViewportContext)) {
      throw Error(`[diagram-ui] ${SELECTION_BOX_NAME} must be rendered inside Diagram.Viewport.`)
    }
    const { overlay } = engine
    const overlayElement = useSubscription(overlay.subscribe, overlay.get)
    const elementRef = useRef<HTMLDivElement>(null)
    const mergedRef = useMergedRefs(ref, elementRef)
    const propsRef = useRef<{ mode: typeof mode; onBoxStart: typeof onBoxStart }>({
      mode,
      onBoxStart,
    })
    propsRef.current = { mode, onBoxStart }
    useLayoutEffect(() => {
      if (!overlayElement) return
      const {
        selection,
        selectionBox,
        store,
        edges,
        motion,
        viewport,
        interaction,
        viewportElement,
      } = engine
      let activeGesture: SelectionBoxGesture | null = null
      const claimHolder: SelectionBoxClaim = {
        claim(event, point) {
          if (selection.getMode() !== "multiple") return null
          const { mode: currentMode, onBoxStart: currentOnBoxStart } = propsRef.current
          if (currentOnBoxStart) {
            const startEvent: SelectionBoxStartEvent = new CustomEvent(
              "diagram.selectionBoxStart",
              {
                cancelable: true,
                detail: { originalEvent: event },
              },
            )
            currentOnBoxStart(startEvent)
            if (startEvent.defaultPrevented) return null
          }
          activeGesture?.end(false)
          const additive = event.shiftKey
          const origin: Point = screenToDiagramPoint(viewport.get(), point)
          const modeOf = boxModeResolver(currentMode)
          let started = false
          let ended = false
          let picked: ItemId[] = []
          let lastPoint: Point = point
          let release: (() => void) | null = null
          const gesture: SelectionBoxGesture = {
            move(next) {
              if (ended) return
              if (!started) {
                if (Math.hypot(next.x - point.x, next.y - point.y) <= 3) return
                started = true
                store.flush()
                if (viewportElement.current) viewportElement.current.dataset.selecting = ""
                interaction.set("box", true)
                const offEscape = onEscapeCapture(() => {
                  gesture.end(false)
                })
                const offViewport = viewport.subscribe(() => gesture.move(lastPoint))
                release = () => {
                  offEscape()
                  offViewport()
                }
              }
              lastPoint = next
              const view = viewport.get()
              const screenRect = rectBetweenPoints(diagramToScreenPoint(view, origin), next)
              const element = elementRef.current
              if (element) {
                element.style.display = ""
                element.style.transform = `translate(${screenRect.x}px, ${screenRect.y}px)`
                element.style.width = `${screenRect.width}px`
                element.style.height = `${screenRect.height}px`
                element.dataset.state = "open"
              }
              picked = itemsInBox(
                {
                  x: (screenRect.x - view.x) / view.zoom,
                  y: (screenRect.y - view.y) / view.zoom,
                  width: screenRect.width / view.zoom,
                  height: screenRect.height / view.zoom,
                },
                store,
                edges,
                motion,
                { include: selection.isSelectable, mode: modeOf },
              )
              selection.setPreview(picked)
            },
            end(commit) {
              if (ended) return
              ended = true
              if (activeGesture === gesture) activeGesture = null
              if (!started) return
              release?.()
              const element = elementRef.current
              if (element) {
                element.style.display = "none"
                element.dataset.state = "closed"
              }
              selection.setPreview([])
              if (viewportElement.current) delete viewportElement.current.dataset.selecting
              interaction.set("box", false)
              if (commit) {
                selection.request(
                  boxSelection(selection.get(), picked, additive, selection.getMode()),
                  "box",
                )
              }
            },
          }
          activeGesture = gesture
          return gesture
        },
      }
      selectionBox.current = claimHolder
      return () => {
        activeGesture?.end(false)
        if (selectionBox.current === claimHolder) selectionBox.current = null
      }
    }, [engine, overlayElement, elementRef])
    if (!overlayElement) return null
    const boxStyle: CSSProperties = {
      ...style,
      position: "absolute",
      left: 0,
      top: 0,
      pointerEvents: "none",
      display: "none",
    }
    const Component = asChild ? Slot : "div"
    return createPortal(
      <Component
        ref={mergedRef}
        data-diagram-selection-box=""
        data-state="closed"
        aria-hidden
        {...rest}
        style={boxStyle}
      />,
      overlayElement,
    )
  },
)
