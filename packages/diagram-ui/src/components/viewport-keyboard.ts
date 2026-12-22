// Ported from diagram-ui's docs-site bundle (module 12344). See README.md.
//
// The pure helpers of Diagram.Viewport's keyboard layer: the Tab-out finder and
// the focus sentinel, spatial navigation, `E` by angle, `]`/`[` along a
// connection, `Enter` into ports, children and content, and the pan/zoom/fit
// keys. They were inline functions of the key handler in the bundle; they
// take the store and the elements they read as parameters.
import { CONTROL_SELECTOR } from "./item-selectors"
import { isFocusableElement } from "./shortcut-help"
import { nextFrame } from "../editor/editor-dom-utils"
import {
  ARROW_KEY_DIRECTIONS,
  DIRECTION_VECTORS,
  compareIds,
  connectionsOf,
  freeEdgeMidpoint,
  navigationCentreOf,
  navigationRectOf,
  nearestInDirection,
  portAbsolutePoint,
  topLeftmostId,
} from "../engine/spatial-navigation"
import type { Engine } from "../engine/types"
import type { Direction, EdgeId, ItemId, NodeId, Point, Rect } from "../types"

type Store = Engine["store"]

/** What a pan/zoom key asks of the viewport. */
export type ViewportKeyAction =
  { kind: "pan"; dx: number; dy: number } | { kind: "zoom"; factor: number } | { kind: "fit" }

// The page's next (or previous, `backwards`) focusable control outside the diagram, in document order; null when there is none
export function nextTabbableOutside(
  viewport: HTMLElement,
  backwards: boolean,
  isInside: (element: Element) => boolean,
): HTMLElement | null {
  let previous: HTMLElement | null = null
  for (const control of document.querySelectorAll<HTMLElement>(CONTROL_SELECTOR)) {
    if (
      isInside(control) ||
      !isFocusableElement(control) ||
      control.closest("[inert]") ||
      control.checkVisibility?.({ visibilityProperty: true }) === false
    )
      continue
    const follows = viewport.compareDocumentPosition(control) & Node.DOCUMENT_POSITION_FOLLOWING
    if (!backwards && follows) return control
    if (backwards && !follows) previous = control
  }
  return previous
}

// Hands focus to the browser's own next (or previous) tabbable outside the diagram: focuses a temporary tabIndex=-1 <span> placed after (before) the viewport, which the pending Tab then leaves; if the browser gave the sentinel nothing by the next frame, the previously active element gets focus back. The sentinel removes itself on blur.
export function handFocusOutside(viewport: HTMLElement, backwards: boolean): void {
  const previouslyActive = document.activeElement as HTMLElement | null
  const sentinel = document.createElement("span")
  sentinel.tabIndex = -1
  const remove = () => sentinel.remove()
  sentinel.addEventListener("blur", remove, { once: true })
  if (backwards) viewport.before(sentinel)
  else viewport.after(sentinel)
  sentinel.focus({ preventScroll: true })
  nextFrame(() => {
    if (
      document.activeElement === sentinel &&
      document.hasFocus() &&
      previouslyActive?.isConnected
    ) {
      previouslyActive.focus({ preventScroll: true })
    }
    remove()
  })
}

// Spatial navigation from an item: among its siblings (the ports and children of its parent, or the top-level nodes and free edges), the nearest in a direction. From an item that is not nested in a selectable node, candidates nested in one (`isInSelectable`, the engine's selectable-ancestor test) are skipped, so arrows stay at the level of the selectable containers
export function nearestNavigationTarget(
  store: Store,
  from: ItemId,
  direction: Direction,
  isInSelectable: ((id: ItemId) => boolean) | undefined,
): ItemId | null {
  const fromRect: Rect | undefined = navigationRectOf(store, from)
  if (!fromRect) return null
  const skip = isInSelectable && !isInSelectable(from) ? isInSelectable : undefined
  const candidates: { id: ItemId; rect: Rect }[] = []
  const port = store.getPort(from)
  const parentId: NodeId | undefined = port ? port.node : store.getNode(from)?.parentId
  const siblings: Iterable<ItemId> =
    parentId !== undefined
      ? [...store.portsOf(parentId), ...store.childrenOf(parentId)]
      : store.itemIds().filter((id: ItemId) => {
          const node = store.getNode(id)
          return node ? node.parentId === undefined : freeEdgeMidpoint(store, id) !== undefined
        })
  for (const id of siblings) {
    if (id === from || skip?.(id)) continue
    const rect: Rect | undefined = navigationRectOf(store, id)
    if (rect) candidates.push({ id, rect })
  }
  return nearestInDirection(fromRect, candidates, direction)
}

// Clockwise angle from `from` to `to`, 0 at twelve o'clock; -1 when the points coincide
function angleBetween(from: Point, to: Point): number {
  const dx = to.x - from.x
  const dy = to.y - from.y
  if (dx === 0 && dy === 0) return -1
  const angle = Math.atan2(dx, -dy)
  return angle < 0 ? angle + 2 * Math.PI : angle
}

// `E` / `Shift+E`: the edges at an item sorted by the angle of their far end, the one after (before) `currentEdge`; the first (last) when none is current
export function nextEdgeByAngle(
  store: Store,
  from: ItemId,
  currentEdge: EdgeId | null,
  backwards: boolean,
): EdgeId | null {
  const centre: Point | undefined = navigationCentreOf(store, from)
  if (!centre) return null
  const ends: { id: EdgeId; point: Point }[] = []
  for (const { id, other } of connectionsOf(store, from)) {
    // an unresolved far end has no centre (the bundle's navigationCentreOf handed it back as is, falsy)
    const point: Point | undefined = other == null ? undefined : navigationCentreOf(store, other)
    if (point) ends.push({ id, point })
  }
  const ordered: EdgeId[] = ends
    .map((end) => ({ id: end.id, angle: angleBetween(centre, end.point) }))
    .sort((a, b) => a.angle - b.angle || compareIds(a.id, b.id))
    .map((end) => end.id)
  if (ordered.length === 0) return null
  const index = currentEdge === null ? -1 : ordered.indexOf(currentEdge)
  if (index === -1) return (backwards ? ordered.at(-1) : ordered[0]) ?? null
  return ordered[(index + (backwards ? -1 : 1) + ordered.length) % ordered.length] ?? null
}

// `]` / `[` from a node or port: the far end of its first one-way connection in that direction (a node or port id; a free point does not count)
export function followConnection(
  store: Store,
  from: ItemId,
  kind: "outgoing" | "incoming",
): ItemId | null {
  for (const connection of connectionsOf(store, from)) {
    if (
      (!connection.outgoing || !connection.incoming) &&
      typeof connection.other === "string" &&
      (kind === "outgoing" ? connection.outgoing : connection.incoming)
    )
      return connection.other
  }
  return null
}

// The first focusable control inside the edge's Diagram.EdgeContent, or null
export function edgeContentControlOf(viewport: HTMLElement, edgeId: EdgeId): HTMLElement | null {
  for (const content of viewport.querySelectorAll("[data-diagram-edge-content]")) {
    if (content.getAttribute("data-diagram-edge-content") === edgeId) {
      for (const control of content.querySelectorAll<HTMLElement>(CONTROL_SELECTOR)) {
        if (isFocusableElement(control)) return control
      }
    }
  }
  return null
}

// `Enter` on a node: its top-leftmost port, else its top-leftmost child node, else null
export function firstPortOrChildOf(store: Store, nodeId: NodeId): ItemId | null {
  const ports: { id: ItemId; point: Point }[] = []
  for (const portId of store.portsOf(nodeId)) {
    const point: Point | undefined = portAbsolutePoint(store, portId)
    if (point) ports.push({ id: portId, point })
  }
  if (ports.length > 0) return topLeftmostId(ports)
  const children: { id: ItemId; point: Point }[] = []
  for (const childId of store.childrenOf(nodeId)) {
    const point: Point | undefined = store.getAbsolutePosition(childId)
    if (point) children.push({ id: childId, point })
  }
  return topLeftmostId(children)
}

// The first focusable control of the node's own content (not inside a nested node or a port), or null
export function firstNodeControlOf(nodeElement: Element): HTMLElement | null {
  for (const control of nodeElement.querySelectorAll<HTMLElement>(CONTROL_SELECTOR)) {
    if (
      !(
        control.closest("[data-diagram-node]") !== nodeElement ||
        control.closest("[data-diagram-port]")
      ) &&
      isFocusableElement(control)
    )
      return control
  }
  return null
}

// The viewport's own keys: arrows pan 50px (Shift: 200px); Ctrl/Cmd + = / - zoom by 1.2; Ctrl/Cmd + 0 fits; null for any other key or with Alt
export function viewportKeyAction(event: KeyboardEvent): ViewportKeyAction | null {
  if (event.altKey) return null
  if (!(event.ctrlKey || event.metaKey)) {
    const direction: Direction | undefined = ARROW_KEY_DIRECTIONS[event.key]
    if (!direction) return null
    const step = event.shiftKey ? 200 : 50
    return {
      kind: "pan",
      dx: 0 - DIRECTION_VECTORS[direction].x * step,
      dy: 0 - DIRECTION_VECTORS[direction].y * step,
    }
  }
  switch (event.key) {
    case "=":
    case "+":
      return { kind: "zoom", factor: 1.2 }
    case "-":
    case "_":
      return { kind: "zoom", factor: 1 / 1.2 }
    case "0":
      return { kind: "fit" }
    default:
      return null
  }
}
