// Ported from the docs site's bundle: module 19619 (cZ, c$, c_ the look; cR, cS, cT placing an
// item at a connector's free end; the body of onShape; the draw-box and default-box functions
// inside the draw layer; the resize modifiers inside aX; cf; ay). Everything the board does
// when a connector or a draw gesture ends on it, as pure functions.
import { isPoint } from "diagram-ui"
import type {
  Anchor as EndAnchor,
  ConnectRequest,
  DragContext,
  NodeChange,
  Point,
  Rect,
  ResizeContext,
} from "diagram-ui"
import {
  GRID,
  KINDS,
  isShapeKind,
  kindHit,
  minSizeOf,
  sidesOf,
  snapPoint,
  snapTo,
  TEXT_ROW_HEIGHT,
} from "./kinds"
import { absolutePositionOf } from "./tree"
import type { Anchor, Board, Colour, Connector, Item, ItemKind } from "./types"

/** The styles the last picks left, which new items and connectors start from. */
export interface Look {
  colour: Record<"frame" | "sticky" | "shape" | "text" | "connector", Colour>
  outline: Partial<Pick<Item, "stroke" | "line" | "weight">>
  connector: Partial<Pick<Connector, "route" | "line" | "weight" | "start" | "end" | "hop">>
}

export const DEFAULT_LOOK: Look = {
  colour: { frame: "violet", sticky: "yellow", shape: "blue", text: "black", connector: "black" },
  outline: {},
  connector: {},
}

/** Which colour of the look a kind takes: every shape shares one. */
export const lookKeyOf = (kind: ItemKind): keyof Look["colour"] =>
  isShapeKind(kind) ? "shape" : kind

/** What a new connector looks like: straight when drawn on the board, elbow when it joins items. */
export const connectorLookOf = (
  look: Look,
  drawn: boolean,
): Partial<Connector> & Pick<Connector, "route" | "colour"> => ({
  route: drawn ? "straight" : "elbow",
  ...look.connector,
  colour: look.colour.connector,
})

/** Which side of an item a direction points at: 0 top, 1 right, 2 bottom, 3 left. */
export function sideTowards(dx: number, dy: number): number {
  return Math.abs(dx) >= Math.abs(dy) ? (dx >= 0 ? 3 : 1) : dy >= 0 ? 0 : 2
}

/** Where a new item goes at a connector's free end: its source, its box's origin, the side it faces, and the end. */
export interface Placement {
  source: Item
  at: Point
  side: number
  end: Point
}

/**
 * Places a copy of `item` so that the side facing `origin` sits at `target` (snapped to `unit`);
 * when the snap turns the side away, the box is moved one unit along the pull.
 */
export function placeBeside(item: Item, origin: Point, target: Point, unit: number): Placement {
  const { width, height } = item
  const [dx, dy] = [target.x - origin.x, target.y - origin.y]
  const side = sideTowards(dx, dy)
  const anchor = sidesOf(item.kind)[side] ?? { x: 0.5, y: 0.5 }
  const placeAt = (nudge: Point): Placement => {
    const snapped = snapPoint(
      { x: target.x - width * anchor.x, y: target.y - height * anchor.y },
      unit,
    )
    const at = { x: snapped.x + nudge.x, y: snapped.y + nudge.y }
    return {
      source: item,
      at,
      side,
      end: { x: at.x + width * anchor.x, y: at.y + height * anchor.y },
    }
  }
  const first = placeAt({ x: 0, y: 0 })
  return sideTowards(first.end.x - origin.x, first.end.y - origin.y) === side
    ? first
    : placeAt(
        side === 1 || side === 3
          ? { x: Math.sign(dx) * unit, y: 0 }
          : { x: 0, y: Math.sign(dy) * unit },
      )
}

/**
 * For a connection from an item to a free point: where a new item like the source goes at that
 * point. Null when the request is not that, or the source is a frame or a text.
 */
export function placeConnectedItem(
  {
    from,
    to,
    fromAnchor,
    anchor = fromAnchor,
  }: Pick<ConnectRequest, "from" | "to"> & { fromAnchor?: EndAnchor; anchor?: EndAnchor },
  board: Board,
  unit: number,
): Placement | null {
  if (!isPoint(to) || isPoint(from)) return null
  const source = board.items.find((item) => item.id === from)
  const origin = absolutePositionOf(from, board)
  if (!source || !origin || !(source.kind === "sticky" || isShapeKind(source.kind))) return null
  const share = (value: unknown) => (typeof value === "number" ? value : 0.5)
  const start = {
    x: origin.x + source.width * share(anchor?.x),
    y: origin.y + source.height * share(anchor?.y),
  }
  return placeBeside(source, start, to, unit)
}

/**
 * Gives `ids` a new kind; a connector anchored on a side of a changed item moves to the same
 * side of the new kind (the anchor it had when no side matches).
 */
export function changeKind(board: Board, ids: readonly string[], kind: ItemKind): Board {
  const kinds = new Map(board.items.map((item) => [item.id, item.kind]))
  const sideIndexOf = (itemKind: ItemKind, { x, y }: Anchor) =>
    sidesOf(itemKind).findIndex(
      (side) => Math.abs(side.x - Number(x)) < 0.001 && Math.abs(side.y - Number(y)) < 0.001,
    )
  const anchorOf = (end: Connector["from"], anchor: Anchor | undefined) => {
    const was = isPoint(end) || !ids.includes(end) ? undefined : kinds.get(end)
    const index = was && anchor ? sideIndexOf(was, anchor) : -1
    return sidesOf(kind)[index] ?? anchor
  }
  return {
    ...board,
    items: board.items.map((item) => (ids.includes(item.id) ? { ...item, kind } : item)),
    connectors: board.connectors.map((connector) => {
      const [fromAnchor, toAnchor] = [
        anchorOf(connector.from, connector.fromAnchor),
        anchorOf(connector.to, connector.toAnchor),
      ]
      return {
        ...connector,
        ...(fromAnchor ? { fromAnchor } : {}),
        ...(toAnchor ? { toAnchor } : {}),
      }
    }),
  }
}

/**
 * The box a draw gesture makes for `kind`: snapped to `unit`, at least the kind's minimum, a
 * square for a sticky or with `square`, grown from the middle with `centred`; a text is one row tall.
 */
export function drawBox(
  kind: ItemKind,
  from: Point,
  to: Point,
  {
    square = false,
    centred = false,
    unit = GRID,
  }: { square?: boolean; centred?: boolean; unit?: number } = {},
): Rect {
  const [start, end] = [snapPoint(from, unit), snapPoint(to, unit)]
  const factor = centred ? 2 : 1
  const atLeast = (min: number, span: number) =>
    Math.max(Math.ceil(span / (factor * unit)) * factor * unit, factor * min)
  const origin = (value: number, backwards: boolean, size: number) =>
    centred ? value - size / 2 : backwards ? value - size : value
  if (kind === "text") {
    const width = atLeast(32, Math.abs(end.x - start.x))
    const y = centred ? snapTo(start.y - TEXT_ROW_HEIGHT / 2, unit) : start.y
    return { x: origin(start.x, to.x < from.x, width), y, width, height: TEXT_ROW_HEIGHT }
  }
  const min = minSizeOf(unit)
  let width = atLeast(min.width, Math.abs(end.x - start.x))
  let height = atLeast(min.height, Math.abs(end.y - start.y))
  if (kind === "sticky" || square) width = height = Math.max(width, height)
  return {
    x: origin(start.x, to.x < from.x, width),
    y: origin(start.y, to.y < from.y, height),
    width,
    height,
  }
}

/** The box a click makes for `kind`: its default size at the snapped point. */
export function defaultBox(kind: ItemKind, at: Point, unit: number): Rect {
  const { width, height } = KINDS[kind]
  return { ...snapPoint(at, unit), width, height }
}

/**
 * A resize's floor: no smaller than the minimum for `unit`, or than the start when that was
 * smaller; from the middle on the grid, the floor grows by a unit so the box keeps its parity.
 */
export function fitResize(
  box: Rect,
  { start, fromCenter }: Pick<ResizeContext, "start" | "fromCenter">,
  unit: number,
): { width: number; height: number } {
  const { width, height } = minSizeOf(unit)
  const floor = (was: number, min: number) => {
    const onGrid = fromCenter && unit === GRID && was % GRID === 0
    return Math.min(was, onGrid && (was - min) % (2 * GRID) !== 0 ? min + GRID : min)
  }
  return {
    width: Math.max(floor(start.width, width), box.width),
    height: Math.max(floor(start.height, height), box.height),
  }
}

/** With Shift held on a pointer resize, keeps the start's proportions (the larger change wins; a side handle picks its axis). */
export function proportionalResize(
  box: Rect,
  {
    reason,
    originalEvent,
    handle,
    start,
  }: Pick<ResizeContext, "reason" | "originalEvent" | "handle" | "start">,
): Rect {
  if (reason !== "pointer" || !originalEvent.shiftKey) return box
  const byWidth = box.width / start.width
  const byHeight = box.height / start.height
  let scale = Math.abs(byWidth - 1) >= Math.abs(byHeight - 1) ? byWidth : byHeight
  if (handle === "left" || handle === "right") scale = byWidth
  if (handle === "top" || handle === "bottom") scale = byHeight
  const { width, height } = minSizeOf(1)
  const least = Math.max(scale, width / start.width, height / start.height)
  return { ...box, width: start.width * least, height: start.height * least }
}

/** With Shift held on a pointer drag, moves along one axis only: the one the drag leans to. */
export function axisLockDrag(
  changes: NodeChange[],
  {
    reason,
    originalEvent,
    start,
    proposed,
  }: Pick<DragContext, "reason" | "originalEvent" | "start" | "proposed">,
): NodeChange[] {
  if (reason !== "pointer" || !originalEvent.shiftKey) return changes
  const first = start[0]
  const now = proposed[0]
  if (!first || !now) return changes
  const alongX = Math.abs(now.x - first.x) >= Math.abs(now.y - first.y)
  return changes.map((change, index) => {
    const was = start[index] ?? change
    return alongX ? { ...change, y: was.y } : { ...change, x: was.x }
  })
}

/**
 * The item under a point: the topmost that is not a frame, else the topmost frame whose border
 * (within `slack`) the point is on. Null when none.
 */
export function nearItem(
  items: readonly Item[],
  point: Point,
  slack: number,
  getBounds: (id: string) => Rect | null,
): string | null {
  const hits = items.filter((item) => {
    const bounds = getBounds(item.id)
    if (!bounds) return false
    if (item.kind === "frame") {
      const within = (margin: number) =>
        point.x >= bounds.x - margin &&
        point.x <= bounds.x + bounds.width + margin &&
        point.y >= bounds.y - margin &&
        point.y <= bounds.y + bounds.height + margin
      return within(slack) && !within(-slack)
    }
    return kindHit(item.kind, bounds, point)
  })
  const hit = hits.findLast((item) => item.kind !== "frame") ?? hits.findLast(() => true)
  return hit?.id ?? null
}
