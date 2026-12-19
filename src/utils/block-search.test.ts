import { describe, expect, test } from "vitest"
import { buildGraphSnapshot, docToGraph, type GraphSnapshot } from "../data/graph"
import { rootRows } from "../data/root-test-support"
import type { Note } from "../schema"
import {
  createBlockIndexer,
  hasAncestorFilter,
  hasBlockTypeFilter,
  indexNoteBlocks,
  isBlockTypeFilter,
  notesFromBlockHits,
  searchBlocks,
  type BlockAncestor,
  type BlockHit,
} from "./block-search"
import type { BlockType } from "../blocks/types"
import { parseQuery } from "./search"

/** A note plus the markdown its note holds — the graph the tests index. */
type Fixture = Note & { content: string }

function makeNote(overrides: Partial<Fixture> = {}): Fixture {
  return {
    id: "1",
    content: "",
    type: "note",
    displayName: "",
    props: {},
    title: "",
    updatedAt: null,
    dates: [],
    tasks: [],
    headings: [],
    text: "",
    ...overrides,
  }
}

/** The graph holding every fixture's note, each a page the root holds
 * (docs/tenant-root.md). */
function snapshotFor(notes: Fixture[]): GraphSnapshot {
  const nodes = []
  const links = []
  for (const note of notes) {
    const g = docToGraph(note.id, note.content, 1)
    nodes.push(...g.nodes)
    links.push(...g.links)
  }
  const root = rootRows(notes.map((note) => note.id))
  return buildGraphSnapshot([...nodes, ...root.nodes], [...links, ...root.links])
}

/** The hits of the blocks in a note, less the hit of the page itself. */
const inside = (hits: BlockHit[]) => hits.filter((hit) => hit.blockId !== hit.noteId)

/** Markdown from lines, with a trailing newline (the canonical file shape). */
const md = (...lines: string[]) => lines.join("\n") + "\n"

// `id::` lines pin block ids so hits are deterministic (parse mints random
// ids otherwise). The two-space indent matches the serializer's output.
const TASKS_NOTE = makeNote({
  id: "tasks",
  updatedAt: 200,
  props: { area: "work" },
  content: md(
    "# Today",
    "  id:: blk_head",
    "  [ ] buy milk",
    "    id:: blk_milk",
    "  [x] ship it",
    "    id:: blk_ship",
  ),
})

const MISC_NOTE = makeNote({
  id: "misc",
  updatedAt: 100,
  props: { area: "home" },
  content: md(
    "[ ] water plants",
    "  id:: blk_plants",
    "- a bullet",
    "  id:: blk_bullet",
    "1. an ordered item",
    "  id:: blk_ordered",
    "> a quote",
    "  id:: blk_quote",
    "plain paragraph",
    "  id:: blk_plain",
  ),
})

// Two days of standups: a row per person, their actions beneath. The "Alice"
// row is a different block each day — what `under:` spans and `in:` cannot.
const STANDUP_MON = makeNote({
  id: "mon",
  updatedAt: 300,
  content: md(
    "# Standup",
    "  id:: blk_standup",
    "  - Alice Smith",
    "    id:: blk_alice_mon",
    "    [ ] deploy the thing",
    "      id:: blk_deploy",
    "      needs a review first",
    "        id:: blk_review",
    "    [x] write the doc",
    "      id:: blk_doc",
    "  - Bob",
    "    id:: blk_bob",
    "    [ ] fix the build",
    "      id:: blk_build",
  ),
})

const STANDUP_TUE = makeNote({
  id: "tue",
  updatedAt: 400,
  content: md(
    "# Standup",
    "  id:: blk_standup_tue",
    "  - Alice Smith",
    "    id:: blk_alice_tue",
    "    [ ] call the client",
    "      id:: blk_call",
  ),
})

const STANDUPS = [STANDUP_MON, STANDUP_TUE]

function buildIndex(notes: Fixture[]) {
  return createBlockIndexer()(notes, snapshotFor(notes))
}

function run(query: string, notes: Fixture[] = [TASKS_NOTE, MISC_NOTE]) {
  return searchBlocks(parseQuery(query), buildIndex(notes))
}

const ids = (hits: BlockHit[]) => hits.map((hit) => hit.blockId)

describe("type mapping", () => {
  const types = (content: string): [string, BlockType][] =>
    inside(indexNoteBlocks(makeNote({ content }), snapshotFor([makeNote({ content })])).hits).map(
      (hit) => [hit.text, hit.type],
    )

  test("types every block by its stored type — the registry's vocabulary", () => {
    // Every heading marker is one heading type: size comes from outline depth
    // (docs/graph-schema-v2.md), and that is what the graph stores.
    expect(types(md("# one", "## two", "### three", "###### six"))).toEqual([
      ["one", "h1"],
      ["two", "h1"],
      ["three", "h1"],
      ["six", "h1"],
    ])
    expect(types(md("[ ] open", "[] shorthand", "[x] closed", "[X] closed too"))).toEqual([
      ["open", "todo"],
      ["shorthand", "todo"],
      ["closed", "done"],
      ["closed too", "done"],
    ])
    expect(types(md("- dash", "* star", "1. first", "2) second"))).toEqual([
      ["dash", "ul"],
      ["star", "ul"],
      ["first", "ol"],
      ["second", "ol"],
    ])
    expect(types(md("> quoted", "no marker"))).toEqual([
      ["quoted", "quote"],
      ["no marker", "text"],
    ])
  })

  test("a fence is one code block; nothing inside it is a todo or a heading", () => {
    expect(types(md("```js", "[ ] in a fence", "# also code", "```", "[ ] after"))).toEqual([
      ["[ ] in a fence\n# also code", "code"],
      ["after", "todo"],
    ])
  })

  test("fenced lines stored as text before code blocks existed still read as code", () => {
    // Old notes hold the fence and its lines as text blocks; the index keeps
    // typing them as code so `type:code` still finds them.
    const note = makeNote({ id: "old" })
    const row = (id: string, text: string) => ({
      id,
      type: "text",
      text,
      props: null,
      updated_at: 1,
    })
    const link = (destination_id: string, sort_key: string) => ({
      source_id: "old",
      destination_id,
      kind: "child",
      sort_key,
      updated_at: 1,
    })
    const snapshot = buildGraphSnapshot(
      [
        { id: "old", type: "note", text: "old", props: null, updated_at: 1 },
        row("f", "```"),
        row("l", "[ ] not a todo"),
        row("g", "```"),
        row("after", "after"),
      ],
      [link("f", "a0"), link("l", "a1"), link("g", "a2"), link("after", "a3")],
    )
    expect(
      inside(indexNoteBlocks(note, snapshot).hits).map((hit) => [hit.blockId, hit.type]),
    ).toEqual([
      ["f", "code"],
      ["l", "code"],
      ["g", "code"],
      ["after", "text"],
    ])
  })
})

describe("block hits", () => {
  test("carry ids, note id, marker-free text, and the containing note", () => {
    // A page is an `h1` the root holds: `inside` leaves its own hit out.
    const [hit] = inside(run("type:h1"))
    expect(hit.blockId).toBe("blk_head")
    expect(hit.noteId).toBe("tasks")
    expect(hit.text).toBe("Today")
    expect(hit.type).toBe("h1")
    expect(hit.note).toBe(TASKS_NOTE)
  })

  test("carry ancestry under headings and nested lists, outermost first", () => {
    const note = makeNote({
      id: "n",
      content: md(
        "# Setup",
        "  id:: blk_setup",
        "  - api",
        "    id:: blk_api",
        "    [ ] add auth",
        "      id:: blk_auth",
      ),
    })
    const { hits } = indexNoteBlocks(note, snapshotFor([note]))
    const auth = hits.find((hit) => hit.blockId === "blk_auth")
    const expected: BlockAncestor[] = [
      { id: "blk_setup", text: "Setup" },
      { id: "blk_api", text: "api" },
    ]
    expect(auth?.ancestors).toEqual(expected)
    const api = hits.find((hit) => hit.blockId === "blk_api")
    expect(api?.ancestors).toEqual([{ id: "blk_setup", text: "Setup" }])
    expect(hits.find((hit) => hit.blockId === "blk_setup")?.ancestors).toEqual([])
  })

  test("never embed their children: a matched section is one hit", () => {
    const [head] = inside(run("type:h1"))
    expect(head).not.toHaveProperty("children")
    // Children are context, not matches: the heading is the only hit.
    expect(ids(inside(run("type:h1")))).toEqual(["blk_head"])
  })
})

describe("searchBlocks", () => {
  test("type:todo finds every unchecked checkbox in the corpus", () => {
    expect(ids(run("type:todo"))).toEqual(["blk_milk", "blk_plants"])
  })

  test("task matches both states; comma lists and finer values compose", () => {
    expect(ids(run("type:task"))).toEqual(["blk_milk", "blk_ship", "blk_plants"])
    expect(ids(run("type:todo,done"))).toEqual(["blk_milk", "blk_ship", "blk_plants"])
    expect(ids(run("type:done"))).toEqual(["blk_ship"])
    expect(ids(run("type:list"))).toEqual(["blk_bullet", "blk_ordered"])
    expect(ids(run("type:ul,ol"))).toEqual(["blk_bullet", "blk_ordered"])
    expect(ids(run("type:quote"))).toEqual(["blk_quote"])
    expect(ids(run("type:text"))).toEqual(["blk_plain"])
    // A plain page is an `h1` block the root holds: `type:heading` finds it.
    expect(ids(run('type:"heading"'))).toEqual(["tasks", "blk_head", "misc"])
    expect(ids(run("type:h1 root:yes"))).toEqual(["tasks", "misc"])
    // A page is not inside itself: `in:` lists its headings, not the page.
    expect(ids(run("type:heading in:tasks"))).toEqual(["blk_head"])
  })

  test("- excludes block types", () => {
    expect(ids(run("type:task -type:done"))).toEqual(["blk_milk", "blk_plants"])
  })

  test("note-level qualifiers filter by the containing note", () => {
    expect(ids(run("type:todo area:work"))).toEqual(["blk_milk"])
    expect(ids(run("type:todo -area:work"))).toEqual(["blk_plants"])
    expect(ids(run("type:todo area:work,home"))).toEqual(["blk_milk", "blk_plants"])
  })

  test("fuzzy text matches the block's own text", () => {
    expect(ids(run("type:todo milk"))).toEqual(["blk_milk"])
    // Fuzzy alone (no block filter) still ranks blocks when called directly.
    expect(ids(run("plants"))).toEqual(["blk_plants"])
  })

  test("sort:updated orders blocks by their note's updated_at, recent first", () => {
    // Per-block timestamps aren't reachable synchronously; the documented
    // fallback is the note-level updated_at (tasks=200, misc=100).
    expect(ids(run("type:todo sort:updated"))).toEqual(["blk_milk", "blk_plants"])
    expect(ids(run("type:todo sort:updated:asc"))).toEqual(["blk_plants", "blk_milk"])
  })

  test("sort:text orders by block text; note-level sort keys delegate to the note", () => {
    expect(ids(run("type:task sort:text"))).toEqual(["blk_milk", "blk_ship", "blk_plants"])
    // id sorts notes alphabetically: misc before tasks.
    expect(ids(run("type:todo sort:id"))).toEqual(["blk_plants", "blk_milk"])
  })

  test("empty query returns every block in document order grouped by note", () => {
    const hits = run("")
    expect(ids(hits)).toEqual([
      "blk_head",
      "blk_milk",
      "blk_ship",
      "blk_plants",
      "blk_bullet",
      "blk_ordered",
      "blk_quote",
      "blk_plain",
    ])
  })

  test("an unknown type value matches nothing", () => {
    // Alone it is not block vocabulary (stays a note-type filter → no notes
    // of type "zzz"); mixed into a block-scoped list it matches no blocks.
    expect(run("type:zzz")).toEqual([])
    expect(ids(run("type:todo,zzz"))).toEqual(["blk_milk", "blk_plants"])
  })

  test("in: scopes to the blocks downstream of a note, by id or by name", () => {
    expect(ids(run("type:todo in:tasks"))).toEqual(["blk_milk"])
    expect(ids(run("type:todo in:misc"))).toEqual(["blk_plants"])
    // By the note's name (case-insensitive), quoted when it has spaces.
    const named = makeNote({ ...TASKS_NOTE, displayName: "Today's tasks", title: "Today's tasks" })
    expect(ids(run('type:task in:"today\'s tasks"', [named, MISC_NOTE]))).toEqual([
      "blk_milk",
      "blk_ship",
    ])
    // Comma lists OR; `-in:` excludes.
    expect(ids(run("type:todo in:tasks,misc"))).toEqual(["blk_milk", "blk_plants"])
    expect(ids(run("type:todo -in:tasks"))).toEqual(["blk_plants"])
    // A note nothing is in.
    expect(run("type:todo in:nowhere")).toEqual([])
  })

  test("in: with a block id scopes to what is reachable beneath it — the block itself excluded", () => {
    expect(ids(run("in:blk_head"))).toEqual(["blk_milk", "blk_ship"])
    expect(ids(run("type:done in:blk_head"))).toEqual(["blk_ship"])
    // Composes with everything else, and a leaf has nothing downstream.
    expect(ids(run("type:todo in:blk_head area:work"))).toEqual(["blk_milk"])
    expect(run("in:blk_milk")).toEqual([])
  })
})

describe("under: and parent:", () => {
  test("under: is everything beneath every block whose text matches, across notes", () => {
    expect(ids(run("under:alice", STANDUPS))).toEqual([
      "blk_deploy",
      "blk_review",
      "blk_doc",
      "blk_call",
    ])
    // The text is matched case-insensitively, as a substring; quoted when it
    // has spaces. The matching block is the scope, never a result.
    expect(ids(run("under:ALICE", STANDUPS))).toEqual(ids(run("under:alice", STANDUPS)))
    expect(ids(run('under:"alice smith"', STANDUPS))).toEqual(ids(run("under:alice", STANDUPS)))
    expect(ids(run("under:bob", STANDUPS))).toEqual(["blk_build"])
    expect(run("under:carol", STANDUPS)).toEqual([])
  })

  test("parent: keeps to the direct children", () => {
    expect(ids(run("parent:alice", STANDUPS))).toEqual(["blk_deploy", "blk_doc", "blk_call"])
    expect(ids(run("parent:standup", STANDUPS))).toEqual([
      "blk_alice_mon",
      "blk_bob",
      "blk_alice_tue",
    ])
  })

  test("both take a block id too, so parent:<id> is one block's direct children", () => {
    expect(ids(run("parent:blk_standup", STANDUPS))).toEqual(["blk_alice_mon", "blk_bob"])
    expect(ids(run("parent:blk_alice_tue", STANDUPS))).toEqual(["blk_call"])
    expect(ids(run("under:blk_standup", STANDUPS))).toEqual(ids(run("in:blk_standup", STANDUPS)))
  })

  test("compose with type:, text, in:, -, and comma lists", () => {
    expect(ids(run("under:alice type:todo", STANDUPS))).toEqual(["blk_deploy", "blk_call"])
    expect(ids(run("under:alice review", STANDUPS))).toEqual(["blk_review"])
    expect(ids(run("under:alice in:tue", STANDUPS))).toEqual(["blk_call"])
    expect(ids(run("under:alice,bob type:todo", STANDUPS))).toEqual([
      "blk_deploy",
      "blk_build",
      "blk_call",
    ])
    expect(ids(run("-under:alice type:todo", STANDUPS))).toEqual(["blk_build"])
    // The review note sits under the deploy row, not directly under Alice.
    // (The two plain pages are `h1` blocks, not `text`.)
    expect(ids(run("-parent:alice type:text", STANDUPS))).toEqual(["blk_review"])
  })

  test("are block queries: the engine reports them so a bare under: lists blocks", () => {
    expect(hasAncestorFilter(parseQuery("under:alice").filters)).toBe(true)
    expect(hasAncestorFilter(parseQuery("-parent:blk_x").filters)).toBe(true)
    expect(hasAncestorFilter(parseQuery("in:tue type:todo").filters)).toBe(false)
  })
})

// A board (docs/boards.md): two features on the page, their values beneath,
// and the pictures under the values. The brass lamp carries a Location AND
// a Fixture — one block, two parents, reached by two paths — which the
// markdown cannot say, so the second link is added to the graph by hand.
const BOARD = makeNote({
  id: "board",
  updatedAt: 500,
  content: md(
    "- Location",
    "  id:: blk_location",
    "  - Mauritius",
    "    id:: blk_mauritius",
    "    brass lamp",
    "      id:: blk_lamp_pic",
    "    teak decking",
    "      id:: blk_teak",
    "  - Lisbon",
    "    id:: blk_lisbon",
    "    tram",
    "      id:: blk_tram",
    "- Fixture",
    "  id:: blk_fixture",
    "  - Lamp",
    "    id:: blk_lamp",
  ),
})

function boardIndex() {
  const { nodes, links } = docToGraph(BOARD.id, BOARD.content, 1)
  const root = rootRows([BOARD.id])
  nodes.push(...root.nodes)
  links.push(...root.links)
  links.push({
    source_id: "blk_lamp",
    destination_id: "blk_lamp_pic",
    kind: "child",
    sort_key: "a0",
    updated_at: 1,
  })
  return createBlockIndexer()([BOARD], buildGraphSnapshot(nodes, links))
}

const board = (query: string) => searchBlocks(parseQuery(query), boardIndex())
const unique = (hits: BlockHit[]) => [...new Set(ids(hits))]

describe("a block under two parents", () => {
  test("is one hit per path, each showing its own path and both sharing the block's parents", () => {
    const hits = boardIndex().hits.filter((hit) => hit.blockId === "blk_lamp_pic")
    expect(hits.map((hit) => hit.ancestors.map((a) => a.id))).toEqual([
      ["blk_location", "blk_mauritius"],
      ["blk_fixture", "blk_lamp"],
    ])
    // Parents come in the graph's order (by source id), not the walk's.
    const parents = ["blk_lamp", "blk_mauritius"]
    for (const hit of hits) {
      expect(hit.parents.map((p) => p.id)).toEqual(parents)
      expect(hit.lineage.map((a) => a.id)).toEqual([
        "blk_location",
        "blk_mauritius",
        "blk_fixture",
        "blk_lamp",
      ])
    }
    // A block with one parent and one path: its parents are the last of
    // its ancestors and its lineage is its ancestors, as before.
    const [teak] = boardIndex().hits.filter((hit) => hit.blockId === "blk_teak")
    expect(teak.parents).toEqual(teak.ancestors.slice(-1))
    expect(teak.lineage).toEqual(teak.ancestors)
    // A root block's parent is the note, which is not a parent block.
    const [location] = boardIndex().hits.filter((hit) => hit.blockId === "blk_location")
    expect(location.parents).toEqual([])
  })

  test("matches parent:a parent:b — a key repeated is both", () => {
    const hits = board("parent:blk_mauritius parent:blk_lamp")
    expect(unique(hits)).toEqual(["blk_lamp_pic"])
    // Found by either path, and each row still says which.
    expect(hits.map((hit) => hit.ancestors.at(-1)?.id)).toEqual(["blk_mauritius", "blk_lamp"])
    // By text as by id, and the pair is nothing when one side is not there.
    expect(unique(board("parent:mauritius parent:lamp"))).toEqual(["blk_lamp_pic"])
    expect(board("parent:blk_lisbon parent:blk_lamp")).toEqual([])
  })

  test("matches parent:a,b — a comma list is still either", () => {
    expect(unique(board("parent:blk_mauritius,blk_lamp"))).toEqual(["blk_lamp_pic", "blk_teak"])
    expect(unique(board("parent:blk_mauritius,blk_lisbon"))).toEqual([
      "blk_lamp_pic",
      "blk_teak",
      "blk_tram",
    ])
    // Either within one qualifier, both across two: Mauritius or Lisbon,
    // and a lamp — the board's Filter with a value ticked under each feature.
    expect(unique(board("parent:blk_mauritius,blk_lisbon parent:blk_lamp"))).toEqual([
      "blk_lamp_pic",
    ])
  })

  test("is under every ancestor on any of its paths, so under:a under:b holds too", () => {
    expect(unique(board("under:blk_location under:blk_fixture"))).toEqual(["blk_lamp_pic"])
    expect(unique(board("under:location under:lamp"))).toEqual(["blk_lamp_pic"])
    // In index order: the lamp's first occurrence is under Location, ahead
    // of the Fixture branch, and its lineage already carries Fixture.
    expect(unique(board("under:blk_fixture"))).toEqual(["blk_lamp_pic", "blk_lamp"])
    // Excluding one parent excludes the block, whichever path it is seen by.
    expect(unique(board("-parent:blk_lamp parent:blk_mauritius"))).toEqual(["blk_teak"])
  })

  test("in: stays bound to the path, as a scope is a place", () => {
    expect(board("in:blk_lamp").map((hit) => hit.ancestors.at(-1)?.id)).toEqual(["blk_lamp"])
  })
})

describe("getBlock", () => {
  test("looks a block up by id alone, in the first note carrying it", () => {
    const index = buildIndex([TASKS_NOTE, MISC_NOTE])
    expect(index.getBlock("blk_milk")?.text).toBe("buy milk")
    expect(index.getBlock("blk_milk")?.noteId).toBe("tasks")
    expect(index.getBlock("blk_nope")).toBeUndefined()
  })
})

describe("block-scoped type detection", () => {
  test("block values are block-scoped; note types and other keys are not", () => {
    const filterOf = (query: string) => parseQuery(query).filters[0]
    expect(isBlockTypeFilter(filterOf("type:todo"))).toBe(true)
    expect(isBlockTypeFilter(filterOf("-type:heading"))).toBe(true)
    expect(isBlockTypeFilter(filterOf("type:board"))).toBe(false)
    expect(isBlockTypeFilter(filterOf("type:template"))).toBe(false)
    expect(isBlockTypeFilter(filterOf("area:todo"))).toBe(false)
    expect(hasBlockTypeFilter(parseQuery("area:a type:todo").filters)).toBe(true)
    expect(hasBlockTypeFilter(parseQuery("area:a type:board").filters)).toBe(false)
  })
})

describe("createBlockIndexer", () => {
  test("re-walks only notes whose Note object changed", () => {
    const calls: string[] = []
    const build = createBlockIndexer((note, snapshot) => {
      calls.push(note.id)
      return indexNoteBlocks(note, snapshot)
    })
    const notes = [TASKS_NOTE, MISC_NOTE]
    const snapshot = snapshotFor(notes)

    build(notes, snapshot)
    expect(calls).toEqual(["tasks", "misc"])

    // Same Note objects again: nothing recomputed.
    build(notes, snapshot)
    expect(calls).toEqual(["tasks", "misc"])

    // One note changed (a new Note object — `createNotesBuilder` keeps the
    // object while a note's rows are unchanged): only it is re-walked.
    const changed = makeNote({ id: "misc", content: md("[ ] new todo", "  id:: blk_new") })
    const index = build([TASKS_NOTE, changed], snapshotFor([TASKS_NOTE, changed]))
    expect(calls).toEqual(["tasks", "misc", "misc"])
    expect(ids(searchBlocks(parseQuery("type:todo"), index))).toEqual(["blk_milk", "blk_new"])
    expect(index.hits[0].note).toBe(TASKS_NOTE)
  })

  test("evicts deleted notes and re-indexes them if they return", () => {
    const calls: string[] = []
    const build = createBlockIndexer((note, snapshot) => {
      calls.push(note.id)
      return indexNoteBlocks(note, snapshot)
    })
    const snapshot = snapshotFor([TASKS_NOTE, MISC_NOTE])
    build([TASKS_NOTE, MISC_NOTE], snapshot)
    expect(ids(inside(build([TASKS_NOTE], snapshot).hits))).toEqual([
      "blk_head",
      "blk_milk",
      "blk_ship",
    ])
    build([TASKS_NOTE, MISC_NOTE], snapshot)
    expect(calls).toEqual(["tasks", "misc", "misc"])
  })
})

describe("notesFromBlockHits", () => {
  test("dedupes to containing notes in first-hit order", () => {
    const hits = run("type:task")
    expect(notesFromBlockHits(hits).map((note) => note.id)).toEqual(["tasks", "misc"])
  })
})
