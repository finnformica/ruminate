// Ported from diagram-ui's docs-site bundle (module 12344). See README.md.
import {
  Fragment,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ComponentPropsWithoutRef,
  type FocusEvent as ReactFocusEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from "react"
import {
  ITEM_SELECTOR,
  isItemOrContainer,
  itemIdAt,
  itemOrPortIdAt,
  pressKeepingControlAt,
} from "./item-selectors"
import {
  isSelectableOrInSelectable,
  selectByKeyboard,
  selectableAncestorOf,
} from "./item-state-attrs"
import type { SelectionBoxClaim, SelectionBoxGesture } from "./selection-box"
import type { SelectionToolbarEntry } from "./selection-toolbar"
import { ShortcutHelpDialog } from "./shortcut-help"
import {
  edgeContentControlOf,
  firstNodeControlOf,
  firstPortOrChildOf,
  followConnection,
  handFocusOutside,
  nearestNavigationTarget,
  nextEdgeByAngle,
  nextTabbableOutside,
  viewportKeyAction,
} from "./viewport-keyboard"
import { useEffectEvent } from "../compat/use-effect-event"
import { withRef } from "../compat/with-ref"
import { EditorContext, InsideViewportContext, useEngine } from "../engine/contexts"
import { chainHandler, useDevCheck, useMergedRefs, useSubscription } from "../engine/react-utils"
import { selectionAfterClick, toggleInSelection, uniqueIds } from "../engine/selection-utils"
import { ARROW_KEY_DIRECTIONS, freeEdgeMidpoint } from "../engine/spatial-navigation"
import type { ShortcutSource } from "../engine/shortcuts-store"
import type { DeleteKeyHandler, DragPress, DrawHandle, DrawPress, Engine } from "../engine/types"
import { createWheelInterpreter } from "../engine/wheel-interpreter"
import { viewportTransformCss } from "../hooks"
import { inflateRect, normalizeInsets } from "../motion/geometry"
import type {
  Direction,
  Insets,
  ItemId,
  Point,
  Rect,
  Viewport as ViewportState,
  ViewportChangeReason,
  ZoomLevels,
} from "../types"
import { numberOrDefault } from "../util/number-guards"

// The props of Diagram.Viewport, as the docs' Viewport page prints `ViewportProps` (`DivProps` is the div's own props)
export interface ViewportProps extends ComponentPropsWithoutRef<"div"> {
  viewport?: ViewportState
  defaultViewport?: ViewportState | "fit"
  onViewportChange?: (viewport: ViewportState, details: { reason: ViewportChangeReason }) => void
  /** @default 0.2 */
  minZoom?: number
  /** @default 2 */
  maxZoom?: number
  /** Limit panning: 'content' with optional padding, or a fixed rect. Default: unbounded. */
  panBounds?: { content: true; padding?: number } | Rect
  /**
   * Which gestures pan: dragging on empty canvas (a mouse, a pen or one finger), dragging on an
   * edge's line, content or label that the editor doesn't take, the middle mouse button,
   * `Space`-drag. A press on a node or its ports never pans. Two fingers always pinch to zoom and
   * pan. With `Diagram.SelectionBox` mounted, dragging on empty canvas draws the box instead.
   * @default ['empty', 'edge', 'middle', 'space']
   */
  panOn?: Array<"empty" | "edge" | "middle" | "space">
  /**
   * `'auto'` tells a trackpad's scroll (pans) and pinch (zooms) from a mouse wheel (zooms);
   * `'zoom'` and `'pan'` force one behaviour.
   * @default 'auto'
   */
  wheel?: "auto" | "zoom" | "pan"
  /** Your own named zoom levels, written to `data-zoom-level` on the viewport for CSS. */
  zoomLevels?: ZoomLevels
  /**
   * Screen px along each edge that the app's own UI covers: one number for every side, or some
   * sides. The viewport gets `data-insets` when any side isn't 0.
   * @default 0
   */
  insets?: number | { top?: number; right?: number; bottom?: number; left?: number }
  /** Your own keys, listed in the `?` shortcut help after the library's. */
  shortcuts?: readonly { keys: readonly string[]; description: string }[]
  /** Names the diagram. Give it this or `aria-labelledby`. */
  "aria-label"?: string
  /** The id of a visible element that names the diagram, such as its heading. */
  "aria-labelledby"?: string
}

type PanTrigger = NonNullable<ViewportProps["panOn"]>[number]

// ---- The gesture state, one mutable bag per viewport (never a re-render).

/** A press that may still be a click: cleared once it moves past 3px. */
interface PressRecord {
  pointerId: number
  start: Point
  item: ItemId | null
  toggle: boolean
  /** The press is on edge content, an edge handle or path handles, not on a control: pointer-up focuses the edge. */
  label: boolean
}

interface GestureState {
  /** The viewport's top-left on screen, taken when a gesture starts. */
  origin: Point
  pan: { pointerId: number; last: Point } | null
  touches: Map<number, Point>
  pinching: boolean
  space: boolean
  /** The item focused when Space went down; toggled on key-up. */
  spaceItem: ItemId | null
  press: PressRecord | null
  box: { pointerId: number; drag: SelectionBoxGesture } | null
  drag: { pointerId: number; press: DragPress; last?: PointerEvent } | null
  draw: { pointerId: number; press: DrawPress } | null
  wheelTimer: ReturnType<typeof setTimeout> | undefined
  wheelReason: ViewportChangeReason
  pointerDown: boolean
  /** Pointers pressed but not yet captured: captured once they move past 3px. */
  uncaptured: Map<number, Point>
}

type WheelInterpreter = ReturnType<typeof createWheelInterpreter>

// Pushes minZoom/maxZoom/panBounds (`{content, padding}` becomes a content-bounds thunk), the CSS transition timing reader, zoomLevels and insets into the viewport store
function useViewportStoreOptions(
  viewportStore: Engine["viewport"],
  store: Engine["store"],
  viewportRef: RefObject<HTMLDivElement>,
  options: {
    minZoom: number
    maxZoom: number
    panBounds: ViewportProps["panBounds"]
    zoomLevels: ZoomLevels | undefined
    insets: Insets
  },
): void {
  const { minZoom, maxZoom, panBounds, zoomLevels, insets } = options
  const { top, right, bottom, left } = insets
  useLayoutEffect(() => {
    viewportStore.setInsets({ top, right, bottom, left })
  }, [viewportStore, top, right, bottom, left])
  const panBoundsKey = panBounds ? JSON.stringify(panBounds) : ""
  const zoomLevelsKey = zoomLevels ? JSON.stringify(zoomLevels) : ""
  useLayoutEffect(() => {
    let bounds: (() => Rect | null) | null = null
    if (panBounds && "content" in panBounds) {
      const padding = numberOrDefault(panBounds.padding, "finite", 0, "")
      bounds = () => {
        const content: Rect | null = store.getContentBounds()
        return content ? inflateRect(content, padding, padding) : null
      }
    } else if (panBounds) {
      bounds = () => panBounds
    }
    viewportStore.setOptions({ minZoom, maxZoom, panBounds: bounds })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- panBounds is compared by its JSON key
  }, [viewportStore, store, minZoom, maxZoom, panBoundsKey])
  useLayoutEffect(() => {
    viewportStore.setOptions({
      cssTiming: () => {
        const element = viewportRef.current
        if (!element) return {}
        const style = getComputedStyle(element)
        return {
          duration: style.getPropertyValue("--diagram-transition-duration"),
          easing: style.getPropertyValue("--diagram-transition-easing"),
        }
      },
    })
  }, [viewportStore, viewportRef])
  useLayoutEffect(() => {
    viewportStore.setOptions({
      zoomLevels: zoomLevelsKey ? (JSON.parse(zoomLevelsKey) as ZoomLevels) : null,
    })
  }, [viewportStore, zoomLevelsKey])
}

// Registers the viewport element with the engine and keeps the store's size (and the culler's visible area) at the element's client size, through a ResizeObserver
function useViewportSize(engine: Engine, viewportRef: RefObject<HTMLDivElement>): void {
  const { viewport: viewportStore, culler } = engine
  const viewportElement: { current: HTMLElement | null } = engine.viewportElement
  useLayoutEffect(() => {
    const element = viewportRef.current
    if (!element) return
    viewportElement.current = element
    const measure = () => {
      const width = element.clientWidth
      const height = element.clientHeight
      viewportStore.setSize({ width, height })
      culler.setVisibleArea(viewportStore.getVisibleBounds())
    }
    measure()
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure)
    observer?.observe(element)
    return () => {
      observer?.disconnect()
      if (viewportElement.current === element) viewportElement.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the slot is the engine's own; the bundle's list
  }, [engine, viewportStore, culler, viewportRef])
}

// A non-passive wheel listener on the viewport, routed through the wheel interpreter: zooms around the pointer or pans, holds the 'wheel' interaction, and settles 150ms after the last event. Wheel events over an overlay (but not over the draw layer) are left alone
function useWheelGestures(
  engine: Engine,
  viewportRef: RefObject<HTMLDivElement>,
  gestures: GestureState,
  interpreter: WheelInterpreter,
  wheel: NonNullable<ViewportProps["wheel"]>,
): void {
  const { viewport: viewportStore, interaction } = engine
  const wheelMode = useEffectEvent(() => wheel)
  useLayoutEffect(() => {
    const element = viewportRef.current
    if (!element) return
    const onWheel = (event: WheelEvent) => {
      const target = event.target as Element | null
      if (
        target?.closest?.("[data-diagram-overlay]") &&
        !target.closest("[data-diagram-draw-layer]")
      )
        return
      event.preventDefault()
      if (gestures.wheelTimer === undefined) {
        const rect = element.getBoundingClientRect()
        gestures.origin = { x: rect.left, y: rect.top }
        interaction.set("wheel", true)
      }
      const action = interpreter.interpret(event, wheelMode(), event.timeStamp)
      if (action.kind === "zoom") {
        const around: Point = {
          x: event.clientX - gestures.origin.x,
          y: event.clientY - gestures.origin.y,
        }
        // the bundle passed the gesture as a third argument, which zoomBy ignores
        viewportStore.zoomBy(action.factor, around)
        gestures.wheelReason = action.gesture
      } else {
        // likewise a third "wheel" argument that panBy ignores
        viewportStore.panBy(action.dx, action.dy)
        gestures.wheelReason = "wheel"
      }
      clearTimeout(gestures.wheelTimer)
      gestures.wheelTimer = setTimeout(() => {
        gestures.wheelTimer = undefined
        viewportStore.settle(gestures.wheelReason)
        interaction.set("wheel", false)
      }, 150)
    }
    element.addEventListener("wheel", onWheel, { passive: false })
    return () => {
      element.removeEventListener("wheel", onWheel)
      clearTimeout(gestures.wheelTimer)
      gestures.wheelTimer = undefined
      interaction.set("wheel", false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- wheelMode is the effect event (stable); the bundle's list
  }, [viewportStore, interaction, viewportRef, gestures, interpreter])
}

// True when any registered Diagram.EdgeContent has `onPositionChange` (the editor's `moveContent` flag, for the shortcut list)
function anyContentMovable(contents: Engine["contents"]): boolean {
  for (const registrations of contents.values()) {
    for (const registration of registrations) {
      if (registration.props.current.onPositionChange) return true
    }
  }
  return false
}

// Diagram.Viewport. Reads the Root context and the Editor context to pick role group/application and the aria-description; inits the viewport store from `viewport`/`defaultViewport` (or {0,0,1}) on first render; a `useState` bag holds all gesture state (pan, pinch touches, Space-drag, press, selection box, drag claim, draw claim, wheel timer, uncaptured pointers); layout effects push minZoom/maxZoom/panBounds/zoomLevels/insets/css timing into the store, size it with a ResizeObserver, mirror the store to the content div's transform and `--diagram-zoom`/`data-zoom-level`, run defaultViewport='fit' once content bounds exist, and route a non-passive wheel listener through the wheel interpreter. Pointer handlers claim, in order: draw layer, path edit, content move, connect, edge move, node resize, node drag, then the selection box, then pan (by `panOn`: empty/edge/middle/space; touch: one finger pans, two pinch); pointer capture only after 3px. Pointer up applies click selection and focuses edge content labels. Key handler: `?` opens the shortcut help dialog, Alt+F10 enters the selection toolbar, then each editor feature's `key`/`nudge`/`tab`/deleteKey, then Tab out of the diagram (sentinel span trick), Esc up a level, Space toggles selection on key-up, Ctrl/Cmd+A, arrow spatial navigation, `E` cycles edges by angle, `]`/`[` follow outgoing/incoming, Enter into ports/children/content, and finally keyboard pan (50px, Shift 200px) / zoom (x1.2) / Ctrl+0 fit with announcements. Renders the backgrounds, content (with optional edge-handles layer when the editor has reconnect/editPath) and overlay slots the Root context exposes as ref setters.
export const Viewport = withRef<HTMLDivElement, ViewportProps>(
  "Diagram.Viewport",
  function Viewport({ ref, ...props }) {
    const {
      viewport,
      defaultViewport,
      onViewportChange,
      minZoom = 0.2,
      maxZoom = 2,
      panBounds,
      panOn,
      wheel = "auto",
      zoomLevels,
      insets,
      shortcuts,
      style,
      children,
      onPointerDown,
      onPointerMove,
      onPointerUp,
      onPointerCancel,
      onKeyDown,
      onKeyUp,
      onFocus,
      onBlur,
      onMouseDown,
      ...rest
    } = props
    const engine: Engine = useEngine("Diagram.Viewport")
    const editor = useContext(EditorContext)
    const editing = editor?.enabled === true
    const { viewport: viewportStore, store, culler, selection, focus } = engine
    const viewportRef = useRef<HTMLDivElement>(null)
    const contentRef = useRef<HTMLDivElement>(null)
    const mergedViewportRef = useMergedRefs(ref, viewportRef)
    const mergedContentRef = useMergedRefs(contentRef, engine.content.set)
    useDevCheck("Diagram.Viewport", rest)
    useState(() => {
      viewportStore.init(
        viewport ??
          (typeof defaultViewport === "object" ? defaultViewport : { x: 0, y: 0, zoom: 1 }),
      )
      return null
    })
    const [gestures] = useState<GestureState>(() => ({
      origin: { x: 0, y: 0 },
      pan: null,
      touches: new Map(),
      pinching: false,
      space: false,
      spaceItem: null,
      press: null,
      box: null,
      drag: null,
      draw: null,
      wheelTimer: undefined,
      wheelReason: "wheel",
      pointerDown: false,
      uncaptured: new Map(),
    }))
    const [helpOpen, setHelpOpen] = useState(false)

    // The shortcut list's source: what applies right now (messages, selection mode, toolbar, editor features, the app's own keys)
    const shortcutsStore = engine.shortcuts
    const shortcutsSourceSlot: { current: (() => ShortcutSource) | null } = shortcutsStore.source
    const shortcutsSource = (): ShortcutSource => ({
      messages:
        editing && editor ? editor.messages(engine.messages.current) : engine.messages.current,
      mode: selection.getMode(),
      selectionToolbar: engine.selectionToolbar.current !== null,
      editor:
        editing && editor ? { ...editor, moveContent: anyContentMovable(engine.contents) } : null,
      app: shortcuts,
    })
    useLayoutEffect(() => {
      shortcutsSourceSlot.current = shortcutsSource
      shortcutsStore.refresh()
    })
    useLayoutEffect(
      () => () => {
        shortcutsSourceSlot.current = null
        shortcutsStore.refresh()
      },
      // eslint-disable-next-line react-hooks/exhaustive-deps -- the slot is the store's own; the bundle's list
      [shortcutsStore],
    )

    const viewportIsTabStop: boolean = useSubscription(
      focus.subscribeAll,
      () => focus.getTabStop() === null,
    )
    const [wheelInterpreter] = useState<WheelInterpreter>(createWheelInterpreter)
    const normalizedInsets = normalizeInsets(insets)
    const hasInsets =
      normalizedInsets.top !== 0 ||
      normalizedInsets.right !== 0 ||
      normalizedInsets.bottom !== 0 ||
      normalizedInsets.left !== 0

    // A controlled `viewport` prop reaches the store when it changes
    const lastViewportProp = useRef<ViewportState | undefined>(viewport)
    const syncControlledViewport = useEffectEvent(() => {
      if (!viewport) return
      const previous = lastViewportProp.current
      lastViewportProp.current = viewport
      if (
        previous &&
        previous.x === viewport.x &&
        previous.y === viewport.y &&
        previous.zoom === viewport.zoom
      )
        return
      viewportStore.setExternal(viewport)
    })
    useLayoutEffect(
      () => syncControlledViewport(),
      // eslint-disable-next-line react-hooks/exhaustive-deps -- the effect event is stable; the effect runs per coordinate of the prop
      [viewportStore, viewport?.x, viewport?.y, viewport?.zoom],
    )

    useViewportStoreOptions(viewportStore, store, viewportRef, {
      minZoom,
      maxZoom,
      panBounds,
      zoomLevels,
      insets: normalizedInsets,
    })

    // Unmount: settle a pending wheel, end the selection box, the drag and the drawing
    const teardownGestures = useEffectEvent(() => {
      if (gestures.wheelTimer) viewportStore.settle(gestures.wheelReason)
      gestures.box?.drag.end(false)
      gestures.box = null
      endDrag(false)
      endDraw(null)
    })
    useLayoutEffect(() => () => viewportStore.stop(), [viewportStore])
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once, on unmount, through the effect event
    useLayoutEffect(() => () => teardownGestures(), [])

    useViewportSize(engine, viewportRef)

    const reportViewportChange = useEffectEvent(
      (next: ViewportState, reason: ViewportChangeReason) => onViewportChange?.(next, { reason }),
    )
    // Mirrors the store to the DOM: the content div's transform and will-change, `--diagram-zoom` (debounced 100ms while the zoom moves in small steps), `data-zoom-level`, the culler's visible area, a drag's replayed move; reports settled changes that are not the controlled prop's own
    useLayoutEffect(() => {
      let zoomVarTimer: ReturnType<typeof setTimeout> | undefined
      const element = viewportRef.current
      const content = contentRef.current
      if (!element || !content) return
      let zoom = NaN
      let writtenZoom = NaN
      const writeZoomVar = () => {
        clearTimeout(zoomVarTimer)
        writtenZoom = zoom
        const value = String(zoom)
        if (element.style.getPropertyValue("--diagram-zoom") !== value) {
          element.style.setProperty("--diagram-zoom", value)
        }
      }
      const apply = (state: ViewportState) => {
        content.style.transform = viewportTransformCss(state)
        const zoomChanged = state.zoom !== zoom
        content.style.willChange = zoomChanged ? "" : "transform"
        zoom = state.zoom
        if (zoomChanged) {
          const smallStep = Math.abs(Math.log(zoom / writtenZoom)) < Math.log(1.05)
          clearTimeout(zoomVarTimer)
          if (smallStep) zoomVarTimer = setTimeout(writeZoomVar, 100)
          else writeZoomVar()
        }
        culler.setVisibleArea(viewportStore.getVisibleBounds())
        if (gestures.drag?.last) gestures.drag.press.move(gestures.drag.last, true)
      }
      apply(viewportStore.get())
      const unsubscribe = viewportStore.subscribe(apply)
      const applyLevel = (level: string | null) => {
        if (level === null) delete element.dataset.zoomLevel
        else element.dataset.zoomLevel = level
      }
      applyLevel(viewportStore.getLevel())
      const unsubscribeLevel = viewportStore.subscribeLevel(applyLevel)
      const unsubscribeSettled = viewportStore.subscribeSettled(
        (state: ViewportState, details: { reason: ViewportChangeReason; external: boolean }) => {
          content.style.willChange = ""
          writeZoomVar()
          if (!details.external) reportViewportChange(state, details.reason)
        },
      )
      return () => {
        clearTimeout(zoomVarTimer)
        unsubscribe()
        unsubscribeLevel()
        unsubscribeSettled()
      }
      // eslint-disable-next-line react-hooks/exhaustive-deps -- reportViewportChange is the effect event (stable); the bundle's list
    }, [viewportStore, gestures, culler, viewportRef, contentRef])

    // defaultViewport='fit', once: now when the content has bounds, else as soon as it does (unless the viewport settled first)
    const fitsByDefault = defaultViewport === "fit" && !viewport
    const fitOnce = useEffectEvent(() => {
      if (!fitsByDefault) return
      const fit = () => viewportStore.fit(store.getContentBounds(), { transition: null })
      store.flush()
      if (store.getContentBounds()) {
        fit()
        return
      }
      let settled = false
      const unsubscribeSettled = viewportStore.subscribeSettled(() => {
        settled = true
      })
      const unsubscribe = store.subscribe(() => {
        if (!settled && store.getContentBounds()) {
          unsubscribe()
          fit()
        }
      })
      return () => {
        unsubscribeSettled()
        unsubscribe()
      }
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once, on mount, through the effect event
    useLayoutEffect(() => fitOnce(), [])

    useWheelGestures(engine, viewportRef, gestures, wheelInterpreter, wheel)

    // The engine's claim slots, typed by what the features put in them
    const { pathEdit, contentMove, connect, edgeMove, nodeResize, nodeDrag } = engine
    const selectionBox: { current: SelectionBoxClaim | null } = engine.selectionBox
    const drawLayer: { current: DrawHandle | null } = engine.draw
    const deleteKey: { current: DeleteKeyHandler | null } = engine.deleteKey
    const selectionToolbar: { current: SelectionToolbarEntry | null } = engine.selectionToolbar

    // A screen point relative to the viewport's origin taken at the gesture's start
    const relativeToOrigin = (point: Point): Point => ({
      x: point.x - gestures.origin.x,
      y: point.y - gestures.origin.y,
    })

    // A gesture starts: remembers the viewport's origin and the pointer as not yet captured
    function beginGesture(event: ReactPointerEvent<HTMLDivElement>): void {
      const rect = event.currentTarget.getBoundingClientRect()
      gestures.origin = { x: rect.left, y: rect.top }
      gestures.uncaptured.set(event.pointerId, { x: event.clientX, y: event.clientY })
    }

    // Offers a press on empty canvas to the selection box; true when it took it
    function claimSelectionBox(event: ReactPointerEvent<HTMLDivElement>): boolean {
      const box = selectionBox.current
      if (!box || !gestures.press || gestures.press.item !== null) return false
      const rect = event.currentTarget.getBoundingClientRect()
      const point: Point = { x: event.clientX - rect.left, y: event.clientY - rect.top }
      const drag = box.claim(event.nativeEvent, point)
      if (!drag) return false
      beginGesture(event)
      gestures.box = { pointerId: event.pointerId, drag }
      return true
    }

    function endDraw(event: PointerEvent | null): void {
      const draw = gestures.draw
      gestures.draw = null
      draw?.press.end(event)
    }

    function endSelectionBox(completed: boolean): void {
      const box = gestures.box
      gestures.box = null
      box?.drag.end(completed)
    }

    function endDrag(completed: boolean, event?: PointerEvent): void {
      const drag = gestures.drag
      gestures.drag = null
      drag?.press.end(completed, event)
    }

    // Click selection on pointer-up: nothing in mode 'none'; empty canvas clears (unless toggling); an item selects itself or its selectable ancestor
    function selectOnClick(item: ItemId | null, toggle: boolean): void {
      const mode = selection.getMode()
      if (mode === "none") return
      if (item === null) {
        if (!toggle) selection.request([], "pointer")
        return
      }
      const target: ItemId | undefined = selection.isSelectable(item)
        ? item
        : selectableAncestorOf(engine, item)
      if (target !== undefined) {
        selection.request(selectionAfterClick(selection.get(), target, toggle, mode), "pointer")
      }
    }

    // Ends the drawing, drag or selection box this pointer owns; false when it owns none
    function endClaimedGesture(event: ReactPointerEvent<HTMLDivElement>): boolean {
      const completed = event.type === "pointerup"
      if (gestures.draw?.pointerId === event.pointerId)
        endDraw(completed ? event.nativeEvent : null)
      else if (gestures.drag?.pointerId === event.pointerId) endDrag(completed, event.nativeEvent)
      else {
        if (gestures.box?.pointerId !== event.pointerId) return false
        endSelectionBox(completed)
      }
      gestures.touches.delete(event.pointerId)
      return true
    }

    // Pointer up and cancel: applies the click (selection, edge label focus), ends the claimed gesture, the pinch or the pan
    function handlePointerEnd(event: ReactPointerEvent<HTMLDivElement>): void {
      gestures.pointerDown = false
      gestures.uncaptured.delete(event.pointerId)
      const press = gestures.press
      if (press?.pointerId === event.pointerId) {
        gestures.press = null
        const dragOwnsClick =
          gestures.drag?.pointerId === event.pointerId && gestures.drag.press.ownsClick
        if (event.type === "pointerup" && !gestures.pinching && !dragOwnsClick) {
          if (press.label && press.item !== null) {
            engine.focusItem(press.item, { reveal: false, reason: "pointer" })
          }
          selectOnClick(press.item, press.toggle)
        }
      }
      if (endClaimedGesture(event)) return
      gestures.touches.delete(event.pointerId)
      if (gestures.pinching && gestures.touches.size < 2) {
        gestures.pinching = false
        gestures.pan = null
        viewportStore.settle("pinch")
        engine.interaction.set("pinch", false)
        return
      }
      if (gestures.pan?.pointerId === event.pointerId) {
        gestures.pan = null
        if (viewportRef.current) delete viewportRef.current.dataset.panning
        viewportStore.settle("drag")
        engine.interaction.set("pan", false)
      }
    }

    // Offers the press to the draw layer; true when it took it (the press is then no click)
    function claimDraw(event: ReactPointerEvent<HTMLDivElement>): boolean {
      const layer = drawLayer.current
      if (gestures.draw?.press.done) gestures.draw = null
      if (!layer || gestures.draw || gestures.touches.size > 0) return false
      const press = layer.claim(event.nativeEvent, event.currentTarget)
      if (!press) return false
      gestures.press = null
      const rect = event.currentTarget.getBoundingClientRect()
      gestures.origin = { x: rect.left, y: rect.top }
      if (event.pointerType === "touch") {
        gestures.touches.set(event.pointerId, { x: event.clientX, y: event.clientY })
      }
      gestures.draw = { pointerId: event.pointerId, press }
      return true
    }

    function startPan(event: ReactPointerEvent<HTMLDivElement>): void {
      gestures.pan = { pointerId: event.pointerId, last: { x: event.clientX, y: event.clientY } }
    }

    // A touch goes down: two fingers pinch (ending any box, drag, drawing or pan); one finger pans when the selection box does not take it and the press may pan
    function handleTouchDown(event: ReactPointerEvent<HTMLDivElement>, mayPan: boolean): void {
      gestures.touches.set(event.pointerId, { x: event.clientX, y: event.clientY })
      if (gestures.touches.size === 2) {
        beginGesture(event)
        endSelectionBox(false)
        endDrag(false, event.nativeEvent)
        endDraw(null)
        if (gestures.pan) {
          gestures.pan = null
          if (viewportRef.current) delete viewportRef.current.dataset.panning
          engine.interaction.set("pan", false)
        }
        gestures.pinching = true
      } else if (gestures.touches.size === 1 && !claimSelectionBox(event) && mayPan) {
        beginGesture(event)
        startPan(event)
      }
    }

    function handlePointerDown(event: ReactPointerEvent<HTMLDivElement>): void {
      gestures.pointerDown = true
      gestures.spaceItem = null
      if (claimDraw(event)) return
      const target = event.target as Element
      const itemElement = target.closest?.(ITEM_SELECTOR)
      const control: Element | null = pressKeepingControlAt(target, event.currentTarget)
      if (event.button !== 0 || gestures.space || gestures.touches.size !== 0) {
        gestures.press = null
      } else {
        const notOnControl = !control
        gestures.press = {
          pointerId: event.pointerId,
          start: { x: event.clientX, y: event.clientY },
          item: itemIdAt(target, event.currentTarget),
          toggle: event.shiftKey || event.metaKey || event.ctrlKey,
          label:
            notOnControl &&
            !!target.closest?.(
              "[data-diagram-edge-content], [data-diagram-edge-handle], [data-diagram-path-handles]",
            ),
        }
      }
      if (control) return
      const press: DragPress | null =
        pathEdit.current?.claim(event.nativeEvent, event.currentTarget) ??
        contentMove.current?.claim(event.nativeEvent, event.currentTarget) ??
        connect.current?.claim(event.nativeEvent, event.currentTarget) ??
        edgeMove.current?.claim(event.nativeEvent, event.currentTarget) ??
        nodeResize.current?.claim(event.nativeEvent, event.currentTarget) ??
        nodeDrag.current?.claim(event.nativeEvent, event.currentTarget) ??
        null
      if (press && gestures.press) {
        beginGesture(event)
        gestures.drag = { pointerId: event.pointerId, press }
      } else {
        press?.end(false)
      }
      const panTriggers: PanTrigger[] = panOn ?? ["empty", "edge", "middle", "space"]
      const mayPan =
        !itemElement?.hasAttribute("data-diagram-node") &&
        panTriggers.includes(itemElement ? "edge" : "empty")
      if (event.pointerType === "touch") {
        handleTouchDown(event, mayPan)
        return
      }
      if (gestures.drag || claimSelectionBox(event)) return
      const pans =
        (event.button === 0 && panTriggers.includes("space") && gestures.space) ||
        (event.button === 0 && mayPan) ||
        (event.button === 1 && panTriggers.includes("middle"))
      if (!pans) return
      if (event.button === 1) event.preventDefault()
      beginGesture(event)
      startPan(event)
      if (viewportRef.current) viewportRef.current.dataset.panning = ""
    }

    // A primary mouse press on an item (not on a control it keeps) focuses its selectable self or ancestor, without the browser's own focus move
    function handleMouseDown(event: ReactMouseEvent<HTMLDivElement>): void {
      if (event.button !== 0 || pressKeepingControlAt(event.target, event.currentTarget)) return
      const id: ItemId | null = itemOrPortIdAt(event.target, event.currentTarget)
      const target: ItemId | undefined = id === null ? undefined : selectableAncestorOf(engine, id)
      if (target !== undefined) {
        event.preventDefault()
        engine.focusItem(target, { reveal: false, reason: "pointer" })
      }
    }

    function handlePointerMove(event: ReactPointerEvent<HTMLDivElement>): void {
      const uncaptured = gestures.uncaptured.get(event.pointerId)
      if (
        uncaptured &&
        Math.hypot(event.clientX - uncaptured.x, event.clientY - uncaptured.y) > 3
      ) {
        gestures.uncaptured.delete(event.pointerId)
        try {
          event.currentTarget.setPointerCapture?.(event.pointerId)
        } catch {
          // the pointer may be gone already
        }
      }
      const press = gestures.press
      if (
        press?.pointerId === event.pointerId &&
        Math.hypot(event.clientX - press.start.x, event.clientY - press.start.y) > 3
      ) {
        gestures.press = null
      }
      if (gestures.draw?.pointerId === event.pointerId) {
        gestures.draw.press.move(event.nativeEvent)
        return
      }
      if (gestures.drag?.pointerId === event.pointerId) {
        gestures.drag.last = event.nativeEvent
        gestures.drag.press.move(event.nativeEvent)
        return
      }
      if (gestures.box?.pointerId === event.pointerId) {
        gestures.box.drag.move(relativeToOrigin({ x: event.clientX, y: event.clientY }))
        return
      }
      if (gestures.pinching && gestures.touches.has(event.pointerId)) {
        const pointerIds = [...gestures.touches.keys()]
        const before = pointerIds.map((id) => gestures.touches.get(id))
        gestures.touches.set(event.pointerId, { x: event.clientX, y: event.clientY })
        const after = pointerIds.map((id) => gestures.touches.get(id))
        const [before1, before2] = before
        const [after1, after2] = after
        if (before1 && before2 && after1 && after2) {
          engine.interaction.set("pinch", true)
          viewportStore.pinch(
            [relativeToOrigin(before1), relativeToOrigin(before2)],
            [relativeToOrigin(after1), relativeToOrigin(after2)],
          )
        }
        return
      }
      if (gestures.touches.has(event.pointerId)) {
        gestures.touches.set(event.pointerId, { x: event.clientX, y: event.clientY })
      }
      const pan = gestures.pan
      if (pan && pan.pointerId === event.pointerId) {
        if (event.clientX !== pan.last.x || event.clientY !== pan.last.y) {
          engine.interaction.set("pan", true)
        }
        viewportStore.panBy(event.clientX - pan.last.x, event.clientY - pan.last.y)
        pan.last = { x: event.clientX, y: event.clientY }
      }
    }

    // Tab (no modifier) on the viewport, or inside an enabled editor on an item: leaves the diagram for the page's next (previous) control; when the browser cannot be handed one, the sentinel trick lets it decide
    function handleTabOut(event: ReactKeyboardEvent<HTMLDivElement>): boolean {
      if (event.key !== "Tab" || event.ctrlKey || event.metaKey || event.altKey) return false
      const viewportElement = event.currentTarget
      if (
        event.target !== viewportElement &&
        !(editing && isItemOrContainer(event.target, viewportElement))
      )
        return false
      const next = nextTabbableOutside(viewportElement, event.shiftKey, engine.contains)
      next?.focus()
      if (!next || document.activeElement !== next) {
        handFocusOutside(viewportElement, event.shiftKey)
        return false
      }
      event.preventDefault()
      return true
    }

    // Escape on an item or inside one: up a level (content to its item, a port to its node, a nested node to its parent, an edge to the node it was reached from), selecting what it lands on when nothing is selected; at the top with nothing selected, the viewport itself
    function handleEscapeUp(event: ReactKeyboardEvent<HTMLDivElement>): boolean {
      let destination: ItemId | undefined
      if (event.key !== "Escape" || event.target === event.currentTarget) return false
      const id: ItemId | null = itemOrPortIdAt(event.target, event.currentTarget)
      if (id === null) return false
      let selectOnlyWhenEmpty: boolean | null = true
      if (isItemOrContainer(event.target, event.currentTarget)) {
        if (store.getEdge(id)) {
          destination = focus.originOf(id)
          selectOnlyWhenEmpty = null
        } else {
          const port = store.getPort(id)
          destination = port?.node ?? store.getNode(id)?.parentId
          selectOnlyWhenEmpty = !!port
        }
      } else {
        destination = id
      }
      if (destination === undefined) {
        if (selection.getMode() === "none" || !(selection.get().length > 0)) {
          event.preventDefault()
          event.currentTarget.focus({ preventScroll: true })
          return true
        }
        return false
      }
      event.preventDefault()
      if (selectOnlyWhenEmpty !== null)
        selectByKeyboard(engine, destination, false, selectOnlyWhenEmpty)
      engine.focusItem(destination, { reason: "keyboard" })
      return true
    }

    // Space (held, on an item), Ctrl/Cmd+A, and Escape with a selection
    function handleSelectionKeys(event: ReactKeyboardEvent<HTMLDivElement>): boolean {
      if (!isItemOrContainer(event.target, event.currentTarget)) return false
      const mode = selection.getMode()
      const id: ItemId | null =
        event.target === event.currentTarget
          ? null
          : itemOrPortIdAt(event.target, event.currentTarget)
      if (event.key === " " && id !== null) {
        event.preventDefault()
        gestures.space = true
        if (!event.repeat) gestures.spaceItem = id
        return true
      }
      if (
        (event.key === "a" || event.key === "A") &&
        (event.ctrlKey || event.metaKey) &&
        !event.altKey
      ) {
        event.preventDefault()
        store.flush()
        const current: ItemId[] = selection.get()
        const all: ItemId[] = store.itemIds()
        const isSelectable: (id: ItemId) => boolean = selection.isSelectable
        const next =
          mode !== "multiple" ? current : uniqueIds([...current, ...all.filter(isSelectable)])
        selection.request(next, "keyboard")
        return true
      }
      if (event.key === "Escape" && mode !== "none" && selection.get().length > 0) {
        selection.request([], "keyboard")
        return true
      }
      return false
    }

    // Arrows (spatial navigation), E / Shift+E (edges by angle), ] / [ (follow a connection), Enter (into an edge's controls, a node's ports or children, or its content)
    function handleNavigationKeys(event: ReactKeyboardEvent<HTMLDivElement>): boolean {
      if (
        event.altKey ||
        !isItemOrContainer(event.target, event.currentTarget) ||
        engine.interaction.editing()
      )
        return false
      const { messages } = engine
      const direction: Direction | undefined = ARROW_KEY_DIRECTIONS[event.key]
      const key = event.key.toLowerCase()
      const isNavigationKey =
        direction !== undefined || key === "e" || key === "]" || key === "[" || key === "enter"
      const withModifier = event.ctrlKey || event.metaKey
      if (!isNavigationKey || (direction === undefined && withModifier)) return false
      const selects = direction !== undefined
      store.flush()
      if (event.target === event.currentTarget) {
        const tabStop: ItemId | null = focus.getTabStop()
        if (!(key === "enter" || (direction !== undefined && withModifier)) || tabStop === null)
          return false
        event.preventDefault()
        if (selects) selectByKeyboard(engine, tabStop, event.shiftKey, false)
        engine.focusItem(tabStop, { reason: "keyboard" })
        return true
      }
      const id: ItemId | null = itemOrPortIdAt(event.target, event.currentTarget)
      if (id === null) return false
      const edge = store.getEdge(id)
      // From an edge, arrows move as if from the node or port it was reached from; an edge with two free ends stands for itself
      const origin: ItemId | undefined = edge
        ? (focus.originOf(id) ?? (freeEdgeMidpoint(store, id) ? id : undefined))
        : id
      if (origin === undefined) return false
      if (direction !== undefined) {
        event.preventDefault()
        const target = nearestNavigationTarget(
          store,
          origin,
          direction,
          isSelectableOrInSelectable(engine),
        )
        if (target === null) {
          engine.announce("navigation", messages.current.noNodeInDirection(direction))
        } else {
          if (selects) selectByKeyboard(engine, target, event.shiftKey, false)
          engine.focusItem(target, { reason: "keyboard" })
        }
        return true
      }
      if (key === "e") {
        event.preventDefault()
        const nextEdge = nextEdgeByAngle(store, origin, edge ? id : null, event.shiftKey)
        if (nextEdge !== null) engine.focusItem(nextEdge, { from: origin, reason: "keyboard" })
        return true
      }
      if (key === "]" || key === "[") {
        event.preventDefault()
        const kind = key === "]" ? "outgoing" : "incoming"
        const end: ItemId | null = edge
          ? kind === "outgoing"
            ? (edge.toPort ?? edge.to)
            : (edge.fromPort ?? edge.from)
          : followConnection(store, origin, kind)
        if (end !== null && (store.getNode(end) || store.getPort(end))) {
          engine.focusItem(end, { reason: "keyboard" })
        } else {
          engine.announce("navigation", messages.current.noConnection(kind))
        }
        return true
      }
      if (edge) {
        const control = edgeContentControlOf(event.currentTarget, id)
        if (!control) return false
        event.preventDefault()
        control.focus()
        return true
      }
      if (store.getPort(id)) return false
      const inner = firstPortOrChildOf(store, id)
      if (inner !== null) {
        event.preventDefault()
        selectByKeyboard(engine, inner, false, false)
        engine.focusItem(inner, { reason: "keyboard" })
        return true
      }
      const control = firstNodeControlOf(event.target as Element)
      if (!control) return false
      event.preventDefault()
      control.focus()
      return true
    }

    function handleKeyDown(event: ReactKeyboardEvent<HTMLDivElement>): void {
      if (
        event.key === "?" &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey &&
        isItemOrContainer(event.target, event.currentTarget)
      ) {
        event.preventDefault()
        setHelpOpen(true)
        return
      }
      if (event.key === "F10" && event.altKey && !event.ctrlKey && !event.metaKey) {
        if (selectionToolbar.current?.enter(event.target as HTMLElement | null))
          event.preventDefault()
        return
      }
      const native = event.nativeEvent
      const viewportElement = event.currentTarget
      if (
        edgeMove.current?.key(native, viewportElement) ||
        pathEdit.current?.key(native, viewportElement) ||
        contentMove.current?.key(native, viewportElement) ||
        connect.current?.key(native, viewportElement) ||
        nodeResize.current?.key(native, viewportElement) ||
        nodeDrag.current?.key(native, viewportElement) ||
        edgeMove.current?.nudge?.(native, viewportElement) ||
        nodeDrag.current?.nudge?.(native, viewportElement) ||
        deleteKey.current?.(native, viewportElement) ||
        nodeDrag.current?.tab?.(native, viewportElement) ||
        handleTabOut(event) ||
        handleEscapeUp(event) ||
        handleSelectionKeys(event) ||
        handleNavigationKeys(event)
      )
        return
      if (event.key === " ") {
        gestures.space = true
        if (event.target === event.currentTarget) event.preventDefault()
        return
      }
      const action = viewportKeyAction(native)
      if (!action || (action.kind === "pan" && event.target !== event.currentTarget)) return
      event.preventDefault()
      const { messages } = engine
      if (action.kind === "pan") {
        viewportStore.panBy(action.dx, action.dy)
        viewportStore.settle("keyboard")
        const direction: Direction | undefined = ARROW_KEY_DIRECTIONS[event.key]
        if (direction) engine.announce("viewport", messages.current.panned(direction))
        return
      }
      if (action.kind === "zoom") {
        viewportStore.zoomTo(viewportStore.getTarget().zoom * action.factor, { reason: "keyboard" })
      } else {
        store.flush()
        viewportStore.fit(store.getContentBounds(), { reason: "keyboard" })
      }
      const percent = Math.round(100 * viewportStore.getTarget().zoom)
      engine.announce("viewport", messages.current.zoomed(percent))
    }

    // Space comes up: toggles the item it went down on, when it is still focused and selectable (never a port)
    function handleKeyUp(event: ReactKeyboardEvent<HTMLDivElement>): void {
      if (event.key !== " ") return
      gestures.space = false
      const item = gestures.spaceItem
      gestures.spaceItem = null
      if (
        item !== null &&
        focus.getFocused() === item &&
        !store.getPort(item) &&
        selection.isSelectable(item)
      ) {
        selection.request(toggleInSelection(selection.get(), item, selection.getMode()), "keyboard")
      }
    }

    // Focus inside the viewport: undoes any scroll the browser did, tells the focus store what has focus (an item, content inside one, or the viewport itself) and reveals a newly focused item unless a pointer or a landing is at work
    function handleFocus(event: ReactFocusEvent<HTMLDivElement>): void {
      const viewportElement = event.currentTarget
      if (viewportElement.scrollLeft !== 0) viewportElement.scrollLeft = 0
      if (viewportElement.scrollTop !== 0) viewportElement.scrollTop = 0
      const id: ItemId | null =
        event.target === viewportElement ? null : itemOrPortIdAt(event.target, viewportElement)
      const changed = id !== focus.getFocused()
      focus.setFocused(id, {
        content: !isItemOrContainer(event.target, viewportElement),
        viewport: event.target === viewportElement,
      })
      if (id === null || !changed || gestures.pointerDown || engine.landing.current) return
      engine.reveal(id)
    }

    // Blur: releases Space, tells each feature, and clears the focused item when focus leaves the diagram (or leaves the viewport element itself)
    function handleBlur(event: ReactFocusEvent<HTMLDivElement>): void {
      gestures.space = false
      gestures.spaceItem = null
      nodeDrag.current?.blur(event.target, event.relatedTarget)
      nodeResize.current?.blur(event.target, event.relatedTarget)
      connect.current?.blur(event.target, event.relatedTarget)
      pathEdit.current?.blur(event.target, event.relatedTarget)
      contentMove.current?.blur(event.target, event.relatedTarget)
      edgeMove.current?.blur(event.target, event.relatedTarget)
      if (engine.contains(event.relatedTarget)) {
        if (event.target === event.currentTarget) focus.setFocused(null)
        return
      }
      focus.setFocused(null)
    }

    const current: ViewportState = viewportStore.get()
    const viewportStyle = {
      position: "relative",
      overflow: "hidden",
      touchAction: "none",
      ...style,
      "--diagram-zoom": current.zoom,
    } as CSSProperties
    return (
      <Fragment>
        <div
          ref={mergedViewportRef}
          role={editing ? "application" : "group"}
          aria-roledescription="diagram"
          aria-description={
            editing
              ? engine.messages.current.helpHint
              : `${engine.messages.current.readOnly} ${engine.messages.current.helpHint}`
          }
          data-readonly={editing ? undefined : ""}
          tabIndex={viewportIsTabStop ? 0 : -1}
          data-diagram-viewport=""
          data-zoom-level={viewportStore.getLevel() ?? undefined}
          data-insets={hasInsets ? "" : undefined}
          {...rest}
          style={viewportStyle}
          onPointerDown={chainHandler(onPointerDown, handlePointerDown)}
          onMouseDown={chainHandler(onMouseDown, handleMouseDown)}
          onPointerMove={chainHandler(onPointerMove, handlePointerMove)}
          onPointerUp={chainHandler(onPointerUp, handlePointerEnd)}
          onPointerCancel={chainHandler(onPointerCancel, handlePointerEnd)}
          onKeyDown={chainHandler(onKeyDown, handleKeyDown)}
          onKeyUp={chainHandler(onKeyUp, handleKeyUp)}
          onFocus={chainHandler(onFocus, handleFocus)}
          onBlur={chainHandler(onBlur, handleBlur)}
        >
          <div
            ref={engine.background.set}
            aria-hidden="true"
            data-diagram-backgrounds=""
            style={{ position: "absolute", inset: 0, overflow: "hidden", pointerEvents: "none" }}
          />
          <div
            ref={mergedContentRef}
            data-diagram-content=""
            style={{
              position: "absolute",
              left: 0,
              top: 0,
              transformOrigin: "0 0",
              transform: viewportTransformCss(current),
            }}
          >
            <InsideViewportContext.Provider value={true}>{children}</InsideViewportContext.Provider>
            {editing && (editor?.reconnect || editor?.editPath) ? (
              <div
                ref={engine.edgeHandles.set}
                data-diagram-edge-handles=""
                style={{ position: "absolute", left: 0, top: 0, zIndex: 0x7fffffff }}
              />
            ) : null}
          </div>
          <div
            ref={engine.overlay.set}
            data-diagram-overlay=""
            style={{ position: "absolute", inset: 0, overflow: "hidden", pointerEvents: "none" }}
          />
        </div>
        {helpOpen ? (
          <ShortcutHelpDialog
            messages={engine.messages.current}
            store={engine.shortcuts}
            onClose={() => setHelpOpen(false)}
          />
        ) : null}
      </Fragment>
    )
  },
)
