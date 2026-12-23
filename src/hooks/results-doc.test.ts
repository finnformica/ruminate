import { describe, expect, it } from "vitest"
import type { LinkRow, NodeRow } from "../../worker/handlers/replica-payload"
import type { BlockDoc } from "../blocks/types"
import {
  BOARD_TYPE,
  CORPUS_ROOT_ID,
  PAGE_TYPE,
  buildGraphSnapshot,
  rootChildIds,
  rootView,
} from "../data/graph"
import { applyOps, type Op } from "../data/ops"
import { rootToOps } from "./results-doc"

/**
 * **The Root frame's edit** (`rootToOps`, docs/graph-walk.md, decision 5):
 * the rows beneath a note row edit as they do in the note, a note row's
 * text is the note's title, a move of one note row is the root's link to
 * it, a row added at the top level becomes a page where it landed, and a
 * row taken out lets go of the root (docs/tenant-root.md, section 5.4).
 */

const node = (id: string, text: string, type = "text"): NodeRow => ({
  id,
  type,
  text,
  props: null,
  updated_at: 0,
})
const link = (source: string, destination: string, sortKey = "a0"): LinkRow => ({
  source_id: source,
  destination_id: destination,
  kind: "child",
  sort_key: sortKey,
  updated_at: 0,
})

// The root holds Cherry, Apple and a board, Banana, in that order.
const graph = buildGraphSnapshot(
  [
    node(CORPUS_ROOT_ID, "", "corpus_root"),
    node("c", "Cherry", PAGE_TYPE),
    node("a", "Apple", PAGE_TYPE),
    node("b", "Banana", BOARD_TYPE),
    node("blk_seed", "Seed"),
  ],
  [
    link(CORPUS_ROOT_ID, "c", "a0"),
    link(CORPUS_ROOT_ID, "a", "a1"),
    link(CORPUS_ROOT_ID, "b", "a2"),
    link("a", "blk_seed"),
  ],
)
const shown = rootView(graph).doc

const withBlocks = (doc: BlockDoc, patch: Partial<BlockDoc>): BlockDoc => ({ ...doc, ...patch })
const rootLinks = (ops: Op[]) =>
  ops.filter((op) => op.op === "link" && op.source === CORPUS_ROOT_ID)

describe("rootToOps", () => {
  it("writes the root's link for a moved note row", () => {
    const next = withBlocks(shown, { rootBlockIds: ["a", "c", "b"] })
    const ops = rootToOps(next, shown, graph, { movable: true })
    // Every note has its key on the root, so a move is one link: the moved
    // row's, between its new neighbours (`moveNoteOps`).
    expect(rootLinks(ops).map((op) => op.op === "link" && op.destination)).toEqual(["a"])
  })

  it("writes no order when the rows may not move (a filter or a sort is on)", () => {
    const next = withBlocks(shown, { rootBlockIds: ["a", "c", "b"] })
    expect(rootToOps(next, shown, graph)).toEqual([])
  })

  it("renames a note when its row's text is retyped, and links nothing to the root", () => {
    const next = withBlocks(shown, {
      blocks: { ...shown.blocks, a: { ...shown.blocks.a, text: "Apricot" } },
    })
    expect(rootToOps(next, shown, graph, { movable: true })).toEqual([
      { op: "setText", id: "a", text: "Apricot" },
    ])
  })

  it("makes a new block in the note it sits in", () => {
    const next = withBlocks(shown, {
      blocks: {
        ...shown.blocks,
        a: { ...shown.blocks.a, children: ["blk_seed", "blk_new"] },
        blk_new: { id: "blk_new", type: "text", text: "New", children: [] },
      },
    })
    const ops = rootToOps(next, shown, graph)
    expect(ops).toContainEqual(expect.objectContaining({ op: "create", id: "blk_new" }))
    expect(ops).toContainEqual(
      expect.objectContaining({ op: "link", source: "a", destination: "blk_new" }),
    )
    expect(rootLinks(ops)).toEqual([])
  })

  it("leaves a block the filter hid in its note", () => {
    // Filtered, Apple's row showed none of its blocks.
    const filtered = withBlocks(shown, {
      blocks: { ...shown.blocks, a: { ...shown.blocks.a, children: [] } },
    })
    const next = withBlocks(filtered, {
      blocks: { ...filtered.blocks, c: { ...filtered.blocks.c, text: "Cherries" } },
    })
    expect(rootToOps(next, filtered, graph)).toEqual([{ op: "setText", id: "c", text: "Cherries" }])
  })

  it("makes a new row at the top level a page: its create, and one root link where it landed", () => {
    const next = withBlocks(shown, {
      rootBlockIds: ["c", "blk_new", "a", "b"],
      blocks: {
        ...shown.blocks,
        blk_new: { id: "blk_new", type: "todo", text: "Pasted", children: [] },
      },
    })
    const ops = rootToOps(next, shown, graph, { movable: true })
    expect(ops).toContainEqual({
      op: "create",
      id: "blk_new",
      type: "todo",
      text: "Pasted",
      props: null,
    })
    const links = rootLinks(ops)
    expect(links).toHaveLength(1)
    const key = (links[0] as { sortKey: string }).sortKey
    expect(key > "a0" && key < "a1").toBe(true)
    expect(ops.some((op) => op.op === "unlink")).toBe(false)
    expect(rootChildIds(applyOps(graph, ops, 1))).toEqual(["c", "blk_new", "a", "b"])
  })

  it("links a block that lives elsewhere at the top level, kept where it was (a paste by id)", () => {
    const next = withBlocks(shown, {
      rootBlockIds: ["c", "a", "b", "blk_seed"],
      blocks: {
        ...shown.blocks,
        blk_seed: { id: "blk_seed", type: "text", text: "Seed", children: [] },
      },
    })
    const ops = rootToOps(next, shown, graph, { movable: true })
    expect(ops.some((op) => op.op === "create")).toBe(false)
    expect(ops.some((op) => op.op === "unlink")).toBe(false)
    expect(rootLinks(ops)).toEqual([
      expect.objectContaining({ op: "link", source: CORPUS_ROOT_ID, destination: "blk_seed" }),
    ])
    const after = applyOps(graph, ops, 1)
    expect(rootChildIds(after)).toEqual(["c", "a", "b", "blk_seed"])
    // Still Apple's row too: one block in two places.
    expect(after.childLinks.get("a")?.map((l) => l.destination_id)).toEqual(["blk_seed"])
  })

  it("keeps a top-level row a filter hid in its place when a row is added beside it", () => {
    // The root holds Cherry, a hidden Hazel, Apple and Banana; the page
    // showed Cherry, Apple and Banana.
    const withHidden = applyOps(
      graph,
      [
        { op: "create", id: "h", type: "text", text: "Hazel", props: null },
        { op: "link", source: CORPUS_ROOT_ID, destination: "h", sortKey: "a0V" },
      ],
      1,
    )
    const next = withBlocks(shown, {
      rootBlockIds: ["c", "blk_new", "a", "b"],
      blocks: {
        ...shown.blocks,
        blk_new: { id: "blk_new", type: "text", text: "New", children: [] },
      },
    })
    const ops = rootToOps(next, shown, withHidden)
    expect(rootChildIds(applyOps(withHidden, ops, 2))).toEqual(["c", "blk_new", "h", "a", "b"])
  })

  it("retypes a top-level row, as any row's type is the edit's to change", () => {
    const next = withBlocks(shown, {
      blocks: { ...shown.blocks, c: { ...shown.blocks.c, type: "todo" } },
    })
    expect(rootToOps(next, shown, graph, { movable: true })).toEqual([
      { op: "setType", id: "c", type: "todo" },
    ])
  })

  it("a row taken out of the top level lets go of the root, and stays", () => {
    const next = withBlocks(shown, { rootBlockIds: ["c", "b"] })
    const ops = rootToOps(next, shown, graph, { movable: true })
    expect(ops).toEqual([{ op: "unlink", source: CORPUS_ROOT_ID, destination: "a" }])
    const after = applyOps(graph, ops, 1)
    expect(rootChildIds(after)).toEqual(["c", "b"])
    // Not deleted: it holds a block, and lands in the Unassigned basket.
    expect(after.nodes.has("a")).toBe(true)
  })

  it("a blank row taken out of the top level is deleted", () => {
    const withBlank = applyOps(
      graph,
      [
        { op: "create", id: "blank", type: "ul", text: "", props: null },
        { op: "link", source: CORPUS_ROOT_ID, destination: "blank", sortKey: "a3" },
      ],
      1,
    )
    const shownBlank = rootView(withBlank).doc
    const next = withBlocks(shownBlank, { rootBlockIds: ["c", "a", "b"] })
    const ops = rootToOps(next, shownBlank, withBlank, { movable: true })
    const after = applyOps(withBlank, ops, 2)
    expect(rootChildIds(after)).toEqual(["c", "a", "b"])
    expect(after.nodes.has("blank")).toBe(false)
  })

  it("a row indented under another moves there and lets go of the root", () => {
    const next = withBlocks(shown, {
      rootBlockIds: ["a", "b"],
      blocks: { ...shown.blocks, a: { ...shown.blocks.a, children: ["blk_seed", "c"] } },
    })
    const after = applyOps(graph, rootToOps(next, shown, graph, { movable: true }), 1)
    expect(rootChildIds(after)).toEqual(["a", "b"])
    expect(after.childLinks.get("a")?.map((l) => l.destination_id)).toEqual(["blk_seed", "c"])
    expect(after.nodes.get("c")?.text).toBe("Cherry")
  })
})
