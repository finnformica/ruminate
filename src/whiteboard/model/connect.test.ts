import { describe, expect, it } from "vitest"
import { changeKind, sideTowards } from "./connect"
import { newConnector } from "./connectors"
import { newItem, sidesOf } from "./kinds"
import type { Board } from "./types"

describe("changeKind", () => {
  const board: Board = {
    items: [newItem("a", "rect", 0, 0, "A", "blue"), newItem("b", "rect", 300, 0, "B", "blue")],
    connectors: [
      newConnector("ab", "a", "b", { fromAnchor: { x: 1, y: 0.5 }, toAnchor: { x: 0, y: 0.5 } }),
      newConnector("odd", "a", "b", { fromAnchor: { x: 0.3, y: 0.1 } }),
    ],
    groups: [],
  }

  it("moves a connector's anchor to the same side of the new kind", () => {
    const changed = changeKind(board, ["a"], "diamond")
    expect(changed.items[0]?.kind).toBe("diamond")
    expect(changed.items[1]?.kind).toBe("rect")
    const ab = changed.connectors.find((c) => c.id === "ab")
    expect(ab?.fromAnchor).toEqual(sidesOf("diamond")[1])
    expect(ab?.toAnchor).toEqual({ x: 0, y: 0.5 })
  })

  it("keeps an anchor that was not on a side", () => {
    const changed = changeKind(board, ["a"], "star")
    const odd = changed.connectors.find((c) => c.id === "odd")
    expect(odd?.fromAnchor).toEqual({ x: 0.3, y: 0.1 })
  })

  it("re-anchors on both ends when both items change", () => {
    const changed = changeKind(board, ["a", "b"], "triangle")
    const ab = changed.connectors.find((c) => c.id === "ab")
    expect(ab?.fromAnchor).toEqual(sidesOf("triangle")[1])
    expect(ab?.toAnchor).toEqual(sidesOf("triangle")[3])
  })
})

describe("sideTowards", () => {
  it("names the side a direction faces", () => {
    expect(sideTowards(10, 1)).toBe(3)
    expect(sideTowards(-10, 1)).toBe(1)
    expect(sideTowards(1, 10)).toBe(0)
    expect(sideTowards(1, -10)).toBe(2)
  })
})
