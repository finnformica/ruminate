// @vitest-environment jsdom
import { renderHook } from "@testing-library/react"
import { Provider, createStore } from "jotai"
import type { ReactNode } from "react"
import { describe, expect, it, vi } from "vitest"
import { CHILD_KIND, buildGraphSnapshot } from "../data/graph"
import { rootRows } from "../data/root-test-support"
import { githubUserAtom, isSignedOutAtom, sampleGraphAtom } from "../global-state"
import { useRootLabel } from "./sharing-section"

const link = (source: string, destination: string, sortKey: string) => ({
  source_id: source,
  destination_id: destination,
  kind: CHILD_KIND,
  sort_key: sortKey,
  updated_at: 1,
})

describe("useRootLabel (a share's roots)", () => {
  it("names a note the root holds by its name, and a demoted note as a block of its note", async () => {
    const store = createStore()
    const unsubscribe = store.sub(githubUserAtom, () => {})
    await vi.waitFor(() => {
      expect(store.get(isSignedOutAtom)).toBe(true)
    })
    // Home is a note; `d`, of type note, is a row of Home the root does not
    // hold (a demoted note, docs/tenant-root.md).
    const root = rootRows(["home"])
    store.set(
      sampleGraphAtom,
      buildGraphSnapshot(
        [
          ...root.nodes,
          { id: "home", type: "note", text: "Home", props: null, updated_at: 1 },
          { id: "d", type: "note", text: "Old note", props: null, updated_at: 1, notes_id: "home" },
        ],
        [...root.links, link("home", "d", "a0")],
      ),
    )
    const wrapper = ({ children }: { children: ReactNode }) => (
      <Provider store={store}>{children}</Provider>
    )
    const { result } = renderHook(() => useRootLabel(), { wrapper })
    expect(result.current("home")).toBe("Home")
    expect(result.current("d")).toBe("Home › Old note")
    unsubscribe()
  })
})
