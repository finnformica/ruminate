// Ported from diagram-ui's docs-site bundle (module 25461). See README.md.
import {
  createContext,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentPropsWithoutRef,
  type FocusEvent,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type RefObject,
} from "react"
import { createPortal } from "react-dom"
import { useEffectEvent } from "../compat/use-effect-event"
import { withRef } from "../compat/with-ref"
import { nextFrame } from "../editor/editor-dom-utils"
import { InsideViewportContext, KEYBOARD_MOVE_INTERACTION, useEngine } from "../engine/contexts"
import { boundsOfItems } from "../engine/item-bounds"
import { useDevCheck, useMergedRefs, useMountEffect, useSubscription } from "../engine/react-utils"
import type { Engine } from "../engine/types"
import { unionOfRects } from "../motion/geometry"
import type { ItemId, Rect, ToolbarOpenReason } from "../types"
import { numberOrDefault } from "../util/number-guards"
import { edgeContentBoxes } from "./edge-cutout"
import { itemIdAt } from "./item-selectors"
import {
  ToolbarContext,
  renderToolbarButton,
  renderToolbarSeparator,
  useToolbarRovingFocus,
  type ToolbarButtonProps,
  type ToolbarSeparatorProps,
} from "./toolbar"

export type ToolbarSide = "top" | "right" | "bottom" | "left"
export type ToolbarAlign = "start" | "center" | "end"

/**
 * A toolbar that floats beside the selection. Render it inside `Diagram.Viewport`; it portals
 * into a screen-space layer over the canvas (or, inside `SelectionToolbar.Portal`, into its
 * container), so it keeps its size at any zoom and follows pan, zoom and moving nodes without
 * re-rendering.
 */
export interface SelectionToolbarRootProps extends ComponentPropsWithoutRef<"div"> {
  /** Shown or hidden, when you control it. The library still proposes changes through `onOpenChange`. */
  open?: boolean
  /**
   * Whether it starts open when uncontrolled. Uncontrolled, it opens whenever the selection is
   * non-empty or changes, hides while something is dragged with the pointer, resized, connected
   * or drawn, and closes on `Esc`.
   * @default true
   */
  defaultOpen?: boolean
  /** Called when the toolbar would open or close, with why. */
  onOpenChange?: (open: boolean, details: { reason: ToolbarOpenReason }) => void
  /**
   * What it sits beside: the box around every selected node and edge, the focused item, or the
   * item with this id.
   * @default 'selection'
   */
  anchor?: "selection" | "focused" | ItemId
  /** The side of the anchor it prefers; it flips to the other side when there's no room. @default 'top' */
  side?: ToolbarSide
  /** Where along that side. @default 'center' */
  align?: ToolbarAlign
  /** Gap between the anchor and the toolbar, in screen pixels. @default 8 */
  sideOffset?: number
  /** Moves it along its side: from the start, or inwards from the end. @default 0 */
  alignOffset?: number
  /** How close to the edges of its boundary it may go before it flips or shifts. @default 8 */
  collisionPadding?: number
  /**
   * The elements the toolbar stays inside, instead of the viewport's open area. It flips, shifts
   * and hides against the box they share (their intersection), less `collisionPadding`. `null`
   * entries are ignored; none (the default) means the open area.
   */
  collisionBoundary?: Element | null | Array<Element | null>
}

/** Renders the selection toolbar somewhere else in the document, as Radix's `Popover.Portal` does. */
export interface SelectionToolbarPortalProps {
  /** Where to render the toolbar: an element or a fragment. Without one, or with `null`, `document.body`. */
  container?: Element | DocumentFragment | null
  /** The `SelectionToolbar.Root`. */
  children?: ReactNode
}

/** Any control in the selection toolbar; use `asChild` for your own buttons, toggles or links. */
export type SelectionToolbarButtonProps = ToolbarButtonProps

/** A line between groups of controls: `role="separator"`, vertical in the horizontal toolbar. */
export type SelectionToolbarSeparatorProps = ToolbarSeparatorProps

/** The placement options the positioning effect reads. */
interface ToolbarPlacement {
  anchor: "selection" | "focused" | ItemId
  side: ToolbarSide
  align: ToolbarAlign
  sideOffset: number
  alignOffset: number
  collisionPadding: number
}

/** A boundary the toolbar stays inside; the viewport's open area may omit its origin. */
interface BoundaryArea {
  x?: number
  y?: number
  width: number
  height: number
}

/** Where focus goes back to when the toolbar closes: the item under the element that opened it, or the element. */
interface ReturnFocusTarget {
  id: ItemId | null
  element: HTMLElement | null
}

/** What `engine.selectionToolbar.current` holds: Alt+F10's way in. */
export interface SelectionToolbarEntry {
  /** Opens the toolbar (when the selection is not empty) and moves focus into it; false when it cannot. */
  enter(from: HTMLElement | null): boolean
}

// top<->bottom, left<->right, for flipping the selection toolbar's side on collision
const OPPOSITE_SIDE: Record<ToolbarSide, ToolbarSide> = {
  top: "bottom",
  bottom: "top",
  left: "right",
  right: "left",
}

// Free space beyond a side of the anchor rect inside the boundary rect, less sideOffset and collisionPadding
function sideRoomFor(
  anchor: Rect,
  boundary: BoundaryArea,
  side: ToolbarSide,
  sideOffset: number,
  collisionPadding: number,
): number {
  const boundaryX = boundary.x ?? 0
  const boundaryY = boundary.y ?? 0
  switch (side) {
    case "top":
      return anchor.y - sideOffset - collisionPadding - boundaryY
    case "bottom":
      return (
        boundaryY + boundary.height - collisionPadding - (anchor.y + anchor.height + sideOffset)
      )
    case "left":
      return anchor.x - sideOffset - collisionPadding - boundaryX
    case "right":
      return boundaryX + boundary.width - collisionPadding - (anchor.x + anchor.width + sideOffset)
  }
}

// The toolbar's start along the side axis: beyond the anchor's side by sideOffset (and its own size on top/left)
function sideStartFor(
  anchor: Rect,
  size: { width: number; height: number },
  side: ToolbarSide,
  sideOffset: number,
): number {
  switch (side) {
    case "top":
      return anchor.y - sideOffset - size.height
    case "bottom":
      return anchor.y + anchor.height + sideOffset
    case "left":
      return anchor.x - sideOffset - size.width
    case "right":
      return anchor.x + anchor.width + sideOffset
  }
}

// Places the toolbar beside the anchor: flips the side when the other has more room, aligns along it and shifts to stay inside the boundary
function placeToolbar(
  anchor: Rect,
  size: { width: number; height: number },
  boundary: BoundaryArea,
  options: Omit<ToolbarPlacement, "anchor">,
): { x: number; y: number; side: ToolbarSide; align: ToolbarAlign } {
  const { align, sideOffset, alignOffset, collisionPadding } = options
  const vertical = options.side === "top" || options.side === "bottom"
  const sizeAcross = vertical ? size.height : size.width
  let side = options.side
  const room = sideRoomFor(anchor, boundary, side, sideOffset, collisionPadding)
  if (
    room < sizeAcross &&
    sideRoomFor(anchor, boundary, OPPOSITE_SIDE[side], sideOffset, collisionPadding) > room
  ) {
    side = OPPOSITE_SIDE[side]
  }
  const [anchorStart, anchorLength, sizeAlong, boundaryStart, boundaryLength] = vertical
    ? [anchor.x, anchor.width, size.width, boundary.x ?? 0, boundary.width]
    : [anchor.y, anchor.height, size.height, boundary.y ?? 0, boundary.height]
  let along = anchorStart + (anchorLength - sizeAlong) / 2 + alignOffset
  if (align === "start") along = anchorStart + alignOffset
  else if (align === "end") along = anchorStart + anchorLength - sizeAlong - alignOffset
  along = Math.max(
    boundaryStart + collisionPadding,
    Math.min(along, boundaryStart + boundaryLength - collisionPadding - sizeAlong),
  )
  const across = sideStartFor(anchor, size, side, sideOffset)
  return vertical ? { x: along, y: across, side, align } : { x: across, y: along, side, align }
}

// The box the rects share; null when they share none
function intersectionOfRects(rects: Rect[]): Rect | null {
  if (rects.length === 0) return null
  let left = -Infinity
  let top = -Infinity
  let right = Infinity
  let bottom = Infinity
  for (const rect of rects) {
    left = Math.max(left, rect.x)
    top = Math.max(top, rect.y)
    right = Math.min(right, rect.x + rect.width)
    bottom = Math.min(bottom, rect.y + rect.height)
  }
  return right <= left || bottom <= top
    ? null
    : { x: left, y: top, width: right - left, height: bottom - top }
}

// Keeps one array identity for the collision boundary elements while they are the same (state set during render)
function useStableElementList(
  boundary: Element | null | Array<Element | null> | undefined,
): Element[] {
  const next = (Array.isArray(boundary) ? boundary : [boundary]).filter(
    (element): element is Element => element != null,
  )
  const [current, setCurrent] = useState(next)
  if (
    current.length === next.length &&
    current.every((element, index) => element === next[index])
  ) {
    return current
  }
  setCurrent(next)
  return next
}

// The open state as proposed: `isOpen()` reads the latest proposal until the prop or state catches up, `propose` reports a change once
function useProposedOpen(
  open: boolean,
  onChange: (open: boolean, reason: ToolbarOpenReason) => void,
): { isOpen: () => boolean; propose: (open: boolean, reason: ToolbarOpenReason) => void } {
  const pending = useRef<{ open: boolean } | null>(null)
  const [committed, setCommitted] = useState<{ open: boolean } | null>(null)
  useLayoutEffect(() => {
    if (pending.current === committed) pending.current = null
  }, [committed])
  const isOpen = () => pending.current?.open ?? open
  return {
    isOpen,
    propose(nextOpen, reason) {
      if (nextOpen === isOpen()) return
      const proposal = { open: nextOpen }
      pending.current = proposal
      setCommitted(proposal)
      onChange(nextOpen, reason)
    },
  }
}

// Keeps the toolbar mounted through its exit animation: true while open, and after closing until `animationend`/`animationcancel` (or at once without one)
function usePresence(open: boolean, elementRef: RefObject<HTMLElement>): boolean {
  const [present, setPresent] = useState(open)
  if (open && !present) setPresent(true)
  useLayoutEffect(() => {
    if (open) return
    const element = elementRef.current
    const animationName =
      element && typeof getComputedStyle === "function"
        ? getComputedStyle(element).animationName
        : ""
    if (!element || !animationName || animationName === "none") {
      setPresent(false)
      return
    }
    const onAnimationEnd = (event: AnimationEvent) => {
      if (event.target === element) setPresent(false)
    }
    element.addEventListener("animationend", onAnimationEnd)
    element.addEventListener("animationcancel", onAnimationEnd)
    return () => {
      element.removeEventListener("animationend", onAnimationEnd)
      element.removeEventListener("animationcancel", onAnimationEnd)
    }
  }, [open, elementRef])
  return open || present
}

// Proposes open/closed from the selection (non-empty opens, empty closes) and from interactions that hide the toolbar (closing while one runs, reopening after)
function useSelectionDrivenOpen(
  engine: Engine,
  isOpen: () => boolean,
  propose: (open: boolean, reason: ToolbarOpenReason) => void,
) {
  const { selection, interaction } = engine
  const closedByInteraction = useRef(false)
  const onSelection = useEffectEvent((details: { ids: ItemId[] }) => {
    closedByInteraction.current = false
    if (details.ids.length === 0) propose(false, "cleared")
    else if (!interaction.hidesToolbar()) propose(true, "selection")
  })
  const onHidesToolbar = useEffectEvent((hides: boolean) => {
    if (hides) {
      if (isOpen()) {
        closedByInteraction.current = true
        propose(false, "interaction")
      }
    } else if (closedByInteraction.current) {
      closedByInteraction.current = false
      if (selection.get().length > 0) propose(true, "interaction")
    }
  })
  useLayoutEffect(() => {
    let hides: boolean = interaction.hidesToolbar()
    const unsubscribeSelection = selection.subscribeAll(onSelection)
    const unsubscribeInteraction = interaction.subscribe(() => {
      const next: boolean = interaction.hidesToolbar()
      if (next !== hides) {
        hides = next
        onHidesToolbar(next)
      }
    })
    return () => {
      unsubscribeSelection()
      unsubscribeInteraction()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- onSelection and onHidesToolbar are stable useEffectEvents
  }, [selection, interaction])
}

// Forwards wheel events over the toolbar to the viewport while a wheel interaction is allowed, so the canvas zooms and pans under it
function useWheelForwarding(
  engine: Engine,
  elementRef: RefObject<HTMLElement>,
  present: boolean,
  overlayElement: HTMLElement | null,
) {
  const { interaction, viewportElement } = engine
  useLayoutEffect(() => {
    const element = elementRef.current
    if (!present || !element) return
    const onWheel = (event: WheelEvent) => {
      const viewport = viewportElement.current
      if (viewport && interaction.has("wheel")) {
        event.preventDefault()
        event.stopPropagation()
        viewport.dispatchEvent(new WheelEvent("wheel", event))
      }
    }
    element.addEventListener("wheel", onWheel, { passive: false })
    return () => element.removeEventListener("wheel", onWheel)
  }, [elementRef, present, overlayElement, interaction, viewportElement])
}

// Positions the toolbar outside React: measures the anchor (selection, focused item or an id, with edge contents), flips/aligns/shifts it in the boundary, hides it with data-anchor-hidden when the anchor is out of the boundary, and follows selection, store, motion, edges, viewport, insets, contents, resizes and (portalled) page scroll
function useToolbarPlacement(
  engine: Engine,
  elementRef: RefObject<HTMLElement>,
  present: boolean,
  overlayElement: HTMLElement | null,
  placement: ToolbarPlacement,
  portalled: boolean,
  boundaries: Element[],
  returnFocus: () => void,
) {
  const { selection, store, motion, edges, focus, viewport, overlay, viewportElement } = engine
  const { contents, contentChanged, interaction } = engine
  const { anchor, side, align, sideOffset, alignOffset, collisionPadding } = placement
  const onAnchorHidden = useEffectEvent(returnFocus)
  useLayoutEffect(() => {
    const element = elementRef.current
    const overlayNode: HTMLElement | null = overlay.get()
    if (!present || !element || !overlayNode) return
    let anchorRect: Rect | null = null
    const size = { width: element.offsetWidth, height: element.offsetHeight }
    // Portalled: the viewport's offset from the toolbar's fixed-position origin
    const originOffset = { x: 0, y: 0 }
    let originElement: HTMLDivElement | null = null
    if (portalled) {
      originElement = document.createElement("div")
      originElement.setAttribute("aria-hidden", "true")
      originElement.setAttribute("data-diagram-origin", "")
      originElement.style.cssText =
        "position:fixed;left:0;top:0;width:0;height:0;margin:0;padding:0;border:0;visibility:hidden;pointer-events:none"
      element.after(originElement)
    }
    const hasBoundaries = boundaries.length > 0
    let boundaryRect: Rect | null = null
    // Measures the origin offset and the boundaries' intersection, relative to the viewport's content box
    const measure = () => {
      const viewportNode = viewportElement.current
      if (!viewportNode || !(originElement || hasBoundaries)) return
      const viewportBox = viewportNode.getBoundingClientRect()
      const contentLeft = viewportBox.left + viewportNode.clientLeft
      const contentTop = viewportBox.top + viewportNode.clientTop
      if (originElement) {
        const originBox = originElement.getBoundingClientRect()
        originOffset.x = contentLeft - originBox.left
        originOffset.y = contentTop - originBox.top
      }
      if (!hasBoundaries) return
      const rects: Rect[] = boundaries.map((boundary) => {
        const box = boundary.getBoundingClientRect()
        return {
          x: box.left - contentLeft,
          y: box.top - contentTop,
          width: box.width,
          height: box.height,
        }
      })
      if (!portalled) {
        rects.push({
          x: 0,
          y: 0,
          width: viewportNode.clientWidth,
          height: viewportNode.clientHeight,
        })
      }
      boundaryRect = intersectionOfRects(rects)
    }
    // A press on the toolbar during a keyboard move holds the placement until the pointer lifts
    let pointerHeld = false
    const onPointerUp = () => {
      setTimeout(() => {
        pointerHeld = false
        if (!disposed) position()
      })
    }
    const listeners = new AbortController()
    element.addEventListener(
      "pointerdown",
      () => {
        if (!pointerHeld && interaction.has(KEYBOARD_MOVE_INTERACTION)) {
          pointerHeld = true
          for (const type of ["pointerup", "pointercancel"]) {
            window.addEventListener(type, onPointerUp, {
              capture: true,
              once: true,
              signal: listeners.signal,
            })
          }
        }
      },
      { capture: true, signal: listeners.signal },
    )
    const position = () => {
      if (pointerHeld) return
      const view = viewport.get()
      const anchorOnScreen: Rect | null = anchorRect && {
        x: anchorRect.x * view.zoom + view.x,
        y: anchorRect.y * view.zoom + view.y,
        width: anchorRect.width * view.zoom,
        height: anchorRect.height * view.zoom,
      }
      const boundary: BoundaryArea | null = hasBoundaries
        ? boundaryRect
        : (viewport.getOpenArea() ?? {
            x: 0,
            y: 0,
            width: overlayNode.clientWidth,
            height: overlayNode.clientHeight,
          })
      let outside = false
      if (anchorOnScreen && boundary) {
        const boundaryX = boundary.x ?? 0
        const boundaryY = boundary.y ?? 0
        outside =
          anchorOnScreen.x + anchorOnScreen.width < boundaryX ||
          anchorOnScreen.y + anchorOnScreen.height < boundaryY ||
          anchorOnScreen.x > boundaryX + boundary.width ||
          anchorOnScreen.y > boundaryY + boundary.height
      }
      if (!anchorOnScreen || !boundary || outside) {
        element.setAttribute("data-anchor-hidden", "")
        element.style.visibility = "hidden"
        if (element.contains(document.activeElement)) onAnchorHidden()
        return
      }
      element.removeAttribute("data-anchor-hidden")
      element.style.visibility = ""
      const placed = placeToolbar(anchorOnScreen, size, boundary, {
        side,
        align,
        sideOffset,
        alignOffset,
        collisionPadding,
      })
      const left = Math.round(originOffset.x + placed.x)
      const top = Math.round(originOffset.y + placed.y)
      element.style.transform = `translate(${left}px, ${top}px)`
      element.setAttribute("data-side", placed.side)
      element.setAttribute("data-align", placed.align)
    }
    let scheduled = false
    let disposed = false
    // Recomputes the anchor rect (the anchored items' bounds with their edge contents) and positions
    const measureAnchor = () => {
      scheduled = false
      const ids: ItemId[] = (() => {
        if (anchor === "selection") return [...selection.get()]
        if (anchor === "focused") {
          const focused: ItemId | null = focus.getFocused()
          return focused === null ? [] : [focused]
        }
        return [anchor]
      })()
      const contentBoxes: Rect[] = ids.flatMap((id) =>
        edgeContentBoxes(edges.get(id), contents.get(id)),
      )
      const bounds: Rect | null = boundsOfItems(ids, edges, store)
      anchorRect = bounds && contentBoxes.length ? unionOfRects([bounds, ...contentBoxes]) : bounds
      position()
    }
    const scheduleMeasureAnchor = () => {
      if (scheduled) return
      scheduled = true
      queueMicrotask(() => {
        if (scheduled && !disposed) measureAnchor()
      })
    }
    measure()
    measureAnchor()
    const unsubscribes: (() => void)[] = [
      selection.subscribeAll(measureAnchor),
      store.subscribe(measureAnchor),
      motion.subscribeAll(scheduleMeasureAnchor),
      edges.subscribeChanges(scheduleMeasureAnchor),
      focus.subscribeAll(() => {
        if (anchor === "focused") measureAnchor()
      }),
      viewport.subscribe(position),
      viewport.subscribeInsets(position),
      (() => {
        const changed = contentChanged
        changed.add(measureAnchor)
        return () => changed.delete(measureAnchor)
      })(),
    ]
    const resizeObserver =
      typeof ResizeObserver === "undefined"
        ? null
        : new ResizeObserver(() => {
            size.width = element.offsetWidth
            size.height = element.offsetHeight
            measure()
            position()
          })
    resizeObserver?.observe(element)
    resizeObserver?.observe(overlayNode)
    for (const boundary of boundaries) resizeObserver?.observe(boundary)
    if (portalled || hasBoundaries) resizeObserver?.observe(document.documentElement)
    const onPageChange = () => {
      measure()
      position()
    }
    const followsPage = portalled || hasBoundaries
    if (followsPage) {
      window.addEventListener("scroll", onPageChange, { capture: true, passive: true })
      window.addEventListener("resize", onPageChange, { passive: true })
    }
    return () => {
      disposed = true
      listeners.abort()
      for (const unsubscribe of unsubscribes) unsubscribe()
      originElement?.remove()
      resizeObserver?.disconnect()
      if (followsPage) {
        window.removeEventListener("scroll", onPageChange, { capture: true })
        window.removeEventListener("resize", onPageChange)
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the bundle keys the effect on the engine (whose stores never change identity), not its stores; onAnchorHidden is a stable useEffectEvent
  }, [
    engine,
    elementRef,
    present,
    overlayElement,
    anchor,
    side,
    align,
    sideOffset,
    alignOffset,
    collisionPadding,
    portalled,
    boundaries,
  ])
}

// 'Diagram.SelectionToolbar.Root' display name
export const SELECTION_TOOLBAR_ROOT_NAME = "Diagram.SelectionToolbar.Root"

// Boolean context: true under SelectionToolbar.Portal, so Root positions itself fixed with a measured origin
export const SelectionToolbarPortalContext = createContext(false)

// Diagram.SelectionToolbar.Root: controlled/uncontrolled open state driven by the selection and interactions, floating placement with side flip and align/collision handling, Alt+F10 entry via context.selectionToolbar, Escape/Tab focus return, exit animation wait
export const SelectionToolbarRoot = withRef<HTMLDivElement, SelectionToolbarRootProps>(
  SELECTION_TOOLBAR_ROOT_NAME,
  function SelectionToolbarRoot({
    open,
    defaultOpen = true,
    onOpenChange,
    anchor = "selection",
    side = "top",
    align = "center",
    sideOffset,
    alignOffset,
    collisionPadding,
    collisionBoundary,
    style,
    onKeyDown,
    onPointerDown,
    onMouseDown,
    onClickCapture,
    onFocus,
    onBlur,
    children,
    ref,
    ...rest
  }) {
    const engine = useEngine(SELECTION_TOOLBAR_ROOT_NAME)
    const sideOffsetValue: number = numberOrDefault(sideOffset, "finite", 8, "")
    const alignOffsetValue: number = numberOrDefault(alignOffset, "finite", 0, "")
    const collisionPaddingValue: number = numberOrDefault(collisionPadding, "finite", 8, "")
    if (!useContext(InsideViewportContext)) {
      throw Error(
        `[diagram-ui] ${SELECTION_TOOLBAR_ROOT_NAME} must be rendered inside Diagram.Viewport.`,
      )
    }
    const { selection, store, overlay } = engine
    const portalled = useContext(SelectionToolbarPortalContext)
    const boundaries = useStableElementList(collisionBoundary)
    const elementRef = useRef<HTMLDivElement>(null)
    const mergedRef = useMergedRefs(ref, elementRef)
    useDevCheck(SELECTION_TOOLBAR_ROOT_NAME, rest)
    const overlayElement: HTMLElement | null = useSubscription(overlay.subscribe, overlay.get)
    const controlled = open !== undefined
    const [uncontrolledOpen, setUncontrolledOpen] = useState(
      () => defaultOpen && selection.get().length > 0,
    )
    const isOpenValue = controlled ? open : uncontrolledOpen
    const { isOpen, propose } = useProposedOpen(isOpenValue, (nextOpen, reason) => {
      onOpenChange?.(nextOpen, { reason })
      if (!controlled) setUncontrolledOpen(nextOpen)
    })
    const present = usePresence(isOpenValue, elementRef)
    useSelectionDrivenOpen(engine, isOpen, propose)
    const { toolbar, handleKeyDown } = useToolbarRovingFocus(
      elementRef,
      "horizontal",
      SELECTION_TOOLBAR_ROOT_NAME,
      false,
    )
    useLayoutEffect(() => {
      if (present && overlayElement) toolbar.sync()
    }, [present, overlayElement, toolbar])
    const portalledAndPresent = portalled && present && overlayElement !== null
    useLayoutEffect(() => {
      const element = elementRef.current
      if (portalledAndPresent && element) {
        engine.portalled.add(element)
        return () => {
          engine.portalled.delete(element)
        }
      }
    }, [engine, elementRef, portalledAndPresent])
    useWheelForwarding(engine, elementRef, present, overlayElement)
    const returnTarget = useRef<ReturnFocusTarget>({ id: null, element: null })
    // Alt+F10 asked to open: focus moves in once the toolbar opens, unless something else happens first
    const entryPending = useRef(false)
    const entryListeners = useRef<AbortController | null>(null)
    const cancelPendingEntry = () => {
      entryPending.current = false
      entryListeners.current?.abort()
      entryListeners.current = null
    }
    useMountEffect(() => cancelPendingEntry)
    const lastFocusedButton = useRef<HTMLElement | null>(null)
    // Focuses the last focused button (or the first enabled one); false when there is none or the anchor is hidden
    const focusToolbar = (): boolean => {
      const enabled = toolbar.enabled()
      const last = lastFocusedButton.current
      const target = last && enabled.includes(last) ? last : enabled[0]
      if (!target || elementRef.current?.hasAttribute("data-anchor-hidden")) return false
      target.focus({ preventScroll: true })
      return true
    }
    function returnTargetOf(element: HTMLElement | null): ReturnFocusTarget {
      const viewportNode = engine.viewportElement.current
      return { id: element && viewportNode ? itemIdAt(element, viewportNode) : null, element }
    }
    // Gives focus back: to the item it came from, else the element, else the viewport
    function returnFocus() {
      const { id, element } = returnTarget.current
      if (id !== null && (store.getNode(id) || store.getEdge(id))) {
        engine.focusItem(id, { reveal: false, reason: engine.focusReason.current })
      } else if (id === null || element?.isConnected) {
        if (element?.isConnected) element.focus?.({ preventScroll: true })
        else engine.viewportElement.current?.focus({ preventScroll: true })
      } else {
        nextFrame(() => {
          const active = document.activeElement
          if (!active || active === document.body) {
            engine.viewportElement.current?.focus({ preventScroll: true })
          }
        })
      }
    }
    const entry: SelectionToolbarEntry = {
      enter(from) {
        if (isOpenValue) {
          returnTarget.current = returnTargetOf(from)
          return focusToolbar()
        }
        if (selection.get().length === 0) return false
        returnTarget.current = returnTargetOf(from)
        cancelPendingEntry()
        entryPending.current = true
        const controller = new AbortController()
        entryListeners.current = controller
        for (const type of ["keydown", "pointerdown", "focusin"]) {
          document.addEventListener(type, cancelPendingEntry, {
            capture: true,
            signal: controller.signal,
          })
        }
        propose(true, "selection")
        return true
      },
    }
    useLayoutEffect(() => {
      engine.selectionToolbar.current = entry
      return () => {
        engine.selectionToolbar.current = null
      }
    })
    useLayoutEffect(() => {
      engine.shortcuts.refresh()
      return engine.shortcuts.refresh
    }, [engine])
    const hintAnnounced = useRef(false)
    const onOpened = useEffectEvent(() => {
      if (!hintAnnounced.current) {
        hintAnnounced.current = true
        engine.announce("selectionToolbar", engine.messages.current.selectionToolbarHint)
      }
      if (entryPending.current) {
        cancelPendingEntry()
        queueMicrotask(focusToolbar)
      }
    })
    useLayoutEffect(() => {
      if (isOpenValue) onOpened()
      // eslint-disable-next-line react-hooks/exhaustive-deps -- onOpened is a stable useEffectEvent
    }, [isOpenValue])
    useToolbarPlacement(
      engine,
      elementRef,
      present,
      overlayElement,
      {
        anchor,
        side,
        align,
        sideOffset: sideOffsetValue,
        alignOffset: alignOffsetValue,
        collisionPadding: collisionPaddingValue,
      },
      portalled,
      boundaries,
      returnFocus,
    )
    if (!present || !overlayElement) return null
    const toolbarElement = (
      <ToolbarContext.Provider value={toolbar}>
        <div
          ref={mergedRef}
          role="toolbar"
          aria-orientation="horizontal"
          data-orientation="horizontal"
          data-diagram-toolbar=""
          data-diagram-selection-toolbar=""
          data-state={isOpenValue ? "open" : "closed"}
          {...rest}
          style={{
            ...style,
            position: portalled ? "fixed" : "absolute",
            left: 0,
            top: 0,
            pointerEvents: isOpenValue ? "auto" : "none",
          }}
          onKeyDown={function (event: KeyboardEvent<HTMLDivElement>) {
            onKeyDown?.(event)
            event.stopPropagation()
            if (event.defaultPrevented) return
            if (event.key === "Escape") {
              event.preventDefault()
              returnFocus()
              propose(false, "escape")
              return
            }
            if (event.key === "Tab") {
              event.preventDefault()
              returnFocus()
              return
            }
            handleKeyDown(event)
          }}
          onPointerDown={function (event: ReactPointerEvent<HTMLDivElement>) {
            onPointerDown?.(event)
            const { interaction } = engine
            // A touch while panning or pinching goes through to the viewport
            if (
              event.pointerType === "touch" &&
              (interaction.has("pan") || interaction.has("pinch"))
            ) {
              return
            }
            event.stopPropagation()
          }}
          onMouseDown={function (event: MouseEvent<HTMLDivElement>) {
            onMouseDown?.(event)
            // Pressing a button keeps focus where it was
            if ((event.target as Element).closest?.("[data-diagram-toolbar-button]")) {
              event.preventDefault()
            }
          }}
          onClickCapture={function (event: MouseEvent<HTMLDivElement>) {
            const nativeEvent = event.nativeEvent
            engine.nodeDrag.current?.cancelKeyboardMove?.(nativeEvent)
            engine.edgeMove.current?.cancelKeyboardMove?.(nativeEvent)
            onClickCapture?.(event)
          }}
          onFocus={function (event: FocusEvent<HTMLDivElement>) {
            onFocus?.(event)
            event.stopPropagation()
            const button = (event.target as Element).closest?.<HTMLElement>(
              "[data-diagram-toolbar-button]",
            )
            if (button) lastFocusedButton.current = button
          }}
          onBlur={function (event: FocusEvent<HTMLDivElement>) {
            onBlur?.(event)
            event.stopPropagation()
          }}
        >
          {children}
        </div>
      </ToolbarContext.Provider>
    )
    return portalled ? toolbarElement : createPortal(toolbarElement, overlayElement)
  },
)

// Diagram.SelectionToolbar.Portal: renders children into `container` (default document.body) once the overlay exists, flagging SelectionToolbarPortalContext
export const SelectionToolbarPortal = function SelectionToolbarPortal({
  container,
  children,
}: SelectionToolbarPortalProps) {
  const { overlay } = useEngine("Diagram.SelectionToolbar.Portal")
  const overlayMounted = useSubscription(overlay.subscribe, overlay.get) !== null
  const target = container ?? (overlayMounted ? document.body : null)
  return overlayMounted && target ? (
    <SelectionToolbarPortalContext.Provider value>
      {createPortal(children, target)}
    </SelectionToolbarPortalContext.Provider>
  ) : null
}
SelectionToolbarPortal.displayName = "Diagram.SelectionToolbar.Portal"

// Diagram.SelectionToolbar.Button
export const SelectionToolbarButton = withRef<HTMLButtonElement, SelectionToolbarButtonProps>(
  "Diagram.SelectionToolbar.Button",
  function SelectionToolbarButton({ ref, ...props }) {
    return renderToolbarButton(
      "Diagram.SelectionToolbar.Button",
      SELECTION_TOOLBAR_ROOT_NAME,
      props,
      ref,
    )
  },
)

// Diagram.SelectionToolbar.Separator
export const SelectionToolbarSeparator = withRef<HTMLDivElement, SelectionToolbarSeparatorProps>(
  "Diagram.SelectionToolbar.Separator",
  function SelectionToolbarSeparator({ ref, ...props }) {
    return renderToolbarSeparator(
      "Diagram.SelectionToolbar.Separator",
      SELECTION_TOOLBAR_ROOT_NAME,
      props,
      ref,
    )
  },
)

// The public names of the `Diagram.SelectionToolbar` namespace (the bundle's module export statement)
export {
  SelectionToolbarRoot as Root,
  SelectionToolbarPortal as Portal,
  SelectionToolbarButton as Button,
  SelectionToolbarSeparator as Separator,
}
