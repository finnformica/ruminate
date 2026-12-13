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
import { QUERY_DEBOUNCE_MS, QueryResults } from "./query-results"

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

  test("opens a hit in its note, focused on it", () => {
    const store = createStore()
    setStore(store, TWO_OPEN)
    renderResults(store, QUERY)
    fireEvent.click(screen.getAllByTestId("query-result")[1])
    expect(openNote).toHaveBeenCalledWith("customers", "blk_x")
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
