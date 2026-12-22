// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { Diagram, useDiagram, useSelection } from "./index"
import type { SelectionChangeDetails } from "./types"

/**
 * jsdom lays nothing out and has no ResizeObserver; the viewport asks for
 * both. A stub observer that never fires leaves the viewport at its initial
 * size, which is enough for selection, which never measures anything.
 */
beforeEach(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

type Api = ReturnType<typeof useDiagram>

/** Hands the test the diagram's API and the selection as `useSelection` reads it. */
function Probe({ onApi, onIds }: { onApi: (api: Api) => void; onIds: (ids: string[]) => void }) {
  const api = useDiagram()
  const { ids } = useSelection()
  onApi(api)
  onIds(ids)
  return null
}

function Board({ children, ...root }: React.ComponentProps<typeof Diagram.Root>) {
  return (
    <Diagram.Root {...root}>
      {children}
      <Diagram.Viewport aria-label="Test" style={{ width: 400, height: 300 }}>
        <Diagram.Nodes>
          <Diagram.Node id="a" label="A" x={0} y={0} width={100} height={50} />
          <Diagram.Node id="b" label="B" x={200} y={0} width={100} height={50} />
          <Diagram.Node id="c" label="C" x={0} y={150} width={100} height={50} />
        </Diagram.Nodes>
      </Diagram.Viewport>
    </Diagram.Root>
  )
}

describe("selection", () => {
  it("keeps its own selection when uncontrolled, from defaultSelection", () => {
    let api: Api | undefined
    let ids: string[] = []
    const onChange = vi.fn<(ids: string[], details: SelectionChangeDetails) => void>()
    render(
      <Board defaultSelection={["a"]} onSelectionChange={onChange}>
        <Probe onApi={(a) => (api = a)} onIds={(i) => (ids = i)} />
      </Board>,
    )
    expect(ids).toEqual(["a"])

    act(() => api!.select(["b", "c"]))
    expect(ids).toEqual(["b", "c"])
    expect(onChange).toHaveBeenCalledTimes(1)
    const [newIds, details] = onChange.mock.calls[0]!
    expect(newIds).toEqual(["b", "c"])
    expect(details.reason).toBe("api")
    expect(details.added).toEqual(["b", "c"])
    expect(details.removed).toEqual(["a"])
  })

  it("follows the selection prop when controlled, and only reports the change", () => {
    let api: Api | undefined
    let ids: string[] = []
    const onChange = vi.fn<(ids: string[], details: SelectionChangeDetails) => void>()
    const { rerender } = render(
      <Board selection={["a"]} onSelectionChange={onChange}>
        <Probe onApi={(a) => (api = a)} onIds={(i) => (ids = i)} />
      </Board>,
    )
    expect(ids).toEqual(["a"])

    // The library proposes; the app has not written the prop back, so nothing moves.
    act(() => api!.select(["b"]))
    expect(onChange).toHaveBeenCalledTimes(1)
    expect(onChange.mock.calls[0]![0]).toEqual(["b"])
    expect(ids).toEqual(["a"])

    // The app writes the prop: the selection follows.
    rerender(
      <Board selection={["b"]} onSelectionChange={onChange}>
        <Probe onApi={(a) => (api = a)} onIds={(i) => (ids = i)} />
      </Board>,
    )
    expect(ids).toEqual(["b"])
  })
})
