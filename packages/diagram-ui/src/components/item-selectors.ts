// Ported from diagram-ui's docs-site bundle (module 1668). See README.md.

/** An event's target: an Element, or anything else (text node, window) without `closest`/`matches`. */
type MaybeElement = (EventTarget & Partial<Pick<Element, "closest" | "matches">>) | null | undefined

// The item id an item element carries, in one of its id attributes
function itemIdOf(element: Element): string | null {
  return (
    element.getAttribute("data-id") ??
    element.getAttribute("data-diagram-edge-content") ??
    element.getAttribute("data-diagram-edge-handle") ??
    element.getAttribute("data-diagram-path-handles")
  )
}

// CSS selector for node, edge, edge content, edge handle and path handles elements
export const ITEM_SELECTOR =
  "[data-diagram-node], [data-diagram-edge], [data-diagram-edge-content], [data-diagram-edge-handle], [data-diagram-path-handles]"

// Id of the closest item element (not port) inside the container, from its data attributes
export function itemIdAt(target: MaybeElement, container: Element): string | null {
  const item = target?.closest?.(ITEM_SELECTOR)
  return item && container.contains(item) ? itemIdOf(item) : null
}

// ITEM_SELECTOR plus [data-diagram-port]
const ITEM_OR_PORT_SELECTOR = `[data-diagram-port], ${ITEM_SELECTOR}`

// Id of the closest item or port element inside the container
export function itemOrPortIdAt(target: MaybeElement, container: Element): string | null {
  const item = target?.closest?.(ITEM_OR_PORT_SELECTOR)
  return item && container.contains(item) ? itemIdOf(item) : null
}

// Element is the container itself or a node, edge or port element
export function isItemOrContainer(target: MaybeElement, container: Element): boolean {
  return (
    target === container ||
    !!target?.matches?.("[data-diagram-node], [data-diagram-edge], [data-diagram-port]")
  )
}

// Selector for focusable controls (links, buttons, inputs, tabindex, contenteditable)
export const CONTROL_SELECTOR =
  'a[href], button, input, select, textarea, [tabindex], [contenteditable=""], [contenteditable="true"]'

// The control inside a node or edge content that keeps its own press (not a drag/connect/resize handle), or null
export function pressKeepingControlAt(target: MaybeElement, container: Element): Element | null {
  const control = target?.closest?.(CONTROL_SELECTOR)
  if (
    !control ||
    control === container ||
    !container.contains(control) ||
    control.matches("[data-diagram-node], [data-diagram-edge], [data-diagram-port]") ||
    !control.closest("[data-diagram-node], [data-diagram-edge-content]")
  ) {
    return null
  }
  const handle = target?.closest?.(
    "[data-diagram-drag-handle], [data-diagram-connect-handle], [data-diagram-resize-handle]",
  )
  return handle && control.contains(handle) ? null : control
}
