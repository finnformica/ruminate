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
  PATH_STEP_MAX,
  QUERY_BLOCK_CAP,
  queryParts,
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

describe("path chips (queryParts)", () => {
  const scopes = (text: string, world = WORLD) =>
    queryParts(text, world).flatMap((part) => (part.kind === "scope" ? [part] : []))
  const paths = (text: string, world = WORLD) =>
    scopes(text, world).map((part) => part.targets.map((target) => target.path))

  test("a block id names its note, its headings and its own text", () => {
    expect(paths("type:todo in:blk_quote")).toEqual([[["Customers", "Acme", "send the quote"]]])
    expect(paths("in:blk_acme")).toEqual([[["Customers", "Acme"]]])
  })

  test("a note id names the note's title", () => {
    expect(paths("type:todo in:customers")).toEqual([[["Customers"]]])
  })

  test("under: and parent: take ids too; other qualifiers stay text", () => {
    expect(
      scopes("type:todo under:blk_acme parent:blk_globex sort:text").map((p) => p.key),
    ).toEqual(["under", "parent"])
  })

  test("only headings stand between the note and the block", () => {
    const world = corpus([
      makeNote(
        "deltavision",
        "DeltaVision",
        md(
          "# Bugs",
          "  id:: blk_bugs",
          "  a list",
          "    id:: blk_list",
          "    crash",
          "      id:: blk_c",
        ),
      ),
    ])
    expect(paths("in:blk_c", world)).toEqual([[["DeltaVision", "Bugs", "crash"]]])
  })

  test("an id that names nothing has no path; a name is not a chip", () => {
    expect(paths("in:blk_gone")).toEqual([[null]])
    expect(scopes("in:Customers under:Acme")).toEqual([])
  })

  test("a comma list is one chip, and every value must be an id", () => {
    expect(paths("in:blk_acme,blk_globex")).toEqual([
      [
        ["Customers", "Acme"],
        ["Customers", "Globex"],
      ],
    ])
    expect(scopes("in:blk_acme,Customers")).toEqual([])
  })

  test("the pieces give back the text as typed", () => {
    const text = "type:todo  -in:blk_acme free text under:Acme "
    const parts = queryParts(text, WORLD)
    expect(parts.map((part) => (part.kind === "text" ? part.text : part.token)).join("")).toBe(text)
    expect(parts.find((part) => part.kind === "scope")).toMatchObject({ exclude: true })
  })

  test("a step is plain text: bold, italic, code and links lose their marks", () => {
    const world = corpus([
      makeNote(
        "n",
        "Notes",
        md(
          "# 🧑‍🌾 **Harvest** and _more_",
          "  id:: blk_h",
          "  see `code` at [the docs](https://example.com)",
          "    id:: blk_l",
        ),
      ),
    ])
    expect(paths("in:blk_l", world)).toEqual([
      [["Notes", "🧑‍🌾 Harvest and more", "see code at the docs"]],
    ])
  })

  test("a long step is clipped", () => {
    const long = "a".repeat(PATH_STEP_MAX + 10)
    const world = corpus([makeNote("n", long, md("# Head", "  id:: blk_h"))])
    const [[[note]]] = paths("in:blk_h", world) as string[][][]
    expect(note).toHaveLength(PATH_STEP_MAX)
    expect(note.endsWith("…")).toBe(true)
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
