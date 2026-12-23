// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { useState } from "react"
import { afterEach, describe, expect, it, vi } from "vitest"
import type { BlockDoc } from "../../blocks/types"
import { richClipboardFormats } from "../../utils/rich-clipboard"
import type { Board } from "../../whiteboard/model/types"
import { BlockEditor } from "./block-editor"

// The editor's menus and the diagram's viewport measure with a
// ResizeObserver, which jsdom lacks; one that never fires is enough here.
Element.prototype.scrollIntoView = vi.fn()
globalThis.ResizeObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
}

afterEach(cleanup)

const BOARD: Board = {
  items: [
    {
      id: "a",
      kind: "rect",
      x: 0,
      y: 0,
      width: 160,
      height: 96,
      text: "Start here",
      colour: "blue",
      size: "M",
    },
    {
      id: "b",
      kind: "sticky",
      x: 240,
      y: 0,
      width: 160,
      height: 160,
      text: "Then this",
      colour: "yellow",
      size: "M",
    },
  ],
  connectors: [
    {
      id: "ab",
      from: "a",
      to: "b",
      colour: "black",
      line: "solid",
      weight: "thin",
      start: "none",
      end: "arrow",
      route: "curved",
      hop: "none",
    },
  ],
  groups: [],
}

const docOf = (block: Partial<BlockDoc["blocks"][string]>): BlockDoc => ({
  props: null,
  rootBlockIds: ["blk_d"],
  blocks: { blk_d: { id: "blk_d", type: "text", text: "", children: [], ...block } },
})

function Harness({
  initial,
  startEditing,
  readOnly,
  onOpenDiagram,
  resolveBlocks,
}: {
  initial: BlockDoc
  startEditing?: boolean
  readOnly?: boolean
  onOpenDiagram?: (id: string) => void
  resolveBlocks?: (ids: string[]) => Record<string, BlockDoc | null>
}) {
  const [doc, setDoc] = useState(initial)
  return (
    <>
      <BlockEditor
        doc={doc}
        onChange={setDoc}
        startEditing={startEditing}
        readOnly={readOnly}
        onOpenDiagram={onOpenDiagram}
        resolveBlocks={resolveBlocks}
      />
      <pre data-testid="types">{JSON.stringify(Object.values(doc.blocks).map((b) => b.type))}</pre>
      <pre data-testid="blocks">{JSON.stringify(doc.blocks)}</pre>
    </>
  )
}

describe("the diagram block", () => {
  it("/diagram at a row makes the row a blank diagram, with Open", () => {
    const open = vi.fn()
    const { container } = render(<Harness initial={docOf({})} startEditing onOpenDiagram={open} />)
    const textarea = container.querySelector("textarea")!
    fireEvent.change(textarea, { target: { value: "/diagram" } })
    textarea.setSelectionRange(8, 8)
    const menu = screen.getByTestId("slash-menu")
    expect(within(menu).getByText("Diagram")).toBeTruthy()
    fireEvent.keyDown(textarea, { key: "Enter" })

    expect(screen.getByTestId("types").textContent).toBe('["diagram"]')
    expect(screen.getByTestId("diagram-figure")).toBeTruthy()
    expect(screen.getByText("Empty diagram")).toBeTruthy()
    fireEvent.click(screen.getByTestId("diagram-open"))
    expect(open).toHaveBeenCalledWith("blk_d")
  })

  it("Open shows on hover, on focus inside the figure, and always on a touch screen", () => {
    render(
      <Harness
        initial={docOf({ type: "diagram", props: { diagram: { version: 1, board: BOARD } } })}
        onOpenDiagram={() => {}}
      />,
    )
    const panel = screen.getByTestId("diagram-panel")
    const button = screen.getByTestId("diagram-open")
    expect(panel.classList.contains("group/diagram")).toBe(true)
    // Hidden at rest; jsdom draws no hover, so the classes are the test.
    for (const name of [
      "opacity-0",
      "group-hover/diagram:opacity-100",
      "group-focus-within/diagram:opacity-100",
      "no-hover:opacity-100",
      "coarse:opacity-100",
      "max-sm:opacity-100",
    ])
      expect(button.classList.contains(name)).toBe(true)
    // Faded, never hidden: Tab still reaches it.
    expect(button.classList.contains("invisible")).toBe(false)
    button.focus()
    expect(document.activeElement).toBe(button)
    expect(panel.contains(document.activeElement)).toBe(true)
  })

  it("/whiteboard finds the same entry", () => {
    const { container } = render(<Harness initial={docOf({})} startEditing />)
    const textarea = container.querySelector("textarea")!
    fireEvent.change(textarea, { target: { value: "/whiteboard" } })
    textarea.setSelectionRange(11, 11)
    const rows = screen.getByTestId("slash-menu").querySelectorAll("[role=option]")
    expect(Array.from(rows).map((row) => row.getAttribute("data-slash-item"))).toEqual([
      "block:diagram",
    ])
  })

  it("draws its board read-only in the row: the items, their text, the connector", () => {
    render(
      <Harness
        initial={docOf({
          type: "diagram",
          text: "Flow",
          props: { diagram: { version: 1, board: BOARD } },
        })}
        onOpenDiagram={() => {}}
      />,
    )
    const view = screen.getByTestId("diagram-view")
    expect(view.hasAttribute("inert")).toBe(true)
    expect(view.querySelector("[data-diagram-viewport]")?.hasAttribute("data-readonly")).toBe(true)
    expect(within(view).getByText("Start here")).toBeTruthy()
    expect(within(view).getByText("Then this")).toBeTruthy()
    expect(view.querySelectorAll("[data-diagram-node]")).toHaveLength(2)
    expect(view.querySelector('[data-diagram-edge][data-id="ab"], [data-id="ab"]')).not.toBeNull()
    // The caption is the block's text, beneath the board.
    expect(screen.getByText("Flow")).toBeTruthy()
    expect(screen.queryByText("Empty diagram")).toBeNull()
  })

  it("a saved board shows in the row at once", () => {
    const { rerender } = render(
      <BlockEditor doc={docOf({ type: "diagram" })} onChange={() => {}} />,
    )
    expect(screen.getByText("Empty diagram")).toBeTruthy()
    rerender(
      <BlockEditor
        doc={docOf({ type: "diagram", props: { diagram: { version: 1, board: BOARD } } })}
        onChange={() => {}}
      />,
    )
    expect(within(screen.getByTestId("diagram-view")).getByText("Start here")).toBeTruthy()
  })

  it("offers no Open where the view cannot edit", () => {
    render(
      <Harness
        initial={docOf({ type: "diagram", props: { diagram: { version: 1, board: BOARD } } })}
        readOnly
        onOpenDiagram={() => {}}
      />,
    )
    expect(screen.getByTestId("diagram-view")).toBeTruthy()
    expect(screen.queryByTestId("diagram-open")).toBeNull()
  })

  it("pasted from another note, arrives as itself: type and board kept", () => {
    const source: BlockDoc = {
      props: null,
      rootBlockIds: ["blk_dsrc"],
      blocks: {
        blk_dsrc: {
          id: "blk_dsrc",
          type: "diagram",
          text: "Flow",
          props: { diagram: { version: 1, board: BOARD } },
          children: [],
        },
      },
    }
    const { container } = render(
      <Harness
        initial={docOf({ text: "A" })}
        resolveBlocks={(ids) => Object.fromEntries(ids.map((id) => [id, source]))}
      />,
    )
    // The copy as the editor writes it: the caption line and the block's id.
    const formats = richClipboardFormats("Flow\n  id:: blk_dsrc")
    fireEvent.paste(container.querySelector<HTMLElement>('[tabindex="-1"]')!, {
      clipboardData: {
        getData: (type: string) => (type === "text/html" ? formats.html : formats.plain),
      },
    })
    const blocks = JSON.parse(screen.getByTestId("blocks").textContent!) as BlockDoc["blocks"]
    expect(blocks.blk_dsrc).toMatchObject({
      type: "diagram",
      text: "Flow",
      props: { diagram: { version: 1, board: BOARD } },
    })
  })

  it("made in a newer shape: a notice, and no Open to save over it", () => {
    render(
      <Harness
        initial={docOf({ type: "diagram", props: { diagram: { version: 2, shapes: [] } } })}
        onOpenDiagram={() => {}}
      />,
    )
    expect(screen.getByText("Made in a newer version of Ruminate. Update to see it.")).toBeTruthy()
    expect(screen.queryByTestId("diagram-view")).toBeNull()
    expect(screen.queryByTestId("diagram-open")).toBeNull()
  })
})
