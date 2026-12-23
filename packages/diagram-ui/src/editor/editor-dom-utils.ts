// Ported from diagram-ui's docs-site bundle (module 1668). See README.md.
import type { Engine } from "../engine/types"
import { screenToDiagramPoint } from "../motion/geometry"
import type { ItemId, Point } from "../types"

type Store = Engine["store"]

// requestAnimationFrame with a 16 ms setTimeout fallback
export const nextFrame = (callback: () => void): void => {
  if (typeof requestAnimationFrame === "function") requestAnimationFrame(callback)
  else setTimeout(callback, 16)
}

// Re-arms a pending announcement with the callback's result: a Promise holds it until it settles
type SettledRearm = (result: unknown) => void

export interface SettledAnnouncer {
  /** Announces `check()`'s message once the store shows the change; `result` is the app callback's return. */
  when(check: () => string | null, result?: unknown): SettledRearm
  /** Cancels every pending announcement. */
  dispose(): void
}

// when(check, result): announces once the store shows the change (or after 1 s / Promise settle, 10 s cap); dispose() cancels all
export function settledAnnouncer(
  store: Store,
  announce: (message: string) => void,
): SettledAnnouncer {
  const cancels = new Set<() => void>()
  return {
    when(check, result) {
      let graceTimer: ReturnType<typeof setTimeout> | undefined
      let awaitingPromise = false
      const capTimer = setTimeout(() => cancel(), 1e4)
      const tryAnnounce = () => {
        if (awaitingPromise) return
        const message = check()
        if (message !== null) {
          announce(message)
          cancel()
        }
      }
      const unsubscribe = store.subscribe(tryAnnounce)
      const cancel = () => {
        clearTimeout(graceTimer)
        clearTimeout(capTimer)
        unsubscribe()
        cancels.delete(cancel)
      }
      const armGrace = () => {
        if (cancels.has(cancel)) graceTimer = setTimeout(cancel, 1e3)
      }
      const rearm: SettledRearm = (value) => {
        clearTimeout(graceTimer)
        const thenable = value as PromiseLike<unknown> | null | undefined
        if (typeof thenable?.then !== "function") {
          armGrace()
        } else {
          awaitingPromise = true
          thenable.then(
            () => {
              awaitingPromise = false
              if (cancels.has(cancel)) {
                tryAnnounce()
                armGrace()
              }
            },
            () => cancel(),
          )
        }
      }
      cancels.add(cancel)
      rearm(result)
      return rearm
    },
    dispose() {
      for (const cancel of [...cancels]) cancel()
    },
  }
}

// WeakMap of element to its current data-pending token
const pendingMarks = new WeakMap<Element, object>()

// Sets data-pending on an item's element (by id from the items map); returns the clear function
export function markItemPending(
  items: { get(id: ItemId): Element | undefined },
  id: ItemId,
): () => void {
  return markElementPending(items.get(id))
}

// Sets data-pending on an element; returns a clear that only removes its own mark
export function markElementPending(element: Element | null | undefined): () => void {
  const token = {}
  element?.setAttribute("data-pending", "")
  if (element) pendingMarks.set(element, token)
  return () => {
    if (element && pendingMarks.get(element) === token) {
      pendingMarks.delete(element)
      element.removeAttribute("data-pending")
    }
  }
}

// Captures dragstart and selectstart on window while a predicate holds; returns the remover
export function suppressNativeDrag(shouldSuppress: () => boolean): () => void {
  const listener = (event: Event) => {
    if (event.type === "dragstart" || shouldSuppress()) event.preventDefault()
  }
  window.addEventListener("dragstart", listener, true)
  window.addEventListener("selectstart", listener, true)
  return () => {
    window.removeEventListener("dragstart", listener, true)
    window.removeEventListener("selectstart", listener, true)
  }
}

// Capturing window keydown listener for Escape; returns the remover
export function onEscapeCapture(onEscape: (event: KeyboardEvent) => void): () => void {
  const listener = (event: KeyboardEvent) => {
    if (event.key === "Escape") {
      event.preventDefault()
      event.stopPropagation()
      onEscape(event)
    }
  }
  window.addEventListener("keydown", listener, true)
  return () => window.removeEventListener("keydown", listener, true)
}

// What a pointer event is in diagram units: where the pointer is and how far it moved from the start
export interface DiagramPointerTracker {
  (event: { clientX: number; clientY: number }): { pointer: Point; delta: Point }
  /** Where the tracked gesture started, in diagram units. */
  at: Point
}

// From a pointer event: function giving { pointer, delta } in diagram units for later events, with `.at` the start point
export function diagramPointerTracker(
  engine: Pick<Engine, "viewport" | "viewportElement">,
  event: { clientX: number; clientY: number },
): DiagramPointerTracker {
  const viewportRect = engine.viewportElement.current?.getBoundingClientRect()
  const { x: left, y: top } = viewportRect
    ? { x: viewportRect.left, y: viewportRect.top }
    : { x: 0, y: 0 }
  const start = screenToDiagramPoint(engine.viewport.get(), {
    x: event.clientX - left,
    y: event.clientY - top,
  })
  return Object.assign(
    (later: { clientX: number; clientY: number }) => {
      const pointer = screenToDiagramPoint(engine.viewport.get(), {
        x: later.clientX - left,
        y: later.clientY - top,
      })
      return {
        pointer,
        delta: {
          x: pointer.x - start.x,
          y: pointer.y - start.y,
        },
      }
    },
    { at: start },
  )
}
