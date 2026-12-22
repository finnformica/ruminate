// Ported from diagram-ui's docs-site bundle (module 97915, diagram-ui/modifiers). See README.md.
import { RESIZE_HANDLE_VECTORS } from "../editor/resize-math"
import { MAX_NESTING_DEPTH } from "../geometry/edge-geometry"
import { shapeGeometryOf } from "../shapes/shape-geometry"
import type {
  DragContext,
  DragModifier,
  DragQuery,
  Insets,
  NodeChange,
  NodeId,
  NodeResizeChange,
  Padding,
  Point,
  Rect,
  ResizeContext,
  ResizeModifier,
} from "../types"

type Axis = "x" | "y"
type Size = { width: number; height: number }
/** A box's four sides, in diagram coordinates. */
type Sides = { left: number; top: number; right: number; bottom: number }
/** What a resize modifier may return: the box, or the box with the ancestors' changes. */
type ResizeResult = Rect | { box: Rect; changes: NodeResizeChange[] }

/**
 * A snap for one side of a resized box: `axis`, the side's `value`, the `reference` it is measured
 * from (the opposite side, or the centre when resizing from the centre) and the `direction` the
 * side moves in (+1 or -1); returns where the side goes.
 */
type SideSnap = (axis: Axis, value: number, reference: number, direction: number) => number
/**
 * When resizing from the centre, picks the half extent from the two sides' candidates (`a` for the
 * handle's side, `b` for its mirror) and the current `half`; the default keeps the handle's.
 */
type HalfExtentPick = (a: number, b: number, half: number) => number

// A modifier that works for a drag (an array of changes) and for a resize (a box).
function dragOrResize(
  onDrag: DragModifier,
  onResize: ResizeModifier,
): DragModifier & ResizeModifier {
  function modifier(changes: NodeChange[], context: DragContext): NodeChange[]
  function modifier(box: Rect, context: ResizeContext): ResizeResult
  function modifier(input: NodeChange[] | Rect, context: DragContext | ResizeContext) {
    return Array.isArray(input)
      ? onDrag(input, context as DragContext)
      : onResize(input, context as ResizeContext)
  }
  return modifier
}

// Moves each side the handle drags through `snapSide`; from the centre both sides move together.
function resizeSides(
  box: Rect,
  context: ResizeContext,
  snapSide: SideSnap,
  pickHalfExtent: HalfExtentPick = (a) => a,
): Rect {
  const vector = RESIZE_HANDLE_VECTORS[context.handle]
  const result: Rect = { ...box }
  for (const axis of ["x", "y"] as const) {
    const direction = vector[axis]
    if (direction === 0) continue
    const sizeKey = axis === "x" ? "width" : "height"
    const low = box[axis]
    const high = low + box[sizeKey]
    if (context.fromCenter) {
      const half = box[sizeKey] / 2
      const center = low + half
      const extent = Math.max(
        0,
        pickHalfExtent(
          direction * (snapSide(axis, direction > 0 ? high : low, center, direction) - center),
          -direction * (snapSide(axis, direction > 0 ? low : high, center, -direction) - center),
          half,
        ),
      )
      result[axis] = center - extent
      result[sizeKey] = 2 * extent
      continue
    }
    const snapped = direction > 0 ? snapSide(axis, high, low, 1) : snapSide(axis, low, high, -1)
    result[axis] = direction > 0 ? low : snapped
    result[sizeKey] = direction > 0 ? snapped - low : high - snapped
  }
  return result
}

// Where a node's children's coordinates start: its bounds' corner plus its insets; the origin for no parent.
function contentOriginOf(
  query: DragQuery,
  id: NodeId | undefined,
  bounds?: Rect,
): Point | undefined {
  if (id === undefined) return { x: 0, y: 0 }
  const rect = bounds ?? query.bounds(id)
  if (!rect) return
  const insets = query.insets(id)
  return { x: rect.x + insets.left, y: rect.y + insets.top }
}

// A change's node at the change's position, in diagram coordinates.
function absoluteBoxOf(query: DragQuery, change: NodeChange): Rect | undefined {
  const bounds = query.bounds(change.id)
  if (!bounds) return
  const origin = contentOriginOf(query, query.parent(change.id)) ?? { x: 0, y: 0 }
  return {
    x: origin.x + change.x,
    y: origin.y + change.y,
    width: bounds.width,
    height: bounds.height,
  }
}

// The union of the changes' boxes, in diagram coordinates; undefined when none has bounds.
function unionOfChanges(query: DragQuery, changes: NodeChange[]): Rect | undefined {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const change of changes) {
    const box = absoluteBoxOf(query, change)
    if (box) {
      minX = Math.min(minX, box.x)
      minY = Math.min(minY, box.y)
      maxX = Math.max(maxX, box.x + box.width)
      maxY = Math.max(maxY, box.y + box.height)
    }
  }
  if (minX !== Infinity) return { x: minX, y: minY, width: maxX - minX, height: maxY - minY }
}

// Every change moved by (dx, dy); the same array when nothing moves.
function shiftChanges(changes: NodeChange[], dx: number, dy: number): NodeChange[] {
  return dx === 0 && dy === 0
    ? changes
    : changes.map((change) => ({ id: change.id, x: change.x + dx, y: change.y + dy }))
}

// The three lines of a box on one axis: start, middle, end.
const axisLines = (start: number, size: number): number[] => [start, start + size / 2, start + size]

// The smallest move that puts one of `lines` on one of the others' lines, within `threshold`; null when none.
function nearestLineOffset(
  lines: number[],
  otherLines: number[][],
  threshold: number,
): number | null {
  let best: number | null = null
  let bestDistance = Infinity
  for (const others of otherLines)
    for (const line of lines)
      for (const other of others) {
        const offset = other - line
        if (Math.abs(offset) <= threshold && Math.abs(offset) < bestDistance) {
          best = offset
          bestDistance = Math.abs(offset)
        }
      }
  return best
}

// Whether `id` or one of its ancestors is in `ids`.
function isWithinAny(query: DragQuery, id: NodeId, ids: Set<NodeId>): boolean {
  let current: NodeId | undefined = id
  for (let depth = 0; current !== undefined && depth <= MAX_NESTING_DEPTH; depth++) {
    if (ids.has(current)) return true
    current = query.parent(current)
  }
  return false
}

// The guide lines on one axis where `box` lines up with `others`: each as its two ends, spanning both boxes.
function alignmentLinesOn(box: Rect, others: Rect[], axis: Axis): [Point, Point][] {
  const spans = new Map<number, [number, number]>()
  const linesOf = (rect: Rect) =>
    axis === "x" ? axisLines(rect.x, rect.width) : axisLines(rect.y, rect.height)
  const extentOf = (rect: Rect): [number, number] =>
    axis === "x" ? [rect.y, rect.y + rect.height] : [rect.x, rect.x + rect.width]
  const boxLines = linesOf(box)
  for (const other of others)
    for (const line of linesOf(other)) {
      const matched = boxLines.find((boxLine) => Math.abs(boxLine - line) <= 1e-6)
      if (matched === undefined) continue
      const [boxStart, boxEnd] = extentOf(box)
      const [otherStart, otherEnd] = extentOf(other)
      const span = spans.get(matched) ?? [boxStart, boxEnd]
      spans.set(matched, [Math.min(span[0], otherStart), Math.max(span[1], otherEnd)])
    }
  return [...spans].map(([line, [start, end]]) =>
    axis === "x"
      ? [
          { x: line, y: start },
          { x: line, y: end },
        ]
      : [
          { x: start, y: line },
          { x: end, y: line },
        ],
  )
}

// The bounds of the nodes in `area` that are not one of `excluded` or inside one.
function boundsInAreaExcluding(query: DragQuery, area: Rect, excluded: NodeId[]): Rect[] {
  const excludedIds = new Set(excluded)
  const result: Rect[] = []
  for (const id of query.nodesIn(area)) {
    if (isWithinAny(query, id, excludedIds)) continue
    const bounds = query.bounds(id)
    if (bounds) result.push(bounds)
  }
  return result
}

// Draws every line where `box` lines up with `others`.
function drawAlignmentGuides(
  box: Rect,
  others: Rect[],
  guide: (from: Point, to: Point) => void,
): void {
  for (const [from, to] of [
    ...alignmentLinesOn(box, others, "x"),
    ...alignmentLinesOn(box, others, "y"),
  ])
    guide(from, to)
}

// Whether two rects overlap by more than a hair.
const rectsOverlap = (a: Rect, b: Rect): boolean =>
  a.x < b.x + b.width - 1e-6 &&
  b.x < a.x + a.width - 1e-6 &&
  a.y < b.y + b.height - 1e-6 &&
  b.y < a.y + a.height - 1e-6

// A rect grown by `amount` on every side.
const inflateRect = (rect: Rect, amount: number): Rect => ({
  x: rect.x - amount,
  y: rect.y - amount,
  width: rect.width + 2 * amount,
  height: rect.height + 2 * amount,
})

// The shift that keeps a node inside: 0 clamped to [low, high]; `low` alone when the two cross.
const clampShift = (low: number, high: number): number =>
  low > high ? low : Math.min(Math.max(0, low), high)

// Whether `id`'s parent is one of `ids` or inside one: the node moves with its parent.
function hasParentWithin(query: DragQuery, id: NodeId, ids: Set<NodeId>): boolean {
  const parent = query.parent(id)
  return parent !== undefined && isWithinAny(query, parent, ids)
}

// A `padding` option as four sides.
function paddingToInsets(padding: Padding | undefined): Insets {
  if (typeof padding !== "object") {
    const all = padding ?? 0
    return { top: all, right: all, bottom: all, left: all }
  }
  const { top = 0, right = 0, bottom = 0, left = 0 } = padding
  return { top, right, bottom, left }
}

// How many ancestors a node has.
function depthOf(query: DragQuery, id: NodeId): number {
  let depth = 0
  for (
    let ancestor = query.parent(id);
    ancestor !== undefined && depth < MAX_NESTING_DEPTH;
    ancestor = query.parent(ancestor)
  )
    depth++
  return depth
}

// A node's position in its parent's coordinates: the held one, else its bounds against `origin`.
const positionOf = (
  positions: Map<NodeId, Point>,
  id: NodeId,
  bounds: Rect | undefined,
  origin: Point,
): Point =>
  positions.get(id) ?? {
    x: (bounds?.x ?? origin.x) - origin.x,
    y: (bounds?.y ?? origin.y) - origin.y,
  }

// The sides a parent needs to hold `child`: the child's sides plus the padding, plus the insets
// (unless `relaxInsets` and the child is already past the inset on that side).
function paddedSidesOf(
  child: Rect,
  parent: Rect,
  insets: Insets,
  padding: Insets,
  relaxInsets: boolean,
): Sides {
  const right = child.x + child.width
  const bottom = child.y + child.height
  const margin = (past: boolean, side: keyof Insets) => padding[side] + (past ? 0 : insets[side])
  return {
    left: child.x - margin(relaxInsets && child.x < parent.x + insets.left, "left"),
    top: child.y - margin(relaxInsets && child.y < parent.y + insets.top, "top"),
    right: right + margin(relaxInsets && right > parent.x + parent.width - insets.right, "right"),
    bottom:
      bottom + margin(relaxInsets && bottom > parent.y + parent.height - insets.bottom, "bottom"),
  }
}

// The box `id` needs to hold its children where `positions` and `sizes` put them, never smaller than `bounds`.
function boxAroundChildren(
  query: DragQuery,
  id: NodeId,
  bounds: Rect,
  positions: Map<NodeId, Point>,
  sizes: Map<NodeId, Size>,
  padding: Insets,
): Rect {
  let left = bounds.x
  let top = bounds.y
  let right = bounds.x + bounds.width
  let bottom = bounds.y + bounds.height
  const insets = query.insets(id)
  const origin = { x: bounds.x + insets.left, y: bounds.y + insets.top }
  for (const childId of query.children(id)) {
    const childBounds = query.bounds(childId)
    if (!childBounds) continue
    const position = positionOf(positions, childId, childBounds, origin)
    const size = sizes.get(childId) ?? childBounds
    const sides = paddedSidesOf(
      {
        x: origin.x + position.x,
        y: origin.y + position.y,
        width: size.width,
        height: size.height,
      },
      bounds,
      insets,
      padding,
      !positions.has(childId),
    )
    left = Math.min(left, sides.left)
    top = Math.min(top, sides.top)
    right = Math.max(right, sides.right)
    bottom = Math.max(bottom, sides.bottom)
  }
  return { x: left, y: top, width: right - left, height: bottom - top }
}

// Grows `id` around its children into `positions` and `sizes`; when its corner moved, keeps the
// children still on screen. Whether anything changed.
function growAroundChildren(
  query: DragQuery,
  id: NodeId,
  positions: Map<NodeId, Point>,
  sizes: Map<NodeId, Size>,
  padding: Insets,
): boolean {
  const bounds = query.bounds(id)
  if (!bounds) return false
  const grown = boxAroundChildren(query, id, bounds, positions, sizes, padding)
  const dx = grown.x - bounds.x
  const dy = grown.y - bounds.y
  if (dx === 0 && dy === 0 && grown.width === bounds.width && grown.height === bounds.height)
    return false
  const parentOrigin = contentOriginOf(query, query.parent(id)) ?? { x: 0, y: 0 }
  positions.set(id, { x: grown.x - parentOrigin.x, y: grown.y - parentOrigin.y })
  sizes.set(id, { width: grown.width, height: grown.height })
  if (dx !== 0 || dy !== 0) {
    const origin = contentOriginOf(query, id, bounds) ?? bounds
    for (const childId of query.children(id)) {
      const position = positionOf(positions, childId, query.bounds(childId), origin)
      positions.set(childId, { x: position.x - dx, y: position.y - dy })
    }
  }
  return true
}

// Grows each of `parents` around its children, deepest first, then each grown node's parent in
// turn, into `positions` and `sizes`. Whether anything grew.
function growAncestors(
  query: DragQuery,
  parents: (NodeId | undefined)[],
  positions: Map<NodeId, Point>,
  sizes: Map<NodeId, Size>,
  padding: Insets,
): boolean {
  const queue: NodeId[] = []
  const enqueue = (id: NodeId | undefined) => {
    if (id !== undefined && !queue.includes(id)) queue.push(id)
    queue.sort((a, b) => depthOf(query, b) - depthOf(query, a))
  }
  for (const parent of parents) enqueue(parent)
  let grew = false
  for (let id = queue.shift(); id !== undefined; id = queue.shift())
    if (growAroundChildren(query, id, positions, sizes, padding)) {
      grew = true
      enqueue(query.parent(id))
    }
  return grew
}

// The changes held in `positions` and `sizes`, except `excluded`.
const changesOf = (
  positions: Map<NodeId, Point>,
  sizes: Map<NodeId, Size>,
  excluded: NodeId[] = [],
): NodeChange[] =>
  [...positions]
    .filter(([id]) => !excluded.includes(id))
    .map(([id, position]) => ({ id, x: position.x, y: position.y, ...sizes.get(id) }))

/** The shifts (dx, dy) of a dragged node that would make it overlap one box: open ranges on each axis. */
type OverlapRange = { x0: number; x1: number; y0: number; y1: number }

// Whether the shift (dx, dy) overlaps none of `ranges`.
const isClearAt = (ranges: OverlapRange[], dx: number, dy: number): boolean =>
  ranges.every(
    (range) =>
      dx <= range.x0 + 1e-6 ||
      dx >= range.x1 - 1e-6 ||
      dy <= range.y0 + 1e-6 ||
      dy >= range.y1 - 1e-6,
  )

// `changes` with the proposed positions in place of theirs; a copy when nothing was proposed.
function withProposed(changes: NodeChange[], proposed: NodeChange[]): NodeChange[] {
  if (proposed.length === 0) return [...changes]
  const byId = new Map(proposed.map((change) => [change.id, change]))
  return changes.map((change) => byId.get(change.id) ?? change)
}

// A padding added to a node's insets.
function insetsWithPadding(query: DragQuery, id: NodeId, padding: Insets): Insets {
  const insets = query.insets(id)
  return {
    top: insets.top + padding.top,
    right: insets.right + padding.right,
    bottom: insets.bottom + padding.bottom,
    left: insets.left + padding.left,
  }
}

// The nodes in `area`, outside `excluded`, each with its bounds grown by `gap`.
function boxesNear(
  query: DragQuery,
  area: Rect,
  excluded: Set<NodeId>,
  gap: number,
): { id: NodeId; box: Rect }[] {
  const result: { id: NodeId; box: Rect }[] = []
  for (const id of query.nodesIn(area)) {
    if (isWithinAny(query, id, excluded)) continue
    const bounds = query.bounds(id)
    if (bounds) result.push({ id, box: inflateRect(bounds, gap) })
  }
  return result
}

// The shortest shift within `limit` that clears every range: the origin when it is clear, else the
// nearest of the ranges' edges; null when none clears.
function shortestClearShift(ranges: OverlapRange[], limit: number): Point | null {
  if (isClearAt(ranges, 0, 0)) return { x: 0, y: 0 }
  const xs = [0, ...ranges.flatMap((range) => [range.x0, range.x1])].filter(
    (value) => Math.abs(value) <= limit,
  )
  const ys = [0, ...ranges.flatMap((range) => [range.y0, range.y1])].filter(
    (value) => Math.abs(value) <= limit,
  )
  let best: Point | null = null
  let bestDistance = Infinity
  for (const dx of xs)
    for (const dy of ys) {
      const distance = Math.hypot(dx, dy)
      if (distance < bestDistance && isClearAt(ranges, dx, dy)) {
        best = { x: dx, y: dy }
        bestDistance = distance
      }
    }
  return best
}

// The shifts of `change`'s node that would make it overlap one of `boxes`, skipping its own box
// and the boxes it already overlapped where it started.
function overlapRangesOf(
  query: DragQuery,
  change: NodeChange,
  start: NodeChange | undefined,
  boxes: { id: NodeId; box: Rect }[],
): OverlapRange[] {
  const moved = absoluteBoxOf(query, change)
  if (!moved) return []
  const startBox = start ? absoluteBoxOf(query, start) : undefined
  const ranges: OverlapRange[] = []
  for (const { id, box } of boxes) {
    if (isWithinAny(query, change.id, new Set([id]))) continue
    if (startBox && rectsOverlap(startBox, box)) continue
    ranges.push({
      x0: box.x - moved.x - moved.width,
      x1: box.x + box.width - moved.x,
      y0: box.y - moved.y - moved.height,
      y1: box.y + box.height - moved.y,
    })
  }
  return ranges
}

// A resize of `box` with the resized nodes' ancestors grown around them: `{ box, changes }` when
// one grew, else the box.
function expandParentOnResize(box: Rect, context: ResizeContext, padding: Insets): ResizeResult {
  const { query, ids, start } = context
  const positions = new Map<NodeId, Point>()
  const sizes = new Map<NodeId, Size>()
  const scaleX = start.width > 0 ? box.width / start.width : 1
  const scaleY = start.height > 0 ? box.height / start.height : 1
  for (const id of ids) {
    const bounds = query.bounds(id)
    const parent = query.parent(id)
    const origin = parent === undefined ? undefined : contentOriginOf(query, parent)
    if (!bounds || !origin) continue
    const resized =
      ids.length === 1
        ? box
        : {
            x: box.x + (bounds.x - start.x) * scaleX,
            y: box.y + (bounds.y - start.y) * scaleY,
            width: bounds.width * scaleX,
            height: bounds.height * scaleY,
          }
    positions.set(id, { x: resized.x - origin.x, y: resized.y - origin.y })
    sizes.set(id, { width: resized.width, height: resized.height })
  }
  const parents = ids.map((id) => query.parent(id))
  return growAncestors(query, parents, positions, sizes, padding)
    ? { box, changes: changesOf(positions, sizes, ids) }
    : box
}

/** Snaps the dragged nodes' bounding box, or the resized sides, to the grid (`size`, else the Root's `gridSize`). (export L) */
export function snapToGrid(options: { size?: number } = {}): DragModifier & ResizeModifier {
  return dragOrResize(
    (changes, context) => {
      const size = options.size ?? context.gridSize
      const union = unionOfChanges(context.query, changes)
      return union && size > 0
        ? shiftChanges(
            changes,
            Math.round(union.x / size) * size - union.x,
            Math.round(union.y / size) * size - union.y,
          )
        : changes
    },
    (box, context) => {
      const size = options.size ?? context.gridSize
      if (!(size > 0)) return box
      const minimum = context.fromCenter ? size / 2 : size
      return resizeSides(box, context, (axis, value, reference, direction) => {
        const onGrid = Math.round(value / size) * size
        const pastReference =
          direction > 0
            ? Math.ceil((reference + minimum) / size - 1e-6) * size
            : Math.floor((reference - minimum) / size + 1e-6) * size
        return direction > 0 ? Math.max(onGrid, pastReference) : Math.min(onGrid, pastReference)
      })
    },
  )
}

/** A resize modifier: keeps a group no smaller than its children plus `padding` and its insets. (export O) */
export function restrictToChildren(options: { padding?: Padding } = {}): ResizeModifier {
  return (box, context) => {
    let needed: Sides | undefined
    const { query, ids, start } = context
    const [id] = ids
    if (ids.length !== 1 || id === undefined) return box
    const insets = query.insets(id)
    const padding = paddingToInsets(options.padding)
    for (const childId of query.children(id)) {
      const childBounds = query.bounds(childId)
      if (!childBounds) continue
      const sides = paddedSidesOf(childBounds, start, insets, padding, true)
      needed = needed
        ? {
            left: Math.min(needed.left, sides.left),
            top: Math.min(needed.top, sides.top),
            right: Math.max(needed.right, sides.right),
            bottom: Math.max(needed.bottom, sides.bottom),
          }
        : sides
    }
    if (!needed) return box
    const limits = needed
    return resizeSides(
      box,
      context,
      (axis, value, reference, direction) => {
        const low = axis === "x" ? limits.left : limits.top
        const high = axis === "x" ? limits.right : limits.bottom
        const startSide =
          start[axis] + (direction > 0 ? start[axis === "x" ? "width" : "height"] : 0)
        return direction > 0
          ? Math.max(value, Math.min(high, startSide))
          : Math.min(value, Math.max(low, startSide))
      },
      Math.max,
    )
  }
}

/** Keeps nested nodes inside their parent's insets plus `padding`, moving the whole drag together. (export S) */
export function restrictToParent(options: { padding?: Padding } = {}): DragModifier {
  return (changes, context) => {
    const { query } = context
    const padding = paddingToInsets(options.padding)
    const draggedIds = new Set(changes.map((change) => change.id))
    let minDx = -Infinity
    let maxDx = Infinity
    let minDy = -Infinity
    let maxDy = Infinity
    for (const change of changes) {
      const parent = query.parent(change.id)
      if (parent === undefined || hasParentWithin(query, change.id, draggedIds)) continue
      const parentBounds = query.bounds(parent)
      const box = absoluteBoxOf(query, change)
      if (!parentBounds || !box) continue
      const margin = insetsWithPadding(query, parent, padding)
      minDx = Math.max(minDx, parentBounds.x + margin.left - box.x)
      maxDx = Math.min(
        maxDx,
        parentBounds.x + parentBounds.width - margin.right - box.x - box.width,
      )
      minDy = Math.max(minDy, parentBounds.y + margin.top - box.y)
      maxDy = Math.min(
        maxDy,
        parentBounds.y + parentBounds.height - margin.bottom - box.y - box.height,
      )
    }
    return minDx === -Infinity
      ? changes
      : shiftChanges(changes, clampShift(minDx, maxDx), clampShift(minDy, maxDy))
  }
}

/** Snaps a pointer drag or resize to the visible nodes' edges and centres within `threshold` screen pixels (4), and draws the guides. (export W) */
export function alignmentGuides(
  options: { threshold?: number } = {},
): DragModifier & ResizeModifier {
  return dragOrResize(
    (changes, context) => {
      const { query } = context
      const union = unionOfChanges(query, changes)
      if (!union) return changes
      const others = boundsInAreaExcluding(
        query,
        context.visible,
        changes.map((change) => change.id),
      )
      let dx = 0
      let dy = 0
      if (context.reason === "pointer") {
        const threshold = (options.threshold ?? 4) / context.zoom
        const otherXLines = others.map((rect) => axisLines(rect.x, rect.width))
        const otherYLines = others.map((rect) => axisLines(rect.y, rect.height))
        const proposedUnion =
          unionOfChanges(query, withProposed(changes, context.proposed)) ?? union
        const proposedDx = nearestLineOffset(
          axisLines(proposedUnion.x, proposedUnion.width),
          otherXLines,
          threshold,
        )
        const proposedDy = nearestLineOffset(
          axisLines(proposedUnion.y, proposedUnion.height),
          otherYLines,
          threshold,
        )
        dx =
          proposedDx === null
            ? (nearestLineOffset(axisLines(union.x, union.width), otherXLines, threshold) ?? 0)
            : proposedUnion.x + proposedDx - union.x
        dy =
          proposedDy === null
            ? (nearestLineOffset(axisLines(union.y, union.height), otherYLines, threshold) ?? 0)
            : proposedUnion.y + proposedDy - union.y
      }
      drawAlignmentGuides({ ...union, x: union.x + dx, y: union.y + dy }, others, context.guide)
      return shiftChanges(changes, dx, dy)
    },
    (box, context) => {
      const others = boundsInAreaExcluding(context.query, context.visible, context.ids)
      let result = box
      if (context.reason === "pointer") {
        const threshold = (options.threshold ?? 4) / context.zoom
        const otherXLines = others.map((rect) => axisLines(rect.x, rect.width))
        const otherYLines = others.map((rect) => axisLines(rect.y, rect.height))
        const { proposed } = context
        result = resizeSides(
          box,
          context,
          (axis, value, reference, direction) => {
            const otherLines = axis === "x" ? otherXLines : otherYLines
            const proposedSize = axis === "x" ? proposed.width : proposed.height
            const proposedSide = proposed[axis] + (direction > 0 ? proposedSize : 0)
            const proposedOffset = nearestLineOffset([proposedSide], otherLines, threshold)
            return proposedOffset !== null
              ? proposedSide + proposedOffset
              : value + (nearestLineOffset([value], otherLines, threshold) ?? 0)
          },
          (a, b, half) => {
            const snapped = [a, b].filter((extent) => Math.abs(extent - half) > 1e-6)
            return snapped.reduce(
              (best, extent) => (Math.abs(extent - half) < Math.abs(best - half) ? extent : best),
              snapped[0] ?? half,
            )
          },
        )
      }
      drawAlignmentGuides(result, others, context.guide)
      return result
    },
  )
}

/** Keeps the dragged nodes from overlapping others (with `gap` between): the shortest shift that clears them, else where they started. (export a) */
export function avoidOverlap(options: { gap?: number } = {}): DragModifier {
  return (changes, context) => {
    const { query } = context
    const gap = Math.max(0, options.gap ?? 0)
    const draggedIds = new Set(changes.map((change) => change.id))
    const startById = new Map(context.start.map((change) => [change.id, change]))
    const union = unionOfChanges(query, changes)
    if (!union) return changes
    const reach = Math.max(union.width, union.height) + 2 * gap
    const boxes = boxesNear(query, inflateRect(union, reach + gap), draggedIds, gap)
    const shift = shortestClearShift(
      changes
        .filter((change) => !hasParentWithin(query, change.id, draggedIds))
        .flatMap((change) => overlapRangesOf(query, change, startById.get(change.id), boxes)),
      reach,
    )
    return shift
      ? shiftChanges(changes, shift.x, shift.y)
      : context.start.length > 0
        ? context.start.map((change) => ({ ...change }))
        : changes
  }
}

/** Grows the dragged or resized nodes' ancestors around them (plus `padding`), reporting the ancestors and their other children. (export k) */
export function expandParent(options: { padding?: Padding } = {}): DragModifier & ResizeModifier {
  const padding = paddingToInsets(options.padding)
  function modifier(changes: NodeChange[], context: DragContext): NodeChange[]
  function modifier(box: Rect, context: ResizeContext): ResizeResult
  function modifier(input: NodeChange[] | Rect, context: DragContext | ResizeContext) {
    if (Array.isArray(input)) {
      const { query } = context
      const positions = new Map<NodeId, Point>()
      const sizes = new Map<NodeId, Size>()
      const draggedIds = new Set(input.map((change) => change.id))
      for (const change of input) positions.set(change.id, { x: change.x, y: change.y })
      const parents = input
        .filter((change) => !hasParentWithin(query, change.id, draggedIds))
        .map((change) => query.parent(change.id))
      return growAncestors(query, parents, positions, sizes, padding)
        ? changesOf(positions, sizes)
        : input
    }
    return expandParentOnResize(input, context as ResizeContext, padding)
  }
  return modifier
}

/** Keeps nested nodes' centres on their parent's outline. (export n) */
export function restrictToParentOutline(): DragModifier {
  return (changes, context) => {
    const { query } = context
    const draggedIds = new Set(changes.map((change) => change.id))
    return changes.map((change) => {
      const parent = query.parent(change.id)
      if (parent === undefined || hasParentWithin(query, change.id, draggedIds)) return change
      const parentBounds = query.bounds(parent)
      const box = absoluteBoxOf(query, change)
      if (!parentBounds || !box) return change
      const parentCenter = {
        x: parentBounds.x + parentBounds.width / 2,
        y: parentBounds.y + parentBounds.height / 2,
      }
      const center = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
      const onOutline = shapeGeometryOf(query.shape(parent)).intersect(
        parentBounds,
        parentCenter,
        center,
      )
      return onOutline
        ? {
            id: change.id,
            x: change.x + onOutline.x - center.x,
            y: change.y + onOutline.y - center.y,
          }
        : change
    })
  }
}
