// @vitest-environment jsdom
import { createStore } from "jotai"
import { afterEach, describe, expect, it, vi } from "vitest"
import { databaseGraphAtom, databaseModeStatusAtom } from "./data/database-mode"
import { buildGraphSnapshot, docToGraph, noteDoc, rollup } from "./data/graph"
import { serialize } from "./blocks/serialize"
import { applyOps } from "./data/ops"
import { receivedSharesAtom, sharedGraphAtom, sharedOriginAtom } from "./data/shared-mode"
import { pinOps } from "./data/pins"
import { rootRows } from "./data/root-test-support"
import { parseQuery } from "./utils/search"
import { filterNotes } from "./utils/search-notes"
import {
  blockIndexAtom,
  githubUserAtom,
  isBootingAtom,
  signInAtom,
  signOutAtom,
  graphSnapshotAtom,
  isSignedOutAtom,
  forgetRetiredSettings,
  notesAtom,
  ownSortedNotesAtom,
  pinnedEntriesAtom,
  pinnedRootsAtom,
  rootNotesAtom,
  recentVisitsAtom,
  sampleGraphAtom,
  searchBlocksAtom,
  sharedNotesAtom,
  touchRecentAtom,
} from "./global-state"
import { RECENT_STORAGE_KEY } from "./utils/recents"

/**
 * The unchecked-boxes flow end-to-end at the atom level: sign in,
 * feed the database graph atom a corpus, and `type:todo` resolves to block
 * hits through `graphSnapshotAtom` → `notesAtom` → `blockIndexAtom` →
 * `searchBlocksAtom` — the exact derivation chain the app runs.
 */

/** A graph from `<id>.md` → markdown, as a full pull would leave it. */
function graphOf(files: Record<string, string>) {
  const nodes = []
  const links = []
  for (const [path, markdown] of Object.entries(files)) {
    const g = docToGraph(path.replace(/\.md$/, ""), markdown, 1)
    nodes.push(...g.nodes)
    links.push(...g.links)
  }
  // The tenant root holds the notes (docs/tenant-root.md), by name, as
  // migration 0035 placed the notes no drag had.
  const root = rootRows(
    Object.keys(files)
      .map((path) => path.replace(/\.md$/, ""))
      .sort(),
  )
  return buildGraphSnapshot([...nodes, ...root.nodes], [...links, ...root.links])
}

/** Markdown from lines, with a trailing newline (the canonical file shape). */
const md = (...lines: string[]) => lines.join("\n") + "\n"

const FILES = {
  "tasks.md": md(
    "# Today",
    "  id:: blk_head",
    "  [ ] buy milk",
    "    id:: blk_milk",
    "  [x] ship it",
    "    id:: blk_ship",
  ),
  "misc.md": md("[ ] water plants", "  id:: blk_plants", "- a bullet", "  id:: blk_bullet"),
}

async function signedInStore(files: Record<string, string>) {
  const store = createStore()
  // Mounting the identity atom resolves the stored session.
  const unsubscribe = store.sub(githubUserAtom, () => {})
  // No stored identity in the test environment → signed out.
  await vi.waitFor(() => {
    expect(store.get(isSignedOutAtom)).toBe(true)
  })
  store.set(signInAtom, { token: "t", login: "finn", name: "Finn", email: "finn@example.com" })
  store.set(databaseGraphAtom, graphOf(files))
  return { store, unsubscribe }
}

afterEach(() => {
  localStorage.clear()
})

describe("graphSnapshotAtom", () => {
  it("signed in, serves the database graph", async () => {
    const { store, unsubscribe } = await signedInStore(FILES)
    const { nodes, links } = docToGraph("tasks", FILES["tasks.md"], 1)
    const snapshot = buildGraphSnapshot(nodes, links)
    store.set(databaseGraphAtom, snapshot)

    expect(store.get(graphSnapshotAtom)).toBe(snapshot)
    expect(serialize(noteDoc("tasks", store.get(graphSnapshotAtom))!)).toBe(FILES["tasks.md"])

    unsubscribe()
  })

  it("signed out, serves the sample graph, and notes derive from it", async () => {
    const store = createStore()
    const unsubscribe = store.sub(githubUserAtom, () => {})
    await vi.waitFor(() => {
      expect(store.get(isSignedOutAtom)).toBe(true)
    })

    const snapshot = store.get(graphSnapshotAtom)
    expect(snapshot).toBe(store.get(sampleGraphAtom))
    const notes = store.get(notesAtom)
    const readme = notes.get("readme")!
    // The readme's title and props come from the note node, not markdown.
    expect(readme.title).toBe("👋 Welcome to Ruminate")
    // A block of the welcome note is pinned, by its `pinned_at` prop.
    expect(store.get(pinnedEntriesAtom).map((entry) => entry.id)).toEqual(["blk_welcome003"])
    expect(rollup("readme", snapshot)).toBe(serialize(noteDoc("readme", snapshot)!))

    // An edit signed out applies to the sample graph in memory, and the
    // note follows.
    store.set(
      sampleGraphAtom,
      applyOps(snapshot, [{ op: "setText", id: "blk_welcome001", text: "edited" }], 1),
    )
    expect(store.get(notesAtom).get("readme")!.text).toContain("edited")

    unsubscribe()
  })
})

describe("forgetRetiredSettings", () => {
  it('removes the stored "Show links" value (docs/graph-walk.md, GW-18)', () => {
    localStorage.setItem("link-directions", JSON.stringify("both"))
    localStorage.setItem("expanded-levels", "3")
    forgetRetiredSettings(localStorage)
    expect(localStorage.getItem("link-directions")).toBeNull()
    expect(localStorage.getItem("expanded-levels")).toBe("3")
    expect(() => forgetRetiredSettings(undefined)).not.toThrow()
  })
})

describe("pinnedEntriesAtom", () => {
  /** Pin (or unpin) a node at `at`, as the Pin item writes it. */
  const pin = (store: ReturnType<typeof createStore>, id: string, at: number, pinned = true) => {
    const graph = store.get(databaseGraphAtom)
    const node = graph.nodes.get(id)
    if (!node) throw new Error(`no node ${id}`)
    store.set(databaseGraphAtom, applyOps(graph, pinOps(node, pinned, at), at))
  }

  it("is the pinned notes and blocks, oldest pin first, each block with its note", async () => {
    const { store, unsubscribe } = await signedInStore(FILES)
    expect(store.get(pinnedEntriesAtom)).toEqual([])

    pin(store, "blk_milk", 20)
    pin(store, "misc", 10)
    expect(store.get(pinnedEntriesAtom).map((entry) => `${entry.kind}:${entry.id}`)).toEqual([
      "note:misc",
      "block:blk_milk",
    ])
    expect(store.get(pinnedEntriesAtom)[1]).toMatchObject({
      kind: "block",
      noteId: "tasks",
      block: { id: "blk_milk", text: "buy milk", type: "todo", note: { id: "tasks" } },
    })
    expect(store.get(pinnedRootsAtom)).toEqual([
      { id: "misc", noteId: "misc" },
      { id: "blk_milk", noteId: "tasks" },
    ])

    // Unpinned, it leaves the list and nothing else: it is still a note.
    pin(store, "misc", 30, false)
    expect(store.get(pinnedEntriesAtom).map((entry) => entry.id)).toEqual(["blk_milk"])
    expect(store.get(ownSortedNotesAtom).map((note) => note.id)).toEqual(["misc", "tasks"])
    unsubscribe()
  })

  it("opens a block held in several notes in the first that reaches it", async () => {
    const { store, unsubscribe } = await signedInStore(FILES)
    // A block held by `tasks` and by `misc` — which the index lists first.
    // There is no note it was written in (docs/tenant-root.md, step 3).
    store.set(
      databaseGraphAtom,
      applyOps(
        store.get(databaseGraphAtom),
        [
          {
            op: "create",
            id: "blk_both",
            type: "text",
            text: "both",
            props: null,
          },
          { op: "link", source: "misc", destination: "blk_both", sortKey: "a0" },
          { op: "link", source: "tasks", destination: "blk_both", sortKey: "a0" },
        ],
        2,
      ),
    )
    pin(store, "blk_both", 3)
    expect(store.get(pinnedEntriesAtom)).toMatchObject([
      { id: "blk_both", block: { noteId: "misc" } },
    ])
    unsubscribe()
  })

  it("keeps notes and blocks someone shared out: their props are the owner's", async () => {
    const { store, unsubscribe } = await signedInStore(FILES)
    pin(store, "blk_milk", 2)
    pin(store, "misc", 3)
    store.set(
      sharedOriginAtom,
      new Map([
        ["tasks", "share-1"],
        ["blk_milk", "share-1"],
        ["misc", "share-1"],
      ]),
    )
    expect(store.get(pinnedEntriesAtom)).toEqual([])
    unsubscribe()
  })
})

describe("rootNotesAtom", () => {
  it("is the notes page's rows as notes, with nothing pinned — the sidebar's Notes list", async () => {
    const { store, unsubscribe } = await signedInStore(FILES)
    // Nothing pinned: the sidebar must still list every note (Finn's report
    // of 2026-10-29, "the sidebar with the notes doesn't load").
    expect(store.get(pinnedEntriesAtom)).toEqual([])
    expect(store.get(rootNotesAtom).map((note) => note.id)).toEqual(["misc", "tasks"])
    // The root's own order, as on the notes page (`rootChildIds`).
    store.set(
      databaseGraphAtom,
      applyOps(
        store.get(databaseGraphAtom),
        [{ op: "link", source: "corpus_root", destination: "tasks", sortKey: "Zz" }],
        2,
      ),
    )
    expect(store.get(rootNotesAtom).map((note) => note.id)).toEqual(["tasks", "misc"])
    // A note someone shared is listed under Shared, not here.
    store.set(sharedOriginAtom, new Map([["misc", "share-1"]]))
    expect(store.get(rootNotesAtom).map((note) => note.id)).toEqual(["tasks"])
    unsubscribe()
  })
})

describe("sortedNotesAtom order", () => {
  it("is the notes page's order: the root's notes in its order, and nothing else", async () => {
    const { store, unsubscribe } = await signedInStore(FILES)
    expect(store.get(ownSortedNotesAtom).map((note) => note.id)).toEqual(["misc", "tasks"])
    // A drag puts tasks first: one key on its root link.
    store.set(
      databaseGraphAtom,
      applyOps(
        store.get(databaseGraphAtom),
        [{ op: "link", source: "corpus_root", destination: "tasks", sortKey: "Zz" }],
        2,
      ),
    )
    expect(store.get(ownSortedNotesAtom).map((note) => note.id)).toEqual(["tasks", "misc"])
    // Demoted, misc is not a note: the root, not its type, says so.
    store.set(
      databaseGraphAtom,
      applyOps(
        store.get(databaseGraphAtom),
        [{ op: "unlink", source: "corpus_root", destination: "misc" }],
        3,
      ),
    )
    expect(store.get(ownSortedNotesAtom).map((note) => note.id)).toEqual(["tasks"])
    unsubscribe()
  })
})

describe("sharedNotesAtom", () => {
  it("is one list of the notes shared with the user, each with its share, apart from their own", async () => {
    const { store, unsubscribe } = await signedInStore(FILES)
    expect(store.get(sharedNotesAtom)).toEqual([])
    const share = {
      id: "share-1",
      owner: { login: "octocat", name: "John Smith" },
      view: { id: "misc", rootId: "misc", filter: null, sort: null },
      permissions: ["read" as const],
      createdAt: 1,
    }
    store.set(receivedSharesAtom, [share])
    store.set(sharedOriginAtom, new Map([["misc", "share-1"]]))
    expect(store.get(sharedNotesAtom)).toMatchObject([{ note: { id: "misc" }, share }])
    expect(store.get(ownSortedNotesAtom).map((note) => note.id)).toEqual(["tasks"])
    unsubscribe()
  })
})

describe("search and the tenant root (docs/tenant-root.md)", () => {
  it("finds a promoted to-do by type:todo, and type:note is every block the root holds", async () => {
    const { store, unsubscribe } = await signedInStore(FILES)
    // Promote `water plants` and take it out of misc: a to-do the root holds.
    store.set(
      databaseGraphAtom,
      applyOps(
        store.get(databaseGraphAtom),
        [
          { op: "link", source: "corpus_root", destination: "blk_plants", sortKey: "b0" },
          { op: "unlink", source: "misc", destination: "blk_plants" },
        ],
        2,
      ),
    )
    // Its stored type is still `todo`: the block search finds it, as a note.
    const todos = store.get(searchBlocksAtom)("type:todo")
    expect(todos.map((hit) => [hit.blockId, hit.noteId])).toEqual([
      ["blk_milk", "tasks"],
      ["blk_plants", "blk_plants"],
    ])
    // `type:note` reads the root: every note, the promoted to-do too.
    const notes = [...store.get(notesAtom).values()]
    expect(filterNotes(notes, parseQuery("type:note").filters).map((note) => note.id)).toEqual(
      expect.arrayContaining(["misc", "tasks", "blk_plants"]),
    )
    expect(filterNotes(notes, parseQuery("type:board").filters)).toEqual([])
    unsubscribe()
  })
})

describe("block search atoms", () => {
  it("resolves type:todo to every unchecked checkbox in the corpus", async () => {
    const { store, unsubscribe } = await signedInStore(FILES)

    const hits = store.get(searchBlocksAtom)("type:todo")
    // Grouped by note in `sortedNotesAtom` order; with no `updated_at` on
    // either note that is alphabetical by name — "misc" before "Today"
    // (`tasks.md`'s h1). Ids are opaque now, so they no longer order anything.
    expect(hits.map((hit) => hit.blockId)).toEqual(["blk_plants", "blk_milk"])

    const milk = hits.find((hit) => hit.blockId === "blk_milk") as (typeof hits)[number]
    // Everything a results row needs, without re-deriving: text, breadcrumb
    // ancestry, and the note-route + ?block= navigation target.
    expect(milk.text).toBe("buy milk")
    expect(milk.noteId).toBe("tasks")
    expect(milk.ancestors).toEqual([{ id: "blk_head", text: "Today" }])
    expect(milk.note.id).toBe("tasks")

    // A matched section is one hit; its children are walked out of the
    // graph by the results view, never embedded here. (`root:no` leaves out
    // the pages, which are `h1` blocks too.)
    const [head] = store.get(searchBlocksAtom)("type:heading root:no")
    expect(head.blockId).toBe("blk_head")
    expect(head).not.toHaveProperty("children")

    unsubscribe()
  })

  it("composes with note-level qualifiers and fuzzy text", async () => {
    const { store, unsubscribe } = await signedInStore(FILES)
    const search = store.get(searchBlocksAtom)

    expect(search("type:todo in:tasks").map((hit) => hit.blockId)).toEqual(["blk_milk"])
    expect(search("type:todo plants").map((hit) => hit.blockId)).toEqual(["blk_plants"])
    expect(search("type:done").map((hit) => hit.blockId)).toEqual(["blk_ship"])

    unsubscribe()
  })

  it("reflects corpus edits: checking a box removes it from type:todo", async () => {
    const { store, unsubscribe } = await signedInStore(FILES)
    expect(store.get(searchBlocksAtom)("type:todo")).toHaveLength(2)

    store.set(
      databaseGraphAtom,
      graphOf({ ...FILES, "misc.md": md("[x] water plants", "  id:: blk_plants") }),
    )
    expect(
      store
        .get(searchBlocksAtom)("type:todo")
        .map((hit) => hit.blockId),
    ).toEqual(["blk_milk"])

    unsubscribe()
  })

  it("indexes every block with its type", async () => {
    const { store, unsubscribe } = await signedInStore(FILES)

    const index = store.get(blockIndexAtom)
    const byId = new Map(index.hits.map((hit) => [hit.blockId, hit.type]))
    expect(byId.get("blk_head")).toBe("h1")
    expect(byId.get("blk_milk")).toBe("todo")
    expect(byId.get("blk_ship")).toBe("done")
    expect(byId.get("blk_bullet")).toBe("ul")

    unsubscribe()
  })
})

describe("isBootingAtom", () => {
  const status = (patch: Partial<Parameters<typeof databaseModeStatusAtom.write>[2]>) => ({
    status: "ready" as const,
    pull: "idle" as const,
    lastPullAt: null,
    lastPullError: null,
    emptyOffline: false,
    seeded: false,
    partial: false,
    ...patch,
  })

  it("is true only while the user's own notes are still on their way", () => {
    const store = createStore()
    // Identity unresolved: booting.
    expect(store.get(isBootingAtom)).toBe(true)
    // Signed out: the sample notes are always there.
    store.set(signOutAtom)
    expect(store.get(isBootingAtom)).toBe(false)
    // Signed in, store not started / opening: booting.
    store.set(signInAtom, { token: "t", login: "finn", name: "Finn", email: "finn@example.com" })
    expect(store.get(isBootingAtom)).toBe(true)
    store.set(databaseModeStatusAtom, status({ status: "opening" }))
    expect(store.get(isBootingAtom)).toBe(true)
    // Ready with nothing local while the first pull is in flight: booting.
    store.set(databaseModeStatusAtom, status({ pull: "pulling" }))
    expect(store.get(isBootingAtom)).toBe(true)
    // …until the device's own first screen lands (`seeded`), even while the
    // snapshot and the log are still on their way.
    store.set(databaseModeStatusAtom, status({ pull: "pulling", seeded: true }))
    expect(store.get(isBootingAtom)).toBe(false)
    // A device that has pulled before shows what it has, even while pulling.
    store.set(databaseGraphAtom, graphOf({}))
    store.set(databaseModeStatusAtom, status({ pull: "pulling", lastPullAt: 1, seeded: true }))
    expect(store.get(isBootingAtom)).toBe(false)
    // A failed store, or a first pull that could not reach the replica, says
    // what it is rather than waiting.
    store.set(databaseModeStatusAtom, status({ status: "error" }))
    expect(store.get(isBootingAtom)).toBe(false)
    store.set(databaseModeStatusAtom, status({ pull: "error", emptyOffline: true }))
    expect(store.get(isBootingAtom)).toBe(false)
    store.set(databaseModeStatusAtom, status({ pull: "error", lastPullError: "500" }))
    expect(store.get(isBootingAtom)).toBe(false)
  })

  it("is not ended by the notes other people shared (Finn, 2026-11-02)", () => {
    // A fresh device: the shares arrive on their own, fast, while the user's
    // own notes are still on their way. A list of the shared notes alone
    // looks complete and is wrong, so the skeleton stays until `seeded`.
    const store = createStore()
    store.set(signInAtom, { token: "t", login: "finn", name: "Finn", email: "finn@example.com" })
    store.set(databaseModeStatusAtom, status({ pull: "pulling" }))
    store.set(sharedGraphAtom, graphOf({ "theirs.md": md("# Theirs", "shared with me") }))
    expect(store.get(notesAtom).size).toBe(1)
    expect(store.get(isBootingAtom)).toBe(true)
    store.set(databaseModeStatusAtom, status({ pull: "pulling", seeded: true }))
    expect(store.get(isBootingAtom)).toBe(false)
  })
})

describe("touchRecentAtom", () => {
  it("notes a visit once, writes the one storage key, and coalesces touches within a second", () => {
    localStorage.clear()
    const store = createStore()
    store.set(recentVisitsAtom, [])
    store.set(touchRecentAtom, { id: "a", noteId: "a" }, 1000)
    store.set(touchRecentAtom, { id: "blk", noteId: "b" }, 2000)
    const visits = [
      { id: "blk", noteId: "b", at: 2000, score: 1 },
      { id: "a", noteId: "a", at: 1000, score: 1 },
    ]
    expect(store.get(recentVisitsAtom)).toEqual(visits)
    expect(JSON.parse(localStorage.getItem(RECENT_STORAGE_KEY)!)).toEqual(visits)
    // A selection walking through `blk` within the second: nothing changes,
    // nothing is written.
    const before = store.get(recentVisitsAtom)
    localStorage.setItem(RECENT_STORAGE_KEY, "sentinel")
    store.set(touchRecentAtom, { id: "blk", noteId: "b" }, 2500)
    expect(store.get(recentVisitsAtom)).toBe(before)
    expect(localStorage.getItem(RECENT_STORAGE_KEY)).toBe("sentinel")
    // A second on, it is noted again — and only one key is ever used.
    store.set(touchRecentAtom, { id: "blk", noteId: "b" }, 3000)
    expect(store.get(recentVisitsAtom)[0].at).toBe(3000)
    expect(Object.keys(localStorage)).toEqual([RECENT_STORAGE_KEY])
  })
})
