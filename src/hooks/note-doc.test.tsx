// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react"
import { Provider, createStore } from "jotai"
import type { ReactNode } from "react"
import { describe, expect, it, vi } from "vitest"
import { emptyBlock, indentBlock, insertAfter, removeBlock } from "../blocks/ops"
import { parse } from "../blocks/parse"
import { serialize } from "../blocks/serialize"
import type { BlockDoc } from "../blocks/types"
import type { ExpandedRule } from "../blocks/view"
import {
  CORPUS_ROOT_ID,
  buildGraphSnapshot,
  childIdsOf,
  docToGraph,
  isRootHeld,
} from "../data/graph"
import { applyOps } from "../data/ops"
import { rootRows } from "../data/root-test-support"
import {
  githubUserAtom,
  graphSnapshotAtom,
  isSignedOutAtom,
  ownSortedNotesAtom,
  sampleGraphAtom,
} from "../global-state"
import { useNoteDoc } from "./note-doc"

/**
 * **A narrowed view edits as the note does, and never touches what it
 * hid.** Its doc holds only the rows that survived the filter, in the
 * order the sort put them, and an edit to it is read as exactly that
 * (`docToOps`, `shown`): a row added lands beside the rows it was put
 * between, in the note's own order; a row removed is unlinked; the rows the
 * filter hid, and the note's order under a sort, are never written. These
 * tests hold both halves of that line.
 */

const NOTE_ID = "blk_note00000"

const NOTE = `- Shopping
  id:: blk_shop000000
  - [ ] milk
    id:: blk_milk000000
  - [x] bread
    id:: blk_bread00000
- Reading
  id:: blk_read000000
  - a book
    id:: blk_book000000
`

async function signedOutStore(markdown: string) {
  const store = createStore()
  const unsubscribe = store.sub(githubUserAtom, () => {})
  await vi.waitFor(() => {
    expect(store.get(isSignedOutAtom)).toBe(true)
  })
  const { nodes, links } = docToGraph(NOTE_ID, serialize(parse(markdown)), 1, { title: "Note" })
  // The tenant root holds the note (docs/tenant-root.md).
  const root = rootRows([NOTE_ID])
  store.set(
    sampleGraphAtom,
    buildGraphSnapshot([...nodes, ...root.nodes], [...links, ...root.links]),
  )
  const wrapper = ({ children }: { children: ReactNode }) => (
    <Provider store={store}>{children}</Provider>
  )
  return { store, wrapper, unsubscribe }
}

const EMPTY_DOC: BlockDoc = { props: null, rootBlockIds: [], blocks: {} }

/** The rows a view draws, outermost first, each with whether it is dimmed. */
function rows(doc: BlockDoc, context: ReadonlySet<string>): string[] {
  const out: string[] = []
  const walk = (ids: string[], depth: number) => {
    for (const id of ids) {
      const block = doc.blocks[id]
      if (!block) continue
      out.push(`${"  ".repeat(depth)}${context.has(id) ? "~" : ""}${block.text}`)
      walk(block.children, depth + 1)
    }
  }
  walk(doc.rootBlockIds, 0)
  return out
}

type Wrapper = ({ children }: { children: ReactNode }) => ReactNode

function renderNote(wrapper: Wrapper, filter = "", sort = "", keep?: ReadonlySet<string>) {
  return renderHook(
    ({ keep }: { keep?: ReadonlySet<string> }) =>
      useNoteDoc({ noteId: NOTE_ID, defaultDoc: EMPTY_DOC, filter, sort, keep }),
    { wrapper, initialProps: { keep } },
  )
}

describe("useNoteDoc, a demoted note", () => {
  it("opens nothing as a page, and an edit never writes a page over the block", async () => {
    const { store, wrapper, unsubscribe } = await signedOutStore(NOTE)
    store.set(
      sampleGraphAtom,
      applyOps(
        store.get(sampleGraphAtom),
        [{ op: "unlink", source: CORPUS_ROOT_ID, destination: NOTE_ID }],
        2,
      ),
    )
    const before = store.get(sampleGraphAtom)
    const { result } = renderNote(wrapper)
    expect(result.current.exists).toBe(false)
    const first = emptyBlock("text", "typed over it")
    act(() => {
      result.current.setDoc({
        props: null,
        rootBlockIds: [first.id],
        blocks: { [first.id]: first },
      })
    })
    expect(store.get(sampleGraphAtom)).toBe(before)
    unsubscribe()
  })
})

describe("useNoteDoc, a note not in the graph yet", () => {
  it("a first edit creates the note, which the notes page lists at once", async () => {
    const { store, wrapper, unsubscribe } = await signedOutStore(NOTE)
    // Nothing of the note: a fresh address nobody has typed into yet.
    store.set(sampleGraphAtom, buildGraphSnapshot([], []))
    const { result } = renderHook(
      () => useNoteDoc({ noteId: NOTE_ID, defaultDoc: EMPTY_DOC, filter: "", sort: "" }),
      { wrapper },
    )
    const first = emptyBlock("text", "first words")
    act(() => {
      result.current.setDoc({
        props: null,
        rootBlockIds: [first.id],
        blocks: { [first.id]: first },
      })
    })
    // A page by its root link (docs/tenant-root.md): a paragraph the root holds.
    expect(store.get(sampleGraphAtom).nodes.get(NOTE_ID)?.type).toBe("text")
    expect(isRootHeld(store.get(sampleGraphAtom), NOTE_ID)).toBe(true)
    expect(store.get(ownSortedNotesAtom).map((note) => note.id)).toContain(NOTE_ID)
    unsubscribe()
  })
})

describe("useNoteDoc, filtered", () => {
  it("draws the matches with their ancestors, the ancestors dimmed", async () => {
    const { wrapper, unsubscribe } = await signedOutStore(NOTE)
    const { result } = renderNote(wrapper, "type:todo")
    expect(rows(result.current.doc, result.current.context)).toEqual(["~Shopping", "  milk"])
    expect(result.current.matches).toBe(1)
    unsubscribe()
  })

  it("speaks the whole query language, because the search engine answers it", async () => {
    const { wrapper, unsubscribe } = await signedOutStore(NOTE)
    const read = (filter: string) => {
      const { result } = renderNote(wrapper, filter)
      return rows(result.current.doc, result.current.context)
    }
    // `type:` on the block, an exclusion, a comma list, and free text — each
    // meaning here exactly what it means in the search box.
    expect(read("type:task")).toEqual(["~Shopping", "  milk", "  bread"])
    expect(read("type:task -type:done")).toEqual(["~Shopping", "  milk"])
    expect(read("type:todo,done")).toEqual(["~Shopping", "  milk", "  bread"])
    expect(read("book")).toEqual(["~Reading", "  a book"])
    // `in:` scopes to a subtree, as it does in a search.
    expect(read("type:task in:blk_shop000000")).toEqual(["~Shopping", "  milk", "  bread"])
    expect(read("type:task in:blk_read000000")).toEqual([])
    unsubscribe()
  })

  it("keeps a note-level qualifier honest: the whole note, or none of it", async () => {
    const { wrapper, unsubscribe } = await signedOutStore(NOTE)
    const { result: hit } = renderNote(wrapper, "type:todo title:Note")
    expect(rows(hit.current.doc, hit.current.context)).toEqual(["~Shopping", "  milk"])
    const { result: miss } = renderNote(wrapper, "type:todo title:Nothing")
    expect(rows(miss.current.doc, miss.current.context)).toEqual([])
    unsubscribe()
  })

  it("leaves the note whole when nothing is filtered", async () => {
    const { wrapper, unsubscribe } = await signedOutStore(NOTE)
    const { result } = renderNote(wrapper)
    expect(rows(result.current.doc, result.current.context)).toEqual([
      "Shopping",
      "  milk",
      "  bread",
      "Reading",
      "  a book",
    ])
    expect(result.current.matches).toBe(null)
    unsubscribe()
  })

  it("ticking a to-do writes the type and strands nothing", async () => {
    const { store, wrapper, unsubscribe } = await signedOutStore(NOTE)
    const { result } = renderNote(wrapper, "type:todo")

    // Tick `milk`, exactly as the editor would hand it back: the same doc,
    // the row's type changed.
    act(() => {
      const doc = result.current.doc
      result.current.setDoc({
        ...doc,
        blocks: { ...doc.blocks, blk_milk000000: { ...doc.blocks.blk_milk000000, type: "done" } },
      })
    })

    const graph = store.get(graphSnapshotAtom)
    expect(graph.nodes.get("blk_milk000000")?.type).toBe("done")
    // Everything the filter hid is still exactly where it was.
    expect(childIdsOf(graph, NOTE_ID)).toEqual(["blk_shop000000", "blk_read000000"])
    expect(childIdsOf(graph, "blk_shop000000")).toEqual(["blk_milk000000", "blk_bread00000"])
    expect(childIdsOf(graph, "blk_read000000")).toEqual(["blk_book000000"])
    expect(graph.nodes.get("blk_bread00000")?.text).toBe("bread")
    expect(graph.nodes.get("blk_book000000")?.text).toBe("a book")
    unsubscribe()
  })

  it("a row added beneath a match lands beside it in the note, ahead of the rows the filter hid", async () => {
    const { store, wrapper, unsubscribe } = await signedOutStore(NOTE)
    const { result } = renderNote(wrapper, "type:todo")

    // Enter at the end of `milk`: a new to-do after it. The view shows
    // nothing after `milk`; the note has `bread` there.
    const fresh = emptyBlock("todo", "eggs")
    act(() => {
      result.current.setDoc(insertAfter(result.current.doc, "blk_shop000000/blk_milk000000", fresh))
    })

    const graph = store.get(graphSnapshotAtom)
    expect(childIdsOf(graph, "blk_shop000000")).toEqual([
      "blk_milk000000",
      fresh.id,
      "blk_bread00000",
    ])
    expect(graph.nodes.get(fresh.id)).toMatchObject({
      text: "eggs",
      type: "todo",
    })
    // The rest of the note is exactly as it was.
    expect(childIdsOf(graph, NOTE_ID)).toEqual(["blk_shop000000", "blk_read000000"])
    expect(childIdsOf(graph, "blk_read000000")).toEqual(["blk_book000000"])
    // And the view shows the new row where it was made, still narrowed.
    expect(rows(result.current.doc, result.current.context)).toEqual([
      "~Shopping",
      "  milk",
      "  eggs",
    ])
    unsubscribe()
  })

  it("keeps the row being edited whatever the filter says, until the editing leaves it", async () => {
    const { wrapper, unsubscribe } = await signedOutStore(NOTE)
    const { result, rerender } = renderNote(wrapper, "type:todo", "", new Set(["blk_milk000000"]))
    expect(rows(result.current.doc, result.current.context)).toEqual(["~Shopping", "  milk"])

    // Ticked off mid-edit, `milk` no longer matches `type:todo` — and stays,
    // as the row under the caret, undimmed.
    act(() => {
      const doc = result.current.doc
      result.current.setDoc({
        ...doc,
        blocks: { ...doc.blocks, blk_milk000000: { ...doc.blocks.blk_milk000000, type: "done" } },
      })
    })
    expect(rows(result.current.doc, result.current.context)).toEqual(["~Shopping", "  milk"])

    // The editing leaves it: the filter has its say.
    rerender({ keep: undefined })
    expect(rows(result.current.doc, result.current.context)).toEqual([])
    unsubscribe()
  })

  it("removing a shown row unlinks that row and nothing the filter hid", async () => {
    const { store, wrapper, unsubscribe } = await signedOutStore(NOTE)
    const { result } = renderNote(wrapper, "type:todo")

    // The view's one root goes: `Shopping`, with `bread` hidden beneath it.
    act(() => {
      result.current.setDoc(removeBlock(result.current.doc, "blk_shop000000").doc)
    })

    const graph = store.get(graphSnapshotAtom)
    // `Shopping` left the note (an unlink — it is in the Unassigned basket,
    // still holding both its rows); `Reading`, which the filter hid, stands.
    expect(childIdsOf(graph, NOTE_ID)).toEqual(["blk_read000000"])
    expect(childIdsOf(graph, "blk_shop000000")).toEqual(["blk_milk000000", "blk_bread00000"])
    expect(graph.nodes.get("blk_shop000000")?.text).toBe("Shopping")
    expect(childIdsOf(graph, "blk_read000000")).toEqual(["blk_book000000"])
    unsubscribe()
  })

  it("indenting a shown row moves it in the note as it does in the note", async () => {
    const { store, wrapper, unsubscribe } = await signedOutStore(NOTE)
    const { result } = renderNote(wrapper, "type:task")
    expect(rows(result.current.doc, result.current.context)).toEqual([
      "~Shopping",
      "  milk",
      "  bread",
    ])

    act(() => {
      result.current.setDoc(indentBlock(result.current.doc, "blk_shop000000/blk_bread00000").doc)
    })

    const graph = store.get(graphSnapshotAtom)
    expect(childIdsOf(graph, "blk_shop000000")).toEqual(["blk_milk000000"])
    expect(childIdsOf(graph, "blk_milk000000")).toEqual(["blk_bread00000"])
    expect(childIdsOf(graph, NOTE_ID)).toEqual(["blk_shop000000", "blk_read000000"])
    unsubscribe()
  })

  it("a sort reorders the rows without reordering the note", async () => {
    const { store, wrapper, unsubscribe } = await signedOutStore(NOTE)
    const { result } = renderNote(wrapper, "", "text")
    expect(rows(result.current.doc, result.current.context)).toEqual([
      "Reading",
      "  a book",
      "Shopping",
      "  bread",
      "  milk",
    ])

    // Handing that sorted doc back must not write the order into the graph.
    act(() => {
      result.current.setDoc(result.current.doc)
    })
    const graph = store.get(graphSnapshotAtom)
    expect(childIdsOf(graph, NOTE_ID)).toEqual(["blk_shop000000", "blk_read000000"])
    expect(childIdsOf(graph, "blk_shop000000")).toEqual(["blk_milk000000", "blk_bread00000"])
    unsubscribe()
  })

  it("a row added under a sort lands after the row it was made beneath, in the note's order", async () => {
    const { store, wrapper, unsubscribe } = await signedOutStore(NOTE)
    const { result } = renderNote(wrapper, "", "text")

    // Sorted, `milk` is the last row under Shopping; in the note it is the
    // first. A row made beneath it follows it in the note — before `bread`
    // — and the sort then puts it where its text falls.
    const fresh = emptyBlock("ul", "cheese")
    act(() => {
      result.current.setDoc(insertAfter(result.current.doc, "blk_shop000000/blk_milk000000", fresh))
    })

    const graph = store.get(graphSnapshotAtom)
    expect(childIdsOf(graph, "blk_shop000000")).toEqual([
      "blk_milk000000",
      fresh.id,
      "blk_bread00000",
    ])
    expect(childIdsOf(graph, NOTE_ID)).toEqual(["blk_shop000000", "blk_read000000"])
    unsubscribe()
  })

  it("still edits the note's structure when nothing is narrowed", async () => {
    const { store, wrapper, unsubscribe } = await signedOutStore(NOTE)
    const { result } = renderNote(wrapper)

    act(() => {
      const doc = result.current.doc
      result.current.setDoc({
        ...doc,
        rootBlockIds: doc.rootBlockIds.filter((id) => id !== "blk_read000000"),
      })
    })

    // Unfiltered, a removed row is a removed row (an unlink — the block
    // itself survives in the note's Unassigned basket).
    expect(childIdsOf(store.get(graphSnapshotAtom), NOTE_ID)).toEqual(["blk_shop000000"])
    unsubscribe()
  })
})

/**
 * **Focusing a folded heading shows what is beneath it.** A heading leads
 * its focus as the view's title, always open (`buildRows`), so the walk
 * must load its children whatever the reader's fold on it says — the fold
 * a top-level heading has in the note is keyed by its bare id, the very key
 * the focus walk gives the root. Untitled roots keep their fold: they are a
 * row with a chevron of their own.
 */
describe("useNoteDoc, in focus", () => {
  const HEADED = `# Plans
  id:: blk_plans00000
  - first
    id:: blk_first00000
- Loose
  id:: blk_loose00000
  - inside
    id:: blk_inside0000
`
  const closedOn =
    (id: string): ExpandedRule =>
    (key) =>
      key !== id

  function renderFocus(wrapper: Wrapper, focusBlockId: string, expanded: ExpandedRule) {
    return renderHook(
      () => useNoteDoc({ noteId: NOTE_ID, defaultDoc: EMPTY_DOC, focusBlockId, expanded }),
      { wrapper },
    )
  }

  it("walks a folded heading's children, the heading drawn open", async () => {
    const { wrapper, unsubscribe } = await signedOutStore(HEADED)
    const { result } = renderFocus(wrapper, "blk_plans00000", closedOn("blk_plans00000"))
    expect(rows(result.current.doc, result.current.context)).toEqual(["Plans", "  first"])
    expect(result.current.collapsed.has("blk_plans00000")).toBe(false)
    unsubscribe()
  })

  it("keeps the fold on a focused block that is not a heading", async () => {
    const { wrapper, unsubscribe } = await signedOutStore(HEADED)
    const { result } = renderFocus(wrapper, "blk_loose00000", closedOn("blk_loose00000"))
    expect(rows(result.current.doc, result.current.context)).toEqual(["Loose"])
    expect(result.current.collapsed.has("blk_loose00000")).toBe(true)
    unsubscribe()
  })

  it("under an up pivot, an edit writes the focus block alone: the note keeps every row", async () => {
    const { store, wrapper, unsubscribe } = await signedOutStore(NOTE)
    const pivots = new Map([["blk_shop000000", "up" as const]])
    const { result } = renderHook(
      () =>
        useNoteDoc({
          noteId: NOTE_ID,
          defaultDoc: EMPTY_DOC,
          focusBlockId: "blk_shop000000",
          pivots,
        }),
      { wrapper },
    )
    // The focus row, and beneath it what holds it: the note.
    const doc = result.current.doc
    expect(doc.rootBlockIds).toEqual(["blk_shop000000"])
    expect(doc.blocks.blk_shop000000.upstream).toEqual([NOTE_ID])
    const before = store.get(graphSnapshotAtom)
    act(() => {
      result.current.setDoc({
        ...doc,
        blocks: {
          ...doc.blocks,
          blk_shop000000: { ...doc.blocks.blk_shop000000, text: "Errands" },
        },
      })
    })
    const after = store.get(graphSnapshotAtom)
    expect(after.nodes.get("blk_shop000000")?.text).toBe("Errands")
    expect(childIdsOf(after, NOTE_ID)).toEqual(childIdsOf(before, NOTE_ID))
    expect(childIdsOf(after, "blk_shop000000")).toEqual(childIdsOf(before, "blk_shop000000"))
    expect(isRootHeld(after, NOTE_ID)).toBe(true)
    // No copy of the note: the only new node is none at all.
    expect([...after.nodes.keys()].sort()).toEqual([...before.nodes.keys()].sort())
    unsubscribe()
  })
})
