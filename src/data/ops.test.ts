import { describe, expect, it } from "vitest"
import { emptyBlock, indentBlock, insertAfter, removeBlock, updateText } from "../blocks/ops"
import { parse } from "../blocks/parse"
import { serialize } from "../blocks/serialize"
import type { BlockDoc } from "../blocks/types"
import type { LinkRow, NodeRow } from "../../worker/handlers/replica-payload"
import {
  BOARD_TYPE,
  CHILD_KIND,
  CORPUS_ROOT_ID,
  ROOT_TYPE,
  blockView,
  buildGraphSnapshot,
  docToGraph,
  noteDoc,
  isRootHeld,
  noteView,
  parentIdsOf,
  rootChildIds,
  sortKeyBetween,
  type GraphSnapshot,
} from "./graph"
import {
  applyOps,
  deleteBlockOps,
  deleteNoteOps,
  deleteSubtreeOps,
  docToOps,
  linkBlockOps,
  notesTouchedBy,
  parentCount,
  type Op,
} from "./ops"
import { unassignedIds } from "./basket"

const NOW = 1000

/** A graph holding these notes, from canonical markdown, each a block the
 * tenant root holds (docs/tenant-root.md), in the order given. */
function graphOf(notes: Record<string, string>): GraphSnapshot {
  const nodes: NodeRow[] = [
    { id: CORPUS_ROOT_ID, type: ROOT_TYPE, text: "", props: null, updated_at: 1 },
  ]
  const links: LinkRow[] = []
  let key: string | null = null
  for (const [id, markdown] of Object.entries(notes)) {
    const g = docToGraph(id, serialize(parse(markdown)), 1)
    nodes.push(...g.nodes)
    links.push(...g.links)
    key = sortKeyBetween(key, null)
    links.push({
      source_id: CORPUS_ROOT_ID,
      destination_id: id,
      kind: CHILD_KIND,
      sort_key: key,
      updated_at: 1,
    })
  }
  return buildGraphSnapshot(nodes, links)
}

/** The note's doc as bytes — what the editor holds. */
const walk = (snapshot: GraphSnapshot, id: string) => {
  const doc = noteDoc(id, snapshot)
  return doc ? serialize(doc) : null
}

const kinds = (ops: Op[]) => ops.map((op) => op.op)

const A =
  "- one\n  id:: blk_one0000000\n- two\n  id:: blk_two0000000\n  - deep\n    id:: blk_deep000000\n"

describe("docToOps", () => {
  it("an edit to a board's outline leaves it a board: the root's kind is not the doc's", () => {
    const snapshot = applyOps(
      graphOf({ a: A }),
      [{ op: "setType", id: "a", type: BOARD_TYPE }],
      NOW,
    )
    const doc = updateText(noteDoc("a", snapshot) as BlockDoc, "blk_one0000000", "one!")
    const ops = docToOps("a", doc, snapshot)
    expect(ops).toEqual([{ op: "setText", id: "blk_one0000000", text: "one!" }])
    expect(applyOps(snapshot, ops, NOW).nodes.get("a")?.type).toBe(BOARD_TYPE)
    // And a board is a note to every pass that asks: deleted as one, held
    // as a root, never a block.
    expect(kinds(deleteNoteOps("a", snapshot))).toContain("delete")
    expect(deleteBlockOps("a", snapshot)).toEqual([])
    expect(unassignedIds(snapshot).has("a")).toBe(false)
  })

  it("a note the graph lacks: create the note and every block, link them in order", () => {
    const empty = buildGraphSnapshot([], [])
    const ops = docToOps("a", parse(A), empty)
    // …then the root, and the root's link: a page by its position.
    expect(kinds(ops)).toEqual([
      "create",
      "create",
      "create",
      "create",
      "link",
      "link",
      "link",
      "create",
      "link",
    ])
    expect(ops[0]).toMatchObject({ op: "create", id: "a", type: "h1", text: "a" })
    const next = applyOps(empty, ops, NOW)
    expect(walk(next, "a")).toBe(A)
    expect(isRootHeld(next, "a")).toBe(true)
  })

  it("an unchanged doc is no ops at all", () => {
    const snapshot = graphOf({ a: A })
    expect(docToOps("a", noteDoc("a", snapshot)!, snapshot)).toEqual([])
  })

  it("a doc that shows part of the note edits only what it shows", () => {
    const snapshot = graphOf({ a: A })
    // A view of the note with `one` filtered out: `two` and `deep` alone.
    const whole = noteDoc("a", snapshot)!
    const shown: BlockDoc = {
      ...whole,
      rootBlockIds: ["blk_two0000000"],
      blocks: {
        blk_two0000000: whole.blocks.blk_two0000000,
        blk_deep000000: whole.blocks.blk_deep000000,
      },
    }
    // Handed back as it was: nothing — `one` is hidden, not removed.
    expect(docToOps("a", shown, snapshot, undefined, "a", shown)).toEqual([])
    // Whereas without saying what was shown, the same doc removes `one`.
    expect(kinds(docToOps("a", shown, snapshot))).toEqual(["unlink"])

    // A row added after `two` follows it in the note; `one` stays first.
    const fresh = emptyBlock("ul", "three")
    const added = insertAfter(shown, "blk_two0000000", fresh)
    const ops = docToOps("a", added, snapshot, undefined, "a", shown)
    expect(kinds(ops)).toEqual(["create", "link"])
    const after = applyOps(snapshot, ops, NOW)
    expect(walk(after, "a")).toBe(A + "- three\n  id:: " + fresh.id + "\n")

    // `two` removed from the view is unlinked, and only it: `one` stands.
    const removed = removeBlock(shown, "blk_two0000000").doc
    const gone = docToOps("a", removed, snapshot, undefined, "a", shown)
    expect(gone).toEqual([{ op: "unlink", source: "a", destination: "blk_two0000000" }])
  })

  it("typing is one setText; nothing else moves", () => {
    const snapshot = graphOf({ a: A })
    const doc = updateText(noteDoc("a", snapshot)!, "blk_one0000000", "one edited")
    const ops = docToOps("a", doc, snapshot)
    expect(ops).toEqual([{ op: "setText", id: "blk_one0000000", text: "one edited" }])
    expect(walk(applyOps(snapshot, ops, NOW), "a")).toBe(serialize(doc))
  })

  it("creating a block is one create and one link, between its neighbours", () => {
    const snapshot = graphOf({ a: A })
    const fresh = emptyBlock("ul", "between")
    const doc = insertAfter(noteDoc("a", snapshot)!, "blk_one0000000", fresh)
    const ops = docToOps("a", doc, snapshot)
    expect(kinds(ops)).toEqual(["create", "link"])
    expect(ops[1]).toMatchObject({ op: "link", source: "a", destination: fresh.id })
    const next = applyOps(snapshot, ops, NOW)
    expect(walk(next, "a")).toBe(serialize(doc))
    // The neighbours kept their keys: only the new link row exists for them.
    const keys = next.childLinks.get("a")!.map((link) => link.destination_id)
    expect(keys).toEqual(["blk_one0000000", fresh.id, "blk_two0000000"])
  })

  it("removing a block unlinks it — and no more: it keeps what it holds, out of reach", () => {
    const snapshot = graphOf({ a: A })
    const doc = parse("- one\n  id:: blk_one0000000\n")
    const ops = docToOps("a", doc, snapshot)
    expect(ops).toEqual([{ op: "unlink", source: "a", destination: "blk_two0000000" }])
    const next = applyOps(snapshot, ops, NOW)
    expect(walk(next, "a")).toBe(serialize(doc))
    // `two` is not deleted, and still holds `deep`: both are simply out of
    // reach now (the basket's business — basket.test.ts).
    expect(next.nodes.has("blk_two0000000")).toBe(true)
    expect(next.childLinks.get("blk_two0000000")?.map((l) => l.destination_id)).toEqual([
      "blk_deep000000",
    ])
    expect([...unassignedIds(next)].sort()).toEqual(["blk_deep000000", "blk_two0000000"])
  })

  /** `A` plus one more root block under the note, as given. */
  const withRoot = (
    id: string,
    text: string,
    type = "text",
    props: string | null = null,
    children: string[] = [],
    childText = "kid",
  ) => {
    const snapshot = graphOf({ a: A })
    const ops: Op[] = [
      { op: "create", id, type, text, props },
      { op: "link", source: "a", destination: id, sortKey: "zz" },
    ]
    for (const [i, child] of children.entries()) {
      ops.push({
        op: "create",
        id: child,
        type: "text",
        text: childText,
        props: null,
      })
      ops.push({ op: "link", source: id, destination: child, sortKey: `a${i}` })
    }
    return applyOps(snapshot, ops, NOW)
  }

  it("removing a blank block deletes it: nothing to keep", () => {
    for (const text of ["", "   ", "\t\n "]) {
      const snapshot = withRoot("blk_blank00000", text)
      const ops = docToOps("a", parse(A), snapshot)
      expect(ops).toEqual([
        { op: "unlink", source: "a", destination: "blk_blank00000" },
        { op: "delete", id: "blk_blank00000" },
      ])
      expect(applyOps(snapshot, ops, NOW).nodes.has("blk_blank00000")).toBe(false)
    }
  })

  it("a blank block that holds something goes; what it held takes its place", () => {
    // Holding a row is not having something in it — an empty line with a
    // line indented under it is still an empty line. Keeping it would put a
    // blank row in the basket in front of the row that actually needed
    // rescuing.
    const snapshot = withRoot("blk_blank00000", "", "text", null, ["blk_kid0000000"])
    const ops = docToOps("a", parse(A), snapshot)
    expect(ops).toEqual([
      { op: "unlink", source: "a", destination: "blk_blank00000" },
      { op: "delete", id: "blk_blank00000" },
    ])
    const next = applyOps(snapshot, ops, NOW)
    expect(next.nodes.has("blk_blank00000")).toBe(false)
    expect([...unassignedIds(next)]).toEqual(["blk_kid0000000"])
  })

  it("follows a blank block's blank children down, leaving nothing behind", () => {
    const snapshot = withRoot("blk_blank00000", "", "text", null, ["blk_alsoblank0"], "")
    const ops = docToOps("a", parse(A), snapshot)
    expect(ops).toEqual([
      { op: "unlink", source: "a", destination: "blk_blank00000" },
      { op: "delete", id: "blk_blank00000" },
      { op: "delete", id: "blk_alsoblank0" },
    ])
    expect(unassignedIds(applyOps(snapshot, ops, NOW)).size).toBe(0)
  })

  it("a dropped block named to discard (an undo of its creation) is deleted, not kept", () => {
    const snapshot = withRoot("blk_copy000000", "a copy")
    const ops = docToOps("a", parse(A), snapshot, ["blk_copy000000"])
    expect(ops).toEqual([
      { op: "unlink", source: "a", destination: "blk_copy000000" },
      { op: "delete", id: "blk_copy000000" },
    ])
    // Only what this change removed: naming a block still in the doc, or one
    // held elsewhere, changes nothing.
    expect(kinds(docToOps("a", parse(A), graphOf({ a: A }), ["blk_one0000000"]))).toEqual([])
  })

  it("a page or board linked under a block is only ever unlinked by a doc edit", () => {
    // A page is held by the root (docs/tenant-root.md): an outline edit can
    // only let go of its row here — blank, named to discard (an undo of the
    // step that linked it) — never delete it. Only `deleteNoteOps` deletes
    // a page.
    for (const type of ["text", BOARD_TYPE]) {
      for (const text of ["", "Kitchen"]) {
        const snapshot = applyOps(
          withRoot("blk_board00000", text, type),
          [{ op: "link", source: CORPUS_ROOT_ID, destination: "blk_board00000", sortKey: "zz" }],
          NOW,
        )
        expect(docToOps("a", parse(A), snapshot)).toEqual([
          { op: "unlink", source: "a", destination: "blk_board00000" },
        ])
        expect(docToOps("a", parse(A), snapshot, ["blk_board00000"])).toEqual([
          { op: "unlink", source: "a", destination: "blk_board00000" },
        ])
      }
    }
    // Beneath a blank row that goes, a blank board the root holds stands.
    const loose = withRoot("blk_blank00000", "", "text", null, ["blk_board00000"], "")
    const retyped = applyOps(
      loose,
      [
        { op: "setType", id: "blk_board00000", type: BOARD_TYPE },
        { op: "link", source: CORPUS_ROOT_ID, destination: "blk_board00000", sortKey: "zz" },
      ],
      NOW,
    )
    expect(docToOps("a", parse(A), retyped)).toEqual([
      { op: "unlink", source: "a", destination: "blk_blank00000" },
      { op: "delete", id: "blk_blank00000" },
    ])
    expect(
      applyOps(retyped, docToOps("a", parse(A), retyped), NOW).nodes.has("blk_board00000"),
    ).toBe(true)
  })

  it("an image row with a picture is kept; a placeholder with none is deleted", () => {
    const withPicture = withRoot("blk_pic0000000", "", "image", JSON.stringify({ image: "img_x" }))
    expect(kinds(docToOps("a", parse(A), withPicture))).toEqual(["unlink"])
    const placeholder = withRoot("blk_pic0000000", "", "image", null)
    expect(kinds(docToOps("a", parse(A), placeholder))).toEqual(["unlink", "delete"])
  })

  it("a page the doc makes is a heading the root holds (docs/tenant-root.md)", () => {
    const snapshot = graphOf({})
    const ops = docToOps("a", parse("- one\n  id:: blk_one0000000\n"), snapshot)
    expect(ops[0]).toEqual({ op: "create", id: "a", type: "h1", text: "a", props: null })
    expect(ops[1]).toEqual({
      op: "create",
      id: "blk_one0000000",
      type: "ul",
      text: "one",
      props: null,
    })
    // One root link: the page is a page by its position.
    const rootOps = ops.filter((op) => op.op === "link" && op.source === CORPUS_ROOT_ID)
    expect(rootOps).toHaveLength(1)
    const next = applyOps(snapshot, ops, NOW)
    expect(isRootHeld(next, "a")).toBe(true)
    expect(rootChildIds(next)).toEqual(["a"])
    // An edit of a page that is there writes no root link again.
    const again = docToOps("a", parse("- one!\n  id:: blk_one0000000\n"), next)
    expect(again).toEqual([{ op: "setText", id: "blk_one0000000", text: "one!" }])
  })

  it("a block another note holds is unlinked here but never deleted", () => {
    const snapshot0 = graphOf({ a: A, b: "- b's own\n  id:: blk_bown000000\n" })
    // Link `two` (and so `deep`) under b as well.
    const linked = applyOps(
      snapshot0,
      [{ op: "link", source: "b", destination: "blk_two0000000", sortKey: "a1" }],
      NOW,
    )
    expect(walk(linked, "b")).toContain("- deep")

    const doc = parse("- one\n  id:: blk_one0000000\n")
    const ops = docToOps("a", doc, linked)
    expect(ops).toEqual([{ op: "unlink", source: "a", destination: "blk_two0000000" }])
    const next = applyOps(linked, ops, NOW)
    expect(walk(next, "a")).toBe(serialize(doc))
    expect(walk(next, "b")).toBe(walk(linked, "b"))
  })

  it("a doc naming a block the graph already has links it — one node, two links", () => {
    const snapshot = graphOf({ a: A, b: "- b's own\n  id:: blk_bown000000\n" })
    // b's doc now names a's `two`, as paste-as-link produces.
    const doc = parse(
      "- b's own\n  id:: blk_bown000000\n- two\n  id:: blk_two0000000\n  - deep\n    id:: blk_deep000000\n",
    )
    const ops = docToOps("b", doc, snapshot)
    expect(ops).toEqual([
      { op: "link", source: "b", destination: "blk_two0000000", sortKey: expect.any(String) },
    ])
    const next = applyOps(snapshot, ops, NOW)
    expect(walk(next, "b")).toBe(serialize(doc))
    expect(next.nodes.size).toBe(snapshot.nodes.size)
    // Editing it through b edits it in a.
    const edited = updateText(doc, "blk_deep000000", "deep, edited in b")
    const after = applyOps(next, docToOps("b", edited, next), NOW)
    expect(walk(after, "a")).toContain("- deep, edited in b")
  })

  it("a reorder touches only the links whose keys had to move", () => {
    const snapshot = graphOf({ a: A })
    const doc = noteDoc("a", snapshot)!
    const reordered: BlockDoc = { ...doc, rootBlockIds: ["blk_two0000000", "blk_one0000000"] }
    const ops = docToOps("a", reordered, snapshot)
    expect(kinds(ops)).toEqual(["link"])
    expect(walk(applyOps(snapshot, ops, NOW), "a")).toBe(serialize(reordered))
  })

  it("retitling and re-propping the note are sets on the note node", () => {
    const snapshot = graphOf({ a: A })
    const doc: BlockDoc = { ...noteDoc("a", snapshot)!, props: { title: "Alpha", pinned: true } }
    const ops = docToOps("a", doc, snapshot)
    expect(ops).toEqual([
      { op: "setText", id: "a", text: "Alpha" },
      { op: "setProps", id: "a", props: expect.stringContaining("pinned") },
    ])
    expect(walk(applyOps(snapshot, ops, NOW), "a")).toBe(serialize(doc))
  })

  it("a row with another page's id is that page, in one more place (docs/tenant-root.md)", () => {
    const snapshot = graphOf({ a: A, b: "- b\n  id:: blk_b000000000\n" })
    const doc = parse("- stray\n  id:: b\n")
    const ops = docToOps("a", doc, snapshot)
    // No new block: the row is page b, linked under a and edited as the row says.
    expect(ops.some((op) => op.op === "create")).toBe(false)
    expect(ops).toContainEqual(
      expect.objectContaining({ op: "link", source: "a", destination: "b" }),
    )
    const next = applyOps(snapshot, ops, NOW)
    expect(isRootHeld(next, "b")).toBe(true)
    expect(parentIdsOf(next, "b").sort()).toEqual(["a", CORPUS_ROOT_ID].sort())
    expect(walk(next, "a")).toContain("- stray")
  })

  it("keeps a desired edge that closes a loop, and drops only a block under itself", () => {
    const snapshot = graphOf({ a: A })
    // `deep` claiming `two` (its own ancestor) as a child: a loop, kept.
    const doc = noteDoc("a", snapshot)!
    const cyclic: BlockDoc = {
      ...doc,
      blocks: {
        ...doc.blocks,
        blk_deep000000: { ...doc.blocks.blk_deep000000, children: ["blk_two0000000"] },
      },
    }
    const ops = docToOps("a", cyclic, snapshot)
    expect(ops).toEqual([
      { op: "link", source: "blk_deep000000", destination: "blk_two0000000", sortKey: "a0" },
    ])
    const next = applyOps(snapshot, ops, NOW)
    expect(noteDoc("a", next)!.blocks.blk_deep000000.children).toEqual(["blk_two0000000"])
    // `deep` claiming itself: refused, nothing to save.
    const selfish: BlockDoc = {
      ...doc,
      blocks: {
        ...doc.blocks,
        blk_deep000000: { ...doc.blocks.blk_deep000000, children: ["blk_deep000000"] },
      },
    }
    expect(docToOps("a", selfish, snapshot)).toEqual([])
  })

  it("applying the ops of a walk again is the identity (property)", () => {
    const docs = [
      A,
      "# H\n  id:: blk_h000000000\n  [ ] t\n    id:: blk_t000000000\n",
      "",
      "> q\n  id:: blk_q000000000\n",
    ]
    for (const markdown of docs) {
      const empty = buildGraphSnapshot([], [])
      const doc = parse(markdown)
      const next = applyOps(empty, docToOps("p", doc, empty), NOW)
      expect(walk(next, "p")).toBe(serialize(doc))
      expect(docToOps("p", noteDoc("p", next)!, next)).toEqual([])
    }
  })
})

describe("docToOps over a lazy or focused doc", () => {
  const TWO =
    "- one\n  id:: blk_one0000000\n  - deep\n    id:: blk_deep000000\n    - deeper\n      id:: blk_deeper0000\n- two\n  id:: blk_two0000000\n"

  it("a lazy doc handed back unchanged is no ops: unwalked children keep their parent", () => {
    const snapshot = graphOf({ a: TWO })
    const { doc } = noteView("a", snapshot, (_key, level) => level < 2)!
    expect(doc.blocks.blk_deep000000.children).toEqual(["blk_deeper0000"])
    expect(doc.blocks.blk_deeper0000).toBeUndefined()
    expect(docToOps("a", doc, snapshot)).toEqual([])
  })

  it("removing a folded row unlinks it alone; what it held, unwalked, stays with it", () => {
    const snapshot = graphOf({ a: TWO })
    const { doc } = noteView("a", snapshot, (_key, level) => level < 2)!
    const next = {
      ...doc,
      blocks: { ...doc.blocks, blk_one0000000: { ...doc.blocks.blk_one0000000, children: [] } },
    }
    const ops = docToOps("a", next, snapshot)
    expect(ops).toEqual([{ op: "unlink", source: "blk_one0000000", destination: "blk_deep000000" }])
    const after = applyOps(snapshot, ops, NOW)
    expect(parentIdsOf(after, "blk_deeper0000")).toEqual(["blk_deep000000"])
  })

  it("focused: the block's subtree is diffed and the note node and root order are left alone", () => {
    const snapshot = graphOf({ a: TWO })
    const { doc } = blockView("blk_one0000000", snapshot)!
    // A rename of the focus title, and a new child beneath it.
    let next = updateText(doc, "blk_one0000000", "renamed")
    next = insertAfter(next, "blk_one0000000/blk_deep000000", emptyBlock("ul", "added"))
    const ops = docToOps("a", next, snapshot, undefined, "blk_one0000000")
    expect(kinds(ops).sort()).toEqual(["create", "link", "setText"])
    expect(ops.some((op) => "id" in op && op.id === "a")).toBe(false)
    const after = applyOps(snapshot, ops, NOW)
    expect(after.nodes.get("a")).toBe(snapshot.nodes.get("a"))
    expect(after.childLinks.get("a")).toBe(snapshot.childLinks.get("a"))
    expect(walk(after, "a")).toContain("- renamed")
    expect(walk(after, "a")).toContain("  - added")
  })

  it("focused: a block put beside the focus row gets a link, under the focus block", () => {
    const snapshot = graphOf({ a: TWO })
    const { doc } = blockView("blk_one0000000", snapshot)!
    // An untitled focus draws the block as its first row. Enter at its end,
    // and a picture dropped on it, put new blocks beside it, at the top.
    const bullet = emptyBlock("ul", "")
    const picture = emptyBlock("image", "")
    let next = insertAfter(doc, "blk_one0000000", bullet)
    next = insertAfter(next, "blk_one0000000", picture)
    expect(next.rootBlockIds).toEqual(["blk_one0000000", picture.id, bullet.id])
    const ops = docToOps("a", next, snapshot, undefined, "blk_one0000000")
    // Every block the batch makes is linked in the same batch.
    for (const id of [bullet.id, picture.id]) {
      expect(ops).toContainEqual(expect.objectContaining({ op: "create", id }))
      expect(ops).toContainEqual(
        expect.objectContaining({ op: "link", source: "blk_one0000000", destination: id }),
      )
    }
    const after = applyOps(snapshot, ops, NOW)
    expect(unassignedIds(after)).toEqual(unassignedIds(snapshot))
    expect(after.childLinks.get("blk_one0000000")?.map((link) => link.destination_id)).toEqual([
      picture.id,
      bullet.id,
      "blk_deep000000",
    ])
    expect(after.childLinks.get("a")).toBe(snapshot.childLinks.get("a"))
  })

  it("focused: an unchanged doc is no ops, and the focus root cannot be unlinked from itself", () => {
    const snapshot = graphOf({ a: TWO })
    const { doc } = blockView("blk_one0000000", snapshot)!
    expect(docToOps("a", doc, snapshot, undefined, "blk_one0000000")).toEqual([])
  })
})

describe("docToOps over a doc walked upstream", () => {
  // Note a holds `shared` under `one`; note b holds it under `other`.
  const A2 = "- one\n  id:: blk_one0000000\n  - shared\n    id:: blk_shared0000\n"
  const B2 = "- other\n  id:: blk_other00000\n  - shared\n    id:: blk_shared0000\n"
  const both = () => graphOf({ a: A2, b: B2 })
  // An up pivot on `shared`: its rows show what holds it.
  const view = (snapshot: GraphSnapshot) =>
    noteView("a", snapshot, () => true, new Map([["blk_shared0000", "up" as const]]))!.doc

  it("an unchanged doc is no ops, however far upstream it was walked", () => {
    const snapshot = both()
    const doc = view(snapshot)
    expect(doc.blocks.blk_shared0000.upstream).toEqual(["blk_one0000000", "blk_other00000"])
    expect(doc.blocks.blk_other00000).toBeDefined()
    expect(docToOps("a", doc, snapshot)).toEqual([])
  })

  it("removing a parent row unlinks that parent — the block stays everywhere else", () => {
    const snapshot = both()
    const { doc } = removeBlock(view(snapshot), "blk_one0000000/blk_shared0000/^blk_other00000")
    const ops = docToOps("a", doc, snapshot)
    expect(ops).toEqual([{ op: "unlink", source: "blk_other00000", destination: "blk_shared0000" }])
    const after = applyOps(snapshot, ops, NOW)
    expect(walk(after, "a")).toBe(walk(snapshot, "a"))
    expect(walk(after, "b")).toBe("- other\n  id:: blk_other00000\n")
  })

  it("editing a parent row's text is one setText on it, in its own note", () => {
    const snapshot = both()
    const doc = updateText(view(snapshot), "blk_other00000", "renamed")
    expect(docToOps("a", doc, snapshot)).toEqual([
      { op: "setText", id: "blk_other00000", text: "renamed" },
    ])
  })

  it("a new row after a parent row is a new block holding the shared one", () => {
    const snapshot = both()
    const fresh = emptyBlock("ul", "third")
    const doc = insertAfter(view(snapshot), "blk_one0000000/blk_shared0000/^blk_other00000", fresh)
    const ops = docToOps("a", doc, snapshot)
    expect(kinds(ops).sort()).toEqual(["create", "link"])
    expect(ops[1]).toMatchObject({ op: "link", source: fresh.id, destination: "blk_shared0000" })
    const after = applyOps(snapshot, ops, NOW)
    expect(parentIdsOf(after, "blk_shared0000").sort()).toEqual(
      ["blk_one0000000", "blk_other00000", fresh.id].sort(),
    )
  })

  it("indenting a parent row re-points which block it holds", () => {
    // Note b holds `shared` under p and, by a second link, under q.
    const snapshot = applyOps(
      graphOf({
        a: A2,
        b: "- p\n  id:: blk_p000000000\n  - shared\n    id:: blk_shared0000\n- q\n  id:: blk_q000000000\n",
      }),
      [{ op: "link", source: "blk_q000000000", destination: "blk_shared0000", sortKey: "a0" }],
      1,
    )
    const doc = view(snapshot)
    const key = "blk_one0000000/blk_shared0000/^blk_q000000000"
    const { doc: next } = indentBlock(doc, key)
    expect(next.blocks.blk_q000000000.children).toEqual(["blk_p000000000"])
    const ops = docToOps("a", next, snapshot)
    expect(ops).toEqual([
      { op: "unlink", source: "blk_q000000000", destination: "blk_shared0000" },
      { op: "link", source: "blk_q000000000", destination: "blk_p000000000", sortKey: "a0" },
    ])
    // And walking the result of those ops back gives the doc handed in.
    const after = applyOps(snapshot, ops, NOW)
    expect(docToOps("a", next, after)).toEqual([])
  })

  it("an undo across a parent-row edit reconciles both lists to the same ops", () => {
    const snapshot = both()
    const before = view(snapshot)
    const { doc: edited } = removeBlock(before, "blk_one0000000/blk_shared0000/^blk_other00000")
    const after = applyOps(snapshot, docToOps("a", edited, snapshot), NOW)
    // Undo hands the old doc back against the new graph: the parent returns.
    const undo = docToOps("a", before, after)
    expect(undo).toHaveLength(1)
    expect(undo[0]).toMatchObject({
      op: "link",
      source: "blk_other00000",
      destination: "blk_shared0000",
    })
  })
})

describe("docToOps from a pivoted view writes only what the view shows", () => {
  const A2 =
    "- one\n  id:: blk_one0000000\n  - deep\n    id:: blk_deep000000\n- two\n  id:: blk_two0000000\n"
  const up = (id: string) => new Map([[id, "up" as const]])

  it("focused, up: the note drawn above the focus is a row, not a block to re-mint", () => {
    const snapshot = graphOf({ a: A2 })
    // Focused on `one` with an up pivot: its holder, the note, is the row
    // beneath it.
    const shown = blockView("blk_one0000000", snapshot, () => true, up("blk_one0000000"))!.doc
    expect(shown.rootBlockIds).toEqual(["blk_one0000000"])
    expect(shown.blocks.a).toBeDefined()
    expect(docToOps("a", shown, snapshot, undefined, "blk_one0000000", shown)).toEqual([])
    const next = updateText(shown, "blk_one0000000", "renamed")
    const ops = docToOps("a", next, snapshot, undefined, "blk_one0000000", shown)
    expect(ops).toEqual([{ op: "setText", id: "blk_one0000000", text: "renamed" }])
    const after = applyOps(snapshot, ops, NOW)
    expect(walk(after, "a")).toBe(walk(snapshot, "a")?.replace("- one", "- renamed"))
    expect(isRootHeld(after, "a")).toBe(true)
  })

  it("focused, up: editing the note's row edits the note node and links nothing new", () => {
    const snapshot = graphOf({ a: A2 })
    const shown = blockView("blk_one0000000", snapshot, () => true, up("blk_one0000000"))!.doc
    const next = updateText(shown, "a", "Retitled")
    const ops = docToOps("a", next, snapshot, undefined, "blk_one0000000", shown)
    expect(ops).toEqual([{ op: "setText", id: "a", text: "Retitled" }])
  })

  it("focused, up on a row below: the note reached upstream keeps every link", () => {
    const snapshot = graphOf({ a: A2 })
    // A second home for `deep` straight under the note: walked up from
    // `deep`, the note is a row.
    const linked = applyOps(
      snapshot,
      [{ op: "link", source: "a", destination: "blk_deep000000", sortKey: "a5" }],
      1,
    )
    const shown = blockView("blk_one0000000", linked, () => true, up("blk_deep000000"))!.doc
    expect(shown.blocks.a).toBeDefined()
    const next = updateText(shown, "blk_deep000000", "deeper still")
    const ops = docToOps("a", next, linked, undefined, "blk_one0000000", shown)
    expect(ops).toEqual([{ op: "setText", id: "blk_deep000000", text: "deeper still" }])
  })

  it("the note, up: an edit upstream never unlinks the note's own rows or its root link", () => {
    // Note b holds note a: an up pivot on a shows b, and none of a's rows.
    const snapshot = applyOps(
      graphOf({ a: A2, b: "- holder\n  id:: blk_holder0000\n" }),
      [{ op: "link", source: "blk_holder0000", destination: "a", sortKey: "a0" }],
      1,
    )
    const shown = noteView("a", snapshot, () => true, up("a"))!.doc
    expect(shown.rootBlockIds).toEqual([])
    expect(shown.upstream).toEqual(["blk_holder0000"])
    const next = updateText(shown, "blk_holder0000", "holds a")
    const ops = docToOps("a", next, snapshot, undefined, "a", shown)
    expect(ops).toEqual([{ op: "setText", id: "blk_holder0000", text: "holds a" }])
    const after = applyOps(snapshot, ops, NOW)
    expect(walk(after, "a")).toBe(walk(snapshot, "a"))
    expect(isRootHeld(after, "a")).toBe(true)
  })
})

describe("applyOps", () => {
  it("is pure and leaves the input snapshot untouched", () => {
    const snapshot = graphOf({ a: A })
    const before = walk(snapshot, "a")
    applyOps(snapshot, [{ op: "setText", id: "blk_one0000000", text: "changed" }], NOW)
    expect(walk(snapshot, "a")).toBe(before)
  })

  it("ignores sets on nodes it does not hold, and unlinks that do not exist", () => {
    const snapshot = graphOf({ a: A })
    const next = applyOps(
      snapshot,
      [
        { op: "setText", id: "ghost", text: "x" },
        { op: "unlink", source: "a", destination: "ghost" },
        { op: "delete", id: "ghost" },
      ],
      NOW,
    )
    expect(walk(next, "a")).toBe(walk(snapshot, "a"))
  })

  it("a link replaces an existing link's key and keeps siblings sorted", () => {
    const snapshot = graphOf({ a: A })
    const next = applyOps(
      snapshot,
      [{ op: "link", source: "a", destination: "blk_two0000000", sortKey: "Zz" }],
      NOW,
    )
    expect(next.childLinks.get("a")!.map((l) => l.destination_id)).toEqual([
      "blk_two0000000",
      "blk_one0000000",
    ])
    expect(next.childLinks.get("a")).toHaveLength(2)
  })

  it("a delete removes the node's links in both directions", () => {
    const snapshot = graphOf({ a: A })
    const next = applyOps(snapshot, [{ op: "delete", id: "blk_two0000000" }], NOW)
    expect(next.childLinks.get("a")!.map((l) => l.destination_id)).toEqual(["blk_one0000000"])
    expect(next.childLinks.has("blk_two0000000")).toBe(false)
    expect(next.parentLinks.has("blk_two0000000")).toBe(false)
    // The orphan is still a node until something deletes it (the cascade is
    // `docToOps`'s job); the walk simply no longer reaches it.
    expect(next.nodes.has("blk_deep000000")).toBe(true)
    // And no longer has a parent: its inbound link left the reverse index
    // with the node that held it.
    expect(parentIdsOf(next, "blk_deep000000")).toEqual([])
  })

  it("keeps the reverse index in step with the child lists, op by op", () => {
    const snapshot = graphOf({ a: A, b: "- other\n  id:: blk_other00000\n" })
    const next = applyOps(
      snapshot,
      [
        // A second parent for `deep`, then the first one taken away.
        { op: "link", source: "blk_other00000", destination: "blk_deep000000", sortKey: "a0" },
        { op: "unlink", source: "blk_two0000000", destination: "blk_deep000000" },
        // A link re-keyed: still one parent, not two rows.
        { op: "link", source: "a", destination: "blk_one0000000", sortKey: "Zz" },
      ],
      NOW,
    )
    expect(parentIdsOf(next, "blk_deep000000")).toEqual(["blk_other00000"])
    expect(parentIdsOf(next, "blk_one0000000")).toEqual(["a"])
    expect(next.parentLinks.get("blk_one0000000")![0].sort_key).toBe("Zz")
    // The input is untouched in both directions.
    expect(parentIdsOf(snapshot, "blk_deep000000")).toEqual(["blk_two0000000"])
  })

  it("property: after any op sequence the reverse index equals a rebuild from the rows", () => {
    // One parent predicate everywhere: whatever `applyOps` leaves in
    // `parentLinks` must be exactly what `buildGraphSnapshot` would index
    // from the same rows, so no reader can see the two directions disagree.
    let seed = 7
    const rand = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648
    const pick = <T>(xs: T[]): T => xs[Math.floor(rand() * xs.length)]
    for (let run = 0; run < 100; run += 1) {
      let snapshot = graphOf({ a: A, b: "- other\n  id:: blk_other00000\n" })
      const ids = () => [...snapshot.nodes.keys()]
      const ops: Op[] = []
      for (let i = 0; i < 12; i += 1) {
        const kind = pick(["link", "link", "unlink", "delete", "create"] as const)
        if (kind === "create") {
          ops.push({ op: "create", id: `blk_new${run}_${i}`, type: "text", text: "n", props: null })
        } else if (kind === "link") {
          ops.push({ op: "link", source: pick(ids()), destination: pick(ids()), sortKey: `a${i}` })
        } else if (kind === "unlink") {
          ops.push({ op: "unlink", source: pick(ids()), destination: pick(ids()) })
        } else ops.push({ op: "delete", id: pick(ids()) })
        snapshot = applyOps(snapshot, [ops[ops.length - 1]], NOW + i)
      }
      const rebuilt = buildGraphSnapshot(
        [...snapshot.nodes.values()],
        [...snapshot.childLinks.values()].flat(),
      )
      const shape = (index: Map<string, { source_id: string; destination_id: string }[]>) =>
        [...index.entries()]
          .map(([id, list]) => [id, list.map((l) => `${l.source_id}>${l.destination_id}`)])
          .sort()
      expect(shape(snapshot.parentLinks)).toEqual(shape(rebuilt.parentLinks))
      expect(shape(snapshot.childLinks)).toEqual(shape(rebuilt.childLinks))
    }
  })

  it("stamps every row it writes with `now`", () => {
    const snapshot = graphOf({ a: A })
    const next = applyOps(
      snapshot,
      [
        { op: "setText", id: "blk_one0000000", text: "x" },
        { op: "link", source: "a", destination: "blk_one0000000", sortKey: "a0" },
      ],
      777,
    )
    expect(next.nodes.get("blk_one0000000")?.updated_at).toBe(777)
    expect(next.childLinks.get("a")![0].updated_at).toBe(777)
  })
})

describe("notesTouchedBy", () => {
  it("names every note that reaches a node the batch names", () => {
    const snapshot = applyOps(
      graphOf({ a: A, b: "- b\n  id:: blk_b000000000\n", c: "- c\n  id:: blk_c000000000\n" }),
      [{ op: "link", source: "blk_b000000000", destination: "blk_two0000000", sortKey: "a0" }],
      NOW,
    )
    expect(
      [...notesTouchedBy(snapshot, [{ op: "setText", id: "blk_deep000000", text: "x" }])].sort(),
    ).toEqual(["a", "b"])
    expect([
      ...notesTouchedBy(snapshot, [{ op: "setText", id: "blk_c000000000", text: "x" }]),
    ]).toEqual(["c"])
    expect([
      ...notesTouchedBy(snapshot, [{ op: "create", id: "new", type: "ul", text: "", props: null }]),
    ]).toEqual([])
  })
})

describe("linkBlockOps", () => {
  const TWO = {
    a: "- one\n  id:: blk_one0000000\n  - deep\n    id:: blk_deep000000\n- two\n  id:: blk_two0000000\n",
    b: "- b\n  id:: blk_b000000000\n",
  }

  it("links the block last under a block, or a note, in this note or another", () => {
    const snapshot = graphOf(TWO)
    // Under a block of another note: the one link, after what it holds.
    const ops = linkBlockOps(snapshot, "blk_b000000000", "blk_one0000000")
    expect(kinds(ops)).toEqual(["link"])
    const linked = applyOps(snapshot, ops, 2)
    expect(walk(linked, "b")).toBe(
      "- b\n  id:: blk_b000000000\n  - one\n    id:: blk_one0000000\n    - deep\n      id:: blk_deep000000\n",
    )
    expect(parentCount(linked, "blk_one0000000")).toBe(2)
    // Under a note: the block joins its top level, last.
    const toNote = applyOps(snapshot, linkBlockOps(snapshot, "b", "blk_two0000000"), 2)
    expect(walk(toNote, "b")).toBe("- b\n  id:: blk_b000000000\n- two\n  id:: blk_two0000000\n")
    // Within the note: two under one, after deep.
    const within = applyOps(snapshot, linkBlockOps(snapshot, "blk_one0000000", "blk_two0000000"), 2)
    expect(walk(within, "a")).toBe(
      "- one\n  id:: blk_one0000000\n  - deep\n    id:: blk_deep000000\n  - two\n    id:: blk_two0000000\n- two\n  id:: blk_two0000000\n",
    )
  })

  it("refuses a block inside itself, one already there, and the unknown; a page links as any block", () => {
    const snapshot = graphOf(TWO)
    expect(linkBlockOps(snapshot, "blk_one0000000", "blk_one0000000")).toEqual([])
    expect(linkBlockOps(snapshot, "blk_one0000000", "blk_deep000000")).toEqual([])
    // A page is a block: it is linked, and is then a page and a row.
    expect(linkBlockOps(snapshot, "blk_one0000000", "b")).toEqual([
      expect.objectContaining({ op: "link", source: "blk_one0000000", destination: "b" }),
    ])
    expect(linkBlockOps(snapshot, "blk_one0000000", "blk_nowhere000")).toEqual([])
    expect(linkBlockOps(snapshot, "blk_nowhere000", "blk_one0000000")).toEqual([])
  })

  it("links a loop: a block beneath its own descendant is a shape the graph holds", () => {
    const snapshot = graphOf(TWO)
    const ops = linkBlockOps(snapshot, "blk_deep000000", "blk_one0000000")
    expect(kinds(ops)).toEqual(["link"])
    expect(parentIdsOf(applyOps(snapshot, ops, 2), "blk_one0000000").sort()).toEqual([
      "a",
      "blk_deep000000",
    ])
  })
})

describe("deleteBlockOps / parentCount", () => {
  it("unlinks a block from every parent and deletes it — what it held stays, out of reach", () => {
    const snapshot = graphOf({
      a: "- shared\n  id:: blk_shared0000\n  - under shared\n    id:: blk_under00000\n- only a\n  id:: blk_onlya00000\n",
      b: "- b\n  id:: blk_b000000000\n",
    })
    // b holds the shared block too.
    const linked = applyOps(
      snapshot,
      [{ op: "link", source: "b", destination: "blk_shared0000", sortKey: "a1" }],
      2,
    )
    expect(parentCount(linked, "blk_shared0000")).toBe(2)
    expect(parentCount(linked, "blk_onlya00000")).toBe(1)
    expect(parentCount(linked, "nope")).toBe(0)

    const ops = deleteBlockOps("blk_shared0000", linked)
    expect(
      ops
        .filter((op) => op.op === "unlink")
        .map((op) => (op as { source: string }).source)
        .sort(),
    ).toEqual(["a", "b"])
    expect(ops.filter((op) => op.op === "delete").map((op) => (op as { id: string }).id)).toEqual([
      "blk_shared0000",
    ])
    const next = applyOps(linked, ops, 3)
    expect(next.nodes.has("blk_shared0000")).toBe(false)
    // No cascade: `under` survives, reached by nothing.
    expect(next.nodes.has("blk_under00000")).toBe(true)
    expect([...unassignedIds(next)]).toEqual(["blk_under00000"])
    expect(next.nodes.has("blk_onlya00000")).toBe(true)
    expect(next.childLinks.get("a")?.map((l) => l.destination_id)).toEqual(["blk_onlya00000"])
    expect(next.childLinks.get("b")?.map((l) => l.destination_id)).toEqual(["blk_b000000000"])
    // Notes are not blocks; unknown ids are nothing.
    expect(deleteBlockOps("a", linked)).toEqual([])
    expect(deleteBlockOps("nope", linked)).toEqual([])
  })

  it("deletes several blocks as one batch — a link between two of them goes with them", () => {
    const snapshot = graphOf({
      a: "- shared\n  id:: blk_shared0000\n  - under shared\n    id:: blk_under00000\n- only a\n  id:: blk_onlya00000\n",
      b: "- b\n  id:: blk_b000000000\n",
    })
    const linked = applyOps(
      snapshot,
      [{ op: "link", source: "b", destination: "blk_shared0000", sortKey: "a1" }],
      2,
    )
    const ops = deleteBlockOps(["blk_shared0000", "blk_under00000", "blk_shared0000"], linked)
    // Unlinked from outside the batch only: the edge from `shared` to
    // `under` is between two deleted blocks and is left to the deletes.
    expect(ops.filter((op) => op.op === "unlink")).toEqual([
      { op: "unlink", source: "a", destination: "blk_shared0000" },
      { op: "unlink", source: "b", destination: "blk_shared0000" },
    ])
    expect(ops.filter((op) => op.op === "delete").map((op) => (op as { id: string }).id)).toEqual([
      "blk_shared0000",
      "blk_under00000",
    ])
    const next = applyOps(linked, ops, 3)
    expect(next.nodes.has("blk_shared0000")).toBe(false)
    expect(next.nodes.has("blk_under00000")).toBe(false)
    expect([...unassignedIds(next)]).toEqual([])
    expect(next.childLinks.get("a")?.map((l) => l.destination_id)).toEqual(["blk_onlya00000"])
  })
})

describe("deleteSubtreeOps", () => {
  const TREE =
    "- top\n  id:: blk_top0000000\n  - mid\n    id:: blk_mid0000000\n    - leaf\n      id:: blk_leaf000000\n- other\n  id:: blk_other00000\n"

  it("deletes the block and everything beneath it that nothing else holds", () => {
    const snapshot = graphOf({ a: TREE })
    const ops = deleteSubtreeOps("blk_top0000000", snapshot)
    expect(ops).toEqual([
      { op: "unlink", source: "a", destination: "blk_top0000000" },
      { op: "delete", id: "blk_top0000000" },
      { op: "delete", id: "blk_mid0000000" },
      { op: "delete", id: "blk_leaf000000" },
    ])
    const next = applyOps(snapshot, ops, NOW)
    expect(walk(next, "a")).toBe("- other\n  id:: blk_other00000\n")
    expect(next.nodes.has("blk_leaf000000")).toBe(false)
  })

  it("spares what another note, or another root, still reaches", () => {
    // b holds `mid` too; `other` (a root of its own) holds `leaf`.
    const snapshot = applyOps(
      graphOf({ a: TREE, b: "- b\n  id:: blk_b000000000\n" }),
      [
        { op: "link", source: "blk_b000000000", destination: "blk_mid0000000", sortKey: "a0" },
        { op: "link", source: "blk_other00000", destination: "blk_leaf000000", sortKey: "a0" },
      ],
      NOW,
    )
    const ops = deleteSubtreeOps("blk_top0000000", snapshot)
    expect(ops).toEqual([
      { op: "unlink", source: "a", destination: "blk_top0000000" },
      { op: "delete", id: "blk_top0000000" },
    ])
    const next = applyOps(snapshot, ops, NOW)
    expect(walk(next, "b")).toContain("- mid")
    expect(walk(next, "a")).toContain("  - leaf")
  })

  it("a note is never deleted this way; an unknown id is nothing", () => {
    const snapshot = graphOf({ a: TREE })
    expect(deleteSubtreeOps("a", snapshot)).toEqual([])
    expect(deleteSubtreeOps("blk_nope000000", snapshot)).toEqual([])
  })
})

describe("deleteNoteOps", () => {
  it("deletes the note and its exclusive content; a shared block and the basket survive", () => {
    const snapshot0 = graphOf({
      a: "- mine\n  id:: blk_mine000000\n  - deep\n    id:: blk_deep000000\n- shared\n  id:: blk_shared0000\n",
      b: "- b\n  id:: blk_b000000000\n",
    })
    // b holds `shared` too; nothing reaches `stray`.
    const snapshot = applyOps(
      snapshot0,
      [
        { op: "link", source: "b", destination: "blk_shared0000", sortKey: "a1" },
        {
          op: "create",
          id: "blk_stray00000",
          type: "text",
          text: "stray",
          props: null,
        },
      ],
      NOW,
    )
    const ids = deleteNoteOps("a", snapshot)
      .map((op) => (op as { id: string }).id)
      .sort()
    // Nothing it does not reach (docs/tenant-root.md): `stray` stays, in the
    // Unassigned basket.
    expect(ids).toEqual(["a", "blk_deep000000", "blk_mine000000"])
    const next = applyOps(snapshot, deleteNoteOps("a", snapshot), NOW)
    expect(next.nodes.has("blk_shared0000")).toBe(true)
    expect(next.nodes.has("blk_stray00000")).toBe(true)
    expect(walk(next, "b")).toContain("- shared")
  })

  it("deletes a root child of any type: the block and what only it reaches", () => {
    // A heading promoted to a note: still a row in a, and held by the root.
    // Its sub-block `shared` is held by b too.
    const snapshot0 = graphOf({
      a: "- before\n  id:: blk_before0000\n# Customers\n  id:: blk_folder0000\n  - acme\n    id:: blk_acme000000\n    - call\n      id:: blk_call000000\n  - shared\n    id:: blk_shared0000\n",
      b: "- b\n  id:: blk_b000000000\n",
    })
    const snapshot = applyOps(
      snapshot0,
      [
        { op: "link", source: CORPUS_ROOT_ID, destination: "blk_folder0000", sortKey: "b0" },
        { op: "link", source: "b", destination: "blk_shared0000", sortKey: "a1" },
      ],
      NOW,
    )
    expect(snapshot.nodes.get("blk_folder0000")?.type).toBe("h1")
    const ops = deleteNoteOps("blk_folder0000", snapshot)
    expect(ops.map((op) => (op as { id: string }).id).sort()).toEqual([
      "blk_acme000000",
      "blk_call000000",
      "blk_folder0000",
    ])
    const next = applyOps(snapshot, ops, NOW + 1)
    expect(walk(next, "b")).toContain("- shared")
    expect(walk(next, "a")).toBe("- before\n  id:: blk_before0000\n")
    // A block the root does not hold is not a note to delete.
    expect(deleteNoteOps("blk_acme000000", snapshot)).toEqual([])
  })
})
