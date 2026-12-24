import { describe, expect, it } from "vitest"
import { EFT_BOARD } from "./eft-board"
import { treeOf } from "@finnformica/whiteboard"

describe("the EFT board", () => {
  const ids = new Set([...EFT_BOARD.items, ...EFT_BOARD.groups].map((node) => node.id))
  const byId = new Map(EFT_BOARD.items.map((item) => [item.id, item]))
  const tree = treeOf(EFT_BOARD)

  it("has unique ids and parents that exist", () => {
    expect(ids.size).toBe(EFT_BOARD.items.length + EFT_BOARD.groups.length)
    for (const node of [...EFT_BOARD.items, ...EFT_BOARD.groups])
      if (node.parent !== undefined) expect(ids.has(node.parent)).toBe(true)
  })

  it("keeps every item inside the frame that holds it", () => {
    for (const item of EFT_BOARD.items) {
      const frameId = tree.frameAround(item.id)
      if (frameId === undefined) continue
      const frame = byId.get(frameId)!
      expect(frame.kind).toBe("frame")
      expect(item.x).toBeGreaterThanOrEqual(0)
      expect(item.y).toBeGreaterThanOrEqual(0)
      expect(item.x + item.width).toBeLessThanOrEqual(frame.width)
      expect(item.y + item.height).toBeLessThanOrEqual(frame.height)
    }
  })

  it("connects items that exist", () => {
    for (const connector of EFT_BOARD.connectors) {
      for (const end of [connector.from, connector.to])
        if (typeof end === "string") expect(byId.has(end)).toBe(true)
    }
    expect(new Set(EFT_BOARD.connectors.map((c) => c.id)).size).toBe(EFT_BOARD.connectors.length)
  })

  it("uses the breadth of the kinds", () => {
    const kinds = new Set(EFT_BOARD.items.map((item) => item.kind))
    for (const kind of ["frame", "rect", "diamond", "pill", "sticky", "text"])
      expect(kinds.has(kind)).toBe(true)
    expect(EFT_BOARD.groups.length).toBeGreaterThan(0)
  })
})
