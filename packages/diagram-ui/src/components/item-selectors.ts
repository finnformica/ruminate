// Ported from diagram-ui's docs-site bundle (module 1668). See README.md.
// CSS selector for node, edge, edge content, edge handle and path handles elements
export let ITEM_SELECTOR = "[data-diagram-node], [data-diagram-edge], [data-diagram-edge-content], [data-diagram-edge-handle], [data-diagram-path-handles]";
// Id of the closest item element (not port) inside the container, from its data attributes
export function itemIdAt(a, b) {
  let c = a?.closest?.(ITEM_SELECTOR);
  return c && b.contains(c) ? c.getAttribute("data-id") ?? c.getAttribute("data-diagram-edge-content") ?? c.getAttribute("data-diagram-edge-handle") ?? c.getAttribute("data-diagram-path-handles") : null;
}
// ITEM_SELECTOR plus [data-diagram-port]
let ITEM_OR_PORT_SELECTOR = `[data-diagram-port], ${ITEM_SELECTOR}`;
// Id of the closest item or port element inside the container
export function itemOrPortIdAt(a, b) {
  let c = a?.closest?.(ITEM_OR_PORT_SELECTOR);
  return c && b.contains(c) ? c.getAttribute("data-id") ?? c.getAttribute("data-diagram-edge-content") ?? c.getAttribute("data-diagram-edge-handle") ?? c.getAttribute("data-diagram-path-handles") : null;
}
// Element is the container itself or a node, edge or port element
export function isItemOrContainer(a, b) {
  return a === b || !!a?.matches?.("[data-diagram-node], [data-diagram-edge], [data-diagram-port]");
}
// Selector for focusable controls (links, buttons, inputs, tabindex, contenteditable)
export let CONTROL_SELECTOR = 'a[href], button, input, select, textarea, [tabindex], [contenteditable=""], [contenteditable="true"]';
// The control inside a node or edge content that keeps its own press (not a drag/connect/resize handle), or null
export function pressKeepingControlAt(a, b) {
  let c = a?.closest?.(CONTROL_SELECTOR);
  if (!c || c === b || !b.contains(c) || c.matches("[data-diagram-node], [data-diagram-edge], [data-diagram-port]") || !c.closest("[data-diagram-node], [data-diagram-edge-content]")) return null;
  let d = a?.closest("[data-diagram-drag-handle], [data-diagram-connect-handle], [data-diagram-resize-handle]");
  return d && c.contains(d) ? null : c;
}
