// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { createStore, Provider, type PrimitiveAtom } from "jotai"
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest"
import { buildGraphSnapshot, docToGraph } from "../../data/graph"
import type { Note } from "../../schema"
import { createBlockIndexer, type BlockIndex } from "../../utils/block-search"

// The block reads the store through two atoms; here they are plain atoms,
// so a test can change the store the way a batch of ops or a pull does.
vi.mock("../../global-state", async () => {
  const { atom } = await import("jotai")
  return { blockIndexAtom: atom<BlockIndex | null>(null), sortedNotesAtom: atom<Note[]>([]) }
})
const { openNote } = vi.hoisted(() => ({ openNote: vi.fn() }))
vi.mock("../../hooks/open-note", () => ({ useOpenNote: () => openNote }))

import { blockIndexAtom, sortedNotesAtom } from "../../global-state"
import { QUERY_DEBOUNCE_MS, QueryResults, QueryText } from "./query-results"

const md = (...lines: string[]) => lines.join("\n") + "\n"

const customers = (content: string): Note & { content: string } => ({
  id: "customers",
  content,
  type: "note",
  displayName: "Customers",
  props: {},
  title: "Customers",
  updatedAt: null,
  dates: [],
  tasks: [],
  headings: [],
  text: "",
})

function indexOf(note: Note & { content: string }): BlockIndex {
  const graph = docToGraph(note.id, note.content, 1)
  return createBlockIndexer()([note], buildGraphSnapshot(graph.nodes, graph.links))
}

function setStore(store: ReturnType<typeof createStore>, content: string) {
  const note = customers(content)
  store.set(blockIndexAtom as unknown as PrimitiveAtom<BlockIndex>, indexOf(note))
  store.set(sortedNotesAtom as unknown as PrimitiveAtom<Note[]>, [note])
}

const TWO_OPEN = md("[ ] send the quote", "  id:: blk_quote", "[ ] fix the export", "  id:: blk_x")
const ONE_DONE = md("[x] send the quote", "  id:: blk_quote", "[ ] fix the export", "  id:: blk_x")

const QUERY = "type:todo in:Customers -type:done"

function renderResults(store: ReturnType<typeof createStore>, text: string) {
  return render(
    <Provider store={store}>
      <QueryResults text={text} selfId="blk_self" />
    </Provider>,
  )
}

const rows = () => screen.queryAllByTestId("query-result").map((row) => row.textContent)

beforeEach(() => {
  vi.useFakeTimers()
  openNote.mockReset()
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe("QueryResults", () => {
  test("draws each hit as its block, with its note's name", () => {
    const store = createStore()
    setStore(store, TWO_OPEN)
    renderResults(store, QUERY)
    expect(rows()).toEqual(["send the quoteCustomers", "fix the exportCustomers"])
  })

  test("re-runs when the store changes, once it settles", () => {
    const store = createStore()
    setStore(store, TWO_OPEN)
    renderResults(store, QUERY)
    act(() => setStore(store, ONE_DONE))
    // Not yet: a burst of changes runs the query once.
    expect(rows()).toHaveLength(2)
    act(() => vi.advanceTimersByTime(QUERY_DEBOUNCE_MS))
    expect(rows()).toEqual(["fix the exportCustomers"])
  })

  test("re-runs when the text changes, once it settles", () => {
    const store = createStore()
    setStore(store, ONE_DONE)
    const { rerender } = renderResults(store, QUERY)
    expect(rows()).toHaveLength(1)
    rerender(
      <Provider store={store}>
        <QueryResults text="type:done" selfId="blk_self" />
      </Provider>,
    )
    act(() => vi.advanceTimersByTime(QUERY_DEBOUNCE_MS))
    expect(rows()).toEqual(["send the quoteCustomers"])
  })

  test("a click on a row does not open it", () => {
    const store = createStore()
    setStore(store, TWO_OPEN)
    renderResults(store, QUERY)
    fireEvent.click(screen.getAllByTestId("query-result")[1])
    expect(openNote).not.toHaveBeenCalled()
  })

  test("each row's open button opens its hit in its note, focused on it", () => {
    const store = createStore()
    setStore(store, TWO_OPEN)
    renderResults(store, QUERY)
    const buttons = screen.getAllByRole("button", { name: "Open block" })
    expect(buttons).toHaveLength(2)
    fireEvent.click(buttons[1])
    expect(openNote).toHaveBeenCalledWith("customers", "blk_x")
  })

  test("the open button shows at all times on a coarse pointer and on the phone layout", () => {
    const store = createStore()
    setStore(store, TWO_OPEN)
    renderResults(store, QUERY)
    const tools = screen.getAllByRole("button", { name: "Open block" })[0].parentElement!
    expect(tools.className).toContain("invisible")
    for (const shown of [
      "coarse:visible",
      "coarse:opacity-100",
      "max-sm:visible",
      "max-sm:opacity-100",
    ]) {
      expect(tools.className).toContain(shown)
    }
    // The row keeps room for it, so the text never runs under it.
    expect(screen.getAllByTestId("query-result")[0].className).toContain("max-sm:pr-10")
  })

  test("the open button's click stays out of the query block's row", () => {
    const store = createStore()
    setStore(store, TWO_OPEN)
    const onRowClick = vi.fn()
    render(
      // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions
      <div onClick={onRowClick}>
        <Provider store={store}>
          <QueryResults text={QUERY} selfId="blk_self" />
        </Provider>
      </div>,
    )
    fireEvent.click(screen.getAllByRole("button", { name: "Open block" })[0])
    expect(onRowClick).not.toHaveBeenCalled()
    expect(openNote).toHaveBeenCalledWith("customers", "blk_quote")
  })

  test("counts the rows past the cap in its foot", () => {
    const store = createStore()
    const lines: string[] = []
    for (let i = 0; i < 205; i++) lines.push(`[ ] task ${i}`, `  id:: blk_t${i}`)
    setStore(store, md(...lines))
    renderResults(store, "type:todo")
    expect(rows()).toHaveLength(200)
    expect(screen.getByTestId("query-more").textContent).toBe("5 more")
  })

  test("an invalid query shows one quiet line with the reason", () => {
    const store = createStore()
    setStore(store, TWO_OPEN)
    renderResults(store, 'type:todo in:"Flow Test')
    expect(screen.getByTestId("query-message").textContent).toBe("A quote is not closed")
    expect(rows()).toHaveLength(0)
  })
})

describe("QueryText", () => {
  const HEADINGS = md("# Acme", "  id:: blk_acme", "  [ ] send the quote", "    id:: blk_quote")

  function renderText(text: string) {
    const store = createStore()
    setStore(store, HEADINGS)
    return render(
      <Provider store={store}>
        <QueryText text={text} />
      </Provider>,
    )
  }

  test("draws a block id as a chip with its path, the rest as typed", () => {
    const { container } = renderText("type:todo in:blk_acme")
    const chip = screen.getByTestId("query-scope")
    expect(chip.textContent).toBe("in: Customers›Acme")
    expect(chip.getAttribute("data-token")).toBe("in:blk_acme")
    expect(container.textContent).toBe("type:todo in: Customers›Acme")
  })

  test("draws a note id as the note's title", () => {
    renderText("under:customers")
    expect(screen.getByTestId("query-scope").textContent).toBe("under: Customers")
  })

  test("draws an id that names nothing as the id, muted", () => {
    renderText("in:blk_gone")
    const chip = screen.getByTestId("query-scope")
    expect(chip.textContent).toBe("in: blk_gone")
    expect(chip.className).toContain("border-dashed")
  })

  test("leaves a name as text", () => {
    const { container } = renderText("in:Customers under:Acme")
    expect(screen.queryByTestId("query-scope")).toBeNull()
    expect(container.textContent).toBe("in:Customers under:Acme")
  })
})
