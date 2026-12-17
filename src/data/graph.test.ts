import { describe, expect, it } from "vitest"
import type { LinkRow, NodeRow } from "../../worker/handlers/replica-payload"
import { parse } from "../blocks/parse"
import { serialize } from "../blocks/serialize"
import type { BlockDoc } from "../blocks/types"
import { sampleGraph } from "./sample-graph"
import {
  ancestorClosure,
  blockRollup,
  blockView,
  BOARD_TYPE,
  buildGraphSnapshot,
  CORPUS_ROOT_ID,
  docFromGraph,
  docToGraph,
  docToParts,
  isLegacyBoard,
  isRootHeld,
  noteDoc,
  noteView,
  opensAsNote,
  parentIdsOf,
  pathToBlock,
  reconcileSortKeys,
  rollup,
  rootChildIds,
  rootView,
  PAGE_TYPE,
  wasNoteType,
  sectionReach,
  sortKeyBetween,
  TRACKER_TYPE,
  walkGraph,
} from "./graph"

/**
 * The rollup test plan (docs/graph-schema-v2.md). The rollup replaces stored
 * bytes as the source of exported markdown, so the load-bearing invariant is
 * pinned from every direction: `rollup(docToGraph(md))` is the NORMALIZED
 * form of `md` — ingest deliberately canonicalizes near-miss marker spellings
 * and drops a leading frontmatter block (see graph.ts) — and that normalized
 * form is a strict fixpoint of the round trip. For markdown already in
 * normalized form the round trip reproduces it byte-for-byte.
 */

const canonical = (markdown: string) => serialize(parse(markdown))

const viaGraph = (markdown: string, noteId = "note") => {
  const { nodes, links } = docToGraph(noteId, markdown, 123)
  return rollup(noteId, buildGraphSnapshot(nodes, links))
}

/** Assert byte-exact equivalence for a document already in normalized form
 * (canonicalized first, so ids exist). */
function expectEquivalent(markdown: string, noteId = "note") {
  const fixed = canonical(markdown)
  expect(viaGraph(fixed, noteId)).toBe(fixed)
  // And the canonical form is a fixpoint of the graph round-trip itself.
  expect(viaGraph(viaGraph(fixed, noteId) as string, noteId)).toBe(fixed)
}

/** Assert one pass of the round trip converges: the (possibly normalized)
 * output is a strict fixpoint of a second pass. */
function expectConverges(markdown: string, noteId = "note"): string {
  const fixed = canonical(markdown)
  const normalized = viaGraph(fixed, noteId) as string
  expect(normalized).not.toBeNull()
  expect(viaGraph(normalized, noteId)).toBe(normalized)
  return normalized
}

/** Bare row builders for graph-side and adversarial-row tests. */
const row = (id: string, type: string, text: string, props: string | null = null): NodeRow => ({
  id,
  type,
  text,
  props,
  updated_at: 0,
})
const edge = (source: string, destination: string, sortKey: string, kind = "child"): LinkRow => ({
  source_id: source,
  destination_id: destination,
  kind,
  sort_key: sortKey,
  updated_at: 0,
})

const types = (markdown: string) => {
  const { nodes } = docToGraph("note", canonical(markdown), 0)
  return nodes.slice(1).map((node) => `${node.type}:${node.text}`)
}

describe("a walk with its children held back (a fresh device before its snapshot)", () => {
  it("a root row stands open with nothing beneath it and is reported; a note page is held whole", () => {
    const node = (id: string, type = "text"): NodeRow => ({
      id,
      type,
      text: id,
      props: null,
      updated_at: 1,
    })
    const link = (source: string, destination: string, sortKey: string): LinkRow => ({
      source_id: source,
      destination_id: destination,
      kind: "child",
      sort_key: sortKey,
      updated_at: 1,
    })
    const graph = buildGraphSnapshot(
      [node("corpus_root", "note"), node("n", "note"), node("a"), node("a1")],
      [link("corpus_root", "n", "a0"), link("n", "a", "a0"), link("a", "a1", "a0")],
    )
    // The notes page: the note row stands, open, with nothing beneath it,
    // and is reported for a loading mark.
    const rows = walkGraph(["n"], graph, { rootId: "corpus_root", withhold: true })
    expect(rows.doc.rootBlockIds).toEqual(["n"])
    expect(rows.doc.blocks.n.children).toEqual([])
    expect([...rows.withheld]).toEqual(["n"])
    // Without the hold, the walk is as it always was.
    const plain = walkGraph(["n"], graph, { rootId: "corpus_root" })
    expect(plain.doc.blocks.n.children).toEqual(["a"])
    expect(plain.withheld.size).toBe(0)
    // The note's own page: held whole, the note itself reported.
    const page = noteView("n", graph, undefined, undefined, undefined, true)
    expect(page?.doc.rootBlockIds).toEqual([])
    expect([...(page?.withheld ?? [])]).toEqual(["n"])
    expect(noteView("n", graph)?.doc.rootBlockIds).toEqual(["a"])
  })
})

describe("rollup equivalence (named cases)", () => {
  it("covers every marker in the type registry", () => {
    expectEquivalent(
      [
        "# Heading",
        "Plain paragraph",
        "- Bullet",
        "[ ] Open todo",
        "[x] Done todo",
        "> Quote",
        "1. First",
        "2. Second",
        "",
      ].join("\n"),
    )
  })

  it("assigns marker-free text and stored types", () => {
    expect(types("# H\nplain\n- b\n[ ] t\n[x] d\n> q\n1. o\n")).toEqual([
      "h1:H",
      "text:plain",
      "ul:b",
      "todo:t",
      "done:d",
      "quote:q",
      "ol:o",
    ])
  })

  it("drops a leading frontmatter block at import: metadata is props, never markdown", () => {
    const markdown = "---\ntitle: Weird   spacing\ntags: [a, b]\n---\n- body\n"
    const { nodes } = docToGraph("note", markdown, 0)
    const note = nodes[0]
    expect(note?.props).toBe(null)
    expect(note?.text).toBe("note")
    const normalized = expectConverges(markdown)
    expect(normalized.startsWith("- body\n")).toBe(true)
    expect(normalized).not.toContain("---")
  })

  it("handles an empty note", () => {
    expectEquivalent("")
  })

  it("a code fence is one code block; nothing inside it is a marker", () => {
    const markdown =
      "```js\n- [ ] not a todo\n[x] not done\n# not a heading\n1. not a list\n> not a quote\n- not a bullet\n```\nafter\n"
    expectEquivalent(markdown)
    // The fence's lines are the block's text, verbatim — the GFM `- [ ]`
    // spelling included, since nothing inside a fence is read as a marker.
    expect(types(markdown)).toEqual([
      "code:- [ ] not a todo\n[x] not done\n# not a heading\n1. not a list\n> not a quote\n- not a bullet",
      "text:after",
    ])
  })

  it("an unclosed code fence keeps the rest of the note verbatim, as one code block", () => {
    const markdown = "before\n```\n# still code\n[ ] still code\n1. still code\n"
    expectEquivalent(markdown)
    expect(types(markdown)).toEqual([
      "text:before",
      "code:# still code\n[ ] still code\n1. still code",
    ])
  })

  it("normalizes multi-# heading markers exactly like the serializer", () => {
    expect(canonical("## Foo\n")).toContain("# Foo")
    expectEquivalent("## Foo\n### Bar\n#### Baz\n")
    expect(types("## Foo\n")).toEqual(["h1:Foo"])
  })

  it("normalizes near-miss marker spellings to their typed form (deliberate byte change)", () => {
    const markdown = "* star bullet\n[X] caps todo\n[] shorthand\n2) paren ordered\n"
    expect(types(markdown)).toEqual([
      "ul:star bullet",
      "done:caps todo",
      "todo:shorthand",
      "ol:paren ordered",
    ])
    // One pass rewrites the bytes to canonical markers; then it's a fixpoint.
    const normalized = expectConverges(markdown)
    expect(normalized).toMatch(/^- star bullet\n/)
    expect(normalized).toContain("\n[x] caps todo\n")
    expect(normalized).toContain("\n[ ] shorthand\n")
    expect(normalized).toContain("\n1. paren ordered\n")
  })

  it("keeps genuinely ambiguous near-misses verbatim as text nodes", () => {
    // #nospace is prose; [link] is prose; tight markers and bare []
    // have no clear intent; 4+ digit "ordered" markers are prose years.
    const markdown =
      "#nospace\n##alsonospace\n[link] text\n[x]tight\n[]\n1990. that was the year\n**bold** start\n+1 to that\n"
    expectEquivalent(markdown)
    expect(types(markdown)).toEqual([
      "text:#nospace",
      "text:##alsonospace", // marker collapse needs a space too — verbatim text
      "text:[link] text",
      "text:[x]tight",
      "text:[]",
      "text:1990. that was the year",
      "text:**bold** start",
      "text:+1 to that",
    ])
  })

  it("renumbers ordered runs; a mismatched number joins the run via normalization", () => {
    // 1/2 form a run; 5 is a near-miss that now normalizes into it and the
    // rollup renumbers the whole run by position.
    const markdown = "1. a\n2. b\n5. c\n1. d\n"
    expect(types(markdown)).toEqual(["ol:a", "ol:b", "ol:c", "ol:d"])
    const normalized = expectConverges(markdown)
    const contentLines = normalized.split("\n").filter((line) => !line.includes("id:: "))
    expect(contentLines).toEqual(["1. a", "2. b", "3. c", "4. d", ""])
  })

  it("normalizes leading-zero and zero ordered markers into the run", () => {
    expect(types("01. zero padded\n0. zero\n")).toEqual(["ol:zero padded", "ol:zero"])
    expectConverges("01. zero padded\n0. zero\n")
  })

  it("scopes ordered runs per parent", () => {
    expectEquivalent("1. a\n  1. nested one\n  2. nested two\n2. b\n")
  })

  it("preserves unicode and odd whitespace inside text", () => {
    expectEquivalent(
      "- café \u{1f9e0}‍⚙️\n- text   with   runs\n- trailing  \n> 　ideographic space\n",
    )
  })

  it("preserves empty blocks and deep nesting", () => {
    expectEquivalent("- a\n  - b\n    - c\n      - d\n        \n- e\n")
  })

  it("round-trips the sample graph shipped to signed-out users", () => {
    const graph = sampleGraph()
    for (const id of rootChildIds(graph)) {
      const markdown = rollup(id, graph)
      expect(markdown).not.toBeNull()
      expectEquivalent(markdown as string, id)
    }
  })

  it("stamps every row with the ingest updated_at", () => {
    const { nodes, links } = docToGraph("note", "- a\n  - b\n", 777)
    expect(nodes.every((node) => node.updated_at === 777)).toBe(true)
    expect(links.every((link) => link.updated_at === 777)).toBe(true)
  })

  it("assigns evenly-spaced sibling sort keys in document order", () => {
    const { links } = docToGraph("note", canonical("- a\n- b\n- c\n"), 0)
    const roots = links.filter((link) => link.source_id === "note")
    const keys = roots.map((link) => link.sort_key)
    expect([...keys].sort()).toEqual(keys)
    expect(new Set(keys).size).toBe(3)
  })

  it("handles whitespace-only notes and notes without a trailing newline", () => {
    expectEquivalent("   \n\t\n  \n")
    expectEquivalent("- no trailing newline")
    expect(canonical("   \n\t\n  \n")).toBe("\n")
  })

  it("normalizes CRLF line endings at ingest (no \\r reaches a row)", () => {
    expectEquivalent("- a\r\n[ ] b\r\n")
    const { nodes } = docToGraph("note", "- a\r\n[ ] b\r\n", 0)
    expect(nodes.some((node) => node.text.includes("\r"))).toBe(false)
    expect(nodes.map((node) => `${node.type}:${node.text}`)).toContain("todo:b")
  })

  /** Parent→child pairs by text, for asserting containment shape. */
  const shape = (markdown: string) => {
    const { nodes, links } = docToGraph("note", markdown, 0)
    const textOf = new Map(nodes.map((node) => [node.id, node.text]))
    return links.map((link) => `${textOf.get(link.source_id)}>${textOf.get(link.destination_id)}`)
  }

  it("reads tab-indented and 4-space outlines into the same containment", () => {
    expectEquivalent("- a\n\t- b\n\t\t- c\n")
    expectEquivalent("- a\n    - b\n        - c\n")
    const expected = ["note>a", "a>b", "b>c"]
    expect(shape("- a\n  - b\n    - c\n")).toEqual(expected)
    expect(shape("- a\n\t- b\n\t\t- c\n")).toEqual(expected)
    expect(shape("- a\n    - b\n        - c\n")).toEqual(expected)
  })

  it("preserves combining characters, RTL text, and zero-width characters", () => {
    const markdown = "- café combining\n- שלום rtl\n- a​b‌‍ zero-width\n"
    expectEquivalent(markdown)
    expect(types(markdown)).toEqual(["ul:café combining", "ul:שלום rtl", "ul:a​b‌‍ zero-width"])
  })

  it("supports unicode note ids (emoji, zero-width) as note-node keys", () => {
    for (const noteId of ["\u{1f9e0} thoughts", "café​"]) {
      expectEquivalent("- body\n", noteId)
      const { nodes } = docToGraph(noteId, canonical("- body\n"), 0)
      expect(nodes[0]).toMatchObject({ id: noteId, text: noteId })
    }
  })

  it("keeps reference-looking text and hostile wikilink targets verbatim", () => {
    const markdown =
      '- ((blk_target1234))\n- [[target|alias]]\n- [[a "quoted" [target]]]\n- [[pipe||double]] tail\n'
    expectEquivalent(markdown)
    expect(types(markdown)).toEqual([
      "ul:((blk_target1234))",
      "ul:[[target|alias]]",
      'ul:[[a "quoted" [target]]]',
      "ul:[[pipe||double]] tail",
    ])
  })

  it("re-mints a duplicate id:: within one note (no block is silently lost)", () => {
    const markdown = "- first copy\n  id:: blk_dup0000000\n- second copy\n  id:: blk_dup0000000\n"
    expectEquivalent(markdown)
    const { nodes, links } = docToGraph("note", markdown, 0)
    const blocks = nodes.slice(1)
    expect(blocks).toHaveLength(2)
    expect(new Set(blocks.map((node) => node.id)).size).toBe(2)
    expect(blocks.map((node) => node.text)).toEqual(["first copy", "second copy"])
    expect(links.filter((link) => link.source_id === "note")).toHaveLength(2)
  })

  it("re-mints a block id that collides with the note id (note keeps rolling up)", () => {
    // Block ids and note ids share the nodes table: without the re-mint, the
    // block row clobbered the note row and the note stopped rolling up at all.
    const { nodes, links } = docToGraph("note", "- hello\n  id:: note\n", 0)
    expect(nodes.map((node) => node.type).sort()).toEqual(["text", "ul"])
    const block = nodes.find((node) => node.type === "ul")
    expect(block?.id).not.toBe("note")
    expect(links).toEqual([
      expect.objectContaining({ source_id: "note", destination_id: block?.id }),
    ])

    const rolled = viaGraph("- hello\n  id:: note\n") as string
    expect(rolled).toMatch(/^- hello\n {2}id:: blk_/)
    // The re-minted form is a clean fixpoint from then on.
    expect(viaGraph(rolled)).toBe(rolled)
  })

  it("ingests nesting far beyond the render depth cap without overflowing", () => {
    const DEPTH = 300
    const markdown =
      Array.from({ length: DEPTH }, (_, i) => `${"  ".repeat(i)}- n${i}`).join("\n") + "\n"
    const { nodes, links } = docToGraph("note", markdown, 0)
    expect(nodes).toHaveLength(DEPTH + 1)
    expect(links).toHaveLength(DEPTH)
    // The rollup terminates and renders exactly the capped 64 levels.
    const rolled = rollup("note", buildGraphSnapshot(nodes, links)) as string
    expect(rolled.match(/ {2}id:: /g)).toHaveLength(64)
    expect(rolled.endsWith("\n")).toBe(true)
  })
})

describe("the title's ride through a note's doc", () => {
  const body = "body\n  id:: blk_aaaaaaaaaa\n"

  it("lifts a title into the note node and walks it back out as doc props", () => {
    const { nodes, links } = docToGraph("blk_note00000", body, 0, { title: "Flow Engineering" })
    const note = nodes[0] as NodeRow
    // Stored once, in `text` — not duplicated into props.
    expect(note.text).toBe("Flow Engineering")
    expect(note.props).toBe(null)
    const snapshot = buildGraphSnapshot(nodes, links)
    expect(noteDoc("blk_note00000", snapshot)?.props).toEqual({ title: "Flow Engineering" })
    // The rollup is the blocks alone: metadata never touches markdown.
    expect(rollup("blk_note00000", snapshot)).toBe(body)
  })

  it("keeps the other props beside the title", () => {
    const { nodes, links } = docToGraph("blk_note00000", body, 0, { title: "Flow", pinned: true })
    const note = nodes[0] as NodeRow
    expect(note.props).toBe(JSON.stringify({ pinned: true }))
    expect(noteDoc("blk_note00000", buildGraphSnapshot(nodes, links))?.props).toEqual({
      title: "Flow",
      pinned: true,
    })
  })

  it("survives titles the filename charset used to forbid", () => {
    // The point of separating identity from name: a title is just text now.
    for (const title of ["Q3: the plan", "What? [draft]", "a|b", "100%", "-- dashes"]) {
      const { nodes, links } = docToGraph("blk_note00000", body, 0, { title })
      expect((nodes[0] as NodeRow).text).toBe(title)
      expect(noteDoc("blk_note00000", buildGraphSnapshot(nodes, links))?.props).toEqual({ title })
    }
  })

  it("carries no title for a date note, whose id IS its name", () => {
    const markdown = "today\n  id:: blk_aaaaaaaaaa\n"
    const { nodes, links } = docToGraph("2026-08-31", markdown, 0)
    const snapshot = buildGraphSnapshot(nodes, links)
    expect((nodes[0] as NodeRow).text).toBe("2026-08-31")
    expect(noteDoc("2026-08-31", snapshot)?.props).toBeNull()
    expect(rollup("2026-08-31", snapshot)).toBe(markdown)
  })

  it("carries no title for an untitled note", () => {
    const { nodes, links } = docToGraph("blk_note00000", body, 0)
    const snapshot = buildGraphSnapshot(nodes, links)
    expect(noteDoc("blk_note00000", snapshot)?.props).toBeNull()
    expect(rollup("blk_note00000", snapshot)).toBe(body)
  })
})

describe("blockRollup", () => {
  const snapshot = () =>
    buildGraphSnapshot(
      [
        row("p", "note", "Whole note"),
        row("blk_a", "ul", "first"),
        row("blk_deep", "text", "beneath first"),
        row("blk_b", "ul", "second"),
      ],
      [edge("p", "blk_a", "a0"), edge("blk_a", "blk_deep", "a0"), edge("p", "blk_b", "a1")],
    )

  it("rolls up the block and everything beneath it, and nothing beside it", () => {
    expect(blockRollup("blk_a", snapshot())).toBe(
      "- first\n  id:: blk_a\n  beneath first\n    id:: blk_deep\n",
    )
  })

  it("is the note's own rollup minus what the note holds elsewhere", () => {
    const graph = snapshot()
    expect(rollup("p", graph)).toContain("second")
    expect(blockRollup("blk_a", graph)).not.toContain("second")
  })

  it("has nothing to say about a block the graph lost", () => {
    expect(blockRollup("blk_gone", snapshot())).toBeNull()
  })
})

describe("rollup (graph-side behavior)", () => {
  it("renders a multi-parent node fully in every location", () => {
    const snapshot = buildGraphSnapshot(
      [
        row("note-a", "note", "note-a"),
        row("note-b", "note", "note-b"),
        row("blk_shared", "ul", "shared"),
        row("blk_child", "text", "under shared"),
      ],
      [
        edge("note-a", "blk_shared", "a0"),
        edge("note-b", "blk_shared", "a0"),
        edge("blk_shared", "blk_child", "a0"),
      ],
    )
    const expected = "- shared\n  id:: blk_shared\n  under shared\n    id:: blk_child\n"
    expect(rollup("note-a", snapshot)).toBe(expected)
    expect(rollup("note-b", snapshot)).toBe(expected)
  })

  it("breaks sort-key collisions deterministically by destination id", () => {
    const snapshot = buildGraphSnapshot(
      [row("p", "note", "p"), row("blk_b", "text", "b"), row("blk_a", "text", "a")],
      [edge("p", "blk_b", "a0"), edge("p", "blk_a", "a0")],
    )
    expect(rollup("p", snapshot)).toBe("a\n  id:: blk_a\nb\n  id:: blk_b\n")
  })

  it("rolls up a loop to where it closes, and nothing can hang on it", () => {
    const nodes = [row("p", "note", "p"), row("blk_x", "text", "x"), row("blk_y", "text", "y")]
    const links = [
      edge("p", "blk_x", "a0"),
      edge("blk_x", "blk_y", "a0"),
      edge("blk_y", "blk_x", "a0"),
    ]
    const markdown = rollup("p", buildGraphSnapshot(nodes, links)) as string
    // The walk keeps the loop (y holds x) and the serializer writes x once
    // more where the loop closes, as a leaf — then stops.
    expect(markdown).toBe("x\n  id:: blk_x\n  y\n    id:: blk_y\n    x\n      id:: blk_x\n")
    // And deterministically: row input order does not change the output.
    const shuffled = buildGraphSnapshot([...nodes].reverse(), [...links].reverse())
    expect(rollup("p", shuffled)).toBe(markdown)
  })

  it("renders code nodes as fenced blocks with the props language", () => {
    const snapshot = buildGraphSnapshot(
      [
        row("p", "note", "p"),
        row("blk_c", "code", "const x = 1\nconst y = 2", JSON.stringify({ language: "js" })),
      ],
      [edge("p", "blk_c", "a0")],
    )
    expect(rollup("p", snapshot)).toBe("```js\nconst x = 1\nconst y = 2\n```\n  id:: blk_c\n")
  })

  it("returns null for a missing node; any node projects, a note or not", () => {
    const snapshot = buildGraphSnapshot([row("blk_a", "text", "a")], [])
    expect(rollup("missing", snapshot)).toBeNull()
    // The markdown of what a node holds: whether it is a note is `noteView`'s question.
    expect(rollup("blk_a", snapshot)).toBe("\n")
    expect(noteView("blk_a", snapshot)).toBeNull()
  })

  it("tolerates malformed note props (renders its blocks, of which there are none)", () => {
    const snapshot = buildGraphSnapshot([row("p", "note", "p", "{not json")], [])
    expect(rollup("p", snapshot)).toBe("\n")
  })
})

/**
 * Row sets `docToGraph` never produces — the shapes a bad sync merge, a
 * partial pull, or a buggy peer can leave behind. The rollup must never crash
 * or hang on these: its degraded output is pinned so it stays deterministic.
 */
describe("rollup from adversarial row sets (bad syncs)", () => {
  it("skips a dangling link (destination row missing) and keeps rendering", () => {
    const snapshot = buildGraphSnapshot(
      [row("p", "note", "p"), row("blk_a", "text", "a")],
      [edge("p", "blk_missing", "a0"), edge("p", "blk_a", "a1")],
    )
    expect(rollup("p", snapshot)).toBe("a\n  id:: blk_a\n")
  })

  it("a dangling link between ordered siblings resets the numbering run", () => {
    const snapshot = buildGraphSnapshot(
      [row("p", "note", "p"), row("blk_a", "ol", "a"), row("blk_b", "ol", "b")],
      [edge("p", "blk_a", "a0"), edge("p", "blk_ghost", "a1"), edge("p", "blk_b", "a2")],
    )
    // The ghost is dropped from the doc entirely, so the run it would have
    // broken simply continues — pinned so the degraded rendering stays
    // stable across versions.
    expect(rollup("p", snapshot)).toBe("1. a\n  id:: blk_a\n2. b\n  id:: blk_b\n")
  })

  it("excludes orphan node rows (no inbound link) without crashing", () => {
    const snapshot = buildGraphSnapshot(
      [row("p", "note", "p"), row("blk_orphan", "text", "orphan")],
      [],
    )
    expect(rollup("p", snapshot)).toBe("\n")
  })

  it("ignores a link whose source row is missing", () => {
    const snapshot = buildGraphSnapshot(
      [row("p", "note", "p"), row("blk_a", "text", "a")],
      [edge("ghost", "blk_a", "a0")],
    )
    // blk_a is only reachable through the ghost — not from the note.
    expect(rollup("p", snapshot)).toBe("\n")
  })

  it("ignores non-child link kinds for containment", () => {
    const snapshot = buildGraphSnapshot(
      [row("p", "note", "p"), row("blk_a", "text", "a")],
      [edge("p", "blk_a", "a0", "ref")],
    )
    expect(rollup("p", snapshot)).toBe("\n")
  })

  it("renders unknown node types marker-free (forward compatibility)", () => {
    // The type registry has no CHECK constraint by design: rows minted by a
    // NEWER app version must degrade to plain text here, never crash.
    const snapshot = buildGraphSnapshot(
      [row("p", "note", "p"), row("blk_f", "hologram", "future content")],
      [edge("p", "blk_f", "a0")],
    )
    expect(rollup("p", snapshot)).toBe("future content\n  id:: blk_f\n")
  })

  it("tolerates malformed code-node props (bare fence, no language)", () => {
    const snapshot = buildGraphSnapshot(
      [row("p", "note", "p"), row("blk_c", "code", "x = 1", "{not json")],
      [edge("p", "blk_c", "a0")],
    )
    expect(rollup("p", snapshot)).toBe("```\nx = 1\n```\n  id:: blk_c\n")
  })

  it("renders a node reachable twice from the SAME note in both places", () => {
    // Within one note this shape is a sync artifact (the store's ingest keeps
    // a note's reachable set a tree), but the walk must treat it exactly like
    // cross-note multi-parenting: render fully at each occurrence, terminate.
    const snapshot = buildGraphSnapshot(
      [
        row("p", "note", "p"),
        row("blk_a", "ul", "a"),
        row("blk_b", "ul", "b"),
        row("blk_s", "text", "shared"),
      ],
      [
        edge("p", "blk_a", "a0"),
        edge("p", "blk_b", "a1"),
        edge("blk_a", "blk_s", "a0"),
        edge("blk_b", "blk_s", "a0"),
      ],
    )
    expect(rollup("p", snapshot)).toBe(
      [
        "- a",
        "  id:: blk_a",
        "  shared",
        "    id:: blk_s",
        "- b",
        "  id:: blk_b",
        "  shared",
        "    id:: blk_s",
        "",
      ].join("\n"),
    )
  })

  it("terminates on a self-link (node listed as its own child)", () => {
    const snapshot = buildGraphSnapshot(
      [row("p", "note", "p"), row("blk_a", "text", "a")],
      [edge("p", "blk_a", "a0"), edge("blk_a", "blk_a", "a0")],
    )
    expect(rollup("p", snapshot)).toBe("a\n  id:: blk_a\n")
  })
})

/**
 * The walk itself (`docFromGraph`), which the rollup is one instance of —
 * what a view is built from, given any set of roots. Row-first, because
 * markdown cannot express these shapes.
 */
describe("docFromGraph (the walk, N roots)", () => {
  const graph = () =>
    buildGraphSnapshot(
      [
        row("home", "note", "Home"),
        row("other", "note", "Other"),
        row("blk_a", "ul", "a"),
        row("blk_b", "text", "b"),
        row("blk_c", "todo", "c"),
        row("blk_s", "ol", "shared"),
        row("blk_t", "text", "under shared"),
      ],
      [
        edge("home", "blk_a", "a0"),
        edge("home", "blk_c", "a1"),
        edge("blk_a", "blk_b", "a0"),
        edge("blk_a", "blk_s", "a1"),
        edge("other", "blk_s", "a0"),
        edge("blk_s", "blk_t", "a0"),
      ],
    )
  const shape = (doc: BlockDoc, id: string) => {
    const block = doc.blocks[id]
    return [block.type, block.text, block.children]
  }

  it("walks each root's subtree in sort order, typed and marker-free", () => {
    const doc = docFromGraph(["blk_a"], graph())
    expect(doc.props).toBeNull()
    expect(doc.rootBlockIds).toEqual(["blk_a"])
    expect(shape(doc, "blk_a")).toEqual(["ul", "a", ["blk_b", "blk_s"]])
    expect(shape(doc, "blk_s")).toEqual(["ol", "shared", ["blk_t"]])
    expect(Object.keys(doc.blocks).sort()).toEqual(["blk_a", "blk_b", "blk_s", "blk_t"])
  })

  it("takes several roots, in the order given; a root inside another root is walked once", () => {
    const doc = docFromGraph(["blk_c", "blk_a", "blk_s"], graph())
    expect(doc.rootBlockIds).toEqual(["blk_c", "blk_a", "blk_s"])
    // `blk_s` is both a root and a child of `blk_a`: one block, two mentions.
    expect(doc.blocks.blk_a.children).toContain("blk_s")
    expect(Object.keys(doc.blocks).sort()).toEqual(["blk_a", "blk_b", "blk_c", "blk_s", "blk_t"])
  })

  it("a note is a block like any other when it is a root", () => {
    const doc = docFromGraph(["other"], graph())
    // A stored `note` (a build before step 3) reads as a paragraph.
    expect(shape(doc, "other")).toEqual(["text", "Other", ["blk_s"]])
  })

  it("skips missing roots and dangling children", () => {
    const doc = docFromGraph(["nope", "blk_a"], graph())
    expect(doc.rootBlockIds).toEqual(["blk_a"])
    const dangling = buildGraphSnapshot([row("blk_a", "ul", "a")], [edge("blk_a", "ghost", "a0")])
    expect(docFromGraph(["blk_a"], dangling).blocks.blk_a.children).toEqual([])
  })

  it("holds a node reached by two paths once, and a loop as a loop", () => {
    const doc = docFromGraph(["home", "other"], graph())
    expect(doc.blocks.blk_s.children).toEqual(["blk_t"])
    expect(doc.blocks.other.children).toEqual(["blk_s"])
    const cyclic = buildGraphSnapshot(
      [row("blk_a", "text", "a"), row("blk_b", "text", "b")],
      [edge("blk_a", "blk_b", "a0"), edge("blk_b", "blk_a", "a0")],
    )
    // Each node once; b names a as its child — the loop is the doc's shape,
    // and every walk over the doc ends where it closes (view.test.ts).
    const looped = docFromGraph(["blk_a"], cyclic)
    expect(looped.blocks.blk_a.children).toEqual(["blk_b"])
    expect(looped.blocks.blk_b.children).toEqual(["blk_a"])
  })

  it("reads props into the block and unknown types as text", () => {
    const snapshot = buildGraphSnapshot(
      [
        row("blk_c", "code", "x = 1", JSON.stringify({ language: "py" })),
        row("blk_f", "hologram", "future", "{not json"),
      ],
      [],
    )
    const doc = docFromGraph(["blk_c", "blk_f"], snapshot)
    expect(doc.blocks.blk_c.props).toEqual({ language: "py" })
    expect(doc.blocks.blk_f.type).toBe("text")
    expect(doc.blocks.blk_f.props).toBeUndefined()
  })

  it("noteDoc is the note's children with its props, and rollup is its serialization", () => {
    const snapshot = buildGraphSnapshot(
      [row("p", "note", "Titled", JSON.stringify({ pinned: true })), row("blk_a", "ul", "a")],
      [edge("p", "blk_a", "a0")],
    )
    const doc = noteDoc("p", snapshot)!
    expect(doc.rootBlockIds).toEqual(["blk_a"])
    expect(doc.props).toEqual({ title: "Titled", pinned: true })
    expect(serialize(doc)).toBe(rollup("p", snapshot))
    // A projection of any node; the page opens only a note (`noteView`).
    expect(noteDoc("blk_a", snapshot)?.rootBlockIds).toEqual([])
    expect(noteView("blk_a", snapshot)).toBeNull()
  })

  it("docToParts of a walked doc reproduces the rows it was walked from (no markdown between)", () => {
    const md = canonical("# Head\n  - [ ] child\n  - 1. one\n  - 2. two\nplain\n")
    const { nodes, links } = docToGraph("note", md, 1)
    const doc = noteDoc("note", buildGraphSnapshot(nodes, links))!
    const parts = docToParts("note", doc, 1)
    const rows = (list: typeof nodes) =>
      list
        .map((n) => [n.id, n.type, n.text, n.props])
        .sort((a, b) => String(a[0]).localeCompare(String(b[0])))
    expect(rows(parts.nodes)).toEqual(rows(nodes))
    for (const [parent, children] of parts.childrenOf) {
      expect(children).toEqual(
        links
          .filter((l) => l.source_id === parent)
          .sort((a, b) => (a.sort_key < b.sort_key ? -1 : 1))
          .map((l) => l.destination_id),
      )
    }
  })
})

describe("the note types", () => {
  it("a new page is a paragraph; the old note types are read only as history", () => {
    expect(PAGE_TYPE).toBe("text")
    expect(wasNoteType("note")).toBe(true)
    expect(wasNoteType(BOARD_TYPE)).toBe(true)
    expect(wasNoteType(TRACKER_TYPE)).toBe(true)
    for (const type of ["text", "ul", "corpus_root", "page", "", "Note"]) {
      expect(wasNoteType(type)).toBe(false)
    }
  })

  it("docToParts writes a page it makes as a paragraph, and re-mints only a row with the doc's own id", () => {
    const doc = parse(
      canonical("- self\n  id:: p\n- other page\n  id:: q\n- plain\n  id:: blk_plain000\n"),
    )
    const parts = docToParts("p", doc, 1)
    expect(parts.nodes[0]).toMatchObject({ id: "p", type: PAGE_TYPE })
    const ids = parts.nodes.map((node) => node.id)
    // The row claiming the page's own id is a new block; another page's id
    // is that page, in one more place.
    expect(ids.filter((id) => id === "p")).toHaveLength(1)
    expect(ids).toContain("q")
    expect(ids).toContain("blk_plain000")
    expect(parts.childrenOf.get("p")).toHaveLength(3)
    expect(parts.childrenOf.get("p")?.[0]).not.toBe("p")
    expect(parts.childrenOf.get("p")?.slice(1)).toEqual(["q", "blk_plain000"])
  })

  it("a board the root holds is a note to the walk: its doc, its rollup, its page", () => {
    const markdown = canonical("- one\n")
    const { nodes, links } = docToGraph("b", markdown, 1)
    const graph = buildGraphSnapshot(
      nodes.map((n) => (n.id === "b" ? { ...n, type: BOARD_TYPE } : n)),
      [...links, edge(CORPUS_ROOT_ID, "b", "a0")],
    )
    expect(rollup("b", graph)).toBe(markdown)
    expect(noteView("b", graph)).not.toBeNull()
    // A focus on a board opens its own page (`useFocusBlock`); the walk
    // itself focuses any block.
    expect(blockView("b", graph)).not.toBeNull()
    // Linked under a block, it walks as a `board` row — a type the registry
    // knows, so a save never reads it as an unknown type turned to text.
    const rows = buildGraphSnapshot(
      [row("blk_p", "ul", "holder"), row("b", BOARD_TYPE, "Wall")],
      [edge("blk_p", "b", "a0")],
    )
    expect(docFromGraph(["blk_p"], rows).blocks.b.type).toBe("board")
  })

  it("isLegacyBoard: the shape a board had before migrations/0020, and only that", () => {
    expect(isLegacyBoard(row("b", "note", "Wall", '{"board":true}'))).toBe(true)
    expect(isLegacyBoard(row("b", "note", "Wall", '{"board":true,"width":"wide"}'))).toBe(true)
    expect(isLegacyBoard(row("b", "note", "Wall", '{"board":"yes"}'))).toBe(false)
    expect(isLegacyBoard(row("b", "note", "Wall", null))).toBe(false)
    expect(isLegacyBoard(row("b", "note", "Wall", "{not json"))).toBe(false)
    // A retyped board carries no prop; a block never counts, whatever it says.
    expect(isLegacyBoard(row("b", "board", "Wall", null))).toBe(false)
    expect(isLegacyBoard(row("b", "ul", "x", '{"board":true}'))).toBe(false)
  })
})

describe("the reverse index (parentLinks)", () => {
  const graph = () =>
    buildGraphSnapshot(
      [
        row("home", "note", "Home"),
        row("other", "note", "Other"),
        row("blk_a", "ul", "a"),
        row("blk_s", "ol", "shared"),
        { ...row("blk_gone", "text", "deleted"), deleted_at: 5 },
      ],
      [
        edge("home", "blk_a", "a0"),
        edge("other", "blk_s", "a0"),
        edge("blk_a", "blk_s", "a1"),
        // Not containment, tombstoned, and into a tombstoned node: none index.
        edge("home", "blk_s", "a2", "reference"),
        { ...edge("home", "blk_s", "a3"), deleted_at: 5 },
        edge("home", "blk_gone", "a4"),
      ],
    )

  it("holds every live child link a second time, by destination, in source-id order", () => {
    const snapshot = graph()
    expect(parentIdsOf(snapshot, "blk_s")).toEqual(["blk_a", "other"])
    expect(parentIdsOf(snapshot, "blk_a")).toEqual(["home"])
    expect(parentIdsOf(snapshot, "home")).toEqual([])
    // The same row objects in both directions — one index, two keys.
    const viaChild = snapshot.childLinks.get("blk_a")!.find((l) => l.destination_id === "blk_s")
    expect(snapshot.parentLinks.get("blk_s")).toContain(viaChild)
  })

  it("applies read-time discard to both directions alike", () => {
    const snapshot = graph()
    // A tombstoned link, a non-child kind, and a link into a tombstoned node
    // are absent from both indexes.
    expect(snapshot.childLinks.get("home")!.map((l) => l.destination_id)).toEqual(["blk_a"])
    expect(snapshot.parentLinks.has("blk_gone")).toBe(false)
    expect(snapshot.parentLinks.get("blk_s")!.map((l) => l.kind)).toEqual(["child", "child"])
  })
})

describe("walkGraph (the lazy walk)", () => {
  // home > a > b > c > d, and home > e; `other` also holds b.
  const graph = () =>
    buildGraphSnapshot(
      [
        row("home", "note", "Home"),
        row("other", "note", "Other"),
        row("blk_a", "ul", "a"),
        row("blk_b", "ul", "b"),
        row("blk_c", "ul", "c"),
        row("blk_d", "text", "d"),
        row("blk_e", "text", "e"),
      ],
      [
        edge(CORPUS_ROOT_ID, "home", "a0"),
        edge(CORPUS_ROOT_ID, "other", "a1"),
        edge("home", "blk_a", "a0"),
        edge("home", "blk_e", "a1"),
        edge("blk_a", "blk_b", "a0"),
        edge("blk_b", "blk_c", "a0"),
        edge("blk_c", "blk_d", "a0"),
        edge("other", "blk_b", "a0"),
        edge("blk_a", "blk_missing", "a1"),
      ],
    )
  const byDepth =
    (levels: number) =>
    (_key: string, level: number): boolean =>
      level < levels

  it("descends only where the rule opens a row, and reports where it stopped", () => {
    const { doc, collapsed } = noteView("home", graph(), byDepth(2))!
    // Two levels: a and e (level 1) show; b (level 2) is a row with a
    // chevron and nothing beneath it — its children's ids, not their blocks.
    expect(doc.rootBlockIds).toEqual(["blk_a", "blk_e"])
    expect(Object.keys(doc.blocks).sort()).toEqual(["blk_a", "blk_b", "blk_e"])
    expect(doc.blocks.blk_b.children).toEqual(["blk_c"])
    expect([...collapsed]).toEqual(["blk_a/blk_b"])
    // A dangling link is dropped from the list, as the eager walk drops it.
    expect(doc.blocks.blk_a.children).toEqual(["blk_b"])
  })

  it("opens one more level per fold the rule opens, by occurrence key", () => {
    const open = new Set(["blk_a/blk_b"])
    const rule = (key: string, level: number) => open.has(key) || level < 2
    const { doc, collapsed } = noteView("home", graph(), rule)!
    expect(Object.keys(doc.blocks).sort()).toEqual(["blk_a", "blk_b", "blk_c", "blk_e"])
    expect([...collapsed]).toEqual(["blk_a/blk_b/blk_c"])
  })

  it("a leaf is never collapsed, and everything open is the eager walk", () => {
    const { doc, collapsed } = noteView("home", graph(), () => true)!
    expect(collapsed.size).toBe(0)
    expect(doc).toEqual(noteDoc("home", graph()))
    expect(walkGraph(["blk_c"], graph(), { expanded: byDepth(1) }).collapsed.size).toBe(1)
    expect(walkGraph(["blk_d"], graph(), { expanded: byDepth(1) }).collapsed.size).toBe(0)
  })

  it("walks a block reached twice beneath the path that is open", () => {
    // b is closed under a and open under `other`: one block, its children
    // walked once, named beneath both.
    const rule = (key: string) => key !== "blk_a/blk_b"
    const { doc, collapsed } = walkGraph(["blk_a", "other"], graph(), { expanded: rule })
    expect(Object.keys(doc.blocks).sort()).toEqual(["blk_a", "blk_b", "blk_c", "blk_d", "other"])
    expect([...collapsed]).toEqual(["blk_a/blk_b"])
    expect(doc.blocks.other.children).toEqual(["blk_b"])
  })

  it("ends where a loop closes, whatever the rule says", () => {
    const snapshot = buildGraphSnapshot(
      [row("p", "note", "p"), row("blk_x", "text", "x"), row("blk_y", "text", "y")],
      [
        edge(CORPUS_ROOT_ID, "p", "a0"),
        edge("p", "blk_x", "a0"),
        edge("blk_x", "blk_y", "a0"),
        edge("blk_y", "blk_x", "a0"),
      ],
    )
    const { doc, collapsed } = noteView("p", snapshot, () => true)!
    expect(doc.blocks.blk_y.children).toEqual(["blk_x"])
    expect(collapsed.size).toBe(0)
  })

  it("blockView: the block is the one root, at level 0, walked by the same rule", () => {
    const { doc, collapsed } = blockView("blk_a", graph(), byDepth(2))!
    expect(doc.rootBlockIds).toEqual(["blk_a"])
    expect(doc.props).toBe(null)
    // Level 0 (the title) and level 1 (b) open; c (level 2) folds.
    expect(Object.keys(doc.blocks).sort()).toEqual(["blk_a", "blk_b", "blk_c"])
    expect([...collapsed]).toEqual(["blk_a/blk_b/blk_c"])
    // Any block focuses, a note too; a missing block is nothing.
    expect(blockView("home", graph())?.doc.rootBlockIds).toEqual(["home"])
    expect(blockView("blk_missing", graph())).toBe(null)
  })

  it("pathToBlock: the shortest chain of child links from a root down to a block", () => {
    expect(pathToBlock(graph(), "home", "blk_d")).toEqual(["blk_a", "blk_b", "blk_c", "blk_d"])
    expect(pathToBlock(graph(), "blk_a", "blk_c")).toEqual(["blk_b", "blk_c"])
    expect(pathToBlock(graph(), "other", "blk_c")).toEqual(["blk_b", "blk_c"])
    expect(pathToBlock(graph(), "blk_a", "blk_a")).toEqual([])
    expect(pathToBlock(graph(), "other", "blk_a")).toBe(null)
    expect(pathToBlock(graph(), "home", "blk_missing")).toBe(null)
  })
})

describe("walkGraph upstream (the graph, not the tree)", () => {
  // home > a > s; other > p > s; and other holds a block that holds home.
  const graph = () =>
    buildGraphSnapshot(
      [
        row("home", "note", "Home"),
        row("other", "note", "Other"),
        row("blk_a", "ul", "a"),
        row("blk_s", "todo", "shared"),
        row("blk_p", "ul", "p"),
        row("blk_link", "text", "see home"),
      ],
      [
        edge(CORPUS_ROOT_ID, "home", "a0"),
        edge(CORPUS_ROOT_ID, "other", "a1"),
        edge("home", "blk_a", "a0"),
        edge("blk_a", "blk_s", "a0"),
        edge("other", "blk_p", "a0"),
        edge("blk_p", "blk_s", "a0"),
        edge("other", "blk_link", "a1"),
        edge("blk_link", "home", "a0"),
      ],
    )
  const open = () => true

  const up = (...ids: string[]) => new Map(ids.map((id) => [id, "up" as const]))

  it("carries a pivoted block's parents, and walks only the ones not on the path", () => {
    const { doc } = noteView("home", graph(), open, up("blk_s"))!
    // Complete lists, the graph's: s is held by a and p.
    expect(doc.blocks.blk_s.upstream).toEqual(["blk_a", "blk_p"])
    // s's other parent p is walked in beneath it, and p's parent `other`
    // beneath p; a walks down, so it carries no parents.
    expect(Object.keys(doc.blocks).sort()).toEqual(["blk_a", "blk_p", "blk_s", "other"])
    expect(doc.blocks.blk_p.upstream).toEqual(["other"])
    expect(doc.blocks.blk_a.upstream).toBeUndefined()
    expect(doc.upstream).toBeUndefined()
  })

  it("no pivots carries no parents and equals the eager walk", () => {
    const { doc } = noteView("home", graph(), open)!
    expect(doc.blocks.blk_s.upstream).toBeUndefined()
    expect(doc.upstream).toBeUndefined()
    expect(doc).toEqual(noteDoc("home", graph()))
  })

  it("an up pivot on the note replaces its blocks with what holds the note", () => {
    const { doc } = noteView("home", graph(), open, up("home"))!
    expect(doc.rootBlockIds).toEqual([])
    expect(doc.upstream).toEqual(["blk_link"])
    expect(doc.blocks.blk_link.upstream).toEqual(["other"])
  })

  it("folds and levels apply upstream as they do down", () => {
    const byDepth = (levels: number) => (_key: string, level: number) => level < levels
    // Focused on s (level 0), one level: its parents a and p are level 1 —
    // rows with a chevron (each has a parent of its own beneath it), not
    // walked, so the notes above them are not built.
    const one = blockView("blk_s", graph(), byDepth(1), up("blk_s"))!
    expect(one.doc.blocks.blk_s.upstream).toEqual(["blk_a", "blk_p"])
    expect([...one.collapsed].sort()).toEqual(["blk_s/^blk_a", "blk_s/^blk_p"])
    expect(one.doc.blocks.home).toBeUndefined()
    // Two levels: the notes are rows at level 2. Home is held by `link`, so
    // it has a chevron; nothing holds Other, so it is a leaf.
    const two = blockView("blk_s", graph(), byDepth(2), up("blk_s"))!
    expect(two.doc.blocks.home.type).toBe("text")
    expect([...two.collapsed].sort()).toEqual(["blk_s/^blk_a/^home"])
  })

  it("a two-block loop shows once per path and ends where it closes", () => {
    const snapshot = buildGraphSnapshot(
      [row("p", "note", "p"), row("blk_x", "text", "x"), row("blk_y", "text", "y")],
      [
        edge(CORPUS_ROOT_ID, "p", "a0"),
        edge("p", "blk_x", "a0"),
        edge("blk_x", "blk_y", "a0"),
        edge("blk_y", "blk_x", "a0"),
      ],
    )
    const { doc, collapsed } = noteView("p", snapshot, open, up("blk_x"))!
    expect(doc.blocks.blk_x.upstream).toEqual(["blk_y", "p"])
    expect(doc.blocks.blk_y.upstream).toEqual(["blk_x"])
    expect(collapsed.size).toBe(0)
  })
})

describe("walkGraph pivots (docs/graph-walk.md, 3)", () => {
  // N > A > X > Y, and N > B; M > P > X (X has two holders), M > P > Z;
  // M > L > N (L holds the note N).
  const graph = () =>
    buildGraphSnapshot(
      [
        row("n", "note", "N"),
        row("m", "note", "M"),
        row("blk_a", "ul", "a"),
        row("blk_b", "ul", "b"),
        row("blk_x", "ul", "x"),
        row("blk_y", "ul", "y"),
        row("blk_p", "ul", "p"),
        row("blk_z", "ul", "z"),
        row("blk_l", "ul", "l"),
      ],
      [
        edge(CORPUS_ROOT_ID, "n", "a0"),
        edge(CORPUS_ROOT_ID, "m", "a1"),
        edge("n", "blk_a", "a0"),
        edge("n", "blk_b", "a1"),
        edge("blk_a", "blk_x", "a0"),
        edge("blk_x", "blk_y", "a0"),
        edge("m", "blk_p", "a0"),
        edge("m", "blk_l", "a1"),
        edge("blk_p", "blk_x", "a0"),
        edge("blk_p", "blk_z", "a1"),
        edge("blk_l", "n", "a0"),
      ],
    )
  const pivots = (entries: Record<string, "up" | "down">) => new Map(Object.entries(entries))
  // Every row open, and the keys of the rows it was asked about (a row with
  // something beneath it).
  const recording = () => {
    const asked: string[] = []
    const rule = (key: string) => {
      asked.push(key)
      return true
    }
    return { asked, rule }
  }
  const built = (doc: BlockDoc) => Object.keys(doc.blocks).sort()

  it("no pivots is the walk of a note: the tree", () => {
    const byDepth = (_key: string, level: number) => level < 2
    for (const rule of [undefined, byDepth]) {
      expect(noteView("n", graph(), rule, new Map())).toEqual(noteView("n", graph(), rule))
      expect(blockView("blk_x", graph(), rule, new Map())).toEqual(
        blockView("blk_x", graph(), rule),
      )
    }
  })

  it("an up pivot lists the holders, less the row it came from, and not what it holds", () => {
    const { asked, rule } = recording()
    const { doc, collapsed } = noteView("n", graph(), rule, pivots({ blk_x: "up" }))!
    // Beneath X: P (A is the row X came from). Y, what X holds, is not walked.
    expect(asked).toContain("blk_a/blk_x/^blk_p")
    expect(built(doc)).toEqual(["blk_a", "blk_b", "blk_p", "blk_x", "m"])
    expect(doc.blocks.blk_x.upstream).toEqual(["blk_a", "blk_p"])
    // The complete list stays, for the chevron and an empty save diff.
    expect(doc.blocks.blk_x.children).toEqual(["blk_y"])
    // The rest of the note is as it was.
    expect(doc.rootBlockIds).toEqual(["blk_a", "blk_b"])
    expect(doc.blocks.blk_a.upstream).toBeUndefined()
    expect(collapsed.size).toBe(0)
  })

  it("the rows beneath an up pivot inherit up", () => {
    const { asked, rule } = recording()
    const { doc } = noteView("n", graph(), rule, pivots({ blk_x: "up" }))!
    // Beneath P (still up): its holder M, and not Z, which P holds.
    expect(doc.blocks.blk_p.upstream).toEqual(["m"])
    expect(doc.blocks.m.type).toBe("text")
    expect(doc.blocks.blk_z).toBeUndefined()
    expect(asked).not.toContain("blk_a/blk_x/^blk_p/blk_z")
  })

  it("a down pivot inside an up region shows what the row holds, less the row it came from", () => {
    const { asked, rule } = recording()
    const { doc } = noteView("n", graph(), rule, pivots({ blk_x: "up", blk_p: "down" }))!
    // Beneath P: Z (X is the row P was reached up from). M is not walked.
    expect(built(doc)).toEqual(["blk_a", "blk_b", "blk_p", "blk_x", "blk_z"])
    expect(asked).toEqual(["blk_a", "blk_a/blk_x", "blk_a/blk_x/^blk_p"])
    // P was reached up, so it carries its holders' ids.
    expect(doc.blocks.blk_p.upstream).toEqual(["m"])
  })

  it("an up pivot on the note root replaces the note's blocks with its holders", () => {
    const { doc } = noteView("n", graph(), () => true, pivots({ n: "up" }))!
    expect(doc.rootBlockIds).toEqual([])
    expect(doc.upstream).toEqual(["blk_l"])
    // Beneath L (up): M. The note's own blocks are not walked.
    expect(built(doc)).toEqual(["blk_l", "m"])
    expect(doc.blocks.blk_l.upstream).toEqual(["m"])
  })

  it("an up pivot on a focused block is its root query", () => {
    const { doc } = blockView("blk_x", graph(), () => true, pivots({ blk_x: "up" }))!
    expect(doc.rootBlockIds).toEqual(["blk_x"])
    // Beneath X: A and P, then their holders N and M. Not Y.
    expect(built(doc)).toEqual(["blk_a", "blk_l", "blk_p", "blk_x", "m", "n"])
    expect(doc.blocks.n.upstream).toEqual(["blk_l"])
  })

  it("a closed row beneath a pivot is not walked, and a fold beats a pivot", () => {
    const up = pivots({ blk_x: "up" })
    const closedP = noteView("n", graph(), (key) => key !== "blk_a/blk_x/^blk_p", up)!
    expect([...closedP.collapsed]).toEqual(["blk_a/blk_x/^blk_p"])
    expect(closedP.doc.blocks.m).toBeUndefined()
    const closedX = noteView("n", graph(), (key) => key !== "blk_a/blk_x", up)!
    expect([...closedX.collapsed]).toEqual(["blk_a/blk_x"])
    expect(closedX.doc.blocks.blk_p).toBeUndefined()
  })

  it("the depth count starts again beneath a pivot row", () => {
    // Two levels, with X (level 2) opened: P beneath it is level 1, so open.
    const rule = (key: string, level: number) => key === "blk_a/blk_x" || level < 2
    const { doc, collapsed } = noteView("n", graph(), rule, pivots({ blk_x: "up" }))!
    expect(collapsed.size).toBe(0)
    expect(doc.blocks.m.type).toBe("text")
  })
})

describe("walkGraph: one guard in both directions (docs/graph-walk.md, 3.3)", () => {
  // N > C, C > D and D > C (C and D hold each other); N > A > X > Y.
  const graph = () =>
    buildGraphSnapshot(
      [
        row("n", "note", "N"),
        row("blk_c", "ul", "c"),
        row("blk_d", "ul", "d"),
        row("blk_a", "ul", "a"),
        row("blk_x", "ul", "x"),
        row("blk_y", "ul", "y"),
      ],
      [
        edge(CORPUS_ROOT_ID, "n", "a0"),
        edge("n", "blk_c", "a0"),
        edge("n", "blk_a", "a1"),
        edge("blk_c", "blk_d", "a0"),
        edge("blk_d", "blk_c", "a0"),
        edge("blk_a", "blk_x", "a0"),
        edge("blk_x", "blk_y", "a0"),
      ],
    )
  const asking = () => {
    const asked: string[] = []
    return {
      asked,
      rule: (key: string) => {
        asked.push(key)
        return true
      },
    }
  }

  it("a two-block cycle walked up shows one looped leaf", () => {
    const { asked, rule } = asking()
    const { doc } = noteView("n", graph(), rule, new Map([["blk_c", "up"]]))!
    // Beneath C (up): D, its holder. N is the row C came from.
    expect(doc.blocks.blk_c.upstream).toEqual(["blk_d", "n"])
    // Beneath D (still up): C, on the path, so D has a row beneath it: the
    // looped leaf, which is not walked again.
    expect(doc.blocks.blk_d.upstream).toEqual(["blk_c"])
    expect(asked.filter((key) => key.startsWith("blk_c"))).toEqual(["blk_c", "blk_c/^blk_d"])
  })

  it("a single-homed block's rows are the tree's", () => {
    const { asked, rule } = asking()
    noteView("n", graph(), rule, new Map([["blk_x", "up"]]))
    // Up from X: A only, the row X came from. Nothing beneath X.
    expect(asked).not.toContain("blk_a/blk_x")
  })
})

describe("the narrowing indexes (docs/graph-walk.md, 4.5)", () => {
  // N > A > H (a heading) > B, and N > C > D. M > A, so A has two holders.
  const graph = () =>
    buildGraphSnapshot(
      [
        row("n", "note", "N"),
        row("m", "note", "M"),
        row("blk_a", "ul", "a"),
        row("blk_h", "h2", "h"),
        row("blk_b", "ul", "b"),
        row("blk_c", "ul", "c"),
        row("blk_d", "h1", "d"),
        row("blk_e", "ul", "e"),
        row(CORPUS_ROOT_ID, "corpus_root", ""),
      ],
      [
        edge(CORPUS_ROOT_ID, "n", "a0"),
        edge("n", "blk_a", "a0"),
        edge("n", "blk_c", "a1"),
        edge("blk_a", "blk_h", "a0"),
        edge("blk_h", "blk_b", "a0"),
        edge("blk_c", "blk_d", "a0"),
        edge("m", "blk_a", "a0"),
        edge("m", "blk_e", "a1"),
      ],
    )

  it("closes the ids over their holders, up to the view's root", () => {
    expect([...ancestorClosure(graph(), ["blk_b"], "n")].sort()).toEqual(
      ["blk_a", "blk_b", "blk_h", "m", "n"].sort(),
    )
    // Past the root nothing is climbed, and never into the corpus root.
    expect([...ancestorClosure(graph(), ["blk_b"])]).not.toContain(CORPUS_ROOT_ID)
    expect(ancestorClosure(graph(), ["blk_b"], "blk_h")).toEqual(new Set(["blk_b", "blk_h"]))
    // A missing id adds nothing.
    expect(ancestorClosure(graph(), ["gone"]).size).toBe(0)
  })

  it("ends at a loop", () => {
    const looped = buildGraphSnapshot(
      [row("n", "note", "N"), row("blk_a", "ul", "a"), row("blk_b", "ul", "b")],
      [edge("n", "blk_a", "a0"), edge("blk_a", "blk_b", "a0"), edge("blk_b", "blk_a", "a0")],
    )
    expect(ancestorClosure(looped, ["blk_b"])).toEqual(new Set(["blk_b", "blk_a", "n"]))
  })

  it("reaches a section from the sections and everything above them", () => {
    const snapshot = graph()
    const reach = sectionReach(snapshot)
    expect([...reach].sort()).toEqual(["blk_a", "blk_c", "blk_d", "blk_h", "m", "n"].sort())
    // A block with no section beneath it is not in the set.
    expect(reach.has("blk_b")).toBe(false)
    expect(reach.has("blk_e")).toBe(false)
    // Built once per snapshot.
    expect(sectionReach(snapshot)).toBe(reach)
    expect(sectionReach(graph())).not.toBe(reach)
  })
})

describe("property: generated documents round-trip", () => {
  // Deterministic PRNG so failures reproduce.
  const mulberry32 = (seed: number) => () => {
    seed |= 0
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }

  const MARKERS = [
    "",
    "",
    "# ",
    "## ",
    "[ ] ",
    "[x] ",
    "[X] ",
    "[] ",
    "- ",
    "* ",
    "> ",
    "1. ",
    "2. ",
    "3) ",
    "0. ",
  ]
  const WORDS = [
    "alpha",
    "café",
    "\u{1f331}",
    "x  y",
    "((blk_ref))",
    "[[wiki]]",
    "#word",
    "```",
    "---",
  ]

  function generateDocument(rand: () => number): string {
    const lines: string[] = []
    const lineCount = 1 + Math.floor(rand() * 20)
    let depth = 0
    for (let i = 0; i < lineCount; i += 1) {
      depth = Math.max(0, Math.min(depth + Math.floor(rand() * 3) - 1, 5))
      const marker = MARKERS[Math.floor(rand() * MARKERS.length)]
      const words = Array.from(
        { length: Math.floor(rand() * 3) },
        () => WORDS[Math.floor(rand() * WORDS.length)],
      )
      lines.push("  ".repeat(depth) + marker + words.join(" "))
    }
    const frontmatter = rand() < 0.3 ? "---\ntitle: generated\nlist:\n  - a\n---\n" : ""
    return frontmatter + lines.join("\n") + "\n"
  }

  it("one round trip normalizes; the normalized form is a strict fixpoint (200 documents)", () => {
    const rand = mulberry32(20260829)
    for (let i = 0; i < 200; i += 1) {
      const markdown = generateDocument(rand)
      const fixed = canonical(markdown)
      const normalized = viaGraph(fixed) as string
      expect(normalized, `seed doc ${i}:\n${markdown}`).not.toBeNull()
      // The deliberate normalization pass (near-miss markers, a dropped
      // frontmatter block) converges in one step — never a byte flip-flop.
      expect(viaGraph(normalized), `seed doc ${i}:\n${markdown}`).toBe(normalized)
    }
  })

  it("the walk hands the editor the same doc the parser would (200 documents)", () => {
    // Structural equality, ids included: what `parse` reads from the rollup
    // is exactly what the walk builds from the rows — so the editor can read
    // the graph directly and nothing on screen changes.
    const rand = mulberry32(20260910)
    for (let i = 0; i < 200; i += 1) {
      const fixed = canonical(generateDocument(rand))
      const { nodes, links } = docToGraph("note", fixed, 1)
      const walked = noteDoc("note", buildGraphSnapshot(nodes, links))
      const parsed = parse(rollup("note", buildGraphSnapshot(nodes, links)) as string)
      expect(walked, `seed doc ${i}`).toEqual(parsed)
    }
  })

  it("documents built from canonical markers only round-trip byte-for-byte", () => {
    const rand = mulberry32(20260831)
    const CANONICAL_MARKERS = ["", "# ", "## ", "[ ] ", "[x] ", "- ", "> "]
    for (let i = 0; i < 100; i += 1) {
      const lines: string[] = []
      const lineCount = 1 + Math.floor(rand() * 20)
      let depth = 0
      for (let j = 0; j < lineCount; j += 1) {
        depth = Math.max(0, Math.min(depth + Math.floor(rand() * 3) - 1, 5))
        const marker = CANONICAL_MARKERS[Math.floor(rand() * CANONICAL_MARKERS.length)]
        const words = Array.from(
          { length: Math.floor(rand() * 3) },
          () => WORDS[Math.floor(rand() * WORDS.length)],
        )
        lines.push("  ".repeat(depth) + marker + words.join(" "))
      }
      const fixed = canonical(lines.join("\n") + "\n")
      expect(viaGraph(fixed), `seed doc ${i}:\n${fixed}`).toBe(fixed)
    }
  })

  it("the rollup's output is always canonical for the editor (serialize∘parse fixpoint)", () => {
    const rand = mulberry32(42)
    for (let i = 0; i < 50; i += 1) {
      const fixed = canonical(generateDocument(rand))
      const rolled = viaGraph(fixed) as string
      expect(serialize(parse(rolled))).toBe(rolled)
    }
  })

  it("randomly mutated (valid, acyclic) row graphs roll up to a graph fixpoint", () => {
    // Start from real ingested rows, then mutate the LINK rows the way saves
    // and merges do — unlink subtrees, reorder siblings, re-attach unlinked
    // subtrees elsewhere — while keeping the note's reachable set a tree with
    // no cycles (the store's invariants). Whatever shape results, the rollup
    // must be canonical markdown: re-ingesting it must reproduce it exactly.
    const rand = mulberry32(9090)
    const pick = <T>(xs: T[]): T => xs[Math.floor(rand() * xs.length)]

    for (let i = 0; i < 40; i += 1) {
      const fixed = canonical(generateDocument(rand))
      const { nodes, links } = docToGraph("note", fixed, 1)
      const nonNote = nodes.slice(1).map((node) => node.id)

      const reachableFrom = (start: string): Set<string> => {
        const seen = new Set<string>()
        const queue = [start]
        while (queue.length > 0) {
          const id = queue.pop() as string
          if (seen.has(id)) continue
          seen.add(id)
          for (const link of links) if (link.source_id === id) queue.push(link.destination_id)
        }
        return seen
      }

      const mutations = 1 + Math.floor(rand() * 6)
      for (let m = 0; m < mutations; m += 1) {
        const op = rand()
        if (op < 0.35 && links.length > 0) {
          // Unlink: cuts a subtree loose (it simply stops rendering).
          links.splice(Math.floor(rand() * links.length), 1)
        } else if (op < 0.7 && links.length > 0) {
          // Reorder: move one link to the front of its siblings.
          const moved = pick(links)
          const siblingKeys = links
            .filter((link) => link.source_id === moved.source_id)
            .map((link) => link.sort_key)
            .sort()
          moved.sort_key = sortKeyBetween(null, siblingKeys[0])
        } else if (nonNote.length > 0) {
          // Re-attach: link a subtree that fell out of the note (its root has
          // no inbound link left) back under a reachable parent — never
          // creating a cycle or a second in-note path to any node.
          const reachable = reachableFrom("note")
          const loose = nonNote.filter(
            (id) => !reachable.has(id) && !links.some((link) => link.destination_id === id),
          )
          if (loose.length === 0) continue
          const destination = pick(loose)
          const parent = pick([...reachable])
          if (reachableFrom(destination).has(parent)) continue
          links.push({
            source_id: parent,
            destination_id: destination,
            kind: "child",
            sort_key: sortKeyBetween(null, null),
            updated_at: 2,
          })
        }
      }

      const rolled = rollup("note", buildGraphSnapshot(nodes, links))
      expect(rolled, `seed doc ${i}`).not.toBeNull()
      // Tree-shaped reachability ⇒ every id renders exactly once.
      const ids = (rolled as string).match(/ {2}id:: (\S+)/g) ?? []
      expect(new Set(ids).size, `seed doc ${i}`).toBe(ids.length)
      // The mutated graph's rollup is itself a fixpoint of ingest+rollup.
      expect(viaGraph(rolled as string), `seed doc ${i}:\n${rolled}`).toBe(rolled)
    }
  })
})

describe("sort keys", () => {
  it("sortKeyBetween is strictly between its neighbours", () => {
    let low = sortKeyBetween(null, null)
    const high = sortKeyBetween(low, null)
    for (let i = 0; i < 50; i += 1) {
      const mid = sortKeyBetween(low, high)
      expect(mid > low && mid < high).toBe(true)
      low = mid
    }
  })

  it("order survives arbitrary insert sequences", () => {
    const rand = (() => {
      let seed = 7
      return () => ((seed = (seed * 48271) % 2147483647) - 1) / 2147483646
    })()
    const entries: { id: number; key: string }[] = [{ id: 0, key: sortKeyBetween(null, null) }]
    for (let i = 1; i < 100; i += 1) {
      const at = Math.floor(rand() * (entries.length + 1))
      const before = at > 0 ? entries[at - 1].key : null
      const after = at < entries.length ? entries[at].key : null
      entries.splice(at, 0, { id: i, key: sortKeyBetween(before, after) })
    }
    const keys = entries.map((entry) => entry.key)
    expect([...keys].sort()).toEqual(keys)
    expect(new Set(keys).size).toBe(keys.length)
  })

  it("reconcileSortKeys keeps keys for unchanged siblings", () => {
    const existing = [
      { id: "a", sortKey: "a0" },
      { id: "b", sortKey: "a1" },
      { id: "c", sortKey: "a2" },
    ]
    const keys = reconcileSortKeys(existing, ["a", "b", "c"])
    expect([...keys]).toEqual([
      ["a", "a0"],
      ["b", "a1"],
      ["c", "a2"],
    ])
  })

  it("reconcileSortKeys inserts between neighbours without touching them", () => {
    const keys = reconcileSortKeys(
      [
        { id: "a", sortKey: "a0" },
        { id: "b", sortKey: "a1" },
      ],
      ["a", "new", "b"],
    )
    expect(keys.get("a")).toBe("a0")
    expect(keys.get("b")).toBe("a1")
    const inserted = keys.get("new") as string
    expect(inserted > "a0" && inserted < "a1").toBe(true)
  })

  it("reconcileSortKeys re-keys the minimum on a reorder", () => {
    const keys = reconcileSortKeys(
      [
        { id: "a", sortKey: "a0" },
        { id: "b", sortKey: "a1" },
        { id: "c", sortKey: "a2" },
      ],
      ["b", "a", "c"],
    )
    // b and c keep their keys; only a needs a fresh one, between them.
    expect(keys.get("b")).toBe("a1")
    expect(keys.get("c")).toBe("a2")
    const moved = keys.get("a") as string
    expect(moved > "a1" && moved < "a2").toBe(true)
  })

  it("reconcileSortKeys places a child among the shown, in the graph's order", () => {
    const existing = [
      { id: "a", sortKey: "a0" },
      { id: "hidden", sortKey: "a1" },
      { id: "b", sortKey: "a2" },
    ]
    // The view showed a and b, with `hidden` between them held back. A child
    // put after a lands after a in the graph — before `hidden`, which the
    // edit never saw — and the shown keep their keys.
    const keys = reconcileSortKeys(existing, ["a", "new", "b"], ["a", "b"])
    expect(keys.get("a")).toBe("a0")
    expect(keys.get("b")).toBe("a2")
    expect(keys.has("hidden")).toBe(false)
    const inserted = keys.get("new") as string
    expect(inserted > "a0" && inserted < "a1").toBe(true)
    // Before the first shown child: just before it in the graph.
    const first = reconcileSortKeys(existing, ["new", "a", "b"], ["a", "b"]).get("new") as string
    expect(first < "a0").toBe(true)
    // After the last: after everything the graph holds under the parent.
    const last = reconcileSortKeys(existing, ["a", "b", "new"], ["a", "b"]).get("new") as string
    expect(last > "a2").toBe(true)
  })

  it("reconcileSortKeys keeps a sorted view's keys, and moves within it against the graph", () => {
    const existing = [
      { id: "a", sortKey: "a0" },
      { id: "b", sortKey: "a1" },
      { id: "c", sortKey: "a2" },
    ]
    // Shown sorted the other way round, and handed back unchanged: nothing
    // is re-keyed, however the keys run along the list.
    expect([...reconcileSortKeys(existing, ["c", "b", "a"], ["c", "b", "a"])]).toEqual([
      ["c", "a2"],
      ["b", "a1"],
      ["a", "a0"],
    ])
    // Two rows swapped in that view: one of them is re-keyed to follow the
    // other in the graph, and the third is left alone.
    const moved = reconcileSortKeys(existing, ["c", "a", "b"], ["c", "b", "a"])
    expect(moved.get("c")).toBe("a2")
    const rekeyed = ["a", "b"].filter(
      (id) => moved.get(id) !== existing.find((e) => e.id === id)?.sortKey,
    )
    expect(rekeyed).toHaveLength(1)
  })

  it("reconcileSortKeys starts afresh only when nothing hidden remains", () => {
    const existing = [
      { id: "a", sortKey: "a0" },
      { id: "hidden", sortKey: "a1" },
    ]
    // The shown child replaced by another: after the hidden one.
    const kept = reconcileSortKeys(existing, ["new"], ["a"]).get("new") as string
    expect(kept > "a1").toBe(true)
    // Nothing hidden: the list is the edit's to key from the start.
    expect(reconcileSortKeys([{ id: "a", sortKey: "a0" }], ["new"]).get("new")).toBe("a0")
  })

  it("reconcileSortKeys yields strictly increasing keys for any order", () => {
    const existing = [
      { id: "a", sortKey: "a0" },
      { id: "b", sortKey: "a1" },
      { id: "c", sortKey: "a2" },
    ]
    for (const desired of [
      ["c", "b", "a"],
      ["c", "a", "x", "b"],
      ["x", "y", "z"],
      ["b", "c"],
    ]) {
      const keys = reconcileSortKeys(existing, desired)
      const ordered = desired.map((id) => keys.get(id) as string)
      expect([...ordered].sort()).toEqual(ordered)
      expect(new Set(ordered).size).toBe(ordered.length)
    }
  })
})

describe("the Root frame's walk (docs/graph-walk.md, decision 5)", () => {
  const node = (id: string, text: string, type = "text"): NodeRow => ({
    id,
    type,
    text,
    props: null,
    updated_at: 0,
  })
  const link = (source: string, destination: string, sortKey = "a0"): LinkRow => ({
    source_id: source,
    destination_id: destination,
    kind: "child",
    sort_key: sortKey,
    updated_at: 0,
  })
  // The root holds Cherry, Apple, a board (Banana) and a heading promoted
  // to a note (Customers), in that order. Loose is a page's block the root
  // does not hold: a demoted note (docs/tenant-root.md).
  const graph = buildGraphSnapshot(
    [
      node(CORPUS_ROOT_ID, "", "corpus_root"),
      node("c", "Cherry", PAGE_TYPE),
      node("a", "Apple", PAGE_TYPE),
      node("b", "Banana", BOARD_TYPE),
      node("blk_seed", "Seed"),
      node("blk_folder", "Customers", "h1"),
      node("loose", "Loose", PAGE_TYPE),
    ],
    [
      link(CORPUS_ROOT_ID, "c", "a0"),
      link(CORPUS_ROOT_ID, "a", "a1"),
      link(CORPUS_ROOT_ID, "b", "a2"),
      link(CORPUS_ROOT_ID, "blk_folder", "a3"),
      link("a", "blk_seed"),
      link("a", "blk_folder", "a1"),
    ],
  )

  it("lists the root's live children in its order, whatever their type", () => {
    expect(rootChildIds(graph)).toEqual(["c", "a", "b", "blk_folder"])
    // A block the root does not hold is never a row of Root, of a note type
    // or not: there is no fallback to the type.
    expect(rootChildIds(graph)).not.toContain("blk_seed")
    expect(rootChildIds(graph)).not.toContain("loose")
  })

  it("leaves out the notes it is told to (the shared ones)", () => {
    expect(rootChildIds(graph, new Set(["a"]))).toEqual(["c", "b", "blk_folder"])
  })

  it("has no rows without the root's links, whatever the types say", () => {
    const bare = buildGraphSnapshot([node("a", "Apple", PAGE_TYPE)], [])
    expect(rootChildIds(bare)).toEqual([])
  })

  it("drops a root child that is deleted", () => {
    const gone = buildGraphSnapshot(
      [node("c", "Cherry", PAGE_TYPE), { ...node("a", "Apple", PAGE_TYPE), deleted_at: 1 }],
      [link(CORPUS_ROOT_ID, "c", "a0"), link(CORPUS_ROOT_ID, "a", "a1")],
    )
    expect(rootChildIds(gone)).toEqual(["c"])
  })

  it("opens a promoted heading as a page, and keeps it a heading in its note", () => {
    expect(isRootHeld(graph, "blk_folder")).toBe(true)
    expect(opensAsNote(graph, "blk_folder")).toBe(true)
    const view = noteView("blk_folder", graph)
    expect(view?.doc.props?.title).toBe("Customers")
    expect(graph.nodes.get("blk_folder")?.type).toBe("h1")
    expect(noteView("a", graph)?.doc.blocks.blk_folder?.type).toBe("h1")
    // A block the root does not hold opens as a page only by a note type.
    expect(opensAsNote(graph, "blk_seed")).toBe(false)
    expect(noteView("blk_seed", graph)).toBeNull()
  })

  it("walks the corpus root as a note: its rows are the notes, as their own types", () => {
    const { doc, collapsed } = rootView(graph, () => false)
    expect(doc.rootBlockIds).toEqual(["c", "a", "b", "blk_folder"])
    expect(doc.blocks.a.type).toBe(PAGE_TYPE)
    expect(doc.blocks.b.type).toBe(BOARD_TYPE)
    // Closed by the rule, a note row is a row with its blocks folded away.
    expect(doc.blocks.a.children).toEqual(["blk_seed", "blk_folder"])
    expect(doc.blocks.blk_seed).toBeUndefined()
    expect(collapsed).toEqual(new Set(["a"]))
  })

  it("expands a note row to its blocks, as any row", () => {
    const { doc, collapsed } = rootView(graph, (key) => key === "a")
    expect(doc.blocks.blk_seed?.text).toBe("Seed")
    expect(collapsed.has("a")).toBe(false)
  })
})
