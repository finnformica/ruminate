import { describe, expect, it } from "vitest"
import { parse } from "../blocks/parse"
import { basketRootIds, unassignedIds } from "./basket"
import {
  CORPUS_ROOT_ID,
  ROOT_TYPE,
  buildGraphSnapshot,
  childIdsOf,
  isRootHeld,
  noteView,
  rootChildIds,
  type GraphSnapshot,
} from "./graph"
import { noteFromNode } from "./note-meta"
import { orderedNoteIds } from "./note-order"
import { applyOps, deleteNoteOps, docToOps, noteIds, type Op } from "./ops"
import { demoteOps, promoteOps, withRootLinks } from "./tenant-root"

const NOW = 1000

/** A graph built the way the app builds one — through `docToOps`, so every
 * block carries its note's id as `notes_id`. */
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
    expect(next.nodes.get("blk_customers0")?.notes_id).toBe("a")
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

  it("makes the root first where a corpus has none (the sample graph)", () => {
    const snapshot = graphOf({ a: A })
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
    // Its type stays `note`: the root, not the type, says what a note is.
    expect(next.nodes.get("b")?.type).toBe("note")
    // No note reaches b or its block now; the basket shows b, with the block
    // beneath it.
    expect([...unassignedIds(next)].sort()).toEqual(["b", "blk_b000000000"])
    expect(basketRootIds(CORPUS_ROOT_ID, next)).toEqual(["b"])
    expect(basketRootIds("a", next)).toEqual([])
    expect(childIdsOf(next, "b")).toEqual(["blk_b000000000"])
    // And Promote brings it back as a note.
    const back = applyOps(next, promoteOps(next, "b"), NOW + 3)
    expect(rootChildIds(back)).toEqual(["a", "b"])
    expect(basketRootIds(CORPUS_ROOT_ID, back)).toEqual([])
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
    const snapshot = rooted(graphOf({ a: A, b: "- b\n" }), ["a"])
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

describe("withRootLinks", () => {
  it("adds a root link for every note a batch creates, each after the last", () => {
    const snapshot = rooted(graphOf({ a: A }), ["a"])
    const ops: Op[] = [
      { op: "create", id: "n1", type: "note", text: "One", props: null },
      { op: "create", id: "blk_plain00000", type: "text", text: "", props: null, notesId: "n1" },
      { op: "create", id: "n2", type: "board", text: "Two", props: null },
    ]
    const out = withRootLinks(snapshot, ops)
    expect(out.slice(0, 3)).toEqual(ops)
    expect(out.slice(3)).toEqual([
      { op: "link", source: CORPUS_ROOT_ID, destination: "n1", sortKey: "a1" },
      { op: "link", source: CORPUS_ROOT_ID, destination: "n2", sortKey: "a2" },
    ])
    expect(rootChildIds(applyOps(snapshot, out, NOW + 2))).toEqual(["a", "n1", "n2"])
  })

  it("leaves a batch alone that creates no note, or already links the note it creates", () => {
    const snapshot = rooted(graphOf({ a: A }), ["a"])
    const plain: Op[] = [{ op: "setText", id: "blk_two0000000", text: "2" }]
    expect(withRootLinks(snapshot, plain)).toEqual(plain)
    const linked: Op[] = [
      { op: "create", id: "n1", type: "note", text: "One", props: null },
      { op: "link", source: CORPUS_ROOT_ID, destination: "n1", sortKey: "Zz" },
    ]
    expect(withRootLinks(snapshot, linked)).toEqual(linked)
  })

  it("makes the root with the first note of a corpus that has none", () => {
    const snapshot = buildGraphSnapshot([], [])
    const out = withRootLinks(snapshot, [
      { op: "create", id: "n1", type: "note", text: "One", props: null },
    ])
    expect(out.map((op) => op.op)).toEqual(["create", "create", "link"])
    expect(rootChildIds(applyOps(snapshot, out, NOW))).toEqual(["n1"])
  })
})
