import { describe, expect, it } from "vitest"
import { CORPUS_ROOT_ID, buildGraphSnapshot, childIdsOf } from "./graph"
import { newDiagramOps } from "./new-diagram"
import { applyOps } from "./ops"

describe("newDiagramOps", () => {
  it("makes an empty diagram the root holds, last, and the root where there is none", () => {
    const empty = buildGraphSnapshot([], [])
    const ops = newDiagramOps(empty, "blk_dia0000000")
    const next = applyOps(empty, ops, 1)
    expect(next.nodes.get("blk_dia0000000")).toMatchObject({ type: "diagram", text: "" })
    expect(next.nodes.has(CORPUS_ROOT_ID)).toBe(true)
    expect(childIdsOf(next, CORPUS_ROOT_ID)).toEqual(["blk_dia0000000"])
    const again = applyOps(next, newDiagramOps(next, "blk_dia0000001"), 2)
    expect(childIdsOf(again, CORPUS_ROOT_ID)).toEqual(["blk_dia0000000", "blk_dia0000001"])
  })
})
