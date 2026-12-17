import { describe, expect, it } from "vitest"
import type { BlockDoc } from "../blocks/types"
import { updateText } from "../blocks/ops"
import { parse } from "../blocks/parse"
import { serialize } from "../blocks/serialize"
import { buildGraphSnapshot, noteDoc, type GraphSnapshot } from "./graph"
import { basketDoc, basketRootIds, basketToOps, unassignedIds } from "./basket"
import { applyOps, deleteBlockOps, docToOps } from "./ops"
import { demoteOps } from "./tenant-root"

const NOW = 1000

/** A graph built the way the app builds one — through `docToOps`, which
 * gives a page it makes its root link (docs/tenant-root.md). */
function graphOf(notes: Record<string, string>): GraphSnapshot {
  let snapshot = buildGraphSnapshot([], [])
  for (const [id, markdown] of Object.entries(notes)) {
    snapshot = applyOps(snapshot, docToOps(id, parse(markdown), snapshot), NOW)
  }
  return snapshot
}

const A =
  "- one\n  id:: blk_one0000000\n  - under one\n    id:: blk_under00000\n    - deeper\n      id:: blk_deeper0000\n- two\n  id:: blk_two0000000\n"

describe("the Unassigned basket", () => {
  it("is empty while every block is reached", () => {
    const snapshot = graphOf({ a: A })
    expect(unassignedIds(snapshot).size).toBe(0)
    expect(basketRootIds(snapshot)).toEqual([])
  })

  it("holds what a deleted block held, nested as it was", () => {
    const snapshot = graphOf({ a: A, b: "- b\n  id:: blk_b000000000\n" })
    const next = applyOps(snapshot, deleteBlockOps("blk_one0000000", snapshot), NOW + 1)
    expect([...unassignedIds(next)].sort()).toEqual(["blk_deeper0000", "blk_under00000"])
    // `deeper` is still under `under`, so the basket has one root.
    expect(basketRootIds(next)).toEqual(["blk_under00000"])
    expect(serialize(basketDoc(next))).toBe(
      "- under one\n  id:: blk_under00000\n  - deeper\n    id:: blk_deeper0000\n",
    )
    // The outline is untouched.
    expect(serialize(noteDoc("a", next)!)).toBe("- two\n  id:: blk_two0000000\n")
  })

  it("never shows a blank row: a deleted block's blank children go with it", () => {
    // Deleting `one` sets loose what it held. `under one` is rescued; an
    // empty line beside it has nothing to rescue, so it is not parked here
    // as a blank row.
    const withBlank = applyOps(
      graphOf({ a: A }),
      [
        { op: "create", id: "blk_empty00000", type: "text", text: "  ", props: null },
        { op: "link", source: "blk_one0000000", destination: "blk_empty00000", sortKey: "a1" },
      ],
      NOW,
    )
    const next = applyOps(withBlank, deleteBlockOps("blk_one0000000", withBlank), NOW + 1)
    expect(next.nodes.has("blk_empty00000")).toBe(false)
    expect(basketRootIds(next)).toEqual(["blk_under00000"])
  })

  it("keeps a blank block that something else still holds", () => {
    // Only a block nothing holds any more is swept: one that another note
    // (or another row) still points at is that note's business.
    const shared = applyOps(
      graphOf({ a: A, b: "- b\n  id:: blk_b000000000\n" }),
      [
        { op: "create", id: "blk_empty00000", type: "text", text: "", props: null },
        { op: "link", source: "blk_one0000000", destination: "blk_empty00000", sortKey: "a1" },
        { op: "link", source: "blk_b000000000", destination: "blk_empty00000", sortKey: "a0" },
      ],
      NOW,
    )
    const next = applyOps(shared, deleteBlockOps("blk_one0000000", shared), NOW + 1)
    expect(next.nodes.has("blk_empty00000")).toBe(true)
    expect(basketRootIds(next)).toEqual(["blk_under00000"])
  })

  it("shows a loop that nothing reaches, promoting one member as its root", () => {
    const snapshot = graphOf({ a: A })
    // deeper → under: a loop below `one`.
    const looped = applyOps(
      snapshot,
      [{ op: "link", source: "blk_deeper0000", destination: "blk_under00000", sortKey: "a0" }],
      NOW,
    )
    const next = applyOps(looped, deleteBlockOps("blk_one0000000", looped), NOW + 1)
    expect([...unassignedIds(next)].sort()).toEqual(["blk_deeper0000", "blk_under00000"])
    expect(basketRootIds(next)).toEqual(["blk_deeper0000"])
    const doc = basketDoc(next)
    expect(doc.rootBlockIds).toEqual(["blk_deeper0000"])
    expect(Object.keys(doc.blocks).sort()).toEqual(["blk_deeper0000", "blk_under00000"])
  })

  it("lists roots most recently changed first", () => {
    const snapshot = graphOf({ a: A })
    const next = applyOps(
      snapshot,
      [
        {
          op: "create",
          id: "blk_old0000000",
          type: "text",
          text: "old",
          props: null,
        },
      ],
      NOW - 10,
    )
    const later = applyOps(
      next,
      [
        {
          op: "create",
          id: "blk_new0000000",
          type: "text",
          text: "new",
          props: null,
        },
      ],
      NOW + 10,
    )
    expect(basketRootIds(later)).toEqual(["blk_new0000000", "blk_old0000000"])
  })

  it("leaves the basket once something links it again", () => {
    const snapshot = graphOf({ a: A })
    const dropped = applyOps(snapshot, deleteBlockOps("blk_one0000000", snapshot), NOW + 1)
    expect(basketRootIds(dropped)).toEqual(["blk_under00000"])
    // Paste-as-link puts `under` beneath `two`.
    const relinked = applyOps(
      dropped,
      [{ op: "link", source: "blk_two0000000", destination: "blk_under00000", sortKey: "a0" }],
      NOW + 2,
    )
    expect(basketRootIds(relinked)).toEqual([])
    expect(serialize(noteDoc("a", relinked)!)).toContain("  - under one")
  })
})

describe("one basket (docs/tenant-root.md, step 3)", () => {
  it("leaves out a slice someone shared: its root and what it reaches are theirs", () => {
    const own = graphOf({ a: A })
    const merged = applyOps(
      own,
      [
        { op: "create", id: "shared_root", type: "text", text: "Book club", props: null },
        { op: "create", id: "blk_shared0000", type: "ul", text: "a pick", props: null },
        { op: "link", source: "shared_root", destination: "blk_shared0000", sortKey: "a0" },
      ],
      NOW + 1,
    )
    expect(basketRootIds(merged)).toEqual(["shared_root"])
    const withSlice: GraphSnapshot = { ...merged, sharedRoots: new Set(["shared_root"]) }
    expect(basketRootIds(withSlice)).toEqual([])
  })

  it("holds every live block no page reaches, whichever note it was written in", () => {
    const snapshot0 = graphOf({ a: A, b: "- b\n  id:: blk_b000000000\n" })
    const snapshot = applyOps(
      snapshot0,
      [
        ...deleteBlockOps("blk_one0000000", snapshot0),
        { op: "create", id: "blk_loose00000", type: "text", text: "loose", props: null },
      ],
      NOW + 1,
    )
    expect(basketRootIds(snapshot).sort()).toEqual(["blk_loose00000", "blk_under00000"])
    // What a page reaches is not in it, nor is a page, nor the root.
    expect(unassignedIds(snapshot).has("blk_two0000000")).toBe(false)
    expect(unassignedIds(snapshot).has("blk_b000000000")).toBe(false)
    expect(unassignedIds(snapshot).has("a")).toBe(false)
    expect(unassignedIds(snapshot).has("corpus_root")).toBe(false)
  })

  it("leaves out a block that a page reaches through any chain, held anywhere else too", () => {
    const snapshot0 = graphOf({ a: A, b: "- b\n  id:: blk_b000000000\n" })
    // `deeper` is held by `b` as well; deleting `one` sets `under` loose,
    // but `deeper` is still reached through `b`.
    const linked = applyOps(
      snapshot0,
      [{ op: "link", source: "blk_b000000000", destination: "blk_deeper0000", sortKey: "a0" }],
      NOW,
    )
    const next = applyOps(linked, deleteBlockOps("blk_one0000000", linked), NOW + 1)
    expect([...unassignedIds(next)]).toEqual(["blk_under00000"])
  })

  it("holds a demoted page that nothing else holds", () => {
    const snapshot = graphOf({ a: A, b: "- b\n  id:: blk_b000000000\n" })
    const next = applyOps(snapshot, demoteOps(snapshot, "b"), NOW + 1)
    expect(basketRootIds(next)).toEqual(["b"])
    expect(serialize(basketDoc(next))).toContain("id:: blk_b000000000")
  })

  it("shows a loop of unreached blocks once", () => {
    const snapshot = graphOf({ a: A })
    const looped = applyOps(
      snapshot,
      [
        { op: "create", id: "blk_x000000000", type: "text", text: "x", props: null },
        { op: "create", id: "blk_y000000000", type: "text", text: "y", props: null },
        { op: "link", source: "blk_x000000000", destination: "blk_y000000000", sortKey: "a0" },
        { op: "link", source: "blk_y000000000", destination: "blk_x000000000", sortKey: "a0" },
      ],
      NOW + 1,
    )
    expect(basketRootIds(looped)).toEqual(["blk_x000000000"])
    expect(Object.keys(basketDoc(looped).blocks).sort()).toEqual([
      "blk_x000000000",
      "blk_y000000000",
    ])
  })
})

describe("basketToOps", () => {
  const basketed = () => {
    const snapshot = graphOf({ a: A })
    return applyOps(snapshot, deleteBlockOps("blk_one0000000", snapshot), NOW + 1)
  }

  it("an unchanged basket is no ops at all", () => {
    const snapshot = basketed()
    expect(basketToOps(basketDoc(snapshot), snapshot)).toEqual([])
  })

  it("typing in the basket is one setText, and never touches the outline", () => {
    const snapshot = basketed()
    const doc = updateText(basketDoc(snapshot), "blk_under00000", "edited")
    const ops = basketToOps(doc, snapshot)
    expect(ops).toEqual([{ op: "setText", id: "blk_under00000", text: "edited" }])
    const next = applyOps(snapshot, ops, NOW + 2)
    expect(serialize(noteDoc("a", next)!)).toBe("- two\n  id:: blk_two0000000\n")
  })

  it("deleting a basket root deletes it; what it held stays in the basket", () => {
    const snapshot = basketed()
    const ops = basketToOps(parse(""), snapshot)
    expect(ops).toEqual([{ op: "delete", id: "blk_under00000" }])
    const next = applyOps(snapshot, ops, NOW + 2)
    expect(next.nodes.has("blk_deeper0000")).toBe(true)
    expect(basketRootIds(next)).toEqual(["blk_deeper0000"])
  })

  it("removing a nested row in the basket deletes it too: there is nothing to unlink it into", () => {
    const snapshot = basketed()
    const before = basketDoc(snapshot)
    const under = before.blocks["blk_under00000"]
    const doc: BlockDoc = {
      ...before,
      blocks: { ...before.blocks, blk_under00000: { ...under, children: [] } },
    }
    delete doc.blocks["blk_deeper0000"]
    const ops = basketToOps(doc, snapshot)
    expect(ops).toEqual([
      { op: "unlink", source: "blk_under00000", destination: "blk_deeper0000" },
      { op: "delete", id: "blk_deeper0000" },
    ])
    expect(applyOps(snapshot, ops, NOW + 2).nodes.has("blk_deeper0000")).toBe(false)
  })

  it("a block written in the basket is created hanging from nothing", () => {
    const snapshot = basketed()
    const doc = parse(serialize(basketDoc(snapshot)) + "- fresh\n  id:: blk_fresh00000\n")
    const ops = basketToOps(doc, snapshot)
    expect(ops).toEqual([
      { op: "create", id: "blk_fresh00000", type: "ul", text: "fresh", props: null },
    ])
    const next = applyOps(snapshot, ops, NOW + 2)
    expect(basketRootIds(next).sort()).toEqual(["blk_fresh00000", "blk_under00000"])
    expect(serialize(noteDoc("a", next)!)).toBe("- two\n  id:: blk_two0000000\n")
  })
})
