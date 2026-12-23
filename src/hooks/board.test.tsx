// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react"
import { Provider, createStore } from "jotai"
import type { ReactNode } from "react"
import { describe, expect, it, vi } from "vitest"
import { parse } from "../blocks/parse"
import { serialize } from "../blocks/serialize"
import { rootRows } from "../data/root-test-support"
import { buildGraphSnapshot, docToGraph } from "../data/graph"
import {
  githubUserAtom,
  isSignedOutAtom,
  notesAtom,
  ownSortedNotesAtom,
  sampleGraphAtom,
} from "../global-state"
import { useMakeNote } from "./board"

async function signedOutStore(notes: Record<string, string>, boards: string[] = []) {
  const store = createStore()
  const unsubscribe = store.sub(githubUserAtom, () => {})
  await vi.waitFor(() => {
    expect(store.get(isSignedOutAtom)).toBe(true)
  })
  const nodes = []
  const links = []
  for (const [id, markdown] of Object.entries(notes)) {
    const g = docToGraph(id, serialize(parse(markdown)), 1, { title: id })
    nodes.push(
      ...g.nodes.map((node) => (boards.includes(node.id) ? { ...node, type: "board" } : node)),
    )
    links.push(...g.links)
  }
  // The tenant root holds the notes (docs/tenant-root.md).
  const root = rootRows(Object.keys(notes))
  store.set(
    sampleGraphAtom,
    buildGraphSnapshot([...nodes, ...root.nodes], [...links, ...root.links]),
  )
  const wrapper = ({ children }: { children: ReactNode }) => (
    <Provider store={store}>{children}</Provider>
  )
  return { store, wrapper, unsubscribe }
}

describe("useMakeNote", () => {
  it("a board made a note keeps its rows", async () => {
    const { store, wrapper, unsubscribe } = await signedOutStore({ plain: "- a\n" }, ["plain"])
    expect(store.get(notesAtom).get("plain")?.type).toBe("board")
    const makeNote = renderHook(() => useMakeNote(), { wrapper })
    act(() => makeNote.result.current("plain"))
    expect(store.get(notesAtom).get("plain")?.type).toBe("note")
    expect(store.get(ownSortedNotesAtom).map((note) => note.id)).toContain("plain")
    unsubscribe()
  })
})
