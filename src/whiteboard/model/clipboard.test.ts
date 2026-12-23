import { describe, expect, it } from "vitest"
import { copySelection, pasteBoard } from "./clipboard"
import { newItem } from "./kinds"
import { newConnector } from "./connectors"
import type { Board } from "./types"

const namer = () => {
  let n = 1
  return () => `new-copy-${n++}`
}

const board: Board = {
  items: [
    newItem("frame", "frame", 0, 0, "Frame", "violet", { width: 400, height: 300 }),
    newItem("a", "rect", 40, 40, "A", "blue", { parent: "frame" }),
    newItem("b", "rect", 200, 40, "B", "blue", { parent: "frame" }),
    newItem("c", "sticky", 600, 600, "C", "yellow"),
    newItem("d", "sticky", 800, 600, "D", "yellow"),
  ],
  connectors: [
    newConnector("ab", "a", "b"),
    newConnector("ac", "a", "c"),
    newConnector("free", { x: 10, y: 10 }, "d", { points: [{ x: 5, y: 5 }] }),
  ],
  groups: [],
}

describe("copySelection", () => {
  it("renames the copies in order and offsets top-level items only", () => {
    const copy = copySelection(board, ["frame"], { x: 24, y: 24 }, namer())
    expect(copy.names.get("frame")).toBe("new-copy-1")
    const frame = copy.items.find((item) => item.id === "new-copy-1")
    expect(frame).toMatchObject({ x: 24, y: 24, kind: "frame" })
    const a = copy.items.find((item) => item.id === copy.names.get("a"))
    expect(a).toMatchObject({ x: 40, y: 40, parent: "new-copy-1" })
    const ab = copy.connectors.find((c) => c.id === copy.names.get("ab"))
    expect(ab).toMatchObject({ from: copy.names.get("a"), to: copy.names.get("b") })
    expect(copy.connectors.map((c) => c.id)).toHaveLength(1)
  })

  it("brings a chosen connector along when one end is copied or free", () => {
    const copy = copySelection(board, ["d"], { x: 24, y: 24 }, namer(), ["free"])
    const free = copy.connectors[0]
    expect(free?.from).toEqual({ x: 34, y: 34 })
    expect(free?.to).toBe("new-copy-1")
    expect(free?.points).toEqual([{ x: 29, y: 29 }])
    expect(copy.connectors.find((c) => c.id === "ac")).toBeUndefined()
  })
})

describe("pasteBoard", () => {
  it("lifts an item out of a frame that was not copied and corrects its position", () => {
    const clip = { board, ids: ["a"], arrows: [], box: null, pastes: 1 }
    const paste = pasteBoard(clip, board, { x: 24, y: 24 }, namer())
    expect(paste.items).toHaveLength(1)
    expect(paste.items[0]).toMatchObject({ id: "new-copy-1", x: 64, y: 64, parent: "frame" })
    expect(paste.made.has("new-copy-1")).toBe(true)
  })

  it("drops the parent when the board no longer has it", () => {
    const later: Board = {
      ...board,
      items: board.items.filter((item) => item.id !== "frame" && item.parent !== "frame"),
    }
    const clip = { board, ids: ["a"], arrows: [], box: null, pastes: 1 }
    const paste = pasteBoard(clip, later, { x: 0, y: 0 }, namer())
    expect(paste.items[0]).toMatchObject({ x: 40, y: 40, parent: undefined })
  })

  it("drops a connector whose other end is gone", () => {
    const later: Board = { ...board, items: board.items.filter((item) => item.id !== "c") }
    const clip = { board, ids: ["a"], arrows: ["ac"], box: null, pastes: 1 }
    const paste = pasteBoard(clip, later, { x: 0, y: 0 }, namer())
    expect(paste.connectors).toEqual([])
    expect(paste.made.size).toBe(1)
  })
})
