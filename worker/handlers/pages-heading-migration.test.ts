// tenant-guard: exempt — the raw reads below prove what the migration wrote.
import { describe, expect, it } from "vitest"
import migration0038 from "../../migrations/0038_pages_are_headings.sql?raw"
import { CORPUS_ROOT_ID, ROOT_TYPE } from "../../src/data/graph"
import type { SqlDriver } from "../../src/data/sql-driver"
import { ensureTenantMeta, forTenant, type TenantDb } from "../tenancy-db"
import { verifyLog } from "./event-log"
import { corpusPut } from "./replica-corpus"
import type { LinkRow, NodeRow } from "./replica-payload"
import { createTenantTestDriver } from "./sqlite-test-driver"

/**
 * Migration 0038 (docs/tenant-root.md, section 5.3): every live `text`
 * block the tenant root holds becomes an `h1` block, through the event log.
 * Seeded as production is: rows through the row door, as 0037 left them.
 */

const THEN = 1_700_000_000_000

const node = (id: string, type: string, text: string, deleted_at?: number): NodeRow => ({
  id,
  type,
  text,
  props: null,
  updated_at: THEN,
  ...(deleted_at === undefined ? {} : { deleted_at }),
})
const link = (
  source: string,
  destination: string,
  sort_key: string,
  deleted_at?: number,
): LinkRow => ({
  source_id: source,
  destination_id: destination,
  kind: "child",
  sort_key,
  updated_at: THEN,
  ...(deleted_at === undefined ? {} : { deleted_at }),
})

async function open() {
  const driver = await createTenantTestDriver()
  const tenant = forTenant(driver, { id: 111, login: "u111", name: null })
  await ensureTenantMeta(tenant)
  return { driver, tenant }
}

/** A corpus as 0037 left it: two `text` pages, a heading page, a board and
 * a tracker the root holds, a `text` row under a page, a deleted `text`
 * page, and a `text` block whose root link was removed (a demoted page). */
async function seed(tenant: TenantDb) {
  await corpusPut(
    tenant,
    {
      nodes: [
        node(CORPUS_ROOT_ID, ROOT_TYPE, ""),
        node("garden", "text", "Garden plans"),
        node("recipes", "text", "Recipes"),
        node("todo1", "todo", "Buy seeds"),
        node("h2page", "h2", "Reading list"),
        node("wall", "board", "Mood wall"),
        node("runs", "tracker", "Runs"),
        node("row", "text", "Tomatoes in March"),
        node("gone", "text", "Old page", THEN + 1),
        node("loose", "text", "Demoted page"),
      ],
      links: [
        link(CORPUS_ROOT_ID, "garden", "a0"),
        link(CORPUS_ROOT_ID, "recipes", "a1"),
        link(CORPUS_ROOT_ID, "todo1", "a2"),
        link(CORPUS_ROOT_ID, "h2page", "a3"),
        link(CORPUS_ROOT_ID, "wall", "a4"),
        link(CORPUS_ROOT_ID, "runs", "a5"),
        link(CORPUS_ROOT_ID, "gone", "a6"),
        link(CORPUS_ROOT_ID, "loose", "a7", THEN + 2),
        link("garden", "row", "a0"),
      ],
      views: [],
    },
    THEN,
  )
}

const valueOf = async (driver: SqlDriver, entity: string, id: string, key: string) =>
  (
    await driver.exec(
      "SELECT value FROM events_log_cache WHERE user_id = 111 AND entity = ?1 " +
        "AND entity_id = ?2 AND key = ?3",
      [entity, id, key],
    )
  )[0]?.value

const logCount = async (driver: SqlDriver) =>
  Number((await driver.exec("SELECT COUNT(*) AS n FROM events_log WHERE user_id = 111"))[0].n)

const migrationRows = (driver: SqlDriver) =>
  driver.exec(
    "SELECT entity, entity_id, action, key, value, hlc, id FROM events_log " +
      "WHERE user_id = 111 AND append = 'migration_0038' ORDER BY seq",
  )

describe("migration 0038: pages are headings", () => {
  it("makes every live text page an h1, and leaves every other block as it was", async () => {
    const { driver, tenant } = await open()
    await seed(tenant)
    await driver.execScript(migration0038)
    expect(await valueOf(driver, "block", "garden", "type")).toBe('"h1"')
    expect(await valueOf(driver, "block", "recipes", "type")).toBe('"h1"')
    // A page of another type keeps it.
    expect(await valueOf(driver, "block", "todo1", "type")).toBe('"todo"')
    expect(await valueOf(driver, "block", "h2page", "type")).toBe('"h2"')
    expect(await valueOf(driver, "block", "wall", "type")).toBe('"board"')
    expect(await valueOf(driver, "block", "runs", "type")).toBe('"tracker"')
    // A text block the root does not hold, or a deleted one, stays text.
    expect(await valueOf(driver, "block", "row", "type")).toBe('"text"')
    expect(await valueOf(driver, "block", "gone", "type")).toBe('"text"')
    expect(await valueOf(driver, "block", "loose", "type")).toBe('"text"')
    // The page keeps its root link and its title.
    expect(await valueOf(driver, "link", "corpus_root|garden|child", "deleted")).toBe("null")
    expect(await valueOf(driver, "block", "garden", "text")).toBe('"Garden plans"')
  })

  it("writes one event of key type per page, under its own stamp, and the log folds to the cache", async () => {
    const { driver, tenant } = await open()
    await seed(tenant)
    const before = await logCount(driver)
    await driver.execScript(migration0038)
    expect(await logCount(driver)).toBe(before + 2)
    const rows = await migrationRows(driver)
    expect(rows.map((row) => [row.entity_id, row.action, row.key, row.value])).toEqual([
      ["garden", "set", "type", '"h1"'],
      ["recipes", "set", "type", '"h1"'],
    ])
    expect(rows.every((row) => String(row.hlc).endsWith("-0000-migration:0038"))).toBe(true)
    expect(rows.every((row) => /^evt_root_0038_\d+$/.test(String(row.id)))).toBe(true)
    expect((await verifyLog(tenant)).ok).toBe(true)
  })

  it("keeps every compound SELECT within D1's five terms", () => {
    const terms = (sql: string) => sql.split(/\bUNION\b/i).length
    for (const statement of migration0038.split(";")) {
      expect(terms(statement)).toBeLessThanOrEqual(5)
    }
  })

  const cacheSeq = async (driver: SqlDriver) =>
    Number(
      (await driver.exec("SELECT value FROM meta WHERE user_id = 111 AND key = 'cache_seq'"))[0]
        .value,
    )
  const headSeq = async (driver: SqlDriver) =>
    Number((await driver.exec("SELECT MAX(seq) AS s FROM events_log WHERE user_id = 111"))[0].s)
  /** A cache behind its log: a client's row lands above the watermark, and
   * no append has projected it yet. */
  const fallBehind = (driver: SqlDriver) =>
    driver.exec(
      "INSERT INTO events_log (user_id, seq, id, entity, entity_id, action, key, value, v, " +
        "batch, origin, device, client, cause, actor, base_seq, ref_seq, at, tz, hlc, " +
        "received_at, append, event_id, event_seq) " +
        "SELECT user_id, (SELECT MAX(seq) FROM events_log WHERE user_id = 111) + 1, " +
        "id || '_late', entity, entity_id, action, key, value, v, batch, origin, device, " +
        "client, cause, actor, base_seq, ref_seq, at, tz, hlc, received_at, 'late', NULL, NULL " +
        "FROM events_log WHERE user_id = 111 AND append IS NOT 'migration_0038' " +
        "ORDER BY seq DESC LIMIT 1",
    )

  it("moves the watermark of an up-to-date tenant to its last row, once", async () => {
    const { driver, tenant } = await open()
    await seed(tenant)
    expect(await cacheSeq(driver)).toBe(await headSeq(driver))
    await driver.execScript(migration0038)
    const afterOne = await cacheSeq(driver)
    expect(afterOne).toBe(await headSeq(driver))
    await driver.execScript(migration0038)
    expect(await cacheSeq(driver)).toBe(afterOne)
  })

  it("leaves a tenant whose cache is behind as it is: no events, its pages text, its watermark held", async () => {
    const { driver, tenant } = await open()
    await seed(tenant)
    await fallBehind(driver)
    const held = await cacheSeq(driver)
    expect(held).toBeLessThan(await headSeq(driver))
    const before = await logCount(driver)
    await driver.execScript(migration0038)
    expect(await logCount(driver)).toBe(before)
    expect(await valueOf(driver, "block", "garden", "type")).toBe('"text"')
    expect(await cacheSeq(driver)).toBe(held)
  })

  it("never moves the watermark past rows it did not project, on a second pass", async () => {
    const { driver, tenant } = await open()
    await seed(tenant)
    await driver.execScript(migration0038)
    await fallBehind(driver)
    const held = await cacheSeq(driver)
    await driver.execScript(migration0038)
    expect(await cacheSeq(driver)).toBe(held)
  })

  it("accepts a type stamped later, and does not write the page again", async () => {
    const { driver, tenant } = await open()
    await seed(tenant)
    await driver.execScript(migration0038)
    // A device whose clock is years ahead makes the page text again.
    const later = Date.now() + 10 * 365 * 24 * 3600 * 1000
    await corpusPut(
      tenant,
      {
        nodes: [{ ...node("recipes", "text", "Recipes"), updated_at: later }],
        links: [],
        views: [],
      },
      later,
    )
    expect(await valueOf(driver, "block", "recipes", "type")).toBe('"text"')
    const after = await logCount(driver)
    await driver.execScript(migration0038)
    expect(await logCount(driver)).toBe(after)
    expect(await valueOf(driver, "block", "recipes", "type")).toBe('"text"')
  })

  it("writes nothing on a second pass", async () => {
    const { driver, tenant } = await open()
    await seed(tenant)
    await driver.execScript(migration0038)
    const after = await logCount(driver)
    await driver.execScript(migration0038)
    expect(await logCount(driver)).toBe(after)
    expect((await verifyLog(tenant)).ok).toBe(true)
  })
})
