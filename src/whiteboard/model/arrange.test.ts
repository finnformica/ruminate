import { describe, expect, it } from "vitest"
import { alignOffsets, arrangeItems, distributeOffsets, reorderIds } from "./arrange"
import { newItem } from "./kinds"
import type { Board, Rect } from "./types"

const boxes = new Map<string, Rect>([
  ["a", { x: 0, y: 0, width: 100, height: 50 }],
  ["b", { x: 150, y: 20, width: 50, height: 100 }],
  ["c", { x: 400, y: 100, width: 100, height: 100 }],
])

describe("align", () => {
  it("aligns left edges to the leftmost, snapped to the unit", () => {
    const offsets = alignOffsets(boxes, "left", 16)
    expect(offsets.get("a")).toEqual({ x: 0, y: 0 })
    expect(offsets.get("b")).toEqual({ x: -150, y: 0 })
    expect(offsets.get("c")).toEqual({ x: -400, y: 0 })
  })

  it("aligns centres to the selection's middle", () => {
    const offsets = alignOffsets(boxes, "centre", 1)
    // Selection spans 0..500, centre 250
    expect(offsets.get("a")).toEqual({ x: 200, y: 0 })
    expect(offsets.get("b")).toEqual({ x: 75, y: 0 })
    expect(offsets.get("c")).toEqual({ x: -200, y: 0 })
  })

  it("aligns bottoms vertically", () => {
    const offsets = alignOffsets(boxes, "bottom", 1)
    // Lowest bottom is c at 200
    expect(offsets.get("a")).toEqual({ x: 0, y: 150 })
    expect(offsets.get("b")).toEqual({ x: 0, y: 80 })
    expect(offsets.get("c")).toEqual({ x: 0, y: 0 })
  })
})

describe("distribute", () => {
  it("spaces items with equal gaps when they fit", () => {
    const offsets = distributeOffsets(boxes, "horizontal", 1)
    // Span 0..500, widths 250, free 250 over 2 gaps = 125
    expect(offsets.get("a")).toEqual({ x: 0, y: 0 })
    expect(offsets.get("b")).toEqual({ x: 75, y: 0 })
    expect(offsets.get("c")).toEqual({ x: 0, y: 0 })
  })

  it("spaces centres evenly when the items overlap", () => {
    const tight = new Map<string, Rect>([
      ["a", { x: 0, y: 0, width: 100, height: 10 }],
      ["b", { x: 10, y: 0, width: 100, height: 10 }],
      ["c", { x: 100, y: 0, width: 100, height: 10 }],
    ])
    const offsets = distributeOffsets(tight, "horizontal", 1)
    // Centres 50, 60, 150 -> 50, 100, 150
    expect(offsets.get("b")).toEqual({ x: 40, y: 0 })
    expect(offsets.get("a")).toEqual({ x: 0, y: 0 })
    expect(offsets.get("c")).toEqual({ x: 0, y: 0 })
  })

  it("needs three items", () => {
    const two = new Map([...boxes].slice(0, 2))
    expect(distributeOffsets(two, "vertical", 1).size).toBe(0)
  })
})

describe("arrange", () => {
  const board: Board = {
    items: [
      newItem("a", "rect", 0, 0, "A", "blue"),
      newItem("b", "rect", 0, 0, "B", "blue"),
      newItem("c", "rect", 0, 0, "C", "blue"),
    ],
    connectors: [],
    groups: [],
  }
  const order = (items: readonly { id: string }[] | null) => items?.map((item) => item.id)

  it("reorders siblings by a step", () => {
    const chosen = new Set(["a"])
    expect(reorderIds(["a", "b", "c"], chosen, "forward")).toEqual(["b", "a", "c"])
    expect(reorderIds(["a", "b", "c"], chosen, "front")).toEqual(["b", "c", "a"])
    expect(reorderIds(["a", "b", "c"], new Set(["c"]), "backward")).toEqual(["a", "c", "b"])
    expect(reorderIds(["a", "b", "c"], new Set(["c"]), "back")).toEqual(["c", "a", "b"])
  })

  it("brings an item forward and reports when nothing moves", () => {
    expect(order(arrangeItems(board, ["a"], "forward"))).toEqual(["b", "a", "c"])
    expect(arrangeItems(board, ["c"], "front")).toBeNull()
  })

  it("keeps frames before the rest and walks into them", () => {
    const framed: Board = {
      ...board,
      items: [
        newItem("x", "rect", 0, 0, "X", "blue", { parent: "f" }),
        newItem("f", "frame", 0, 0, "F", "violet"),
        newItem("y", "rect", 0, 0, "Y", "blue", { parent: "f" }),
        ...board.items,
      ],
    }
    expect(order(arrangeItems(framed, ["x"], "forward"))).toEqual(["f", "y", "x", "a", "b", "c"])
  })
})
