// Ported from the docs site's bundle: module 19619 (dh, di and its inner reorder, dj, dk
// without their icons, cI, cJ, the align and distribute functions inside aS and aT, dl).
// Z-order, alignment and distribution of items: all pure.
import { snapTo } from "./kinds"
import { treeOf } from "./tree"
import type { Board, Item, Point, Rect } from "./types"

export type ArrangeStep = "forward" | "backward" | "front" | "back"

/** What each z-order step is called in the history, and what it announces. */
export const ARRANGE_STEPS: Record<ArrangeStep, { step: string; done: string; none: string }> = {
  forward: { step: "bring forward", done: "Brought forward.", none: "Already at the front." },
  backward: { step: "send backward", done: "Sent backward.", none: "Already at the back." },
  front: { step: "bring to front", done: "Brought to front.", none: "Already at the front." },
  back: { step: "send to back", done: "Sent to back.", none: "Already at the back." },
}

/** Reorders one list of siblings by a step: the chosen ones move one place, or to an end. */
export function reorderIds(
  ids: readonly string[],
  chosen: Set<string>,
  step: ArrangeStep,
): string[] {
  const order = [...ids]
  if (step === "front" || step === "back") {
    const picked = order.filter((id) => chosen.has(id))
    const rest = order.filter((id) => !chosen.has(id))
    return step === "front" ? [...rest, ...picked] : [...picked, ...rest]
  }
  const swap = (a: number, b: number) => {
    const [first, second] = [order[a], order[b]]
    if (first !== undefined && second !== undefined) {
      order[a] = second
      order[b] = first
    }
  }
  if (step === "forward")
    for (let index = order.length - 2; index >= 0; index--) {
      if (chosen.has(order[index] ?? "") && !chosen.has(order[index + 1] ?? ""))
        swap(index, index + 1)
    }
  else
    for (let index = 1; index < order.length; index++) {
      if (chosen.has(order[index] ?? "") && !chosen.has(order[index - 1] ?? ""))
        swap(index, index - 1)
    }
  return order
}

/**
 * The board's items in a new z-order after `step` on `ids`: within each parent, frames are
 * reordered among frames and the rest among the rest, frames first. Null when nothing moves.
 */
export function arrangeItems(
  board: Board,
  ids: readonly string[],
  step: ArrangeStep,
): Item[] | null {
  const tree = treeOf(board)
  const byId = new Map(board.items.map((item) => [item.id, item]))
  const chosen = new Set(ids.filter((id) => tree.has(id)))
  let moved = false
  const walk = (parent: string | undefined): Item[] => {
    const children = tree.children(parent)
    return Object.values({
      frames: children.filter((id) => byId.get(id)?.kind === "frame"),
      rest: children.filter((id) => byId.get(id)?.kind !== "frame"),
    })
      .flatMap((siblings) => {
        const order = reorderIds(siblings, chosen, step)
        if (order.some((id, index) => id !== siblings[index])) moved = true
        return order
      })
      .flatMap((id) => {
        const item = byId.get(id)
        return item ? (item.kind === "frame" ? [item, ...walk(id)] : [item]) : walk(id)
      })
  }
  const items = walk(undefined)
  return moved ? items : null
}

export type AlignEdge = "left" | "centre" | "right" | "top" | "middle" | "bottom"

/** What each alignment is called, and what it announces (the icons live in the UI). */
export const ALIGNS: Record<AlignEdge, { name: string; done: string }> = {
  left: { name: "Align left", done: "Aligned left" },
  centre: { name: "Align centre", done: "Aligned centres" },
  right: { name: "Align right", done: "Aligned right" },
  top: { name: "Align top", done: "Aligned tops" },
  middle: { name: "Align middle", done: "Aligned middles" },
  bottom: { name: "Align bottom", done: "Aligned bottoms" },
}

export const HORIZONTAL_ALIGNS: AlignEdge[] = ["left", "centre", "right"]
export const VERTICAL_ALIGNS: AlignEdge[] = ["top", "middle", "bottom"]

export type DistributeAxis = "horizontal" | "vertical"

export const DISTRIBUTES: Record<DistributeAxis, { name: string; done: string }> = {
  horizontal: { name: "Distribute horizontally", done: "Distributed horizontally" },
  vertical: { name: "Distribute vertically", done: "Distributed vertically" },
}

const ALIGN_FRACTION: Record<AlignEdge, number> = {
  left: 0,
  top: 0,
  centre: 0.5,
  middle: 0.5,
  right: 1,
  bottom: 1,
}

/**
 * How far each box moves to line up on `edge`: the line is the selection's own edge (or
 * middle), snapped to `unit`. The offsets are whole numbers.
 */
export function alignOffsets(
  boxes: Map<string, Rect>,
  edge: AlignEdge,
  unit: number,
): Map<string, Point> {
  const rects = [...boxes.values()]
  const horizontal = edge === "left" || edge === "centre" || edge === "right"
  const start = (rect: Rect) => (horizontal ? rect.x : rect.y)
  const size = (rect: Rect) => (horizontal ? rect.width : rect.height)
  const min = Math.min(...rects.map(start))
  const max = Math.max(...rects.map((rect) => start(rect) + size(rect)))
  const fraction = ALIGN_FRACTION[edge]
  const line = snapTo(min + (max - min) * fraction, unit)
  const offsets = new Map<string, Point>()
  for (const [id, rect] of boxes) {
    const move = Math.round(line - size(rect) * fraction - start(rect))
    offsets.set(id, horizontal ? { x: move, y: 0 } : { x: 0, y: move })
  }
  return offsets
}

/**
 * How far each box moves to space them evenly along `axis`: equal gaps (snapped to `unit`) when
 * they fit between the first and the last, else equal distances between their centres.
 */
export function distributeOffsets(
  boxes: Map<string, Rect>,
  axis: DistributeAxis,
  unit: number,
): Map<string, Point> {
  const horizontal = axis === "horizontal"
  const start = (rect: Rect) => (horizontal ? rect.x : rect.y)
  const size = (rect: Rect) => (horizontal ? rect.width : rect.height)
  const centre = (rect: Rect) => start(rect) + size(rect) / 2
  const offsets = new Map<string, Point>()
  const set = (id: string, move: number) =>
    offsets.set(id, horizontal ? { x: move, y: 0 } : { x: 0, y: move })
  const entries = [...boxes]
  if (entries.length < 3) return offsets
  const min = Math.min(...entries.map(([, rect]) => start(rect)))
  const gap =
    (Math.max(...entries.map(([, rect]) => start(rect) + size(rect))) -
      min -
      entries.reduce((sum, [, rect]) => sum + size(rect), 0)) /
    (entries.length - 1)
  if (gap >= 0) {
    const step = snapTo(gap, unit)
    let at = min
    for (const [id, rect] of entries.sort(([, a], [, b]) => start(a) - start(b))) {
      set(id, Math.round(at - start(rect)))
      at += size(rect) + step
    }
    return offsets
  }
  const empty: Rect = { x: 0, y: 0, width: 0, height: 0 }
  const byCentre = entries.sort(([, a], [, b]) => centre(a) - centre(b))
  const first = centre(byCentre[0]?.[1] ?? empty)
  const step = snapTo((centre(byCentre.at(-1)?.[1] ?? empty) - first) / (byCentre.length - 1), unit)
  for (const [index, [id, rect]] of byCentre.entries())
    set(id, Math.round(first + index * step - centre(rect)))
  return offsets
}

/** Moves items by the offset of the nearest ancestor (or itself) that `offsets` names. */
export function moveItems(board: Board, offsets: Map<string, Point>): Item[] {
  const tree = treeOf(board)
  return board.items.map((item) => {
    const moved = tree.groupPath(item.id).find((id) => offsets.has(id))
    const offset = moved === undefined ? undefined : offsets.get(moved)
    return offset && (offset.x || offset.y)
      ? { ...item, x: item.x + offset.x, y: item.y + offset.y }
      : item
  })
}
