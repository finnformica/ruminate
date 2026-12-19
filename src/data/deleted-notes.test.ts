// tenant-guard: exempt — these tests read raw storage on purpose (that is how
// they pin what a delete left behind and what a restore brought back).
import { describe, expect, it } from "vitest"
import { parse } from "../blocks/parse"
import { deletedNotesOf, restoreNoteOps } from "./deleted-notes"
import { CORPUS_ROOT_ID, ROOT_TYPE, isRootHeld, rollup } from "./graph"
import type { NoteStore } from "./note-store"
import { deleteBlockOps, deleteNoteOps, docToOps, type Op } from "./ops"
import { createNodeSqlDriver } from "./sql-node-test-driver"
import { openSqlNoteStore } from "./sql-note-store"
import { applyOpsToStore, testEventContext } from "./store-test-support"
import { demoteOps, promoteOps, rootLinkOps } from "./tenant-root"

async function makeStore() {
  return openSqlNoteStore(createNodeSqlDriver())
}

/** Save a note as the app does: diff the doc against the live graph into
 * ops, which give a page it makes its root link (`docToOps`). */
async function seed(store: NoteStore, id: string, markdown: string) {
  const graph = await store.getGraph()
  return applyOpsToStore(store, docToOps(id, parse(markdown), graph))
}

const noteOf = async (store: NoteStore, id: string) => rollup(id, await store.getGraph())

/** Delete the note as the app does, over the store's live graph. */
async function deleteNote(store: NoteStore, id: string) {
  return applyOpsToStore(store, deleteNoteOps(id, await store.getGraph()))
}

/** Put the note back as Settings does: plan over every row, apply the batch. */
async function restore(store: NoteStore, id: string): Promise<Op[]> {
  const ops = restoreNoteOps(id, await store.getAllRows())
  await applyOpsToStore(store, ops)
  return ops
}

/** A flush from before migration 0035 (docs/tenant-root.md): the only time
 * a note-typed block that no root link names was a note. */
const BEFORE_0035 = testEventContext({ at: Date.UTC(2026, 10, 1) })

const A =
  "- one\n  id:: blk_one0000000\n- two\n  id:: blk_two0000000\n  - deep\n    id:: blk_deep000000\n"

describe("deletedNotesOf", () => {
  it("lists the tombstoned notes, newest first, with what comes back with each", async () => {
    const store = await makeStore()
    await seed(store, "a", A)
    await seed(store, "b", "- b\n  id:: blk_b000000000\n")
    expect(deletedNotesOf(await store.getAllRows())).toEqual([])

    await deleteNote(store, "a")
    await new Promise((resolve) => setTimeout(resolve, 2))
    await deleteNote(store, "b")
    const listed = deletedNotesOf(await store.getAllRows())
    expect(listed.map((note) => [note.id, note.blocks])).toEqual([
      ["b", 1],
      ["a", 3],
    ])
    expect(listed[0].deletedAt).toBeGreaterThan(listed[1].deletedAt)
  })

  it("names a note by its title, or by its id when it has none", async () => {
    const store = await makeStore()
    await applyOpsToStore(store, [
      { op: "create", id: "titled", type: "text", text: "A title", props: null },
      { op: "create", id: "untitled", type: "text", text: "untitled", props: null },
      ...rootLinkOps(await store.getGraph(), ["titled", "untitled"]),
    ])
    await deleteNote(store, "titled")
    await deleteNote(store, "untitled")
    const titles = deletedNotesOf(await store.getAllRows()).map((note) => note.title)
    expect(titles.sort()).toEqual(["A title", "untitled"])
  })
})

describe("restoreNoteOps", () => {
  it("restores a deleted note exactly as it was", async () => {
    const store = await makeStore()
    await seed(store, "a", A)
    await deleteNote(store, "a")
    expect(await noteOf(store, "a")).toBeNull()

    await restore(store, "a")
    expect(await noteOf(store, "a")).toBe(A)
    expect(deletedNotesOf(await store.getAllRows())).toEqual([])
  })

  it("is nothing for a note the rows hold live, or not at all", async () => {
    const store = await makeStore()
    await seed(store, "a", A)
    const rows = await store.getAllRows()
    expect(restoreNoteOps("a", rows)).toEqual([])
    expect(restoreNoteOps("nope", rows)).toEqual([])
  })

  it("re-links a block another note also holds, and leaves that note alone", async () => {
    const store = await makeStore()
    await seed(store, "a", "- mine\n  id:: blk_mine000000\n- shared\n  id:: blk_shared0000\n")
    await seed(store, "b", "- b\n  id:: blk_b000000000\n")
    await applyOpsToStore(store, [
      { op: "link", source: "b", destination: "blk_shared0000", sortKey: "a1" },
    ])
    const before = await noteOf(store, "b")

    await deleteNote(store, "a")
    // `shared` survived the delete (b holds it) and is still b's.
    expect(await noteOf(store, "b")).toBe(before)

    const ops = await restore(store, "a")
    // Only the note and the block that went with it are re-created; the
    // shared block is simply linked back beneath the note.
    expect(ops.filter((op) => op.op === "create").map((op) => (op as { id: string }).id)).toEqual(
      expect.arrayContaining(["a", "blk_mine000000"]),
    )
    expect(ops.filter((op) => op.op === "create")).toHaveLength(2)
    expect(await noteOf(store, "a")).toBe(
      "- mine\n  id:: blk_mine000000\n- shared\n  id:: blk_shared0000\n",
    )
    expect(await noteOf(store, "b")).toBe(before)
  })

  it("leaves the basket where it is, and does not bring back a block deleted on its own earlier", async () => {
    const store = await makeStore()
    await seed(store, "a", A)
    // Nothing reaches `stray`: the Unassigned basket.
    await applyOpsToStore(store, [
      {
        op: "create",
        id: "blk_stray00000",
        type: "text",
        text: "stray",
        props: null,
      },
    ])
    // `deep` is deleted deliberately, in its own right, before the note is.
    await applyOpsToStore(store, deleteBlockOps("blk_deep000000", await store.getGraph()))
    await new Promise((resolve) => setTimeout(resolve, 2))
    await deleteNote(store, "a")

    // The delete takes nothing it does not reach (docs/tenant-root.md):
    // `stray` stays live, in the basket, and comes back with nothing.
    expect((await store.getGraph()).nodes.has("blk_stray00000")).toBe(true)
    const listed = deletedNotesOf(await store.getAllRows())
    expect(listed.map((note) => [note.id, note.blocks])).toEqual([["a", 2]])

    await restore(store, "a")
    expect(await noteOf(store, "a")).toBe(
      "- one\n  id:: blk_one0000000\n- two\n  id:: blk_two0000000\n",
    )
    const graph = await store.getGraph()
    expect(graph.nodes.has("blk_stray00000")).toBe(true)
    expect(graph.nodes.has("blk_deep000000")).toBe(false)
  })

  it("keeps a link that was unlinked before the delete out of the restore", async () => {
    const store = await makeStore()
    await seed(store, "a", A)
    // Removing `one` from the outline is an unlink; the block goes to the basket.
    await applyOpsToStore(store, [{ op: "unlink", source: "a", destination: "blk_one0000000" }])
    await deleteNote(store, "a")
    await restore(store, "a")
    expect(await noteOf(store, "a")).toBe(
      "- two\n  id:: blk_two0000000\n  - deep\n    id:: blk_deep000000\n",
    )
    // `one` is back too, in the basket where it was.
    expect((await store.getGraph()).nodes.has("blk_one0000000")).toBe(true)
  })

  it("restores one of two notes deleted under one stamp, and not the other", async () => {
    const store = await makeStore()
    await seed(store, "a", A)
    await seed(store, "b", "- b\n  id:: blk_b000000000\n")
    const graph = await store.getGraph()
    // One flush lands both deletes: one writer, one `deleted_at`.
    await applyOpsToStore(store, [...deleteNoteOps("a", graph), ...deleteNoteOps("b", graph)])
    const rows = await store.getAllRows()
    const stamps = new Set(
      rows.nodes.filter((node) => node.id !== CORPUS_ROOT_ID).map((node) => node.deleted_at),
    )
    expect(stamps.size).toBe(1)

    await restore(store, "a")
    expect(await noteOf(store, "a")).toBe(A)
    expect(await noteOf(store, "b")).toBeNull()
    expect(deletedNotesOf(await store.getAllRows()).map((note) => note.id)).toEqual(["b"])
  })

  it("keeps the note's place in the manual order", async () => {
    const store = await makeStore()
    await seed(store, "a", A)
    await seed(store, "b", "- b\n  id:: blk_b000000000\n")
    await applyOpsToStore(store, [
      { op: "create", id: CORPUS_ROOT_ID, type: ROOT_TYPE, text: "", props: null },
      { op: "link", source: CORPUS_ROOT_ID, destination: "a", sortKey: "a0" },
      { op: "link", source: CORPUS_ROOT_ID, destination: "b", sortKey: "a1" },
    ])
    await deleteNote(store, "a")
    const ops = await restore(store, "a")
    expect(ops).toContainEqual({
      op: "link",
      source: CORPUS_ROOT_ID,
      destination: "a",
      sortKey: "a0",
    })
    const order = (await store.getGraph()).childLinks
      .get(CORPUS_ROOT_ID)
      ?.map((l) => l.destination_id)
    expect(order).toEqual(["a", "b"])
  })
})

describe("a deleted note's root link decides (docs/tenant-root.md)", () => {
  it("does not list a demoted note that was deleted later: the root let it go first", async () => {
    const store = await makeStore()
    await seed(store, "a", A)
    await seed(store, "b", "- b\n  id:: blk_b000000000\n")
    await applyOpsToStore(store, demoteOps(await store.getGraph(), "b"))
    // Demoted, b is a block: the block delete is its delete.
    await applyOpsToStore(store, deleteBlockOps("b", await store.getGraph()))
    const rows = await store.getAllRows()
    expect(rows.nodes.find((node) => node.id === "b")?.deleted_at).toEqual(expect.any(Number))
    expect(deletedNotesOf(rows)).toEqual([])
    expect(restoreNoteOps("b", rows)).toEqual([])
  })

  it("lists a deleted promoted heading by its root link, whatever its type", async () => {
    const store = await makeStore()
    await seed(store, "a", "# Calls\n  id:: blk_calls00000\n  - Monday\n    id:: blk_monday0000\n")
    await applyOpsToStore(store, promoteOps(await store.getGraph(), "blk_calls00000"))
    await applyOpsToStore(store, deleteNoteOps("blk_calls00000", await store.getGraph()))
    const listed = deletedNotesOf(await store.getAllRows())
    expect(listed.map((note) => [note.id, note.blocks])).toEqual([["blk_calls00000", 1]])
    await restore(store, "blk_calls00000")
    const graph = await store.getGraph()
    expect(isRootHeld(graph, "blk_calls00000")).toBe(true)
    expect(graph.nodes.get("blk_calls00000")?.type).toBe("h1")
  })

  /** A note of type `note` with one block, deleted at `at`: no root link
   * row names it, as before migration 0035. */
  async function deletedUnlinkedNote(store: NoteStore, at: number) {
    await seed(store, "a", A)
    await applyOpsToStore(store, [
      { op: "create", id: "old", type: "note", text: "Old", props: null },
      { op: "create", id: "blk_old0000000", type: "text", text: "kept", props: null },
      { op: "link", source: "old", destination: "blk_old0000000", sortKey: "a0" },
    ])
    await applyOpsToStore(
      store,
      [
        { op: "delete", id: "old" },
        { op: "delete", id: "blk_old0000000" },
      ],
      testEventContext({ at }),
    )
  }

  it("lists a note deleted before migration 0035 by its type, and restores it under the root as a heading", async () => {
    const store = await makeStore()
    await deletedUnlinkedNote(store, Date.UTC(2026, 10, 1))
    const rows = await store.getAllRows()
    expect(deletedNotesOf(rows).map((note) => [note.id, note.blocks])).toEqual([["old", 1]])
    const ops = restoreNoteOps("old", rows)
    // The root holds it again, last: after a, the one note it holds.
    expect(ops.at(-1)).toMatchObject({ op: "link", source: CORPUS_ROOT_ID, destination: "old" })
    await applyOpsToStore(store, ops)
    const graph = await store.getGraph()
    expect(isRootHeld(graph, "old")).toBe(true)
    // The `note` type is gone: it comes back a plain page.
    expect(graph.nodes.get("old")?.type).toBe("h1")
    expect(await noteOf(store, "old")).toBe("kept\n  id:: blk_old0000000\n")
  })

  it("lists no note for a note-typed block deleted since migration 0035 with no root link", async () => {
    const store = await makeStore()
    await deletedUnlinkedNote(store, Date.now())
    expect(deletedNotesOf(await store.getAllRows())).toEqual([])
  })

  it("brings back a demoted board the note held as a row, with the note", async () => {
    const store = await makeStore()
    await seed(store, "a", A)
    await applyOpsToStore(store, [
      { op: "create", id: "w", type: "board", text: "Wall", props: null },
      { op: "link", source: "blk_one0000000", destination: "w", sortKey: "a0" },
      { op: "link", source: CORPUS_ROOT_ID, destination: "w", sortKey: "b0" },
    ])
    await applyOpsToStore(store, demoteOps(await store.getGraph(), "w"))
    // Only a reaches the demoted board: the note's delete takes it, as a block.
    const ops = deleteNoteOps("a", await store.getGraph())
    expect(ops.map((op) => (op as { id: string }).id)).toContain("w")
    await applyOpsToStore(store, ops)
    const listed = deletedNotesOf(await store.getAllRows())
    expect(listed.map((note) => note.id)).toEqual(["a"])
    await restore(store, "a")
    const graph = await store.getGraph()
    expect(graph.nodes.get("w")?.type).toBe("board")
    expect(isRootHeld(graph, "w")).toBe(false)
    expect(await noteOf(store, "a")).toContain("id:: blk_one0000000")
  })

  it("restores a note's basket deleted with it before step 2, by the stamp alone", async () => {
    const store = await makeStore()
    await seed(store, "a", A)
    // A delete of a build before step 2 took the note's basket by its
    // `notes_id`: the note and a block nothing reaches, under one stamp.
    await applyOpsToStore(store, [
      { op: "create", id: "old", type: "note", text: "Old", props: null },
      { op: "create", id: "blk_basket0000", type: "text", text: "loose", props: null },
    ])
    await applyOpsToStore(
      store,
      [
        { op: "delete", id: "old" },
        { op: "delete", id: "blk_basket0000" },
      ],
      BEFORE_0035,
    )
    const rows = await store.getAllRows()
    expect(deletedNotesOf(rows).map((note) => [note.id, note.blocks])).toEqual([["old", 1]])
    await applyOpsToStore(store, restoreNoteOps("old", rows))
    const graph = await store.getGraph()
    expect(graph.nodes.has("old")).toBe(true)
    expect(graph.nodes.get("blk_basket0000")?.text).toBe("loose")
  })

  it("does not bring back a block of the same flush that a live block still holds", async () => {
    const store = await makeStore()
    await seed(store, "a", A)
    await applyOpsToStore(store, [
      { op: "create", id: "old", type: "note", text: "Old", props: null },
      { op: "create", id: "blk_basket0000", type: "text", text: "loose", props: null },
    ])
    // One flush: the old note, its basket block, and `one` of a — deleted on
    // its own, its link from a kept as a delete keeps its links.
    await applyOpsToStore(
      store,
      [
        { op: "delete", id: "old" },
        { op: "delete", id: "blk_basket0000" },
        { op: "delete", id: "blk_one0000000" },
      ],
      BEFORE_0035,
    )
    const ops = restoreNoteOps("old", await store.getAllRows())
    const revived = ops.filter((op) => op.op === "create").map((op) => (op as { id: string }).id)
    expect(revived.sort()).toEqual(["blk_basket0000", "old"])
  })

  it("brings back no basket by the stamp when another note shares it", async () => {
    const store = await makeStore()
    await seed(store, "a", A)
    await applyOpsToStore(store, [
      { op: "create", id: "old", type: "note", text: "Old", props: null },
      { op: "create", id: "blk_basket0000", type: "text", text: "loose", props: null },
    ])
    const graph = await store.getGraph()
    await applyOpsToStore(
      store,
      [
        { op: "delete", id: "old" },
        { op: "delete", id: "blk_basket0000" },
        ...deleteNoteOps("a", graph),
      ],
      BEFORE_0035,
    )
    const ops = restoreNoteOps("old", await store.getAllRows())
    expect(ops.filter((op) => op.op === "create").map((op) => (op as { id: string }).id)).toEqual([
      "old",
    ])
  })
})
