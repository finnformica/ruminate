import { describe, expect, it } from "vitest"
import type { Board } from "../whiteboard/model/types"
import {
  DIAGRAM_PROP,
  DIAGRAM_VERSION,
  diagramOf,
  isBlankDiagram,
  readDiagram,
  withDiagram,
} from "./diagram"
import { isFigureType } from "./figure"
import { BLOCK_TYPE_DEFS, defOf } from "./registry"
import { serialize } from "./serialize"
import { BLOCK_TYPES, type BlockProps } from "./types"

const BOARD: Board = {
  items: [
    {
      id: "a",
      kind: "rect",
      x: 0,
      y: 0,
      width: 160,
      height: 96,
      text: "Start",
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
      text: "Then",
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

describe("the diagram type in the registry", () => {
  it("is a figure offered by the slash menu as Diagram, never by Turn into", () => {
    const def = defOf("diagram")
    expect(BLOCK_TYPES).toContain("diagram")
    expect(def).toMatchObject({ id: "diagram", label: "Diagram", turnInto: false, marked: false })
    expect(def.keywords).toEqual(["diagram", "whiteboard"])
    expect(def.slash?.({ images: false })).toBe(true)
    expect(BLOCK_TYPE_DEFS.filter((d) => d.turnInto).map((d) => d.id)).not.toContain("diagram")
    expect(isFigureType("diagram")).toBe(true)
  })

  it("is the one entry of its family, so nothing toggles into it", () => {
    expect(BLOCK_TYPE_DEFS.filter((d) => d.family === "diagram").map((d) => d.id)).toEqual([
      "diagram",
    ])
  })

  it("exports as its caption: the board is not markdown", () => {
    const doc = {
      props: null,
      rootBlockIds: ["blk_d"],
      blocks: {
        blk_d: {
          id: "blk_d",
          type: "diagram" as const,
          text: "Flow",
          props: { diagram: { version: 1, board: BOARD } },
          children: [],
        },
      },
    }
    expect(serialize(doc)).toBe("Flow\n  id:: blk_d\n")
  })
})

describe("a diagram block's board", () => {
  it("is blank until the block holds one", () => {
    expect(isBlankDiagram(diagramOf({ props: null }))).toBe(true)
    expect(isBlankDiagram(diagramOf({ props: { align: "left" } }))).toBe(true)
  })

  it("is held whole as the one `diagram` key, every other key kept", () => {
    const props = withDiagram({ props: { align: "left", size: 60 } }, BOARD)
    expect(Object.keys(props).sort()).toEqual(["align", DIAGRAM_PROP, "size"])
    expect(diagramOf({ props })).toBe(BOARD)
    expect(isBlankDiagram(BOARD)).toBe(false)
  })

  it("stores the whiteboard's own board beside a schema version, and nothing else", () => {
    const props = withDiagram({ props: null }, BOARD)
    expect(DIAGRAM_VERSION).toBe(1)
    expect(props[DIAGRAM_PROP]).toEqual({ version: 1, board: BOARD })
    expect(Object.keys(props[DIAGRAM_PROP] as object).sort()).toEqual(["board", "version"])
  })

  it("is not read from a newer shape, so it is never drawn blank or saved over", () => {
    const newer = { diagram: { version: 2, elements: [{ id: "a" }] } }
    expect(readDiagram({ props: newer })).toEqual({ board: null, newer: true })
    expect(readDiagram({ props: { diagram: { version: 1, board: BOARD } } })).toEqual({
      board: BOARD,
      newer: false,
    })
  })

  it("survives the JSON round trip a save makes", () => {
    const stored = JSON.parse(JSON.stringify(withDiagram({ props: null }, BOARD))) as BlockProps
    expect(diagramOf({ props: stored })).toEqual(BOARD)
  })

  it("reads a value that is not a board as blank, never throws", () => {
    for (const value of [
      null,
      3,
      "board",
      [],
      { items: [] },
      { items: 1, connectors: [], groups: [] },
      // A bare board, with no version: not a shape any build wrote.
      BOARD,
      { version: 1, board: { items: [] } },
      { version: "1", board: BOARD },
    ])
      expect(diagramOf({ props: { diagram: value } })).toEqual({
        items: [],
        connectors: [],
        groups: [],
      })
  })
})
