// tenant-guard: exempt — the raw reads below prove what the migration wrote.
import { describe, expect, it } from "vitest"
import migration0035 from "../../migrations/0035_tenant_root_links.sql?raw"
import migration0036 from "../../migrations/0036_tenant_root_links_again.sql?raw"
import {
  CORPUS_ROOT_ID,
  ROOT_TYPE,
  childIdsOf,
  rootChildIds,
  sortKeyBetween,
} from "../../src/data/graph"
import type { SqlDriver } from "../../src/data/sql-driver"
import { createNodeSqlDriver } from "../../src/data/sql-node-test-driver"
import { openSqlNoteStore } from "../../src/data/sql-note-store"
import { ensureTenantMeta, forTenant, type TenantDb } from "../tenancy-db"
import { readKeyEvents, verifyLog } from "./event-log"
import { corpusPut } from "./replica-corpus"
import type { LinkRow, NodeRow } from "./replica-payload"
import { createTenantTestDriver } from "./sqlite-test-driver"

/**
 * Migration 0035 (docs/tenant-root.md, step 1): a root link for every live
 * note of every tenant, written through the event log. These tests run it
 * against the exact shape production D1 is in (the real ladder up to 0034,
 * `createTenantTestDriver` with `tenantRoot: false`), seeded through the
 * row door as a client's rows land, then read the log, the cache and a
 * device's store back.
 */

/** Long before the migration's clock: a seeded row's stamp must lose to
 * the migration's, as a year-old tombstone does in production. */
const THEN = 1_700_000_000_000

const note = (id: string, text: string, type = "note", deleted_at?: number): NodeRow => ({
  id,
  type,
  text,
  props: null,
  updated_at: THEN,
  ...(deleted_at === undefined ? {} : { deleted_at }),
})
const link = (source: string, destination: string, sort_key: string): LinkRow => ({
  source_id: source,
  destination_id: destination,
  kind: "child",
  sort_key,
  updated_at: THEN,
})

async function open(options: { seeded?: boolean } = {}) {
  const driver = await createTenantTestDriver({ tenantRoot: options.seeded === false })
  const tenantOf = async (id: number) => {
    const tenant = forTenant(driver, { id, login: `u${id}`, name: null })
    await ensureTenantMeta(tenant)
    return tenant
  }
  return { driver, tenantOf }
}

/** The root's live child links as the cache holds them, in key order. */
async function rootLinks(driver: SqlDriver, userId: number) {
  const rows = await driver.exec(
    "SELECT json_extract(d.value, '$') AS note, json_extract(k.value, '$') AS key " +
      "FROM events_log_cache s " +
      "JOIN events_log_cache d ON d.user_id = s.user_id AND d.entity = 'link' " +
      "AND d.entity_id = s.entity_id AND d.key = 'destination_id' " +
      "JOIN events_log_cache k ON k.user_id = s.user_id AND k.entity = 'link' " +
      "AND k.entity_id = s.entity_id AND k.key = 'sort_key' " +
      "JOIN events_log_cache a ON a.user_id = s.user_id AND a.entity = 'link' " +
      "AND a.entity_id = s.entity_id AND a.key = 'deleted' AND a.value = 'null' " +
      "WHERE s.user_id = ?1 AND s.entity = 'link' AND s.key = 'source_id' " +
      "AND s.value = '\"corpus_root\"' ORDER BY k.value",
    [userId],
  )
  return rows.map((row) => ({ note: String(row.note), key: String(row.key) }))
}

const logCount = async (driver: SqlDriver, userId: number) =>
  Number(
    (await driver.exec("SELECT COUNT(*) AS n FROM events_log WHERE user_id = ?1", [userId]))[0].n,
  )

const migrationRows = async (driver: SqlDriver, userId: number) =>
  await driver.exec(
    "SELECT entity, entity_id, action, key, value, hlc, at, id FROM events_log " +
      "WHERE user_id = ?1 AND append = 'migration_0035' ORDER BY seq",
    [userId],
  )

/** The corpus of a tenant who dragged two notes into an order once, and
 * then made more: notes the root holds, notes it does not, a board, a
 * tracker, a note pasted under a block, a deleted note, and plain blocks. */
async function seedOrdered(tenant: TenantDb) {
  await corpusPut(
    tenant,
    {
      nodes: [
        note(CORPUS_ROOT_ID, "", ROOT_TYPE),
        note("mango", "Mango"),
        note("zebra", "Zebra"),
        note("apple", "apple"),
        note("wall", "Wall", "board"),
        note("habits", "Habits", "tracker"),
        note("nested", "Nested note"),
        note("gone", "Gone", "note", THEN + 1),
        { id: "blk_x", type: "text", text: "x", props: null, updated_at: THEN },
        { id: "blk_y", type: "h1", text: "Customers", props: null, updated_at: THEN },
      ],
      links: [
        link(CORPUS_ROOT_ID, "mango", "a0"),
        link(CORPUS_ROOT_ID, "zebra", "a1"),
        link("apple", "blk_x", "a0"),
        link("blk_x", "nested", "a0"),
        link("apple", "blk_y", "a1"),
        // A loop: the folder holds the block that holds it.
        link("blk_y", "blk_x", "a0"),
      ],
      views: [],
    },
    THEN,
  )
}

describe("migration 0035: the root holds every note", () => {
  it("links every live note the root does not hold, after the held ones, in title order", async () => {
    const { driver, tenantOf } = await open({ seeded: false })
    const tenant = await tenantOf(111)
    await seedOrdered(tenant)
    const before = await logCount(driver, 111)

    await driver.execScript(migration0035)

    // The held notes keep their keys and lead; the rest follow by title,
    // case-folded, each key above the highest held one.
    expect(await rootLinks(driver, 111)).toEqual([
      { note: "mango", key: "a0" },
      { note: "zebra", key: "a1" },
      { note: "apple", key: "a1111" },
      { note: "habits", key: "a1112" },
      { note: "nested", key: "a1113" },
      { note: "wall", key: "a1114" },
    ])
    // Five events per link, no root events (the root was there), nothing
    // for the deleted note or the blocks.
    expect(await logCount(driver, 111)).toBe(before + 4 * 5)
    const rows = await migrationRows(driver, 111)
    expect(rows.filter((row) => row.entity_id === "corpus_root")).toEqual([])
    expect(new Set(rows.map((row) => row.action))).toEqual(new Set(["create", "set"]))
    expect(rows.every((row) => String(row.hlc).endsWith("-0000-migration:0035"))).toBe(true)
    expect(rows.every((row) => /^evt_root_0035_\d+$/.test(String(row.id)))).toBe(true)
  })

  it("writes keys the library accepts, between and after", async () => {
    const { driver, tenantOf } = await open({ seeded: false })
    await seedOrdered(await tenantOf(111))
    await driver.execScript(migration0035)
    const keys = (await rootLinks(driver, 111)).map((row) => row.key)
    // Strictly rising as strings, which is how the walk orders siblings.
    expect([...keys].sort()).toEqual(keys)
    // A drag between two of them, or to the end, mints a key as it always has.
    const between = sortKeyBetween(keys[2], keys[3])
    expect(between > keys[2] && between < keys[3]).toBe(true)
    expect(sortKeyBetween(keys[keys.length - 1], null) > keys[keys.length - 1]).toBe(true)
    expect(sortKeyBetween(keys[1], keys[2]) > keys[1]).toBe(true)
  })

  it("makes the root for a tenant that never dragged a note, as a create does", async () => {
    const { driver, tenantOf } = await open({ seeded: false })
    const tenant = await tenantOf(222)
    await corpusPut(tenant, { nodes: [note("b", "B"), note("a", "A")], links: [], views: [] }, THEN)
    const before = await logCount(driver, 222)
    await driver.execScript(migration0035)

    const rows = await migrationRows(driver, 222)
    expect(rows.slice(0, 4).map((row) => [row.action, row.key, row.value])).toEqual([
      ["create", "", "null"],
      ["set", "type", '"corpus_root"'],
      ["set", "text", '""'],
      ["set", "notes_id", "null"],
    ])
    expect(await logCount(driver, 222)).toBe(before + 4 + 2 * 5)
    expect(await rootLinks(driver, 222)).toEqual([
      { note: "a", key: "a0111" },
      { note: "b", key: "a0112" },
    ])
    const root = await driver.exec(
      "SELECT key, value FROM events_log_cache WHERE user_id = 222 AND entity = 'block' " +
        "AND entity_id = 'corpus_root' ORDER BY key",
    )
    expect(root).toEqual([
      { key: "deleted", value: "null" },
      { key: "notes_id", value: "null" },
      { key: "text", value: '""' },
      { key: "type", value: '"corpus_root"' },
    ])
  })

  it("revives a tombstoned root link under the migration's stamp", async () => {
    const { driver, tenantOf } = await open({ seeded: false })
    const tenant = await tenantOf(333)
    await corpusPut(
      tenant,
      {
        nodes: [note(CORPUS_ROOT_ID, "", ROOT_TYPE), note("a", "A"), note("b", "B")],
        links: [link(CORPUS_ROOT_ID, "a", "a0"), link(CORPUS_ROOT_ID, "b", "a1")],
        views: [],
      },
      THEN,
    )
    await corpusPut(
      tenant,
      { nodes: [], links: [], views: [], deleteLinks: [[CORPUS_ROOT_ID, "b", "child"]] },
      THEN + 1,
    )
    expect(await rootLinks(driver, 333)).toEqual([{ note: "a", key: "a0" }])

    await driver.execScript(migration0035)
    expect(await rootLinks(driver, 333)).toEqual([
      { note: "a", key: "a0" },
      { note: "b", key: "a0111" },
    ])
    const [liveness] = await driver.exec(
      "SELECT value, hlc FROM events_log_cache WHERE user_id = 333 AND entity = 'link' " +
        "AND entity_id = 'corpus_root|b|child' AND key = 'deleted'",
    )
    expect(liveness.value).toBe("null")
    expect(String(liveness.hlc).endsWith("migration:0035")).toBe(true)
  })

  it("leaves a tenant with no live note alone, and keeps the tenants apart", async () => {
    const { driver, tenantOf } = await open({ seeded: false })
    await seedOrdered(await tenantOf(111))
    await corpusPut(
      await tenantOf(222),
      { nodes: [note("b", "B"), note("a", "A")], links: [], views: [] },
      THEN,
    )
    await corpusPut(
      await tenantOf(444),
      {
        nodes: [
          note("gone", "Gone", "note", THEN + 1),
          { id: "blk_q", type: "text", text: "q", props: null, updated_at: THEN },
        ],
        links: [],
        views: [],
      },
      THEN,
    )
    const heads = async () =>
      Object.fromEntries(
        (
          await driver.exec(
            "SELECT user_id, MAX(seq) AS head FROM events_log GROUP BY user_id ORDER BY user_id",
          )
        ).map((row) => [String(row.user_id), Number(row.head)]),
      )
    const before = await heads()
    await driver.execScript(migration0035)
    const after = await heads()
    expect(after["111"]).toBe(before["111"] + 20)
    expect(after["222"]).toBe(before["222"] + 14)
    expect(after["444"]).toBe(before["444"])
    expect(await migrationRows(driver, 444)).toEqual([])
    // Each tenant's seqs are its own, contiguous from its own head.
    const seqs = await driver.exec(
      "SELECT user_id, seq FROM events_log WHERE append = 'migration_0035' ORDER BY user_id, seq",
    )
    for (const id of ["111", "222"]) {
      const own = seqs.filter((row) => String(row.user_id) === id).map((row) => Number(row.seq))
      expect(own).toEqual(own.map((_, index) => before[id] + index + 1))
    }
  })

  it("is re-runnable: a second pass writes nothing", async () => {
    const { driver, tenantOf } = await open({ seeded: false })
    await seedOrdered(await tenantOf(111))
    await driver.execScript(migration0035)
    const once = await logCount(driver, 111)
    const links = await rootLinks(driver, 111)
    await driver.execScript(migration0035)
    expect(await logCount(driver, 111)).toBe(once)
    expect(await rootLinks(driver, 111)).toEqual(links)
  })

  it("leaves the cache equal to the fold of the log, with the watermark at the end", async () => {
    const { driver, tenantOf } = await open({ seeded: false })
    const tenant = await tenantOf(111)
    await seedOrdered(tenant)
    await driver.execScript(migration0035)
    const verdict = await verifyLog(tenant)
    expect(verdict.drift).toEqual([])
    expect(verdict.behind).toBe(0)
    expect(verdict.ok).toBe(true)
  })

  it("keeps the watermark of a tenant whose cache was behind", async () => {
    const { driver, tenantOf } = await open({ seeded: false })
    const tenant = await tenantOf(111)
    await seedOrdered(tenant)
    // A row written around the Worker: the watermark sits below the head.
    const [{ head }] = await driver.exec(
      "SELECT MAX(seq) AS head FROM events_log WHERE user_id = 111",
    )
    await driver.exec("UPDATE meta SET value = ?1 WHERE user_id = 111 AND key = 'cache_seq'", [
      String(Number(head) - 3),
    ])
    await driver.execScript(migration0035)
    const [{ value }] = await driver.exec(
      "SELECT value FROM meta WHERE user_id = 111 AND key = 'cache_seq'",
    )
    expect(Number(value)).toBe(Number(head) - 3)
  })

  it("a device converges by the ordinary pull: its root holds the same notes in the same order", async () => {
    const { driver, tenantOf } = await open({ seeded: false })
    const tenant = await tenantOf(111)
    await seedOrdered(tenant)
    await driver.execScript(migration0035)

    // A device pulls the whole log, as a fresh one does from 0, and folds
    // it into its own cache.
    const store = await openSqlNoteStore(createNodeSqlDriver())
    const events = await readKeyEvents(tenant, { since: 0, limit: 100_000 })
    await store.applyPulledEvents(events)
    const graph = await store.getGraph()

    expect(graph.nodes.get(CORPUS_ROOT_ID)?.type).toBe(ROOT_TYPE)
    expect(childIdsOf(graph, CORPUS_ROOT_ID)).toEqual([
      "mango",
      "zebra",
      "apple",
      "habits",
      "nested",
      "wall",
    ])
    // The notes page lists exactly the root's children, in its order: the
    // type fallback has nothing left to add.
    expect(rootChildIds(graph)).toEqual(childIdsOf(graph, CORPUS_ROOT_ID))
    // The deleted note and the blocks are where they were.
    expect(graph.nodes.has("gone")).toBe(false)
    expect(childIdsOf(graph, "apple")).toEqual(["blk_x", "blk_y"])
    await store.close()
  })

  it("the test ladder applies it: a fresh tenant database holds the migration's shape", async () => {
    const { driver, tenantOf } = await open()
    const tenant = await tenantOf(555)
    // Nothing to link in an empty tenant; the file ran without error on the
    // real ladder, which is what the production deploy does.
    expect(await migrationRows(driver, 555)).toEqual([])
    expect((await verifyLog(tenant)).ok).toBe(true)
  })
})

describe("migration 0036: the backfill of 0035 again", () => {
  const rowsOf = async (driver: SqlDriver, userId: number) =>
    await driver.exec(
      "SELECT id, hlc FROM events_log WHERE user_id = ?1 AND append = 'migration_0036'",
      [userId],
    )

  it("links a note made after 0035 without a root link, and nothing else", async () => {
    const { driver, tenantOf } = await open({ seeded: false })
    const tenant = await tenantOf(111)
    await seedOrdered(tenant)
    await driver.execScript(migration0035)
    // A note the MCP server made between step 1 and step 2: no root link.
    await corpusPut(tenant, { nodes: [note("later", "Later")], links: [], views: [] }, THEN)
    const before = await logCount(driver, 111)

    await driver.execScript(migration0036)

    const links = await rootLinks(driver, 111)
    expect(links.map((row) => row.note)).toEqual([
      "mango",
      "zebra",
      "apple",
      "habits",
      "nested",
      "wall",
      "later",
    ])
    expect(links[6].key > links[5].key).toBe(true)
    // One link: five events, under this migration's own stamp and ids.
    expect(await logCount(driver, 111)).toBe(before + 5)
    const rows = await rowsOf(driver, 111)
    expect(rows.every((row) => String(row.hlc).endsWith("-0000-migration:0036"))).toBe(true)
    expect(rows.every((row) => /^evt_root_0036_\d+$/.test(String(row.id)))).toBe(true)
    expect((await verifyLog(tenant)).ok).toBe(true)
  })

  it("writes nothing where the root holds every note, run once or twice", async () => {
    const { driver, tenantOf } = await open({ seeded: false })
    const tenant = await tenantOf(111)
    await seedOrdered(tenant)
    await driver.execScript(migration0035)
    const before = await logCount(driver, 111)
    await driver.execScript(migration0036)
    await driver.execScript(migration0036)
    expect(await logCount(driver, 111)).toBe(before)
    expect(await rowsOf(driver, 111)).toEqual([])
  })
})
