// @vitest-environment jsdom
import { renderHook } from "@testing-library/react"
import { Provider, createStore } from "jotai"
import type { ReactNode } from "react"
import { describe, expect, it } from "vitest"
import { diagramOf } from "../blocks/diagram"
import { buildGraphSnapshot, parseProps } from "../data/graph"
import { graphSnapshotAtom, sampleGraphAtom } from "../global-state"
import type { Board } from "../whiteboard/model/types"
import { useSaveDiagram } from "./diagram"

const BOARD: Board = {
  items: [
    {
      id: "a",
      kind: "ellipse",
      x: 0,
      y: 0,
      width: 120,
      height: 80,
      text: "Idea",
      colour: "green",
      size: "M",
    },
  ],
  connectors: [],
  groups: [],
}

function setup(type: string, props: Record<string, unknown> | null) {
  const store = createStore()
  store.set(
    sampleGraphAtom,
    buildGraphSnapshot(
      [{ id: "blk_d", type, text: "Flow", props: props && JSON.stringify(props), updated_at: 1 }],
      [],
    ),
  )
  const wrapper = ({ children }: { children: ReactNode }) => (
    <Provider store={store}>{children}</Provider>
  )
  const { result } = renderHook(() => useSaveDiagram("blk_d"), { wrapper })
  const node = () => store.get(graphSnapshotAtom).nodes.get("blk_d")!
  return { save: result.current, node }
}

describe("useSaveDiagram", () => {
  it("writes the whole board as the block's one `diagram` key, keeping the layout", () => {
    const { save, node } = setup("diagram", { align: "left" })
    save(BOARD)
    const props = parseProps(node().props)
    expect(props).toEqual({ align: "left", diagram: { version: 1, board: BOARD } })
    // What the note's inline render reads back is the board saved.
    expect(diagramOf({ props })).toEqual(BOARD)
    expect(node().type).toBe("diagram")
    expect(node().text).toBe("Flow")
  })

  it("a second save replaces the board", () => {
    const { save, node } = setup("diagram", null)
    save(BOARD)
    const moved: Board = { ...BOARD, items: [{ ...BOARD.items[0], x: 200 }] }
    save(moved)
    expect(diagramOf({ props: parseProps(node().props) })).toEqual(moved)
  })

  it("never saves over a diagram a newer build wrote", () => {
    const newer = { diagram: { version: 2, shapes: [] } }
    const { save, node } = setup("diagram", newer)
    save(BOARD)
    expect(parseProps(node().props)).toEqual(newer)
  })

  it("leaves a block that is no longer a diagram alone", () => {
    const { save, node } = setup("text", null)
    save(BOARD)
    expect(node().props).toBeNull()
  })
})
