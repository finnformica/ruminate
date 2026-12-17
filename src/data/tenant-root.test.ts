import { describe, expect, it } from "vitest"
import { parse } from "../blocks/parse"
import { basketRootIds, unassignedIds } from "./basket"
import {
  CORPUS_ROOT_ID,
  ROOT_TYPE,
  blockView,
  buildGraphSnapshot,
  childIdsOf,
  isRootHeld,
  noteView,
  opensAsNote,
  rootChildIds,
  type GraphSnapshot,
} from "./graph"
import { createNotesBuilder, noteFromNode } from "./note-meta"
import { orderedNoteIds } from "./note-order"
import {
  applyOps,
  deleteBlockOps,
  deleteNoteOps,
  deleteTargets,
  docToOps,
  noteIds,
  notesTouchedBy,
  type Op,
} from "./ops"
import { mergeSnapshots } from "./shared-mode"
import { demoteOps, promoteOps, rootLinkOps, rootLinksAt } from "./tenant-root"

const NOW = 1000

/** A graph built the way the app builds one — through `docToOps`, which
 * gives each page it makes a root link. */
function graphOf(notes: Record<string, string>): GraphSnapshot {
  let snapshot = buildGraphSnapshot([], [])
  for (const [id, markdown] of Object.entries(notes)) {
    snapshot = applyOps(snapshot, docToOps(id, parse(markdown), snapshot), NOW)
  }
  return snapshot
}

/** The root holding `ids` in order, as migration 0035 leaves every corpus. */
const rooted = (snapshot: GraphSnapshot, ids: string[]) =>
  applyOps(
    snapshot,
    [
      { op: "create", id: CORPUS_ROOT_ID, type: ROOT_TYPE, text: "", props: null },
      ...ids.map((id, index): Op => ({
        op: "link",
        source: CORPUS_ROOT_ID,
        destination: id,
        sortKey: `a${index}`,
      })),
    ],
    NOW + 1,
  )

const A =
  "- Customers\n  id:: blk_customers0\n  - Acme\n    id:: blk_acme000000\n    - call notes\n      id:: blk_call000000\n- two\n  id:: blk_two0000000\n"

describe("promoteOps", () => {
  it("links the block under the root, last, and writes nothing else", () => {
    const snapshot = rooted(graphOf({ a: A, b: "- b\n  id:: blk_b000000000\n" }), ["b", "a"])
    const ops = promoteOps(snapshot, "blk_customers0")
    expect(ops).toEqual([
      { op: "link", source: CORPUS_ROOT_ID, destination: "blk_customers0", sortKey: "a2" },
    ])
    const next = applyOps(snapshot, ops, NOW + 2)
    // A note now: listed after the others, with its children as its blocks.
    expect(rootChildIds(next)).toEqual(["b", "a", "blk_customers0"])
    expect(orderedNoteIds(next)).toEqual(["b", "a", "blk_customers0"])
    expect(noteIds(next)).toContain("blk_customers0")
    expect(noteFromNode("blk_customers0", next)?.displayName).toBe("Customers")
    expect(noteFromNode("blk_customers0", next)?.text).toBe("Acme\ncall notes")
    // And still a row in a, with its subtree, held where it was.
    expect(childIdsOf(next, "a")).toEqual(["blk_customers0", "blk_two0000000"])
    expect(childIdsOf(next, "blk_customers0")).toEqual(["blk_acme000000"])
    expect(unassignedIds(next).size).toBe(0)
  })

  it("a promoted h1 stays an h1: it opens as a page, and is still a heading in its note", () => {
    const snapshot = rooted(
      graphOf({ a: "# Calls\n  id:: blk_calls00000\n  - Monday\n    id:: blk_monday0000\n" }),
      ["a"],
    )
    const next = applyOps(snapshot, promoteOps(snapshot, "blk_calls00000"), NOW + 2)
    expect(next.nodes.get("blk_calls00000")?.type).toBe("h1")
    expect(rootChildIds(next)).toEqual(["a", "blk_calls00000"])
    // The page: its title is the heading's text, its rows the heading's.
    const page = noteView("blk_calls00000", next)
    expect(page?.doc.props?.title).toBe("Calls")
    expect(page?.doc.rootBlockIds).toEqual(["blk_monday0000"])
    expect(noteFromNode("blk_calls00000", next)?.type).toBe("note")
    // Its row in a: still a heading.
    expect(noteView("a", next)?.doc.blocks.blk_calls00000?.type).toBe("h1")
  })

  it("keeps a board's kind, and does nothing for a block the root holds, the root, or an unknown id", () => {
    const snapshot = rooted(graphOf({ a: A }), ["a"])
    const withBoard = applyOps(
      snapshot,
      [{ op: "setType", id: "blk_two0000000", type: "board" }],
      NOW + 2,
    )
    expect(promoteOps(withBoard, "blk_two0000000")).toEqual([
      { op: "link", source: CORPUS_ROOT_ID, destination: "blk_two0000000", sortKey: "a1" },
    ])
    expect(promoteOps(snapshot, "a")).toEqual([])
    expect(promoteOps(snapshot, CORPUS_ROOT_ID)).toEqual([])
    expect(promoteOps(snapshot, "blk_nowhere000")).toEqual([])
  })

  it("makes the root first where a corpus has none", () => {
    const snapshot = buildGraphSnapshot(
      [{ id: "blk_two0000000", type: "text", text: "two", props: null, updated_at: 1 }],
      [],
    )
    const ops = promoteOps(snapshot, "blk_two0000000")
    expect(ops.map((op) => op.op)).toEqual(["create", "link"])
    expect(ops[0]).toEqual({
      op: "create",
      id: CORPUS_ROOT_ID,
      type: ROOT_TYPE,
      text: "",
      props: null,
    })
    expect(isRootHeld(applyOps(snapshot, ops, NOW + 2), "blk_two0000000")).toBe(true)
  })
})

describe("demoteOps", () => {
  it("unlinks the note from the root and leaves its type, where it is still held", () => {
    const promoted = applyOps(
      rooted(graphOf({ a: A }), ["a"]),
      promoteOps(rooted(graphOf({ a: A }), ["a"]), "blk_customers0"),
      NOW + 2,
    )
    const type = promoted.nodes.get("blk_customers0")?.type
    const ops = demoteOps(promoted, "blk_customers0")
    expect(ops).toEqual([{ op: "unlink", source: CORPUS_ROOT_ID, destination: "blk_customers0" }])
    const next = applyOps(promoted, ops, NOW + 3)
    expect(next.nodes.get("blk_customers0")?.type).toBe(type)
    expect(rootChildIds(next)).toEqual(["a"])
    expect(noteIds(next)).toEqual(["a"])
    // Still a's row, with everything beneath it.
    expect(childIdsOf(next, "a")).toEqual(["blk_customers0", "blk_two0000000"])
    expect(childIdsOf(next, "blk_customers0")).toEqual(["blk_acme000000"])
    expect(unassignedIds(next).size).toBe(0)
  })

  it("a note nothing else holds lands in the root's basket, with its blocks", () => {
    const snapshot = rooted(graphOf({ a: A, b: "- b\n  id:: blk_b000000000\n" }), ["a", "b"])
    const next = applyOps(snapshot, demoteOps(snapshot, "b"), NOW + 2)
    expect(rootChildIds(next)).toEqual(["a"])
    // Its type stays: the root, not the type, says what a page is.
    expect(next.nodes.get("b")?.type).toBe("text")
    // No note reaches b or its block now; the basket shows b, with the block
    // beneath it.
    expect([...unassignedIds(next)].sort()).toEqual(["b", "blk_b000000000"])
    expect(basketRootIds(next)).toEqual(["b"])
    expect(childIdsOf(next, "b")).toEqual(["blk_b000000000"])
    // And Promote brings it back as a note.
    const back = applyOps(next, promoteOps(next, "b"), NOW + 3)
    expect(rootChildIds(back)).toEqual(["a", "b"])
    expect(basketRootIds(back)).toEqual([])
  })

  it("demotes a board or a tracker as any note: the root lets it go, its kind stays", () => {
    const snapshot = rooted(graphOf({ a: A, b: "- b\n" }), ["a", "b"])
    const withBoard = applyOps(snapshot, [{ op: "setType", id: "b", type: "board" }], NOW + 2)
    expect(demoteOps(withBoard, "b")).toEqual([
      { op: "unlink", source: CORPUS_ROOT_ID, destination: "b" },
    ])
    const next = applyOps(withBoard, demoteOps(withBoard, "b"), NOW + 3)
    expect(rootChildIds(next)).toEqual(["a"])
    expect(next.nodes.get("b")?.type).toBe("board")
    expect(isRootHeld(next, "b")).toBe(false)
  })

  it("does nothing for a block the root does not hold", () => {
    const held = rooted(graphOf({ a: A, b: "- b\n" }), ["a", "b"])
    const snapshot = applyOps(held, demoteOps(held, "b"), NOW + 2)
    expect(demoteOps(snapshot, "b")).toEqual([])
    expect(demoteOps(snapshot, "blk_two0000000")).toEqual([])
    expect(demoteOps(snapshot, "blk_nowhere000")).toEqual([])
  })
})

describe("deleteNoteOps and a promoted block", () => {
  it("deleting the note a block was written in leaves the promoted block, now a note, alone", () => {
    const rootedGraph = rooted(graphOf({ a: A }), ["a"])
    const promoted = applyOps(rootedGraph, promoteOps(rootedGraph, "blk_customers0"), NOW + 2)
    const ids = deleteNoteOps("a", promoted)
      .map((op) => (op as { id: string }).id)
      .sort()
    // `two` was a's alone; Customers and what it holds are the new note's.
    expect(ids).toEqual(["a", "blk_two0000000"])
    const next = applyOps(promoted, deleteNoteOps("a", promoted), NOW + 3)
    expect(rootChildIds(next)).toEqual(["blk_customers0"])
    expect(childIdsOf(next, "blk_customers0")).toEqual(["blk_acme000000"])
  })
})

describe("rootLinkOps", () => {
  it("links each new page under the root, after the last and in the order given", () => {
    const snapshot = rooted(graphOf({ a: A }), ["a"])
    const out = rootLinkOps(snapshot, ["n1", "n2", "n1"])
    expect(out).toEqual([
      { op: "link", source: CORPUS_ROOT_ID, destination: "n1", sortKey: "a1" },
      { op: "link", source: CORPUS_ROOT_ID, destination: "n2", sortKey: "a2" },
    ])
    const made = applyOps(
      snapshot,
      [
        { op: "create", id: "n1", type: "text", text: "One", props: null },
        { op: "create", id: "n2", type: "board", text: "Two", props: null },
        ...out,
      ],
      NOW + 2,
    )
    expect(rootChildIds(made)).toEqual(["a", "n1", "n2"])
  })

  it("leaves out a block the root holds and the root itself", () => {
    const snapshot = rooted(graphOf({ a: A }), ["a"])
    expect(rootLinkOps(snapshot, ["a", CORPUS_ROOT_ID])).toEqual([])
  })

  it("makes the root with the first page of a corpus that has none", () => {
    const snapshot = buildGraphSnapshot([], [])
    const out = rootLinkOps(snapshot, ["n1"])
    expect(out.map((op) => op.op)).toEqual(["create", "link"])
    const made = applyOps(
      snapshot,
      [{ op: "create", id: "n1", type: "text", text: "One", props: null }, ...out],
      NOW,
    )
    expect(rootChildIds(made)).toEqual(["n1"])
  })
})

describe("rootLinksAt", () => {
  const keyOf = (ops: Op[], id: string) =>
    (ops.find((op) => op.op === "link" && op.destination === id) as { sortKey: string }).sortKey

  it("puts an added row between its neighbours in the root's order", () => {
    const snapshot = rooted(graphOf({ a: A, b: "- b\n" }), ["a", "b"])
    const ops = rootLinksAt(snapshot, ["a", "blk_two0000000", "b"], new Set(["blk_two0000000"]))
    expect(ops).toHaveLength(1)
    const key = keyOf(ops, "blk_two0000000")
    expect(key > "a0" && key < "a1").toBe(true)
    expect(rootChildIds(applyOps(snapshot, ops, NOW + 2))).toEqual(["a", "blk_two0000000", "b"])
  })

  it("puts rows added first, last, and two in a row where they landed", () => {
    const snapshot = rooted(graphOf({ a: A }), ["a"])
    const ops = rootLinksAt(snapshot, ["x", "a", "y", "z"], new Set(["x", "y", "z"]))
    const made = applyOps(
      snapshot,
      [
        ...["x", "y", "z"].map((id): Op => ({
          op: "create",
          id,
          type: "text",
          text: id,
          props: null,
        })),
        ...ops,
      ],
      NOW + 2,
    )
    expect(rootChildIds(made)).toEqual(["x", "a", "y", "z"])
  })

  it("keeps a row the page did not show in its place, after the row before the insert", () => {
    // The root holds a, h, b; the page shows a and b only (h is hidden).
    const snapshot = rooted(graphOf({ a: A, h: "- h\n", b: "- b\n" }), ["a", "h", "b"])
    const ops = rootLinksAt(snapshot, ["a", "blk_two0000000", "b"], new Set(["blk_two0000000"]))
    expect(rootChildIds(applyOps(snapshot, ops, NOW + 2))).toEqual([
      "a",
      "blk_two0000000",
      "h",
      "b",
    ])
  })

  it("leaves out a row the root already holds", () => {
    const snapshot = rooted(graphOf({ a: A, b: "- b\n" }), ["a", "b"])
    expect(rootLinksAt(snapshot, ["a", "b"], new Set(["b"]))).toEqual([])
  })

  it("makes the root when the corpus has none", () => {
    const snapshot = buildGraphSnapshot(
      [{ id: "x", type: "text", text: "x", props: null, updated_at: 1 }],
      [],
    )
    const ops = rootLinksAt(snapshot, ["x"], new Set(["x"]))
    expect(ops.map((op) => op.op)).toEqual(["create", "link"])
    expect(rootChildIds(applyOps(snapshot, ops, NOW))).toEqual(["x"])
  })
})

describe("a demoted note and a demoted board, nested as rows: every reader agrees", () => {
  /** Note a holds `holder`, which holds a page `d` (with a child) and a
   * board `w`. Both were promoted, then demoted: the root holds
   * neither, and their types stay. */
  function demoted(): GraphSnapshot {
    const base = rooted(graphOf({ a: "- holder\n  id:: blk_holder000\n" }), ["a"])
    const made = applyOps(
      base,
      [
        { op: "create", id: "d", type: "text", text: "Old note", props: null },
        { op: "create", id: "blk_dchild0000", type: "text", text: "kept", props: null },
        { op: "create", id: "w", type: "board", text: "Wall", props: null },
        { op: "link", source: "blk_holder000", destination: "d", sortKey: "a0" },
        { op: "link", source: "blk_holder000", destination: "w", sortKey: "a1" },
        { op: "link", source: "d", destination: "blk_dchild0000", sortKey: "a0" },
        { op: "link", source: CORPUS_ROOT_ID, destination: "d", sortKey: "a1" },
        { op: "link", source: CORPUS_ROOT_ID, destination: "w", sortKey: "a2" },
      ],
      NOW + 2,
    )
    return applyOps(made, [...demoteOps(made, "d"), ...demoteOps(made, "w")], NOW + 3)
  }

  it("lists: neither is a note", () => {
    const graph = demoted()
    expect(rootChildIds(graph)).toEqual(["a"])
    expect(noteIds(graph)).toEqual(["a"])
    expect([...createNotesBuilder()(graph).keys()]).toEqual(["a"])
  })

  it("page open: neither opens as a page; each focuses as a block where it sits", () => {
    const graph = demoted()
    for (const id of ["d", "w"]) {
      expect(opensAsNote(graph, id)).toBe(false)
      expect(noteView(id, graph)).toBeNull()
      expect(noteFromNode(id, graph)).toBeNull()
      expect(blockView(id, graph)?.doc.rootBlockIds).toEqual([id])
    }
    // Still rows of a, under their types.
    expect(noteView("a", graph)?.doc.blocks.d?.type).toBe("text")
    expect(noteView("a", graph)?.doc.blocks.w?.type).toBe("board")
  })

  it("touched-by: an edit under the demoted note touches the note that holds it", () => {
    const graph = demoted()
    const ops: Op[] = [{ op: "setText", id: "blk_dchild0000", text: "edited" }]
    expect([...notesTouchedBy(graph, ops)]).toEqual(["a"])
  })

  it("delete: the demoted board deletes as a block; the note delete names nothing", () => {
    const graph = demoted()
    expect(deleteNoteOps("w", graph)).toEqual([])
    expect(deleteBlockOps("w", graph)).toEqual([
      { op: "unlink", source: "blk_holder000", destination: "w" },
      { op: "delete", id: "w" },
    ])
    const next = applyOps(graph, deleteBlockOps(["d", "w"], graph), NOW + 4)
    expect(next.nodes.has("d")).toBe(false)
    expect(next.nodes.has("w")).toBe(false)
    // A root child is never a block to delete: `deleteNoteOps` is its delete.
    expect(deleteBlockOps("a", graph)).toEqual([])
    // Delete everywhere on the rows: both are blocks, none asks the note dialog.
    expect(deleteTargets(graph, ["d", "w", "blk_holder000"])).toEqual({
      notes: [],
      blocks: ["d", "w", "blk_holder000"],
    })
    expect(deleteTargets(graph, ["a", "w"])).toEqual({ notes: ["a"], blocks: ["w"] })
  })

  it("a shared slice's root opens as a page by the merged graph's list, not by its type", () => {
    const own = demoted()
    const slice = {
      ...buildGraphSnapshot(
        [{ id: "s", type: "text", text: "Shared", props: null, updated_at: 1 }],
        [],
      ),
      sharedRoots: new Set(["s"]),
    }
    const merged = mergeSnapshots(own, slice)
    expect(opensAsNote(merged, "s")).toBe(true)
    expect(noteView("s", merged)).not.toBeNull()
    // The demoted note is still not one, merged or not.
    expect(opensAsNote(merged, "d")).toBe(false)
    expect(createNotesBuilder()(merged, ["s"]).has("s")).toBe(true)
  })
})
