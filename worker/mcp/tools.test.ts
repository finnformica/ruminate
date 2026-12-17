import { beforeEach, describe, expect, it } from "vitest"
import { CORPUS_ROOT_ID, childIdsOf, isRootHeld } from "../../src/data/graph"
import { corpusPut } from "../handlers/replica-corpus"
import { loadSnapshot } from "./graph-access"
import { grantFromRow, type Grant, type McpTokenRow } from "./grant"
import { callTool, toolsFor, TOOLS, type ImageAssets } from "./tools"
import { createMcpTestEnv, TEST_IMAGE_LINK_SECRET, type McpTestEnv } from "./test-support"
import { images } from "../handlers/images"
import { IMAGE_LINK_TTL_SECONDS } from "../handlers/image-links"

/**
 * The tools against a REAL engine and the REAL schema, with two tenants and
 * several grants in play.
 *
 * Two things are pinned here. The first is that the tools do what they say —
 * traverse, read, write. The second, and the reason most of these tests
 * exist, is that a grant is a WALL: a scoped token cannot see, name, search,
 * traverse into, edit or delete anything outside its notes, and no argument
 * it can send changes that. Each of those is a separate test because each is
 * a separate way the wall could have a hole in it.
 */

const USER = 7
const OTHER_USER = 8

const grantOf = (overrides: Partial<McpTokenRow>): Grant => {
  const decision = grantFromRow({
    id: "mcp_test",
    user_id: USER,
    name: "Test",
    permissions: "read,write,delete",
    note_ids: null,
    expires_at: null,
    revoked_at: null,
    ...overrides,
  })
  if (!decision.ok) throw new Error("expected a grant")
  return decision.grant
}

/** Run a tool and expect it to succeed, returning its structured data. */
async function run(
  harness: McpTestEnv,
  grant: Grant,
  name: string,
  args: Record<string, unknown> = {},
): Promise<any> {
  const called = await callTool(grant, harness.tenant(grant.userId), name, args)
  if (called.kind !== "result") throw new Error(`unexpected: ${called.message}`)
  if (!called.outcome.ok) throw new Error(`tool failed: ${called.outcome.message}`)
  return called.outcome.data
}

/** Run a tool and expect a tool-execution error, returning the message. */
async function refuse(
  harness: McpTestEnv,
  grant: Grant,
  name: string,
  args: Record<string, unknown> = {},
): Promise<string> {
  const called = await callTool(grant, harness.tenant(grant.userId), name, args)
  if (called.kind === "unknown_tool") return called.message
  if (called.outcome.ok) throw new Error(`expected a refusal, got a result`)
  return called.outcome.message
}

/** The texts of a note's outline blocks, in order. */
async function textsOf(grant: Grant, noteId: string): Promise<string[]> {
  const data = await run(harness, grant, "read_note", { note_id: noteId })
  return data.blocks.map((block: any) => block.text)
}

/** Put ALPHA's outline into its Unassigned section. */
async function orphanAlphaOutline() {
  const heading = (await run(harness, grantOf({}), "list_children", { block_id: ALPHA }))
    .children[0]
  await run(harness, grantOf({}), "unlink_block", { parent_id: ALPHA, block_id: heading.id })
}

let harness: McpTestEnv
const ALPHA = "blk_alpha"
const BETA = "blk_beta"
/** Seeded per-test where a three-level outline is needed. */
const DEEP = "blk_deep"

beforeEach(async () => {
  harness = await createMcpTestEnv()
  await harness.addUser(USER)
  await harness.addUser(OTHER_USER)
  await harness.seedNote(USER, {
    id: ALPHA,
    title: "Alpha",
    markdown: "# Heading\n  - a bullet\n  - [ ] a task #work\n",
    updatedAt: 2000,
  })
  await harness.seedNote(USER, {
    id: BETA,
    title: "Beta",
    markdown: "- beta content #home\n",
    updatedAt: 3000,
  })
})

// -----------------------------------------------------------------------------
// The tool list
// -----------------------------------------------------------------------------

describe("toolsFor", () => {
  it("lists only what the grant permits", () => {
    const names = (grant: Grant) => toolsFor(grant).map((tool) => tool.name)

    expect(names(grantOf({ permissions: "read" }))).not.toContain("create_blocks")
    expect(names(grantOf({ permissions: "read" }))).not.toContain("delete_note")
    expect(names(grantOf({ permissions: "read" }))).toContain("read_note")
    expect(names(grantOf({ permissions: "read,write" }))).toContain("create_blocks")
    expect(names(grantOf({ permissions: "read,write" }))).not.toContain("delete_note")
    expect(names(grantOf({ permissions: "read,write,delete" }))).toContain("delete_note")
  })

  it("lists nothing for a grant with no permissions", () => {
    expect(toolsFor(grantOf({ permissions: "" }))).toEqual([])
  })

  it("lists create_note only for write + every-note scope", () => {
    const names = (grant: Grant) => toolsFor(grant).map((tool) => tool.name)

    expect(names(grantOf({ permissions: "read,write", note_ids: null }))).toContain("create_note")
    expect(
      names(grantOf({ permissions: "read,write", note_ids: JSON.stringify([ALPHA]) })),
    ).not.toContain("create_note")
    // Write and the right scope, but not the permission: still absent.
    expect(names(grantOf({ permissions: "read", note_ids: null }))).not.toContain("create_note")
  })

  it("lists promote_block and demote_block only for write + every-note scope", () => {
    const names = (grant: Grant) => toolsFor(grant).map((tool) => tool.name)
    const every = names(grantOf({ permissions: "read,write", note_ids: null }))
    expect(every).toContain("promote_block")
    expect(every).toContain("demote_block")
    const scoped = names(grantOf({ permissions: "read,write", note_ids: JSON.stringify([ALPHA]) }))
    expect(scoped).not.toContain("promote_block")
    expect(scoped).not.toContain("demote_block")
  })

  it("keeps a stable order, as the spec asks", () => {
    const grant = grantOf({})
    expect(toolsFor(grant).map((t) => t.name)).toEqual(TOOLS.map((t) => t.name))
  })
})

// -----------------------------------------------------------------------------
// Reads and traversal
// -----------------------------------------------------------------------------

describe("list_notes", () => {
  it("lists the tenant's notes, most recently updated first", async () => {
    const data = await run(harness, grantOf({}), "list_notes")
    expect(data.notes.map((note: any) => note.id)).toEqual([BETA, ALPHA])
    expect(data.notes[1].title).toBe("Alpha")
  })

  it("surfaces task counts read off the blocks, as the app does", async () => {
    const data = await run(harness, grantOf({}), "list_notes")
    const alpha = data.notes.find((note: any) => note.id === ALPHA)
    expect(alpha.openTaskCount).toBe(1)
  })

  it("lists the blocks the root holds, whatever their type, and nothing else", async () => {
    // A heading promoted to a note (docs/tenant-root.md): still an h1, still
    // a row in Alpha, and held by the root. A note-typed block the root does
    // not hold (a demoted note) is not a note.
    await corpusPut(
      harness.tenant(USER),
      {
        nodes: [
          { id: "blk_folder", type: "h1", text: "Customers", props: null, updated_at: 4000 },
          { id: "blk_loose", type: "note", text: "Loose", props: null, updated_at: 4000 },
        ],
        links: [
          {
            source_id: ALPHA,
            destination_id: "blk_folder",
            kind: "child",
            sort_key: "a9",
            updated_at: 4000,
          },
          {
            source_id: CORPUS_ROOT_ID,
            destination_id: "blk_folder",
            kind: "child",
            sort_key: "b0",
            updated_at: 4000,
          },
        ],
      },
      4000,
    )
    const data = await run(harness, grantOf({}), "list_notes")
    expect(data.notes.map((note: any) => note.id).sort()).toEqual(
      [ALPHA, BETA, "blk_folder"].sort(),
    )
    expect(data.notes.find((note: any) => note.id === "blk_folder").title).toBe("Customers")
    const read = await run(harness, grantOf({}), "read_note", { note_id: "blk_folder" })
    expect(read.title).toBe("Customers")
    expect(await refuse(harness, grantOf({}), "read_note", { note_id: "blk_loose" })).toBeTruthy()
  })

  it("filters by note type", async () => {
    const grant = grantOf({})
    expect((await run(harness, grant, "list_notes", { type: "note" })).notes).toHaveLength(2)
    expect((await run(harness, grant, "list_notes", { type: "daily" })).notes).toHaveLength(0)
  })

  it("does not take a text query — that is `search`'s job", async () => {
    // `query` used to match only a note's title and its first 20 words, so a
    // term further down the note silently returned nothing. Better to have no
    // filter than a filter that lies.
    const tool = TOOLS.find((entry) => entry.name === "list_notes")
    const props = (tool?.inputSchema as { properties: Record<string, unknown> }).properties
    expect(Object.keys(props)).not.toContain("query")
  })

  it("pages with a cursor", async () => {
    const first = await run(harness, grantOf({}), "list_notes", { limit: 1 })
    expect(first.notes).toHaveLength(1)
    expect(first.nextCursor).toBe("1")

    const second = await run(harness, grantOf({}), "list_notes", {
      limit: 1,
      cursor: first.nextCursor,
    })
    expect(second.notes[0].id).toBe(ALPHA)
    expect(second.nextCursor).toBeNull()
  })

  it("refuses a cursor it did not issue", async () => {
    expect(await refuse(harness, grantOf({}), "list_notes", { cursor: "../../etc" })).toMatch(
      /cursor/,
    )
  })
})

describe("read_note", () => {
  it("returns the note's blocks as stored rows, not markdown", async () => {
    const data = await run(harness, grantOf({}), "read_note", {
      note_id: ALPHA,
      include: ["counts"],
    })

    expect(data).not.toHaveProperty("markdown")
    expect(data.title).toBe("Alpha")
    expect(data.blockCount).toBe(3)

    const heading = data.blocks.find((block: any) => block.type === "h1")
    expect(heading.text).toBe("Heading")
    expect(heading.depth).toBe(0)
    expect(heading.childIds).toHaveLength(2)
    expect(heading.updatedAt).toBeGreaterThan(0)
  })

  it("carries each block's stored type and metadata", async () => {
    const data = await run(harness, grantOf({}), "read_note", { note_id: ALPHA })
    const types = data.blocks.map((block: any) => block.type)

    // The stored types, not rendered markers.
    expect(types).toContain("h1")
    expect(types).toContain("ul")
    expect(types).toContain("todo")
  })

  it("omits empty fields rather than sending null", async () => {
    const data = await run(harness, grantOf({}), "read_note", { note_id: BETA })
    const block = data.blocks[0]

    expect(block).not.toHaveProperty("props")
    expect(block).not.toHaveProperty("childIds")
    // A block carries no home note (docs/tenant-root.md, step 3).
    expect(block).not.toHaveProperty("writtenInNoteId")
  })

  it("reads only the top levels when asked, and says where it stopped", async () => {
    const shallow = await run(harness, grantOf({}), "read_note", {
      note_id: ALPHA,
      depth: 1,
      include: ["counts"],
    })

    expect(shallow.blocks).toHaveLength(1)
    expect(shallow.blocks[0].hasMoreChildren).toBe(true)
    expect(shallow.truncated).toBe(true)
    // Asked for, so still reported: the agent knows what it has not seen.
    expect(shallow.blockCount).toBe(3)
  })

  it("defaults to the top levels, not the whole note", async () => {
    // A note three levels deep, which the default depth cannot cover.
    await harness.seedNote(USER, { id: DEEP, markdown: "# One\n  - two\n    - three\n" })

    const shallow = await run(harness, grantOf({}), "read_note", {
      note_id: DEEP,
      include: ["counts"],
    })
    expect(shallow.blocks).toHaveLength(2)
    expect(shallow.truncated).toBe(true)
    expect(shallow.blockCount).toBe(3)
    // And it says exactly where the rest is.
    expect(shallow.blocks[1].hasMoreChildren).toBe(true)
  })

  it("reads the whole note when asked with depth 0", async () => {
    await harness.seedNote(USER, { id: DEEP, markdown: "# One\n  - two\n    - three\n" })

    const full = await run(harness, grantOf({}), "read_note", { note_id: DEEP, depth: 0 })
    expect(full.blocks).toHaveLength(3)
    expect(full.truncated).toBe(false)
  })

  it("is not truncated when the depth covers the whole note", async () => {
    const full = await run(harness, grantOf({}), "read_note", { note_id: ALPHA, depth: 5 })
    expect(full.truncated).toBe(false)
    expect(full.blocks).toHaveLength(3)
  })

  it("refuses a note that does not exist", async () => {
    expect(await refuse(harness, grantOf({}), "read_note", { note_id: "nope" })).toMatch(
      /No such note/,
    )
  })

  it("refuses a note id that is really a block id", async () => {
    const children = await run(harness, grantOf({}), "list_children", { block_id: ALPHA })
    expect(
      await refuse(harness, grantOf({}), "read_note", { note_id: children.children[0].id }),
    ).toMatch(/No such note/)
  })
})

describe("traversal", () => {
  it("walks down from a note through list_children", async () => {
    const grant = grantOf({})
    const roots = await run(harness, grant, "list_children", { block_id: ALPHA })
    expect(roots.children.map((child: any) => child.type)).toEqual(["h1"])

    const heading = roots.children[0]
    const beneath = await run(harness, grant, "list_children", { block_id: heading.id })
    expect(beneath.children.map((child: any) => child.text)).toEqual(["a bullet", "a task #work"])
  })

  it("pulls several levels at once with depth, tagging each block's level", async () => {
    const data = await run(harness, grantOf({}), "list_children", { block_id: ALPHA, depth: 2 })

    expect(data.children).toHaveLength(3)
    expect(data.children[0].depth).toBe(0)
    expect(data.children[1].depth).toBe(1)
    expect(data.directChildCount).toBe(1)
    expect(data.truncated).toBe(false)
  })

  it("walks up from a block through list_parents, back to its note", async () => {
    const grant = grantOf({})
    const heading = (await run(harness, grant, "list_children", { block_id: ALPHA })).children[0]
    const bullet = (await run(harness, grant, "list_children", { block_id: heading.id }))
      .children[0]

    const parents = await run(harness, grant, "list_parents", { block_id: bullet.id })
    expect(parents.parents.map((parent: any) => parent.id)).toEqual([heading.id])
    expect(parents.noteIds).toEqual([ALPHA])
    expect(parents.notes[0].title).toBe("Alpha")
  })

  it("describes a single block with get_block", async () => {
    const grant = grantOf({})
    const heading = (await run(harness, grant, "list_children", { block_id: ALPHA })).children[0]

    const block = await run(harness, grant, "get_block", { block_id: heading.id })
    expect(block.type).toBe("h1")
    expect(block.text).toBe("Heading")
    expect(block.childIds).toHaveLength(2)
    expect(block.parentIds).toEqual([ALPHA])
    expect(block.noteIds).toEqual([ALPHA])
    expect(block).not.toHaveProperty("writtenInNoteId")
  })

  it("treats a note as a block too: a plain page is a `text` block the root holds", async () => {
    const block = await run(harness, grantOf({}), "get_block", { block_id: ALPHA })
    expect(block.type).toBe("text")
    expect(block.text).toBe("Alpha")
    expect(block.parentIds).toEqual([CORPUS_ROOT_ID])
  })
})

describe("search", () => {
  it("finds a block by its words and names the note it is in", async () => {
    const data = await run(harness, grantOf({}), "search", { query: "bullet" })
    expect(data.hits).toHaveLength(1)
    expect(data.hits[0].noteId).toBe(ALPHA)
    expect(data.hits[0].noteTitle).toBe("Alpha")
    // The heading it sits under — where an agent walks in.
    expect(data.hits[0].section).toBe("Heading")
  })

  it("is case-insensitive and never matches a note node", async () => {
    expect((await run(harness, grantOf({}), "search", { query: "BULLET" })).hits).toHaveLength(1)
    // "Alpha" is the note's own text, and a note is not a block hit.
    expect((await run(harness, grantOf({}), "search", { query: "Alpha" })).hits).toHaveLength(0)
  })

  it("takes the app's query language: a qualifier FILTERS, free text matches", async () => {
    const grant = grantOf({})
    // `type:` with a block-type value resolves at block granularity.
    const todos = await run(harness, grant, "search", { query: "type:todo" })
    expect(todos.hits.map((hit: any) => hit.text)).toEqual(["a task #work"])
    // `in:` scopes to a note, by name.
    const scoped = await run(harness, grant, "search", { query: 'in:"Beta"' })
    expect(scoped.hits.length).toBeGreaterThan(0)
    expect(scoped.hits.every((hit: any) => hit.noteId === BETA)).toBe(true)
  })

  it("a note-scoped grant searches only its notes", async () => {
    // A word from BETA and a word from ALPHA: only BETA's may come back.
    const data = await run(harness, grantOf({ note_ids: JSON.stringify([BETA]) }), "search", {
      query: "content",
    })
    expect(
      (
        await run(harness, grantOf({ note_ids: JSON.stringify([BETA]) }), "search", {
          query: "bullet",
        })
      ).hits,
    ).toHaveLength(0)
    expect(data.hits.length).toBeGreaterThan(0)
    expect(data.hits.every((hit: any) => hit.noteId === BETA)).toBe(true)
  })
})

// -----------------------------------------------------------------------------
// Bounds
// -----------------------------------------------------------------------------

/**
 * Nothing this server returns is unbounded, and nothing it cuts is cut
 * silently: every collection has a `limit`, and every one an agent could
 * legitimately want the rest of has a `cursor` — the same opaque digit-string
 * offset on every tool, refused if it was not issued by a previous call. The
 * one place a cursor would make no sense (a point read's embedded id lists)
 * says which tool to call instead.
 */
describe("every collection is bounded", () => {
  /** A block with more children than any one response will embed. */
  async function wideBlock(count: number): Promise<string> {
    const blocks = Array.from({ length: count }, (_, at) => ({ text: `row ${at}` }))
    await run(harness, grantOf({}), "create_blocks", { parent_id: BETA, blocks })
    return BETA
  }

  it("pages `search` with a cursor", async () => {
    const grant = grantOf({})
    const first = await run(harness, grant, "search", { query: "a", limit: 1 })
    expect(first.hits).toHaveLength(1)
    expect(first.total).toBeGreaterThan(1)
    expect(first.nextCursor).toBe("1")

    const second = await run(harness, grant, "search", {
      query: "a",
      limit: 1,
      cursor: first.nextCursor,
    })
    expect(second.hits[0].id).not.toBe(first.hits[0].id)
  })

  it("pages `list_children` with a cursor rather than cutting with no recourse", async () => {
    const grant = grantOf({})
    const first = await run(harness, grant, "list_children", {
      block_id: ALPHA,
      depth: 2,
      limit: 1,
    })
    expect(first.children).toHaveLength(1)
    expect(first.total).toBe(3)
    expect(first.truncated).toBe(true)
    expect(first.nextCursor).toBe("1")

    const rest = await run(harness, grant, "list_children", {
      block_id: ALPHA,
      depth: 2,
      limit: 50,
      cursor: first.nextCursor,
    })
    expect(rest.children).toHaveLength(2)
    expect(rest.nextCursor).toBeNull()
  })

  it("bounds and pages `list_parents`", async () => {
    const grant = grantOf({})
    const heading = (await run(harness, grant, "list_children", { block_id: ALPHA })).children[0]
    const data = await run(harness, grant, "list_parents", { block_id: heading.id, limit: 1 })
    expect(data.parents).toHaveLength(1)
    expect(data.parentCount).toBe(1)
    expect(data.noteCount).toBe(1)
    expect(data.nextCursor).toBeNull()
  })

  it("caps the ids a `get_block` embeds, and says where the rest are", async () => {
    // A point read has no cursor, so it must steer instead of cutting
    // silently: the counts are true and the text names the tool that pages.
    const id = await wideBlock(60)
    const called = await callTool(grantOf({}), harness.tenant(USER), "get_block", { block_id: id })
    if (called.kind !== "result" || !called.outcome.ok) throw new Error("get_block failed")
    const data = called.outcome.data as any

    expect(data.childIds).toHaveLength(50)
    expect(data.childCount).toBe(61)
    expect(data.hasMoreChildren).toBe(true)
    expect(called.outcome.text).toMatch(/list_children/)

    // And the tool it points at really does return the rest.
    const rest = await run(harness, grantOf({}), "list_children", {
      block_id: id,
      limit: 200,
      cursor: "50",
    })
    expect(rest.children).toHaveLength(11)
  })

  it("bounds `read_note` by count as well as by depth", async () => {
    // `depth` is a structural bound: a note 500 rows WIDE is still enormous
    // one level down, so there is a cardinal bound too — and `blockCount`
    // keeps reporting the note's true size through both.
    const id = await wideBlock(60)
    const first = await run(harness, grantOf({}), "read_note", {
      note_id: id,
      depth: 0,
      limit: 10,
      include: ["counts"],
    })
    expect(first.blocks).toHaveLength(10)
    expect(first.blockCount).toBe(61)
    expect(first.truncated).toBe(true)
    expect(first.nextCursor).toBe("10")

    const later = await run(harness, grantOf({}), "read_note", {
      note_id: id,
      depth: 0,
      limit: 200,
      cursor: first.nextCursor,
    })
    expect(later.blocks).toHaveLength(51)
    expect(later.nextCursor).toBeNull()
  })

  it("pages a note's Unassigned section in the same sequence as its outline", async () => {
    await orphanAlphaOutline()
    const basket = { include: ["unassigned"] }
    const whole = await run(harness, grantOf({}), "read_note", {
      note_id: ALPHA,
      depth: 0,
      ...basket,
    })
    expect(whole.blocks).toEqual([])
    expect(whole.unassignedCount).toBe(3)

    const first = await run(harness, grantOf({}), "read_note", {
      note_id: ALPHA,
      depth: 0,
      limit: 1,
      ...basket,
    })
    expect(first.unassigned).toHaveLength(1)
    expect(first.nextCursor).toBe("1")

    const rest = await run(harness, grantOf({}), "read_note", {
      note_id: ALPHA,
      depth: 0,
      limit: 50,
      cursor: first.nextCursor,
      ...basket,
    })
    expect(rest.unassigned).toHaveLength(2)
    expect(rest.nextCursor).toBeNull()
  })

  it("refuses a cursor it did not issue, on every tool that takes one", async () => {
    const grant = grantOf({})
    const calls: [string, Record<string, unknown>][] = [
      ["list_notes", { cursor: "../../etc" }],
      ["search", { query: "a", cursor: "../../etc" }],
      ["list_children", { block_id: ALPHA, cursor: "../../etc" }],
      ["list_parents", { block_id: ALPHA, cursor: "../../etc" }],
      ["read_note", { note_id: ALPHA, cursor: "../../etc" }],
    ]
    for (const [name, args] of calls) {
      expect(await refuse(harness, grant, name, args), name).toMatch(/cursor/)
    }
  })

  it("caps `depth` rather than walking however deep it is asked to", async () => {
    // A depth-bounded read is a recursive walk, and the graph can hold a loop.
    const tool = TOOLS.find((entry) => entry.name === "list_children")
    const schema = tool?.inputSchema as { properties: { depth: { maximum: number } } }
    expect(schema.properties.depth.maximum).toBe(32)
  })
})

// -----------------------------------------------------------------------------
// The Unassigned basket
// -----------------------------------------------------------------------------

describe("unassigned blocks", () => {
  /** Unlink ALPHA's only top-level row, which parks the heading and its
   * children in the one Unassigned basket — the app's never-lose-work rule:
   * nothing is deleted, it just falls out of reach. */
  async function orphanAlpha() {
    const heading = (await run(harness, grantOf({}), "list_children", { block_id: ALPHA }))
      .children[0]
    await run(harness, grantOf({}), "unlink_block", { parent_id: ALPHA, block_id: heading.id })
    return heading
  }

  /** The basket is not free — it is a question about every block in the
   * corpus, not about the blocks the outline returned — so it is asked for.
   * Every read below asks. */
  const basket = { include: ["unassigned"] }

  it("is not returned unless it is asked for", async () => {
    // It is the one opt-in part that LOOKS like it should be free: usually
    // empty, always small. But learning that it is empty means looking at
    // every block written in the note.
    const data = await run(harness, grantOf({}), "read_note", { note_id: ALPHA })
    expect(data).not.toHaveProperty("unassigned")
    expect(data).not.toHaveProperty("unassignedCount")
  })

  it("is empty for a note whose blocks are all in its outline", async () => {
    const data = await run(harness, grantOf({}), "read_note", { note_id: ALPHA, ...basket })
    expect(data.unassigned).toEqual([])
  })

  it("reports a block that fell out of the outline, as a row", async () => {
    const heading = await orphanAlpha()
    const data = await run(harness, grantOf({}), "read_note", { note_id: ALPHA, ...basket })

    expect(data.unassigned.map((block: any) => block.id)).toContain(heading.id)
    expect(data.unassigned[0].text).toBe("Heading")
  })

  it("carries what the orphaned block still holds", async () => {
    await orphanAlpha()
    const data = await run(harness, grantOf({}), "read_note", { note_id: ALPHA, ...basket })
    const texts = data.unassigned.map((block: any) => block.text)

    expect(texts).toContain("a bullet")
    expect(texts).toContain("a task #work")
  })

  it("keeps them out of the note's outline", async () => {
    await orphanAlpha()
    const data = await run(harness, grantOf({}), "read_note", { note_id: ALPHA, ...basket })

    expect(data.blocks).toEqual([])
  })

  it("is the one basket, the same whatever note is read", async () => {
    const heading = await orphanAlpha()
    const fromBeta = (await run(harness, grantOf({}), "read_note", { note_id: BETA, ...basket }))
      .unassigned
    expect(fromBeta.map((block: any) => block.id)).toContain(heading.id)
  })

  it("holds a demoted note that nothing else holds", async () => {
    await run(harness, grantOf({}), "demote_block", { block_id: BETA })
    const data = await run(harness, grantOf({}), "read_note", { note_id: ALPHA, ...basket })
    expect(data.unassigned.map((block: any) => block.id)).toContain(BETA)
  })

  it("stops reporting a block once it is linked back into the outline", async () => {
    const heading = await orphanAlpha()
    await run(harness, grantOf({}), "link_block", { parent_id: ALPHA, block_id: heading.id })

    const data = await run(harness, grantOf({}), "read_note", { note_id: ALPHA, ...basket })
    expect(data.unassigned).toEqual([])
    expect(data.blocks.map((block: any) => block.id)).toContain(heading.id)
  })
})

describe("note scope", () => {
  const scoped = () => grantOf({ note_ids: `["${ALPHA}"]` })

  it("lists only the notes it names", async () => {
    const data = await run(harness, scoped(), "list_notes")
    expect(data.notes.map((note: any) => note.id)).toEqual([ALPHA])
  })

  it("cannot read a note outside the scope, even by naming it exactly", async () => {
    expect(await refuse(harness, scoped(), "read_note", { note_id: BETA })).toMatch(/No such note/)
  })

  it("cannot search into a note outside the scope", async () => {
    const data = await run(harness, scoped(), "search", { query: "beta" })
    expect(data.hits).toEqual([])
  })

  it("cannot traverse into a block of a note outside the scope", async () => {
    // Find a real block id from the unrestricted view, then present it to the
    // scoped grant — the exact move a prompt-injected agent would make.
    const outside = (await run(harness, grantOf({}), "list_children", { block_id: BETA }))
      .children[0]

    expect(await refuse(harness, scoped(), "get_block", { block_id: outside.id })).toMatch(
      /No such block/,
    )
    expect(await refuse(harness, scoped(), "list_children", { block_id: outside.id })).toMatch(
      /No such block/,
    )
    expect(await refuse(harness, scoped(), "list_parents", { block_id: outside.id })).toMatch(
      /No such block/,
    )
  })

  it("cannot add to, retitle or delete a note outside the scope", async () => {
    expect(
      await refuse(harness, scoped(), "create_blocks", {
        parent_id: BETA,
        blocks: [{ text: "hijacked" }],
      }),
    ).toMatch(/No such block/)
    expect(
      await refuse(harness, scoped(), "set_note_title", { note_id: BETA, title: "hijacked" }),
    ).toMatch(/No such note/)
    expect(await refuse(harness, scoped(), "delete_note", { note_id: BETA })).toMatch(
      /No such note/,
    )

    // And the note is genuinely untouched.
    expect(await textsOf(grantOf({}), BETA)).toContain("beta content #home")
  })

  it("sees none of the Unassigned basket: it is the root's, not the note's", async () => {
    // Unlink the heading, which leaves it and its children out of reach of
    // every note: in the one basket beneath the notes page.
    const heading = (await run(harness, grantOf({}), "list_children", { block_id: ALPHA }))
      .children[0]
    const beneath = (await run(harness, grantOf({}), "list_children", { block_id: heading.id }))
      .children[0]
    await run(harness, grantOf({}), "unlink_block", { parent_id: ALPHA, block_id: heading.id })

    expect(await refuse(harness, scoped(), "get_block", { block_id: heading.id })).toMatch(
      /No such block/,
    )
    expect(await refuse(harness, scoped(), "get_block", { block_id: beneath.id })).toMatch(
      /No such block/,
    )
    const read = await run(harness, scoped(), "read_note", {
      note_id: ALPHA,
      include: ["unassigned"],
    })
    expect(read.unassigned).toEqual([])
  })

  it("does not let the basket widen the scope to another note", async () => {
    const outside = (await run(harness, grantOf({}), "list_children", { block_id: BETA }))
      .children[0]
    await orphanAlphaOutline()

    expect(await refuse(harness, scoped(), "get_block", { block_id: outside.id })).toMatch(
      /No such block/,
    )
  })

  it("is a grant over NOTHING when its scope names a note that does not exist", async () => {
    const ghost = grantOf({ note_ids: '["blk_ghost"]' })
    expect((await run(harness, ghost, "list_notes")).notes).toEqual([])
    expect(await refuse(harness, ghost, "read_note", { note_id: ALPHA })).toMatch(/No such note/)
  })

  it("is a grant over NOTHING when its stored scope was malformed", async () => {
    const broken = grantOf({ note_ids: "not json at all" })
    expect((await run(harness, broken, "list_notes")).notes).toEqual([])
  })
})

// -----------------------------------------------------------------------------
// The wall: permissions
// -----------------------------------------------------------------------------

describe("permissions", () => {
  it("refuses a write tool to a read-only grant, as a protocol error", async () => {
    const called = await callTool(
      grantOf({ permissions: "read" }),
      harness.tenant(USER),
      "create_blocks",
      { parent_id: ALPHA, blocks: [{ text: "rewritten" }] },
    )
    expect(called.kind).toBe("unknown_tool")
    if (called.kind === "unknown_tool") expect(called.message).toMatch(/'write' permission/)
  })

  it("refuses delete_note to a read+write grant", async () => {
    const called = await callTool(
      grantOf({ permissions: "read,write" }),
      harness.tenant(USER),
      "delete_note",
      { note_id: ALPHA },
    )
    expect(called.kind).toBe("unknown_tool")
    if (called.kind === "unknown_tool") expect(called.message).toMatch(/'delete' permission/)
  })

  it("leaves the note untouched when a write is refused", async () => {
    await callTool(grantOf({ permissions: "read" }), harness.tenant(USER), "create_blocks", {
      parent_id: ALPHA,
      blocks: [{ text: "rewritten" }],
    })
    expect(await textsOf(grantOf({}), ALPHA)).not.toContain("rewritten")
  })

  it("refuses even reads to a grant with no permissions", async () => {
    const called = await callTool(
      grantOf({ permissions: "" }),
      harness.tenant(USER),
      "list_notes",
      {},
    )
    expect(called.kind).toBe("unknown_tool")
  })

  it("refuses create_note to a scoped write grant, naming the scope not the verb", async () => {
    const called = await callTool(
      grantOf({ permissions: "read,write", note_ids: JSON.stringify([ALPHA]) }),
      harness.tenant(USER),
      "create_note",
      { title: "Hijacked" },
    )
    expect(called.kind).toBe("unknown_tool")
    if (called.kind === "unknown_tool") {
      expect(called.message).not.toMatch(/permission/)
      expect(called.message).toMatch(/every note/)
    }
    expect(
      (await run(harness, grantOf({}), "list_notes")).notes.map((n: any) => n.title),
    ).not.toContain("Hijacked")
  })
})

// -----------------------------------------------------------------------------
// The wall: tenancy
// -----------------------------------------------------------------------------

describe("tenancy", () => {
  it("never shows one user's notes to another's grant", async () => {
    await harness.seedNote(OTHER_USER, { id: "blk_secret", title: "Secret", markdown: "- private" })

    const mine = await run(harness, grantOf({}), "list_notes")
    expect(mine.notes.map((note: any) => note.id)).not.toContain("blk_secret")

    expect(await refuse(harness, grantOf({}), "read_note", { note_id: "blk_secret" })).toMatch(
      /No such note/,
    )
    expect((await run(harness, grantOf({}), "search", { query: "private" })).hits).toEqual([])
  })
})

// -----------------------------------------------------------------------------
// Writes
// -----------------------------------------------------------------------------

describe("create_note", () => {
  it("creates a note that list_notes then returns", async () => {
    const data = await run(harness, grantOf({}), "create_note", { title: "Gamma" })
    expect(data.note.title).toBe("Gamma")
    expect(data.note.type).toBe("note")

    const notes = (await run(harness, grantOf({}), "list_notes")).notes
    const found = notes.find((note: any) => note.id === data.noteId)
    expect(found).toBeDefined()
    expect(found.title).toBe("Gamma")
  })

  it("writes the root link for the note it creates, last in the root's order", async () => {
    const data = await run(harness, grantOf({}), "create_note", { title: "Gamma" })
    const snapshot = await loadSnapshot(harness.tenant(USER))
    expect(isRootHeld(snapshot, data.noteId)).toBe(true)
    expect(childIdsOf(snapshot, CORPUS_ROOT_ID)).toEqual([ALPHA, BETA, data.noteId])
  })

  it("defaults to a plain note: a `text` block the root holds", async () => {
    const data = await run(harness, grantOf({}), "create_note", { title: "Gamma" })
    expect(data.note.type).toBe("note")
    const snapshot = await loadSnapshot(harness.tenant(USER))
    expect(snapshot.nodes.get(data.noteId)?.type).toBe("text")
    expect(snapshot.nodes.get(data.noteId)).not.toHaveProperty("notes_id")
  })

  it("makes a board or a tracker when `type` says so", async () => {
    const board = await run(harness, grantOf({}), "create_note", {
      title: "Board",
      type: "board",
    })
    expect(board.note.type).toBe("board")
    const tracker = await run(harness, grantOf({}), "create_note", {
      title: "Tracker",
      type: "tracker",
    })
    expect(tracker.note.type).toBe("tracker")
    // Each held once by the root, last.
    const snapshot = await loadSnapshot(harness.tenant(USER))
    expect(childIdsOf(snapshot, CORPUS_ROOT_ID)).toEqual([
      ALPHA,
      BETA,
      board.noteId,
      tracker.noteId,
    ])
  })

  it("adds blocks to the new note in the same call", async () => {
    const data = await run(harness, grantOf({}), "create_note", {
      title: "Gamma",
      blocks: [{ type: "h1", text: "Heading", children: [{ text: "under it" }] }],
    })
    const note = await run(harness, grantOf({}), "read_note", { note_id: data.noteId, depth: 0 })
    expect(note.blocks.map((block: any) => block.text)).toEqual(["Heading", "under it"])
    expect(note.blocks.find((block: any) => block.text === "under it").depth).toBe(1)
  })

  it("refuses more blocks than the per-call limit", async () => {
    const many = Array.from({ length: 201 }, (_, i) => ({ text: `b${i}` }))
    expect(
      await refuse(harness, grantOf({}), "create_note", { title: "Gamma", blocks: many }),
    ).toMatch(/More than 200/)
  })

  it("requires a non-empty title, trimmed", async () => {
    expect(await refuse(harness, grantOf({}), "create_note", { title: "" })).toMatch(/non-empty/)
    expect(await refuse(harness, grantOf({}), "create_note", { title: "   " })).toMatch(/non-empty/)
  })

  it("trims the title it stores", async () => {
    const data = await run(harness, grantOf({}), "create_note", { title: "  Gamma  " })
    expect(data.note.title).toBe("Gamma")
  })

  it("writes through the same MCP provenance every write tool uses", async () => {
    const data = await run(harness, grantOf({}), "create_note", { title: "Gamma" })
    const origins = await harness
      .tenant(USER)
      .exec("SELECT DISTINCT origin FROM events_log WHERE user_id = :tenant AND entity_id = ?1", [
        data.noteId,
      ])
    expect(origins).toEqual([{ origin: "mcp" }])
  })
})

describe("create_blocks", () => {
  it("adds a block to the end of a note", async () => {
    await run(harness, grantOf({}), "create_blocks", {
      parent_id: BETA,
      blocks: [{ text: "appended" }],
    })
    expect(await textsOf(grantOf({}), BETA)).toEqual(["beta content #home", "appended"])
  })

  it("keeps every existing block id — it only adds", async () => {
    const before = await run(harness, grantOf({}), "read_note", { note_id: BETA })
    await run(harness, grantOf({}), "create_blocks", {
      parent_id: BETA,
      blocks: [{ text: "more" }],
    })
    const after = await run(harness, grantOf({}), "read_note", {
      note_id: BETA,
      include: ["unassigned"],
    })

    for (const id of before.rootBlockIds) expect(after.rootBlockIds).toContain(id)
    expect(after.unassigned).toEqual([])
  })

  it("honours index, and appends when it is omitted", async () => {
    await run(harness, grantOf({}), "create_blocks", {
      parent_id: BETA,
      blocks: [{ text: "first" }],
      index: 0,
    })
    expect(await textsOf(grantOf({}), BETA)).toEqual(["first", "beta content #home"])
  })

  it("adds several in the order given", async () => {
    await run(harness, grantOf({}), "create_blocks", {
      parent_id: BETA,
      blocks: [{ text: "one" }, { text: "two" }, { text: "three" }],
    })
    expect(await textsOf(grantOf({}), BETA)).toEqual(["beta content #home", "one", "two", "three"])
  })

  it("nests children in one call", async () => {
    const data = await run(harness, grantOf({}), "create_blocks", {
      parent_id: BETA,
      blocks: [{ type: "h1", text: "Heading", children: [{ type: "ul", text: "under it" }] }],
    })
    expect(data.created).toBe(2)

    const note = await run(harness, grantOf({}), "read_note", { note_id: BETA, depth: 0 })
    const heading = note.blocks.find((block: any) => block.text === "Heading")
    expect(heading.type).toBe("h1")
    expect(heading.childIds).toHaveLength(1)
    expect(note.blocks.find((block: any) => block.text === "under it").depth).toBe(1)
  })

  it("stores the block's type and metadata as given", async () => {
    await run(harness, grantOf({}), "create_blocks", {
      parent_id: BETA,
      blocks: [{ type: "todo", text: "a task", props: { flagged: true } }],
    })
    const note = await run(harness, grantOf({}), "read_note", { note_id: BETA })
    const task = note.blocks.find((block: any) => block.text === "a task")
    expect(task.type).toBe("todo")
    expect(task.props).toEqual({ flagged: true })
  })

  it("update_block changes one metadata key at a time with set_props and unset_props", async () => {
    await run(harness, grantOf({}), "create_blocks", {
      parent_id: BETA,
      blocks: [{ type: "image", text: "pic", props: { align: "left", size: 40, custom: 1 } }],
    })
    const pic = (await run(harness, grantOf({}), "read_note", { note_id: BETA })).blocks.find(
      (block: any) => block.text === "pic",
    )
    // One key set: the others stay as they were.
    await run(harness, grantOf({}), "update_block", { block_id: pic.id, set_props: { size: 60 } })
    let block = await run(harness, grantOf({}), "get_block", { block_id: pic.id })
    expect(block.props).toEqual({ align: "left", size: 60, custom: 1 })
    // One key removed, one set, in one call.
    await run(harness, grantOf({}), "update_block", {
      block_id: pic.id,
      set_props: { align: "right" },
      unset_props: ["custom"],
    })
    block = await run(harness, grantOf({}), "get_block", { block_id: pic.id })
    expect(block.props).toEqual({ align: "right", size: 60 })
    // The change is recorded per key: only the keys named became events.
    const keys = await harness
      .tenant(USER)
      .exec(
        "SELECT action, key, value FROM events_log WHERE user_id = :tenant AND entity_id = ?1 " +
          "AND key LIKE 'props.%' ORDER BY seq",
        [pic.id],
      )
    expect(keys.slice(-3)).toEqual([
      { action: "set", key: "props.size", value: "60" },
      { action: "set", key: "props.align", value: '"right"' },
      { action: "unset", key: "props.custom", value: "null" },
    ])
    // A key that is not one, or a known key of the wrong shape, is refused.
    expect(
      await refuse(harness, grantOf({}), "update_block", {
        block_id: pic.id,
        set_props: { "bad key": 1 },
      }),
    ).toMatch(/Metadata refused/)
    expect(
      await refuse(harness, grantOf({}), "update_block", {
        block_id: pic.id,
        set_props: { align: "middle" },
      }),
    ).toMatch(/Metadata refused/)
  })

  it("writes no home note on a new block", async () => {
    const data = await run(harness, grantOf({}), "create_blocks", {
      parent_id: BETA,
      blocks: [{ text: "fresh" }],
    })
    const block = await run(harness, grantOf({}), "get_block", { block_id: data.blockIds[0] })
    expect(block).not.toHaveProperty("writtenInNoteId")
    const snapshot = await loadSnapshot(harness.tenant(USER))
    expect(snapshot.nodes.get(data.blockIds[0])).not.toHaveProperty("notes_id")
  })

  it("adds under any block, one in the Unassigned basket too", async () => {
    const heading = (await run(harness, grantOf({}), "list_children", { block_id: ALPHA }))
      .children[0]
    await run(harness, grantOf({}), "unlink_block", { parent_id: ALPHA, block_id: heading.id })
    const data = await run(harness, grantOf({}), "create_blocks", {
      parent_id: heading.id,
      blocks: [{ text: "nested" }],
    })
    expect(
      (await run(harness, grantOf({}), "list_children", { block_id: heading.id })).children,
    ).toContainEqual(expect.objectContaining({ id: data.blockIds[0] }))
  })

  it("refuses a malformed block, naming the one that is wrong", async () => {
    expect(
      await refuse(harness, grantOf({}), "create_blocks", { parent_id: BETA, blocks: [] }),
    ).toMatch(/non-empty array/)
    expect(
      await refuse(harness, grantOf({}), "create_blocks", {
        parent_id: BETA,
        blocks: [{ text: "ok" }, { type: "ul" }],
      }),
    ).toMatch(/blocks\[1\]\.text/)
    expect(
      await refuse(harness, grantOf({}), "create_blocks", {
        parent_id: BETA,
        blocks: [{ text: "ok", type: "banana" }],
      }),
    ).toMatch(/unknown block type/)
  })

  it("refuses to create a note-typed block", async () => {
    expect(
      await refuse(harness, grantOf({}), "create_blocks", {
        parent_id: BETA,
        blocks: [{ text: "sneaky", type: "note" }],
      }),
    ).toMatch(/unknown block type/)
  })

  it("refuses more blocks than the per-call limit", async () => {
    const many = Array.from({ length: 201 }, (_, i) => ({ text: `b${i}` }))
    expect(
      await refuse(harness, grantOf({}), "create_blocks", { parent_id: BETA, blocks: many }),
    ).toMatch(/More than 200/)
  })
})

describe("set_note_title", () => {
  it("retitles a note", async () => {
    await run(harness, grantOf({}), "set_note_title", { note_id: BETA, title: "Renamed" })
    expect((await run(harness, grantOf({}), "read_note", { note_id: BETA })).title).toBe("Renamed")
  })

  it("clears a title back to untitled", async () => {
    await run(harness, grantOf({}), "set_note_title", { note_id: BETA, title: "" })
    const note = await run(harness, grantOf({}), "read_note", { note_id: BETA })
    // Untitled: the app falls back to the note's first words.
    expect(note.title).not.toBe("Beta")
  })

  it("writes nothing when the title already matches", async () => {
    const data = await run(harness, grantOf({}), "set_note_title", { note_id: BETA, title: "Beta" })
    expect(data.changed).toBe(0)
    expect(data.rowsWritten).toBe(0)
  })

  it("leaves the note's blocks alone", async () => {
    await run(harness, grantOf({}), "set_note_title", { note_id: BETA, title: "Renamed" })
    expect(await textsOf(grantOf({}), BETA)).toEqual(["beta content #home"])
  })

  it("refuses a block id", async () => {
    const bullet = (await run(harness, grantOf({}), "read_note", { note_id: BETA })).blocks[0]
    expect(
      await refuse(harness, grantOf({}), "set_note_title", {
        block_id: bullet.id,
        note_id: bullet.id,
        title: "x",
      }),
    ).toMatch(/No such note/)
  })
})

describe("delete_note", () => {
  it("removes the note from every read path", async () => {
    await run(harness, grantOf({}), "delete_note", { note_id: BETA })

    const list = await run(harness, grantOf({}), "list_notes")
    expect(list.notes.map((note: any) => note.id)).toEqual([ALPHA])
    expect(await refuse(harness, grantOf({}), "read_note", { note_id: BETA })).toMatch(
      /No such note/,
    )
    expect((await run(harness, grantOf({}), "search", { query: "beta content" })).hits).toEqual([])
  })

  it("tombstones rather than erasing, so the delete can replicate", async () => {
    await run(harness, grantOf({}), "delete_note", { note_id: BETA })

    const rows = await harness
      .tenant(USER)
      .includingDeleted()
      .exec(
        "SELECT value AS deleted_at, seq FROM events_log_cache WHERE user_id = :tenant " +
          "AND entity = 'block' AND entity_id = ?1 AND key = 'deleted' " +
          "/* includes-deleted: the tombstone IS what this test is about */",
        [BETA],
      )
    expect(rows).toHaveLength(1)
    expect(rows[0].deleted_at).not.toBe("null")
    // A fresh sequence value is what carries the delete to the browser.
    expect(Number(rows[0].seq)).toBeGreaterThan(0)
  })

  it("leaves the other note alone", async () => {
    await run(harness, grantOf({}), "delete_note", { note_id: BETA })
    expect(await textsOf(grantOf({}), ALPHA)).toContain("a bullet")
  })
})

// -----------------------------------------------------------------------------
// The write path's contract with replication
// -----------------------------------------------------------------------------

describe("replication", () => {
  it("assigns a fresh server `seq` to every row an agent writes", async () => {
    const before = await loadSnapshot(harness.tenant(USER))
    await run(harness, grantOf({}), "create_blocks", {
      parent_id: ALPHA,
      blocks: [{ text: "new" }],
    })

    const rows = await harness
      .tenant(USER)
      .includingDeleted()
      .exec(
        "SELECT seq FROM events_log_cache WHERE user_id = :tenant AND entity = 'block' " +
          "/* includes-deleted: reading the sequence, not the graph */",
      )
    const maximum = Math.max(...rows.map((row) => Number(row.seq)))
    expect(maximum).toBeGreaterThan(before.nodes.size)
  })

  it("does not move the client's replica cursor", async () => {
    const tenant = harness.tenant(USER)
    await tenant.batch([
      {
        sql:
          "INSERT INTO meta (user_id, key, value) VALUES (:tenant, 'replica_cursor', '99') " +
          "ON CONFLICT (user_id, key) DO UPDATE SET value = excluded.value",
        params: [],
      },
    ])
    await run(harness, grantOf({}), "create_blocks", {
      parent_id: ALPHA,
      blocks: [{ text: "new" }],
    })

    const rows = await tenant.exec(
      "SELECT value FROM meta WHERE user_id = :tenant AND key = 'replica_cursor'",
    )
    expect(rows[0].value).toBe("99")
  })
})

// -----------------------------------------------------------------------------
// Argument handling
// -----------------------------------------------------------------------------

describe("the published schemas", () => {
  it("gives every tool an object schema, generated from the tool's own zod schema", () => {
    for (const tool of TOOLS) {
      expect(tool.inputSchema.type).toBe("object")
      // Generated, not hand-written: the dialect line zod emits is stripped,
      // and nothing declares properties it does not parse.
      expect(tool.inputSchema).not.toHaveProperty("$schema")
    }
  })

  it("keeps `create_blocks` recursive: a block's children are blocks", () => {
    const schema = TOOLS.find((tool) => tool.name === "create_blocks")!.inputSchema as any

    expect(schema.properties.blocks.items.$ref).toBe("#/$defs/newBlock")
    expect(schema.$defs.newBlock.properties.children.items.$ref).toBe("#/$defs/newBlock")
    // And an agent is never offered the one type it may not create.
    expect(schema.$defs.newBlock.properties.type.enum).not.toContain("note")
    expect(schema.$defs.newBlock.properties.type.enum).not.toContain("board")
  })
})

describe("arguments", () => {
  it("refuses a missing required argument as a tool error, so a model can retry", async () => {
    expect(await refuse(harness, grantOf({}), "read_note", {})).toMatch(/`note_id` is required/)
    expect(await refuse(harness, grantOf({}), "search", {})).toMatch(/`query` is required/)
  })

  it("refuses a wrongly-typed argument", async () => {
    expect(await refuse(harness, grantOf({}), "list_notes", { limit: -1 })).toMatch(/positive/)
    expect(await refuse(harness, grantOf({}), "list_notes", { cursor: 5 })).toMatch(
      /must be a cursor/,
    )
  })

  it("caps an over-large limit rather than refusing it", async () => {
    const data = await run(harness, grantOf({}), "list_notes", { limit: 10_000 })
    expect(data.notes.length).toBeLessThanOrEqual(200)
  })

  it("refuses a block type the published schema does not list", async () => {
    // The enum an agent reads and the values a tool accepts are the same
    // list, so `note` — which the schema has never offered — cannot be set
    // on a block either.
    const bullet = (await run(harness, grantOf({}), "read_note", { note_id: BETA })).blocks[0]
    expect(
      await refuse(harness, grantOf({}), "update_block", { block_id: bullet.id, type: "note" }),
    ).toMatch(/unknown block type/)
  })

  it("reports an unknown tool name", async () => {
    const called = await callTool(grantOf({}), harness.tenant(USER), "rm_rf", {})
    expect(called.kind).toBe("unknown_tool")
  })
})

describe("get_image", () => {
  const NOW = 1_800_000_000_000
  const PICTURE = "img_abcdefghijkl"
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4, 5, 6])
  const NOTE = "blk_pictures"
  const assets = (): ImageAssets => ({
    bucket: harness.env.IMAGES!,
    origin: "https://ruminate.test",
    linkSecret: TEST_IMAGE_LINK_SECRET,
  })

  /** A note with an uploaded picture, an external one and a plain block;
   * returns their ids. */
  async function seedPictures() {
    await harness.seedNote(USER, {
      id: NOTE,
      title: "Pictures",
      markdown:
        `![A screenshot](/api/images/${PICTURE})\n` +
        "![Elsewhere](https://elsewhere.example/p.png)\n" +
        "- just words\n",
    })
    await harness.putImage(USER, PICTURE, png, "image/png")
    const { children } = await run(harness, grantOf({}), "list_children", { block_id: NOTE })
    return {
      uploaded: children[0].id as string,
      external: children[1].id as string,
      words: children[2].id as string,
    }
  }

  const call = (grant: Grant, args: Record<string, unknown>, extras = assets()) =>
    callTool(grant, harness.tenant(grant.userId), "get_image", args, NOW, extras)

  it("mints a fifteen-minute link bound to the token, and never the bytes", async () => {
    const { uploaded } = await seedPictures()
    const called = await call(grantOf({}), { block_id: uploaded })
    if (called.kind !== "result" || !called.outcome.ok) throw new Error("expected a result")
    const { data, text, media } = called.outcome
    const expiresAt = new Date(NOW + IMAGE_LINK_TTL_SECONDS * 1000).toISOString()
    expect(media).toEqual([
      {
        type: "resource_link",
        uri: expect.stringContaining(`https://ruminate.test/api/images/${PICTURE}?`),
        name: "A screenshot",
        mimeType: "image/png",
        description: `Download link; expires ${expiresAt}.`,
      },
    ])
    expect(data).toEqual({
      blockId: uploaded,
      caption: "A screenshot",
      source: "uploaded",
      imageId: PICTURE,
      mimeType: "image/png",
      size: png.byteLength,
      url: expect.any(String),
      urlExpiresAt: expiresAt,
    })
    const url = new URL((data as { url: string }).url)
    expect(url.origin + url.pathname).toBe(`https://ruminate.test/api/images/${PICTURE}`)
    expect(url.searchParams.get("tok")).toBe("mcp_test")
    expect(url.searchParams.get("exp")).toBe(String(NOW / 1000 + IMAGE_LINK_TTL_SECONDS))
    expect(text).toContain(url.toString())
    // No base64 anywhere in the result: the bytes are the route's to serve.
    expect(JSON.stringify(called.outcome)).not.toContain(btoa(String.fromCharCode(...png)))
  })

  it("the link it mints is one the images route serves, without a session", async () => {
    const { uploaded } = await seedPictures()
    // The route reads the token row the link names, so the token must exist.
    await harness.control.exec(
      "INSERT INTO mcp_tokens (id, user_id, token_hash, name, permissions, note_ids, created_at, expires_at) " +
        "VALUES ('mcp_test', ?1, 'hash', 'Test', 'read', NULL, 1, NULL)",
      [USER],
    )
    const called = await call(grantOf({}), { block_id: uploaded })
    if (called.kind !== "result" || !called.outcome.ok) throw new Error("expected a result")
    const { url } = called.outcome.data as { url: string }
    const served = await images(new Request(url), harness.env, undefined, () => NOW)
    expect(served.status).toBe(200)
    expect(new Uint8Array(await served.arrayBuffer())).toEqual(png)
  })

  it("refuses, and says what to set, where no signing secret is configured", async () => {
    const { uploaded } = await seedPictures()
    const called = await call(
      grantOf({}),
      { block_id: uploaded },
      { ...assets(), linkSecret: null },
    )
    if (called.kind !== "result" || called.outcome.ok) throw new Error("expected a refusal")
    expect(called.outcome.message).toContain("IMAGE_LINK_SECRET")
  })

  it("returns an external picture as its URL, and refuses everything that is not a picture", async () => {
    const { external, words, uploaded } = await seedPictures()
    const outside = await call(grantOf({}), { block_id: external })
    if (outside.kind !== "result" || !outside.outcome.ok) throw new Error("expected a result")
    expect(outside.outcome.data).toMatchObject({
      source: "external",
      url: "https://elsewhere.example/p.png",
    })
    expect(outside.outcome.media).toEqual([
      { type: "resource_link", uri: "https://elsewhere.example/p.png", name: "Elsewhere" },
    ])

    expect(await refuse(harness, grantOf({}), "get_image", { block_id: words })).toContain(
      "is not an image block",
    )
    // Out of scope reads exactly like a block that does not exist.
    const scoped = grantOf({ note_ids: JSON.stringify([ALPHA]) })
    expect(await refuse(harness, scoped, "get_image", { block_id: uploaded })).toContain(
      "No such block",
    )
    // A picture whose bytes never landed, and a server with pictures off.
    await harness.seedNote(USER, { id: "blk_pending", markdown: "- pending\n" })
    const pending = (await run(harness, grantOf({}), "list_children", { block_id: "blk_pending" }))
      .children[0].id
    await run(harness, grantOf({}), "update_block", { block_id: pending, type: "image" })
    expect(await refuse(harness, grantOf({}), "get_image", { block_id: pending })).toContain(
      "has no picture yet",
    )
    const off = await callTool(grantOf({}), harness.tenant(USER), "get_image", {
      block_id: uploaded,
    })
    if (off.kind !== "result" || off.outcome.ok) throw new Error("expected a refusal")
    expect(off.outcome.message).toContain("switched off")
  })

  it("is a read: listed for a read token, absent for a write-only one", () => {
    expect(toolsFor(grantOf({ permissions: "read" })).map((tool) => tool.name)).toContain(
      "get_image",
    )
    expect(toolsFor(grantOf({ permissions: "write" })).map((tool) => tool.name)).not.toContain(
      "get_image",
    )
  })
})

// -----------------------------------------------------------------------------
// A note is a position (docs/tenant-root.md, step 3)
// -----------------------------------------------------------------------------

describe("the root is the notes list, not a block (docs/tenant-root.md, step 3)", () => {
  const cases: [string, (heading: string) => Record<string, unknown>][] = [
    ["create_blocks", () => ({ parent_id: CORPUS_ROOT_ID, blocks: [{ text: "x" }] })],
    ["link_block", (heading) => ({ parent_id: CORPUS_ROOT_ID, block_id: heading })],
    ["move_block", (heading) => ({ block_id: heading, to_parent_id: CORPUS_ROOT_ID })],
    ["move_block", () => ({ block_id: ALPHA, to_parent_id: BETA, from_parent_id: CORPUS_ROOT_ID })],
    ["unlink_block", () => ({ parent_id: CORPUS_ROOT_ID, block_id: ALPHA })],
    ["update_block", () => ({ block_id: CORPUS_ROOT_ID, text: "x" })],
    ["delete_block", () => ({ block_id: CORPUS_ROOT_ID })],
  ]
  for (const [name, argsOf] of cases) {
    it(`${name} refuses ${JSON.stringify(argsOf("h"))} and names the tool to use`, async () => {
      const heading = (await run(harness, grantOf({}), "list_children", { block_id: ALPHA }))
        .children[0].id
      const before = childIdsOf(await loadSnapshot(harness.tenant(USER)), CORPUS_ROOT_ID)
      const message = await refuse(harness, grantOf({}), name, argsOf(heading))
      expect(message).toContain("promote_block")
      expect(childIdsOf(await loadSnapshot(harness.tenant(USER)), CORPUS_ROOT_ID)).toEqual(before)
    })
  }
})

describe("promote_block and demote_block", () => {
  const headingOf = async () =>
    (await run(harness, grantOf({}), "list_children", { block_id: ALPHA })).children[0]

  it("promotes a nested block: the root holds it, last, and it stays where it was", async () => {
    const heading = await headingOf()
    const data = await run(harness, grantOf({}), "promote_block", { block_id: heading.id })
    expect(data.blockId).toBe(heading.id)
    const snapshot = await loadSnapshot(harness.tenant(USER))
    expect(childIdsOf(snapshot, CORPUS_ROOT_ID)).toEqual([ALPHA, BETA, heading.id])
    expect(childIdsOf(snapshot, ALPHA)).toEqual([heading.id])
    // Its type is not touched: a promoted heading is a heading.
    expect(snapshot.nodes.get(heading.id)?.type).toBe("h1")
    const notes = (await run(harness, grantOf({}), "list_notes")).notes
    expect(notes.map((note: any) => note.id)).toContain(heading.id)
  })

  it("demotes a note: the root lets it go, and nothing is deleted", async () => {
    const heading = await headingOf()
    await run(harness, grantOf({}), "promote_block", { block_id: heading.id })
    const data = await run(harness, grantOf({}), "demote_block", { block_id: heading.id })
    // Still held by ALPHA, so not in the basket.
    expect(data.orphaned).toBe(false)
    const snapshot = await loadSnapshot(harness.tenant(USER))
    expect(childIdsOf(snapshot, CORPUS_ROOT_ID)).toEqual([ALPHA, BETA])
    expect(childIdsOf(snapshot, ALPHA)).toEqual([heading.id])
  })

  it("demotes a note held by nothing else into the Unassigned basket", async () => {
    const data = await run(harness, grantOf({}), "demote_block", { block_id: BETA })
    expect(data.orphaned).toBe(true)
    const notes = (await run(harness, grantOf({}), "list_notes")).notes
    expect(notes.map((note: any) => note.id)).not.toContain(BETA)
    expect(await textsOf(grantOf({}), ALPHA)).toContain("Heading")
  })

  it("refuses a note to promote and a block to demote, saying which", async () => {
    const heading = await headingOf()
    expect(await refuse(harness, grantOf({}), "promote_block", { block_id: ALPHA })).toMatch(
      /already/,
    )
    expect(await refuse(harness, grantOf({}), "demote_block", { block_id: heading.id })).toMatch(
      /not a note/,
    )
    expect(
      await refuse(harness, grantOf({}), "promote_block", { block_id: "blk_nothing" }),
    ).toMatch(/No such block/)
  })

  it("lets a note be linked under a block: one block in two places", async () => {
    const heading = await headingOf()
    await run(harness, grantOf({}), "link_block", { parent_id: heading.id, block_id: BETA })
    const snapshot = await loadSnapshot(harness.tenant(USER))
    expect(isRootHeld(snapshot, BETA)).toBe(true)
    expect(childIdsOf(snapshot, heading.id)).toContain(BETA)
  })

  it("lets update_block retitle a plain note, but not change a board's kind", async () => {
    await run(harness, grantOf({}), "update_block", { block_id: BETA, text: "Beta, retitled" })
    expect((await run(harness, grantOf({}), "get_block", { block_id: BETA })).text).toBe(
      "Beta, retitled",
    )
    const board = await run(harness, grantOf({}), "create_note", { title: "Wall", type: "board" })
    expect(
      await refuse(harness, grantOf({}), "update_block", { block_id: board.noteId, type: "ul" }),
    ).toMatch(/is a board/)
  })

  it("refuses to delete a note with delete_block", async () => {
    expect(await refuse(harness, grantOf({}), "delete_block", { block_id: BETA })).toMatch(
      /delete_note/,
    )
  })
})
