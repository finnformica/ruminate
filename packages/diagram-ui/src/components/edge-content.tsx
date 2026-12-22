// Ported from diagram-ui's docs-site bundle (module 1668). See README.md.
import {
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ElementType,
} from "react"
import { createPortal } from "react-dom"
import type { EdgeContentEntry } from "./edge-cutout"
import { useEdgeGeometrySubscription, useMirroredEdgeState } from "./edge-dom-hooks"
import { edgeContentTranslate, useEdgeContext } from "./edge"
import { Slot, type AsChild } from "./slot"
import { withRef } from "../compat/with-ref"
import { roundTo4, type ConnectEndRef } from "../editor/connect-targets"
import { EditorContext, useEngine } from "../engine/contexts"
import { useMergedRefs, useSubscription } from "../engine/react-utils"
import type { Engine } from "../engine/types"
import { isPointEnd } from "../paths/path-data"
import type { ConnectEnd, EdgeContentPosition, EdgeContentSide, Rect } from "../types"

/**
 * Content at a point along its edge, on it or beside it: a `Diagram.EdgeLabel`, buttons, badges. It mirrors
 * the edge's `data-selected`, `data-focused`, `data-selection-preview`, `data-end-selected` and
 * `data-end-focused`. A press on it selects and focuses the edge, except on a control (a button,
 * link or field), which keeps the press; `Enter` on the edge moves focus to its first control,
 * `Esc` back.
 */
export interface EdgeContentProps extends React.ComponentPropsWithoutRef<"div">, AsChild {
  /** Position along the path, 0–1. @default 0.5 */
  at?: number
  /**
   * Which side of the path the content sits on, walking from `from` to `to`: `'on'` centres it on
   * the point, `'left'` and `'right'` put its nearest edge or corner there, so it keeps its side
   * through every turn. Mirrored as `data-side`; pad the content for a gap. @default 'on'
   */
  side?: EdgeContentSide
  /**
   * Called once when the content is dragged or moved along its edge inside an enabled
   * `Diagram.Editor`, with its new `at` and `side`. Having it makes the content movable
   * (`data-draggable`); a returned Promise holds the move with `data-pending` until it settles.
   */
  onPositionChange?: (position: EdgeContentPosition) => void | Promise<void>
  /**
   * Hides the line under the content while it sits on the line (`side="on"`): the edge's paths
   * and their markers leave a gap the size of its box. `false` draws the line through it.
   * @default true
   */
  cutout?: boolean
}

// Diagram.EdgeContent: HTML at a point along the edge, in the layer's label element via a portal; registers its box for the cutout
export const EdgeContent = withRef<HTMLDivElement, EdgeContentProps>(
  "Diagram.EdgeContent",
  function EdgeContent({
    at = 0.5,
    side = "on",
    onPositionChange,
    cutout = true,
    asChild = false,
    style,
    ref,
    ...props
  }) {
    const edge = useEdgeContext("Diagram.EdgeContent")
    const { edges, layers, selection, focus, ends, contents, contentChanged, shortcuts }: Engine =
      useEngine("Diagram.EdgeContent")
    const editor = useContext(EditorContext)
    const elementRef = useRef<HTMLDivElement>(null)
    const mergedRef = useMergedRefs(ref, elementRef)
    const labelsLayer: HTMLElement | null = useSubscription(layers.subscribe, () =>
      layers.labels(edge.layer, edge.zIndex),
    )
    const [entry] = useState<EdgeContentEntry>(() => ({
      element: elementRef,
      props: { current: { at, side, onPositionChange, cutout } },
      live: null,
      size: null,
      place: () => {},
    }))
    entry.props.current = { at, side, onPositionChange, cutout }
    entry.place = () => {
      const element = elementRef.current
      if (!element) return
      const position = entry.live ?? entry.props.current
      const translate = edgeContentTranslate(edges.get(edge.id), position)
      if (translate) element.style.translate = translate
      element.setAttribute("data-side", position.side)
      if (entry.size && entry.props.current.cutout) edge.cut()
    }
    const edgeId = edge.id
    useLayoutEffect(() => {
      let entries: Set<EdgeContentEntry> | undefined = contents.get(edgeId)
      if (!entries) {
        entries = new Set()
        contents.set(edgeId, entries)
      }
      const registered = entries
      registered.add(entry)
      return () => {
        registered.delete(entry)
        if (registered.size === 0 && contents.get(edgeId) === registered) contents.delete(edgeId)
      }
    }, [contents, edgeId, entry])
    const { cut } = edge
    const notifyChanged = useCallback(() => {
      cut()
      for (const listener of contentChanged) listener()
    }, [cut, contentChanged])
    const mounted = !!labelsLayer
    const settingsKey = `${at} ${side} ${cutout}`
    useLayoutEffect(() => {
      const element = elementRef.current
      if (!mounted || !element) return
      const measure = () => {
        entry.size = { width: element.offsetWidth, height: element.offsetHeight }
        notifyChanged()
      }
      measure()
      const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure)
      observer?.observe(element)
      return () => {
        observer?.disconnect()
        entry.size = null
        notifyChanged()
      }
    }, [entry, elementRef, mounted, notifyChanged])
    useLayoutEffect(() => {
      notifyChanged()
    }, [notifyChanged, settingsKey])
    const movable = onPositionChange !== undefined
    useLayoutEffect(() => {
      if (movable) {
        shortcuts.refreshSoon()
        return shortcuts.refreshSoon
      }
    }, [shortcuts, movable])
    useEdgeGeometrySubscription(edges, edge.id, !!labelsLayer, () => entry.place())
    useMirroredEdgeState(selection, focus, ends, edge.id, elementRef, labelsLayer)
    if (!labelsLayer) return null
    const position: EdgeContentPosition = entry.live ?? { at, side }
    const contentStyle: CSSProperties = {
      position: "absolute",
      left: 0,
      top: 0,
      width: "max-content",
      translate: edgeContentTranslate(edges.get(edge.id), position),
      ...style,
    }
    const Component: ElementType = asChild ? Slot : "div"
    return createPortal(
      <InsideEdgeContentContext.Provider value>
        <Component
          ref={mergedRef}
          data-diagram-edge-content={edge.id}
          data-side={position.side}
          data-draggable={editor?.enabled && onPositionChange ? "" : undefined}
          data-selected={selection.isSelected(edge.id) ? "" : undefined}
          data-focused={focus.getState(edge.id).focused ? "" : undefined}
          {...props}
          style={contentStyle}
        />
      </InsideEdgeContentContext.Provider>,
      labelsLayer,
    )
  },
)

// Boolean context: true inside an EdgeContent
const InsideEdgeContentContext = createContext<boolean>(false)

/**
 * An edge's visible label, inside a `Diagram.EdgeContent`. It's `aria-hidden` by default: the
 * edge's `label` is what assistive technology hears, so pass `aria-hidden={false}` only for text
 * the name doesn't cover.
 */
export interface EdgeLabelProps extends React.ComponentPropsWithoutRef<"span">, AsChild {}

// Diagram.EdgeLabel: aria-hidden <span> inside an EdgeContent
export const EdgeLabel = withRef<HTMLSpanElement, EdgeLabelProps>(
  "Diagram.EdgeLabel",
  function EdgeLabel({ asChild = false, ...props }) {
    if (!useContext(InsideEdgeContentContext)) {
      throw Error("[diagram-ui] Diagram.EdgeLabel must be inside Diagram.EdgeContent.")
    }
    const Component: ElementType = asChild ? Slot : "span"
    return <Component data-diagram-edge-label="" aria-hidden {...props} />
  },
)

// Describes an end ref for canConnect as { kind: point|port|node, target, anchor? } with offsets folded into the anchor
export function connectEndTargetSpec(store: Engine["store"], end: ConnectEndRef): ConnectEnd {
  if (isPointEnd(end.id)) return { kind: "point", target: { x: end.id.x, y: end.id.y } }
  if (store.getPort(end.id)) return { kind: "port", target: end.id }
  const anchor = end.anchor
  if (!anchor) return { kind: "node", target: end.id }
  const bounds: Rect | undefined =
    anchor.offsetX || anchor.offsetY ? store.getAbsoluteBounds(end.id) : undefined
  const withOffset = (value: number, offset: number | undefined, extent: number | undefined) =>
    offset && extent ? roundTo4(value + offset / extent) : value
  return {
    kind: "node",
    target: end.id,
    anchor: {
      x: withOffset(anchor.x, anchor.offsetX, bounds?.width),
      y: withOffset(anchor.y, anchor.offsetY, bounds?.height),
    },
  }
}
