// @vitest-environment jsdom
import { cleanup, fireEvent, render, renderHook } from "@testing-library/react"
import { Provider, createStore } from "jotai"
import { afterEach, describe, expect, it, vi } from "vitest"
import type { NodeRow } from "../../worker/handlers/replica-payload"
import { parse } from "../blocks/parse"
import { serialize } from "../blocks/serialize"
import { rootRows } from "../data/root-test-support"
import type { BlockDoc } from "../blocks/types"
import { BlockNoteEditor } from "../components/block-editor/block-note-editor"
import {
  CORPUS_ROOT_ID,
  buildGraphSnapshot,
  childIdsOf,
  docToGraph,
  isRootHeld,
} from "../data/graph"
import { ROOT_DEPTH } from "../data/root-frame"
import { useFoldRule } from "../data/view-state"
import { githubUserAtom, isSignedOutAtom, sampleGraphAtom } from "../global-state"
import { useNoteDoc } from "./note-doc"

/**
 * **Root is the note page's own editor** (docs/graph-walk.md, decision 5):
 * the walk of the corpus root through `useNoteDoc`, drawn by
 * `BlockNoteEditor` as the note page draws it. A note row and a board row
 * are block rows with their type's icon in the key slot; they open and
 * close as any row, and a move of one writes the root's link. The root is a
 * block like any other: a row made at its top level is a page, linked to
 * the root where the row is, with no path of its own (docs/tenant-root.md).
 */

// The editor's context menu (Base UI) measures with a ResizeObserver and
// scrolls the highlight into view; jsdom implements neither.
Element.prototype.scrollIntoView = vi.fn()
globalThis.ResizeObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
}

afterEach(cleanup)

const RESEARCH = ["- GPUs", "  id:: blk_gpus", "- [ ] buy milk", "  id:: blk_milk", ""].join("\n")
const JOURNAL = ["- in another note", "  id:: blk_elsewhere", ""].join("\n")
const KITCHEN: NodeRow = {
  id: "kitchen",
  type: "board",
  text: "Kitchen",
  props: null,
  updated_at: 1,
}
const EMPTY: BlockDoc = { props: null, rootBlockIds: [], blocks: {} }

/** The page's Root, as `NotePage` puts it together. */
function RootPage() {
  const { expanded, setFold } = useFoldRule({ depth: ROOT_DEPTH })
  const { doc, collapsed, setDoc } = useNoteDoc({
    noteId: CORPUS_ROOT_ID,
    defaultDoc: EMPTY,
    expanded,
  })
  return (
    <BlockNoteEditor
      noteId={CORPUS_ROOT_ID}
      doc={doc}
      onChange={setDoc}
      folds={{
        collapsed,
        toggle: (key) => setFold(key, collapsed.has(key)),
        setOpen: (key) => setFold(key, true),
      }}
      listed
    />
  )
}

async function renderRoot() {
  const store = createStore()
  store.sub(githubUserAtom, () => {})
  await vi.waitFor(() => {
    expect(store.get(isSignedOutAtom)).toBe(true)
  })
  const nodes: NodeRow[] = [KITCHEN]
  const links = []
  for (const [id, markdown] of Object.entries({ research: RESEARCH, journal: JOURNAL })) {
    const g = docToGraph(id, serialize(parse(markdown)), 1)
    nodes.push(...g.nodes)
    links.push(...g.links)
  }
  // The tenant root holds the notes (docs/tenant-root.md), by name.
  const root = rootRows(["journal", "kitchen", "research"])
  store.set(
    sampleGraphAtom,
    buildGraphSnapshot([...nodes, ...root.nodes], [...links, ...root.links]),
  )
  render(
    <Provider store={store}>
      <RootPage />
    </Provider>,
  )
  return store
}

const editor = () => document.querySelector("[data-block-editor]") as HTMLElement
const rowIds = () =>
  Array.from(document.querySelectorAll<HTMLElement>("[data-block-row]")).map(
    (row) => row.dataset.blockRow,
  )
const press = (key: string, init: Record<string, unknown> = {}) =>
  fireEvent.keyDown(editor(), { key, ...init })
const iconIn = (id: string, testId: string) =>
  document.querySelector(`[data-block-row="${id}"] [data-testid="${testId}"]`)
const chevron = (id: string, label: string) =>
  document.querySelector(`[data-block-row="${id}"] button[aria-label="${label}"]`)!

describe("the Root frame, drawn by the note page's editor", () => {
  it("lists every note, closed, each row with its type's icon", async () => {
    await renderRoot()
    expect(rowIds()).toEqual(["journal", "kitchen", "research"])
    // A plain page is a `text` row (docs/tenant-root.md, step 3): no favicon.
    expect(iconIn("research", "favicon-default")).toBeNull()
    expect(iconIn("kitchen", "favicon-board")).not.toBeNull()
    expect(document.querySelector('[data-testid="board-figure"]')).toBeNull()
  })

  it("opens and closes a note row as any row", async () => {
    await renderRoot()
    fireEvent.click(chevron("research", "Expand"))
    expect(rowIds()).toEqual(["journal", "kitchen", "research", "blk_gpus", "blk_milk"])
    fireEvent.click(chevron("research", "Collapse"))
    expect(rowIds()).toEqual(["journal", "kitchen", "research"])
  })

  it("moves a note row with the keys, and writes the root's links", async () => {
    const store = await renderRoot()
    // The first row is selected on mount; two rows down is Research.
    press("ArrowDown")
    press("ArrowDown")
    press("ArrowUp", { altKey: true })
    await vi.waitFor(() => {
      expect(childIdsOf(store.get(sampleGraphAtom), CORPUS_ROOT_ID)).toEqual([
        "journal",
        "research",
        "kitchen",
      ])
    })
    expect(rowIds()).toEqual(["journal", "research", "kitchen"])
  })

  it("filters over every note: a match keeps its note row as its path", async () => {
    const store = await renderRoot()
    const { result } = renderHook(
      () => useNoteDoc({ noteId: CORPUS_ROOT_ID, defaultDoc: EMPTY, filter: "milk" }),
      { wrapper: ({ children }) => <Provider store={store}>{children}</Provider> },
    )
    expect(result.current.doc.rootBlockIds).toEqual(["research"])
    expect(result.current.doc.blocks.research.children).toEqual(["blk_milk"])
    expect(result.current.context).toEqual(new Set(["research"]))
  })

  /** Edit the selected row, with the caret at the end of its text. */
  const editAtEnd = () => {
    press("Enter")
    const textarea = document.querySelector("textarea") as HTMLTextAreaElement
    textarea.setSelectionRange(textarea.value.length, textarea.value.length)
    return textarea
  }
  const typeIn = (value: string) => {
    const textarea = document.querySelector("textarea") as HTMLTextAreaElement
    fireEvent.change(textarea, { target: { value } })
    textarea.setSelectionRange(value.length, value.length)
    return textarea
  }

  it("a new row typed at the top level is a block the root holds, where the row is", async () => {
    const store = await renderRoot()
    // Journal is selected on mount, Kitchen is next; Enter at the end of its
    // title makes a row after it, as on any page.
    press("ArrowDown")
    fireEvent.keyDown(editAtEnd(), { key: "Enter" })
    const [, , made] = rowIds()
    expect(rowIds()).toEqual(["journal", "kitchen", made, "research"])
    typeIn("Groceries")
    await vi.waitFor(() => {
      const graph = store.get(sampleGraphAtom)
      expect(graph.nodes.get(made!)?.text).toBe("Groceries")
      expect(childIdsOf(graph, CORPUS_ROOT_ID)).toEqual(["journal", "kitchen", made, "research"])
    })
    // No refusal: the row stays on the page.
    expect(rowIds()).toEqual(["journal", "kitchen", made, "research"])
  })

  it("Backspace on that row, left empty, takes it out and deletes it", async () => {
    const store = await renderRoot()
    press("ArrowDown")
    fireEvent.keyDown(editAtEnd(), { key: "Enter" })
    const [, , made] = rowIds()
    await vi.waitFor(() => {
      expect(isRootHeld(store.get(sampleGraphAtom), made!)).toBe(true)
    })
    // A new row is a list item when that is the reader's new-block type:
    // the first Backspace leaves the list, the next takes the row out.
    for (let i = 0; i < 2 && rowIds().includes(made); i++) {
      const textarea = document.querySelector(
        `[data-block-row="${made}"] textarea`,
      ) as HTMLTextAreaElement
      textarea.setSelectionRange(0, 0)
      fireEvent.keyDown(textarea, { key: "Backspace" })
    }
    await vi.waitFor(() => {
      const graph = store.get(sampleGraphAtom)
      expect(graph.nodes.has(made!)).toBe(false)
      expect(childIdsOf(graph, CORPUS_ROOT_ID)).toEqual(["journal", "kitchen", "research"])
    })
    expect(rowIds()).toEqual(["journal", "kitchen", "research"])
  })

  it("/board in a new top-level row makes a board the root holds where the row was", async () => {
    const store = await renderRoot()
    press("ArrowDown")
    fireEvent.keyDown(editAtEnd(), { key: "Enter" })
    const [, , blank] = rowIds()
    typeIn("/board")
    fireEvent.keyDown(document.querySelector("textarea")!, { key: "Enter" })
    // The blank row is the board's place.
    const [, , made] = rowIds()
    expect(made).not.toBe(blank)
    expect(iconIn(made!, "favicon-board")).not.toBeNull()
    await vi.waitFor(() => {
      const graph = store.get(sampleGraphAtom)
      expect(graph.nodes.get(made!)?.type).toBe("board")
      expect(childIdsOf(graph, CORPUS_ROOT_ID)).toEqual(["journal", "kitchen", made, "research"])
      // Its default features, as a board made any other way has.
      expect(childIdsOf(graph, made!)).toHaveLength(4)
      expect(graph.nodes.has(blank!)).toBe(false)
    })
    // Open for its name.
    expect(document.querySelector(`[data-block-row="${made}"] textarea`)).not.toBeNull()
  })

  it("an empty notes page has a row to type into, which becomes a page", async () => {
    const store = createStore()
    store.sub(githubUserAtom, () => {})
    await vi.waitFor(() => {
      expect(store.get(isSignedOutAtom)).toBe(true)
    })
    const root = rootRows([])
    store.set(sampleGraphAtom, buildGraphSnapshot(root.nodes, root.links))
    render(
      <Provider store={store}>
        <RootPage />
      </Provider>,
    )
    const [starter] = rowIds()
    expect(starter).toBeDefined()
    press("Enter")
    typeIn("First page")
    await vi.waitFor(() => {
      const graph = store.get(sampleGraphAtom)
      expect(childIdsOf(graph, CORPUS_ROOT_ID)).toEqual([starter])
      expect(graph.nodes.get(starter!)?.text).toBe("First page")
    })
  })
})
