// Ported from diagram-ui's docs-site bundle (module 47814). See README.md.
import {
  createContext,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentPropsWithoutRef,
  type CSSProperties,
} from "react"
import { createPortal } from "react-dom"
import { itemIdAt } from "./item-selectors"
import { Slot, type AsChild } from "./slot"
import { useEffectEvent } from "../compat/use-effect-event"
import { withRef } from "../compat/with-ref"
import { onEscapeCapture } from "../editor/editor-dom-utils"
import { rectBetweenPoints } from "../editor/editor"
import { EditorContext, InsideViewportContext, useEngine } from "../engine/contexts"
import { listenModifierKeys, modifierHeld } from "../engine/modifier-keys"
import { useMergedRefs, useSubscription } from "../engine/react-utils"
import type { DrawHandle, DrawPress, Engine } from "../engine/types"
import { screenToDiagramPoint } from "../motion/geometry"
import type { DrawDetails, DrawStartEvent, Point, Rect } from "../types"

/**
 * Drawing new items with the pointer, as in whiteboard tools: rendering it turns drawing on, and
 * removing it turns it off. Render it inside `Diagram.Viewport`, in an enabled `Diagram.Editor`;
 * elsewhere it renders nothing.
 */
export interface DrawLayerProps extends ComponentPropsWithoutRef<"div">, AsChild {
  /** Called when a press would start a draw; `event.preventDefault()` leaves that press to the viewport. */
  onDrawStart?: (event: DrawStartEvent) => void
  /**
   * Called on every pointer move of a draw past the click threshold, and again when a modifier
   * key is pressed or released, outside React. Return a box to use instead.
   */
  onDrawMove?: (draw: DrawDetails) => Rect | undefined
  /**
   * Whether a draw's box is centred on where the press started: `true` or `false`, or asked with
   * each pointer move and each modifier key change.
   * @default (event) => event.altKey
   */
  fromCenter?: boolean | ((event: PointerEvent | KeyboardEvent) => boolean)
  /**
   * Which presses draw: `'anywhere'`, every press on the layer; or `'empty'`, only a press on
   * empty canvas (the layer takes no pointer then).
   * @default 'anywhere'
   */
  drawOn?: "anywhere" | "empty"
  /** Called once when the pointer is released. */
  onDrawEnd?: (draw: DrawDetails) => void
  /** Called instead of `onDrawEnd` when a draw is canceled. */
  onDrawCancel?: () => void
}

/** The shape being drawn, inside a `Diagram.DrawLayer`: the library sets its place and size. */
export interface DrawPreviewProps extends ComponentPropsWithoutRef<"div">, AsChild {}

/** A registered DrawPreview element, with the width/height its own style gave it (put back in the hover state). */
interface DrawPreviewEntry {
  element: HTMLElement
  width: string
  height: string
}
/** What DrawLayer shares with its DrawPreviews: the set of registered previews. */
interface DrawLayerRegistry {
  previews: Set<DrawPreviewEntry>
}
/** The draw gesture's state, copied into a DrawDetails for each callback. */
interface DrawState {
  from: Point
  to: Point
  points: Point[]
  box: Rect
  moved: boolean
  fromCenter: boolean
}
/** The gesture's state machine: records pointer positions, the box and the modifier, until finished. */
interface DrawGesture {
  state: DrawState
  readonly done: boolean
  /** Records the pointer positions (the coalesced points, in diagram coordinates); returns whether the draw has moved past the click threshold. */
  move(client: Point, points: Point[]): boolean
  setBox(box: Rect): void
  resetBox(): void
  setFromCenter(fromCenter: boolean): void
  finish(): boolean
}
// A zero-size rect at a point (a click's draw box).
const pointAsEmptyRect = (point: Point): Rect => ({
  x: point.x,
  y: point.y,
  width: 0,
  height: 0,
})
// The box of a draw state: empty at `from` until moved, mirrored about `from` when fromCenter, else the rect between from and to.
function drawBoxOf(state: DrawState): Rect {
  if (!state.moved) return pointAsEmptyRect(state.from)
  if (state.fromCenter) {
    const { from, to } = state
    const halfWidth = Math.abs(to.x - from.x)
    const halfHeight = Math.abs(to.y - from.y)
    return {
      x: from.x - halfWidth,
      y: from.y - halfHeight,
      width: 2 * halfWidth,
      height: 2 * halfHeight,
    }
  }
  return rectBetweenPoints(state.from, state.to)
}
// Context from DrawLayer to DrawPreview: the set of registered preview elements.
const DrawLayerContext = createContext<DrawLayerRegistry | null>(null)
// Hover state: shows every registered preview at a point with the width/height its own style gave it, data-state=hover.
function showDrawPreviewsAt(registry: DrawLayerRegistry, point: Point): void {
  for (const { element, width, height } of registry.previews) {
    element.style.display = ""
    element.style.transform = `translate(${point.x}px, ${point.y}px)`
    element.style.width = width
    element.style.height = height
    element.dataset.state = "hover"
  }
}
// Closed state: hides every registered preview (display none, data-state=closed), restoring its style sizes.
function hideDrawPreviews(registry: DrawLayerRegistry): void {
  for (const { element, width, height } of registry.previews) {
    element.style.display = "none"
    element.style.width = width
    element.style.height = height
    element.dataset.state = "closed"
  }
}
// A style width/height to a CSS string: number -> px, undefined -> empty.
function cssLength(value: CSSProperties["width"]): string {
  return undefined === value ? "" : "number" == typeof value ? `${value}px` : value
}
// The gesture of one draw, from the press at `startClient` (screen) / `from` (diagram): records every pointer point, the box, the moved threshold (3 screen px) and the fromCenter modifier, until finished.
function createDrawGesture(startClient: Point, from: Point): DrawGesture {
  const state: DrawState = {
    from: {
      ...from,
    },
    to: {
      ...from,
    },
    points: [
      {
        ...from,
      },
    ],
    box: pointAsEmptyRect(from),
    moved: false,
    fromCenter: false,
  }
  let finished = false
  return {
    state,
    get done() {
      return finished
    },
    move(client, points) {
      if (finished || 0 === points.length) return state.moved
      for (const point of points) {
        const last = state.points[state.points.length - 1]
        if (point.x !== last.x || point.y !== last.y)
          state.points.push({
            x: point.x,
            y: point.y,
          })
      }
      const end = points[points.length - 1]
      state.to = {
        x: end.x,
        y: end.y,
      }
      if (!state.moved && Math.hypot(client.x - startClient.x, client.y - startClient.y) > 3)
        state.moved = true
      state.box = drawBoxOf(state)
      return state.moved
    },
    setBox(box) {
      if (!finished)
        state.box = {
          x: box.x,
          y: box.y,
          width: box.width,
          height: box.height,
        }
    },
    resetBox() {
      if (!finished) state.box = drawBoxOf(state)
    },
    setFromCenter(fromCenter) {
      if (!finished) state.fromCenter = fromCenter
    },
    finish: () => {
      if (finished) return false
      finished = true
      return true
    },
  }
}
// The DrawLayer's gesture hook (inlined by the minifier): installs the draw tool in `engine.draw` while the layer is mounted in the overlay, follows the pointer with the previews over empty canvas, and runs each claimed draw (coalesced points, the modifier for fromCenter, Esc to cancel) until the pointer is released.
function useDrawGesture(
  engine: Engine,
  host: HTMLElement | null,
  layer: HTMLElement | null,
  registry: DrawLayerRegistry,
  {
    onDrawStart,
    onDrawMove,
    onDrawEnd,
    onDrawCancel,
    fromCenter,
    drawOn,
  }: Pick<
    DrawLayerProps,
    "onDrawStart" | "onDrawMove" | "onDrawEnd" | "onDrawCancel" | "fromCenter" | "drawOn"
  >,
): void {
  const drawStart = useEffectEvent((event: DrawStartEvent) => onDrawStart?.(event))
  const drawMove = useEffectEvent((draw: DrawDetails) => onDrawMove?.(draw))
  const drawEnd = useEffectEvent((draw: DrawDetails) => onDrawEnd?.(draw))
  const drawCancel = useEffectEvent(() => onDrawCancel?.())
  const fromCenterHeld = useEffectEvent((event: PointerEvent | KeyboardEvent) =>
    modifierHeld(fromCenter, event),
  )
  const drawsOnEmptyOnly = useEffectEvent(() => "empty" === drawOn)
  useLayoutEffect(() => {
    if (!host || !layer) return
    if (layer.parentNode === host && host.firstChild !== layer)
      host.insertBefore(layer, host.firstChild)
    const { viewport, interaction, viewportElement } = engine
    const viewportNode: HTMLElement | null = viewportElement.current
    if (!viewportNode) return
    let origin: Point | null = null
    let active: DrawPress | null = null
    const measureOrigin = () => {
      const box = viewportNode.getBoundingClientRect()
      origin = {
        x: box.left,
        y: box.top,
      }
    }
    const toDiagram = (clientX: number, clientY: number): Point => {
      const base = origin ?? {
        x: 0,
        y: 0,
      }
      return screenToDiagramPoint(viewport.get(), {
        x: clientX - base.x,
        y: clientY - base.y,
      })
    }
    const invalidateOrigin = () => {
      origin = null
    }
    const observer =
      typeof ResizeObserver === "undefined" ? null : new ResizeObserver(invalidateOrigin)
    observer?.observe(viewportNode)
    observer?.observe(document.documentElement)
    window.addEventListener("scroll", invalidateOrigin, {
      capture: true,
      passive: true,
    })
    window.addEventListener("resize", invalidateOrigin)
    // Whether a press/hover at this target draws: never while connecting; on empty canvas only (no item, not over an overlay) with drawOn="empty", else anywhere inside the layer
    const canDrawAt = (target: EventTarget | null): boolean => {
      if (interaction.has("connect")) return false
      if (drawsOnEmptyOnly()) {
        const element = target as Element | null
        if (!element?.closest) return false
        return (
          viewportNode.contains(element) &&
          null === itemIdAt(element, viewportNode) &&
          !element.closest("[data-diagram-overlay]")
        )
      }
      return target instanceof Node && layer.contains(target)
    }
    const unsubscribeInteraction = interaction.subscribe(() => {
      if (!active && interaction.has("connect")) hideDrawPreviews(registry)
    })
    const onPointerMove = (event: PointerEvent) => {
      if (!active && 0 === event.buttons && "touch" !== event.pointerType) {
        if (!canDrawAt(event.target)) {
          hideDrawPreviews(registry)
          return
        }
        if (!origin) measureOrigin()
        showDrawPreviewsAt(registry, toDiagram(event.clientX, event.clientY))
      }
    }
    const onPointerLeave = () => {
      if (!active) hideDrawPreviews(registry)
    }
    viewportNode.addEventListener("pointerenter", invalidateOrigin)
    viewportNode.addEventListener("pointermove", onPointerMove)
    viewportNode.addEventListener("pointerleave", onPointerLeave)
    const drawTool: DrawHandle = {
      claim(event, captureTarget) {
        if (0 !== event.button || !canDrawAt(event.target)) return null
        measureOrigin()
        const from = toDiagram(event.clientX, event.clientY)
        const startEvent: DrawStartEvent = new CustomEvent("diagram.drawStart", {
          cancelable: true,
          detail: {
            from,
            originalEvent: event,
          },
        })
        drawStart(startEvent)
        if (startEvent.defaultPrevented) return null
        active?.end(null)
        event.preventDefault()
        const captureElement = drawsOnEmptyOnly() ? captureTarget : layer
        try {
          captureElement.setPointerCapture(event.pointerId)
        } catch {
          // pointer capture is best effort
        }
        const gesture = createDrawGesture(
          {
            x: event.clientX,
            y: event.clientY,
          },
          from,
        )
        const { state } = gesture
        let lastEvent: PointerEvent = event
        const detailsOf = (originalEvent: PointerEvent | KeyboardEvent): DrawDetails => ({
          from: {
            ...state.from,
          },
          to: {
            ...state.to,
          },
          points: state.points.slice(),
          box: {
            ...state.box,
          },
          moved: state.moved,
          fromCenter: state.fromCenter,
          originalEvent,
        })
        // Reports the move (onDrawMove may replace the box) and draws the previews at the box
        const report = (originalEvent: PointerEvent | KeyboardEvent) => {
          const replacement = drawMove(detailsOf(originalEvent))
          if (replacement) gesture.setBox(replacement)
          const box = state.box
          for (const { element } of registry.previews) {
            element.style.display = ""
            element.style.transform = `translate(${box.x}px, ${box.y}px)`
            element.style.width = `${box.width}px`
            element.style.height = `${box.height}px`
            element.dataset.state = "drawing"
          }
        }
        // Feeds a pointer event (and its coalesced events) to the gesture; the first move past the threshold marks the 'draw' interaction
        const track = (pointerEvent: PointerEvent) => {
          lastEvent = pointerEvent
          const coalesced = pointerEvent.getCoalescedEvents?.() ?? []
          const points = (coalesced.length > 0 ? coalesced : [pointerEvent]).map((each) =>
            toDiagram(each.clientX, each.clientY),
          )
          const wasMoved = state.moved
          gesture.setFromCenter(fromCenterHeld(pointerEvent))
          if (
            gesture.move(
              {
                x: pointerEvent.clientX,
                y: pointerEvent.clientY,
              },
              points,
            )
          ) {
            if (!wasMoved) interaction.set("draw", true)
            report(pointerEvent)
          }
        }
        const stopModifierKeys = listenModifierKeys((keyEvent: KeyboardEvent) => {
          if (!gesture.done && state.moved) {
            gesture.setFromCenter(fromCenterHeld(keyEvent))
            gesture.resetBox()
            report(keyEvent)
          }
        })
        const stopEscape = onEscapeCapture(() => session.end(null))
        const session: DrawPress = {
          get done() {
            return gesture.done
          },
          move(pointerEvent) {
            if (!gesture.done) track(pointerEvent)
          },
          end(pointerEvent) {
            if (gesture.done) return
            if (
              pointerEvent &&
              (pointerEvent.clientX !== lastEvent.clientX ||
                pointerEvent.clientY !== lastEvent.clientY)
            )
              track(pointerEvent)
            gesture.finish()
            stopEscape()
            stopModifierKeys()
            if (active === session) active = null
            interaction.set("draw", false)
            hideDrawPreviews(registry)
            if (pointerEvent) drawEnd(detailsOf(pointerEvent))
            else drawCancel()
          },
        }
        active = session
        showDrawPreviewsAt(registry, from)
        return session
      },
    }
    engine.draw.current = drawTool
    return () => {
      active?.end(null)
      if (engine.draw.current === drawTool) engine.draw.current = null
      unsubscribeInteraction()
      viewportNode.removeEventListener("pointerenter", invalidateOrigin)
      observer?.disconnect()
      window.removeEventListener("scroll", invalidateOrigin, {
        capture: true,
      })
      window.removeEventListener("resize", invalidateOrigin)
      viewportNode.removeEventListener("pointermove", onPointerMove)
      viewportNode.removeEventListener("pointerleave", onPointerLeave)
      hideDrawPreviews(registry)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the callbacks are effect events (stable)
  }, [engine, host, layer, registry])
}
// "Diagram.DrawLayer", the display name used in errors.
const DRAW_LAYER_NAME = "Diagram.DrawLayer"
// A fresh registry of preview elements for one DrawLayer.
const createDrawLayerRegistry = (): DrawLayerRegistry => ({
  previews: new Set(),
})
// Diagram.DrawLayer: an element over the whole viewport (portalled into the overlay layer) whose presses draw instead of selecting or panning, reporting the gesture through onDrawStart/Move/End/Cancel; renders nothing outside an enabled Editor.
export const DrawLayer = withRef<HTMLDivElement, DrawLayerProps>(
  DRAW_LAYER_NAME,
  function DrawLayer({
    asChild = false,
    onDrawStart,
    onDrawMove,
    onDrawEnd,
    onDrawCancel,
    fromCenter,
    drawOn = "anywhere",
    style,
    children,
    ref,
    ...rest
  }) {
    const engine = useEngine(DRAW_LAYER_NAME)
    if (!useContext(InsideViewportContext))
      throw Error(`[diagram-ui] ${DRAW_LAYER_NAME} must be rendered inside Diagram.Viewport.`)
    const editor = useContext(EditorContext)
    const editorEnabled = editor?.enabled === true
    const overlay: HTMLElement | null = useSubscription(
      engine.overlay.subscribe,
      engine.overlay.get,
    )
    const host = editorEnabled ? overlay : null
    const [layerElement, setLayerElement] = useState<HTMLElement | null>(null)
    const mergedRef = useMergedRefs<HTMLDivElement>(ref, setLayerElement)
    const [registry] = useState(createDrawLayerRegistry)
    useDrawGesture(engine, host, layerElement, registry, {
      onDrawStart,
      onDrawMove,
      onDrawEnd,
      onDrawCancel,
      fromCenter,
      drawOn,
    })
    if (!host) return null
    const layerStyle: CSSProperties = {
      ...style,
      position: "absolute",
      inset: 0,
      pointerEvents: "empty" === drawOn ? "none" : "auto",
      touchAction: "none",
    }
    const Component = asChild ? Slot : "div"
    return createPortal(
      <DrawLayerContext.Provider value={registry}>
        <Component ref={mergedRef} data-diagram-draw-layer="" {...rest} style={layerStyle}>
          {children}
        </Component>
      </DrawLayerContext.Provider>,
      host,
    )
  },
)
// "Diagram.DrawPreview", the display name used in errors.
const DRAW_PREVIEW_NAME = "Diagram.DrawPreview"
// Diagram.DrawPreview: the shape being drawn, portalled into the content layer; registers with the enclosing DrawLayer, which positions it (hover: follows the pointer at its own size; drawing: the box; closed: hidden).
export const DrawPreview = withRef<HTMLDivElement, DrawPreviewProps>(
  DRAW_PREVIEW_NAME,
  function DrawPreview({ asChild = false, style, ref, ...rest }) {
    const engine = useEngine(DRAW_PREVIEW_NAME)
    const registry = useContext(DrawLayerContext)
    const contentElement: HTMLElement | null = useSubscription(
      engine.content.subscribe,
      engine.content.get,
    )
    const elementRef = useRef<HTMLDivElement>(null)
    const mergedRef = useMergedRefs(ref, elementRef)
    const styleWidth = style?.width
    const styleHeight = style?.height
    useLayoutEffect(() => {
      const element = elementRef.current
      if (!registry || !element) return
      const entry: DrawPreviewEntry = {
        element,
        width: cssLength(styleWidth),
        height: cssLength(styleHeight),
      }
      registry.previews.add(entry)
      return () => {
        registry.previews.delete(entry)
      }
    }, [registry, elementRef, styleWidth, styleHeight])
    if (!registry || !contentElement) return null
    const previewStyle: CSSProperties = {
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
        data-diagram-draw-preview=""
        data-state="closed"
        aria-hidden
        {...rest}
        style={previewStyle}
      />,
      contentElement,
    )
  },
)
