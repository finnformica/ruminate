import { describe, expect, it } from "vitest"
import type { BlockDoc } from "../blocks/types"
import { updateText } from "../blocks/ops"
import { parse } from "../blocks/parse"
import { serialize } from "../blocks/serialize"
import { buildGraphSnapshot, noteDoc, type GraphSnapshot } from "./graph"
import { basketDoc, basketRootIds, basketToOps, unassignedIds } from "./basket"
import { applyOps, deleteBlockOps, docToOps } from "./ops"
import { withRootLinks } from "./tenant-root"

const NOW = 1000

/** A graph built the way the app builds one — through `docToOps`, so every
 * block carries its note's id as `notes_id`. */
function graphOf(notes: Record<string, string>): GraphSnapshot {
  let snapshot = buildGraphSnapshot([], [])
  for (const [id, markdown] of Object.entries(notes)) {
    // Through the write seam's root links (`withRootLinks`): a note is a
    // block the tenant root holds (docs/tenant-root.md).
    snapshot = applyOps(
      snapshot,
      withRootLinks(snapshot, docToOps(id, parse(markdown), snapshot)),
      NOW,
    )
  }
  return snapshot
}

const A =
  "- one\n  id:: blk_one0000000\n  - under one\n    id:: blk_under00000\n    - deeper\n      id:: blk_deeper0000\n- two\n  id:: blk_two0000000\n"

describe("the Unassigned basket", () => {
  it("is empty while every block is reached", () => {
    const snapshot = graphOf({ a: A })
    expect(unassignedIds(snapshot).size).toBe(0)
    expect(basketRootIds("a", snapshot)).toEqual([])
  })

  it("holds what a deleted block held, nested as it was, keyed by its notes_id", () => {
    const snapshot = graphOf({ a: A, b: "- b\n  id:: blk_b000000000\n" })
    const next = applyOps(snapshot, deleteBlockOps("blk_one0000000", snapshot), NOW + 1)
    expect([...unassignedIds(next)].sort()).toEqual(["blk_deeper0000", "blk_under00000"])
    // `deeper` is still under `under`, so the basket has one root.
    expect(basketRootIds("a", next)).toEqual(["blk_under00000"])
    expect(serialize(basketDoc("a", next))).toBe(
      "- under one\n  id:: blk_under00000\n  - deeper\n    id:: blk_deeper0000\n",
    )
    // It is a's basket, not b's: `notes_id` decides.
    expect(basketRootIds("b", next)).toEqual([])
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
        { op: "create", id: "blk_empty00000", type: "text", text: "  ", props: null, notesId: "a" },
        { op: "link", source: "blk_one0000000", destination: "blk_empty00000", sortKey: "a1" },
      ],
      NOW,
    )
    const next = applyOps(withBlank, deleteBlockOps("blk_one0000000", withBlank), NOW + 1)
    expect(next.nodes.has("blk_empty00000")).toBe(false)
    expect(basketRootIds("a", next)).toEqual(["blk_under00000"])
  })

  it("keeps a blank block that something else still holds", () => {
    // Only a block nothing holds any more is swept: one that another note
    // (or another row) still points at is that note's business.
    const shared = applyOps(
      graphOf({ a: A, b: "- b\n  id:: blk_b000000000\n" }),
      [
        { op: "create", id: "blk_empty00000", type: "text", text: "", props: null, notesId: "a" },
        { op: "link", source: "blk_one0000000", destination: "blk_empty00000", sortKey: "a1" },
        { op: "link", source: "blk_b000000000", destination: "blk_empty00000", sortKey: "a0" },
      ],
      NOW,
    )
    const next = applyOps(shared, deleteBlockOps("blk_one0000000", shared), NOW + 1)
    expect(next.nodes.has("blk_empty00000")).toBe(true)
    expect(basketRootIds("a", next)).toEqual(["blk_under00000"])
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
    expect(basketRootIds("a", next)).toEqual(["blk_deeper0000"])
    const doc = basketDoc("a", next)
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
          notesId: "a",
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
          notesId: "a",
        },
      ],
      NOW + 10,
    )
    expect(basketRootIds("a", later)).toEqual(["blk_new0000000", "blk_old0000000"])
  })

  it("leaves the basket once something links it again", () => {
    const snapshot = graphOf({ a: A })
    const dropped = applyOps(snapshot, deleteBlockOps("blk_one0000000", snapshot), NOW + 1)
    expect(basketRootIds("a", dropped)).toEqual(["blk_under00000"])
    // Paste-as-link puts `under` beneath `two`.
    const relinked = applyOps(
      dropped,
      [{ op: "link", source: "blk_two0000000", destination: "blk_under00000", sortKey: "a0" }],
      NOW + 2,
    )
    expect(basketRootIds("a", relinked)).toEqual([])
    expect(serialize(noteDoc("a", relinked)!)).toContain("  - under one")
  })
})

describe("the root's basket", () => {
  it("holds the unassigned blocks whose notes_id names no live note, and nothing else", () => {
    // `stray` was written in a note that is gone; `loose` in no note at all;
    // `mine` in a, which is there.
    const snapshot0 = graphOf({ a: A })
    const snapshot = applyOps(
      snapshot0,
      [
        {
          op: "create",
          id: "blk_stray00000",
          type: "text",
          text: "stray",
          props: null,
          notesId: "gone",
        },
        { op: "create", id: "blk_loose00000", type: "text", text: "loose", props: null },
        {
          op: "create",
          id: "blk_mine000000",
          type: "text",
          text: "mine",
          props: null,
          notesId: "a",
        },
      ],
      NOW + 1,
    )
    expect([...unassignedIds(snapshot)].sort()).toEqual([
      "blk_loose00000",
      "blk_mine000000",
      "blk_stray00000",
    ])
    expect(basketRootIds("corpus_root", snapshot).sort()).toEqual([
      "blk_loose00000",
      "blk_stray00000",
    ])
    expect(basketRootIds("a", snapshot)).toEqual(["blk_mine000000"])
  })

  it("is empty while every block has a note of its own", () => {
    const snapshot = graphOf({ a: A })
    const next = applyOps(snapshot, deleteBlockOps("blk_one0000000", snapshot), NOW + 1)
    expect(basketRootIds("corpus_root", next)).toEqual([])
  })
})

describe("basketToOps", () => {
  const basketed = () => {
    const snapshot = graphOf({ a: A })
    return applyOps(snapshot, deleteBlockOps("blk_one0000000", snapshot), NOW + 1)
  }

  it("an unchanged basket is no ops at all", () => {
    const snapshot = basketed()
    expect(basketToOps("a", basketDoc("a", snapshot), snapshot)).toEqual([])
  })

  it("typing in the basket is one setText, and never touches the outline", () => {
    const snapshot = basketed()
    const doc = updateText(basketDoc("a", snapshot), "blk_under00000", "edited")
    const ops = basketToOps("a", doc, snapshot)
    expect(ops).toEqual([{ op: "setText", id: "blk_under00000", text: "edited" }])
    const next = applyOps(snapshot, ops, NOW + 2)
    expect(serialize(noteDoc("a", next)!)).toBe("- two\n  id:: blk_two0000000\n")
  })

  it("deleting a basket root deletes it; what it held stays in the basket", () => {
    const snapshot = basketed()
    const ops = basketToOps("a", parse(""), snapshot)
    expect(ops).toEqual([{ op: "delete", id: "blk_under00000" }])
    const next = applyOps(snapshot, ops, NOW + 2)
    expect(next.nodes.has("blk_deeper0000")).toBe(true)
    expect(basketRootIds("a", next)).toEqual(["blk_deeper0000"])
  })

  it("removing a nested row in the basket deletes it too: there is nothing to unlink it into", () => {
    const snapshot = basketed()
    const before = basketDoc("a", snapshot)
    const under = before.blocks["blk_under00000"]
    const doc: BlockDoc = {
      ...before,
      blocks: { ...before.blocks, blk_under00000: { ...under, children: [] } },
    }
    delete doc.blocks["blk_deeper0000"]
    const ops = basketToOps("a", doc, snapshot)
    expect(ops).toEqual([
      { op: "unlink", source: "blk_under00000", destination: "blk_deeper0000" },
      { op: "delete", id: "blk_deeper0000" },
    ])
    expect(applyOps(snapshot, ops, NOW + 2).nodes.has("blk_deeper0000")).toBe(false)
  })

  it("a block written in the basket is created with the note as its note, hanging from nothing", () => {
    const snapshot = basketed()
    const doc = parse(serialize(basketDoc("a", snapshot)) + "- fresh\n  id:: blk_fresh00000\n")
    const ops = basketToOps("a", doc, snapshot)
    expect(ops).toEqual([
      { op: "create", id: "blk_fresh00000", type: "ul", text: "fresh", props: null, notesId: "a" },
    ])
    const next = applyOps(snapshot, ops, NOW + 2)
    expect(basketRootIds("a", next).sort()).toEqual(["blk_fresh00000", "blk_under00000"])
    expect(serialize(noteDoc("a", next)!)).toBe("- two\n  id:: blk_two0000000\n")
  })
})
