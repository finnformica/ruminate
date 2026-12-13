import { describe, expect, test } from "vitest"
import { serialize } from "../blocks/serialize"
import { slashMenuItems } from "../blocks/slash-menu"
import type { BlockDoc } from "../blocks/types"
import { buildGraphSnapshot, docToGraph } from "../data/graph"
import type { Note } from "../schema"
import { createBlockIndexer, searchBlocks, type BlockIndex } from "./block-search"
import {
  EMPTY_QUERY_MESSAGE,
  NO_MATCHES_MESSAGE,
  QUERY_BLOCK_CAP,
  runQueryBlock,
} from "./query-block"
import { parseQuery } from "./search"

const md = (...lines: string[]) => lines.join("\n") + "\n"

function makeNote(id: string, title: string, content: string): Note & { content: string } {
  return {
    id,
    content,
    type: "note",
    displayName: title,
    props: {},
    title,
    updatedAt: null,
    dates: [],
    tasks: [],
    headings: [],
    text: "",
  }
}

/** The index over the notes, with the blocks named in `queries` stored as
 * query blocks (markdown has no marker for one, so the type is set after). */
function corpus(notes: (Note & { content: string })[], queries: string[] = []) {
  const nodes = []
  const links = []
  for (const note of notes) {
    const graph = docToGraph(note.id, note.content, 1)
    nodes.push(
      ...graph.nodes.map((node) => (queries.includes(node.id) ? { ...node, type: "query" } : node)),
    )
    links.push(...graph.links)
  }
  const index: BlockIndex = createBlockIndexer()(notes, buildGraphSnapshot(nodes, links))
  return { index, notes }
}

const CUSTOMERS = makeNote(
  "customers",
  "Customers",
  md(
    "# Acme",
    "  id:: blk_acme",
    "  [ ] send the quote",
    "    id:: blk_quote",
    "  [x] call back",
    "    id:: blk_call",
    "# Globex",
    "  id:: blk_globex",
    "  [ ] fix the export",
    "    id:: blk_export",
  ),
)

const PLATFORM = makeNote(
  "platform",
  "Platform",
  md("# Backlog", "  id:: blk_backlog", "  type:todo in:Customers -type:done", "    id:: blk_q"),
)

const EMPTY_NOTE = makeNote("empty", "Flow Test", "")

const WORLD = corpus([CUSTOMERS, PLATFORM, EMPTY_NOTE], ["blk_q"])

const ids = (text: string, selfId?: string) => {
  const result = runQueryBlock(text, WORLD, selfId)
  return result.kind === "results" ? result.hits.map((hit) => hit.blockId) : result.message
}

describe("runQueryBlock", () => {
  test("runs the search's own parser and engine", () => {
    const text = "type:todo in:Customers -type:done"
    const engine = searchBlocks(parseQuery(text), WORLD.index).map((hit) => hit.blockId)
    expect(ids(text)).toEqual(engine)
    expect(ids(text)).toEqual(["blk_quote", "blk_export"])
  })

  test("takes every qualifier the language has", () => {
    expect(ids("type:todo under:Globex")).toEqual(["blk_export"])
    expect(ids("type:todo,done in:Customers sort:text:desc")).toEqual([
      "blk_quote",
      "blk_export",
      "blk_call",
    ])
    expect(ids("type:heading in:Customers")).toEqual(["blk_acme", "blk_globex"])
  })

  test("a bare in: lists the blocks inside, not the note", () => {
    expect(ids("in:Platform", "blk_q")).toEqual(["blk_backlog"])
  })

  test("the query block is never its own result", () => {
    expect(ids("type:query")).toEqual(["blk_q"])
    expect(ids("type:query", "blk_q")).toBe(NO_MATCHES_MESSAGE)
  })

  test("draws the first 200 rows and counts the rest", () => {
    const lines: string[] = []
    for (let i = 0; i < QUERY_BLOCK_CAP + 37; i++) lines.push(`[ ] task ${i}`, `  id:: blk_t${i}`)
    const big = corpus([makeNote("big", "Big", md(...lines))])
    const result = runQueryBlock("type:todo", big)
    expect(result.kind).toBe("results")
    if (result.kind !== "results") return
    expect(result.hits).toHaveLength(QUERY_BLOCK_CAP)
    expect(result.total).toBe(QUERY_BLOCK_CAP + 37)
    expect(result.hits[0].blockId).toBe("blk_t0")
  })

  test("an empty or invalid query says why, in one line", () => {
    expect(ids("")).toBe(EMPTY_QUERY_MESSAGE)
    expect(ids("   ")).toBe(EMPTY_QUERY_MESSAGE)
    expect(ids('type:todo in:"Flow Test')).toBe("A quote is not closed")
    expect(ids("sort:text")).toBe("Add a filter, like type:todo")
    expect(ids("type:todo in:Acme")).toBe(
      'No note or block named "Acme". For a heading, use under:Acme',
    )
    expect(ids('type:todo in:"Acme Corp"')).toBe(
      'No note or block named "Acme Corp". For a heading, use under:"Acme Corp"',
    )
  })

  test("a note that exists but holds nothing matches nothing, without blame", () => {
    expect(ids('type:todo in:"Flow Test" -type:done')).toBe(NO_MATCHES_MESSAGE)
  })
})

describe("the query type", () => {
  test("the slash menu makes one", () => {
    const items = slashMenuItems("query", new Date(2026, 11, 13), { images: false })
    expect(items.some((item) => item.kind === "block" && item.type === "query")).toBe(true)
  })

  test("markdown writes the query text only, never the results", () => {
    const doc: BlockDoc = {
      props: null,
      rootBlockIds: ["blk_q"],
      blocks: {
        blk_q: {
          id: "blk_q",
          type: "query",
          text: "type:todo in:Customers -type:done",
          children: ["blk_child"],
        },
        blk_child: { id: "blk_child", type: "text", text: "its own child", children: [] },
      },
    }
    expect(serialize(doc)).toBe(
      md(
        "type:todo in:Customers -type:done",
        "  id:: blk_q",
        "  its own child",
        "    id:: blk_child",
      ),
    )
  })
})
