// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { Diagram, useDiagram } from "./index"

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

function Probe({ onApi }: { onApi: (api: Api) => void }) {
  onApi(useDiagram())
  return null
}

describe("screenToDiagram / diagramToScreen", () => {
  it("round-trips a point through the viewport's pan and zoom", () => {
    let api: Api | undefined
    render(
      <Diagram.Root>
        <Probe onApi={(a) => (api = a)} />
        <Diagram.Viewport
          aria-label="Test"
          defaultViewport={{ x: 40, y: -20, zoom: 1.5 }}
          style={{ width: 400, height: 300 }}
        >
          <Diagram.Nodes>
            <Diagram.Node id="a" label="A" x={0} y={0} width={100} height={50} />
          </Diagram.Nodes>
        </Diagram.Viewport>
      </Diagram.Root>,
    )
    let viewport!: ReturnType<Api["getViewport"]>
    act(() => {
      viewport = api!.getViewport()
    })
    expect(viewport).toEqual({ x: 40, y: -20, zoom: 1.5 })

    const point = { x: 123.5, y: -42.25 }
    const screen = api!.diagramToScreen(point)
    // A diagram point p appears at p × zoom + (x, y), relative to the viewport.
    expect(screen.x).toBeCloseTo(point.x * 1.5 + 40, 6)
    expect(screen.y).toBeCloseTo(point.y * 1.5 - 20, 6)

    const back = api!.screenToDiagram(screen)
    expect(back.x).toBeCloseTo(point.x, 6)
    expect(back.y).toBeCloseTo(point.y, 6)
  })
})
