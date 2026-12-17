// tenant-guard: exempt — the raw reads below prove what the migration wrote.
import { describe, expect, it } from "vitest"
import migration0037 from "../../migrations/0037_note_type_goes.sql?raw"
import { CORPUS_ROOT_ID, ROOT_TYPE } from "../../src/data/graph"
import { encodeHlc } from "../../src/data/hlc"
import type { KeyEvent } from "../../src/data/key-events"
import type { SqlDriver } from "../../src/data/sql-driver"
import { ensureTenantMeta, forTenant, type TenantDb } from "../tenancy-db"
import { appendClientKeyEvents, verifyLog } from "./event-log"
import { corpusPut } from "./replica-corpus"
import type { LinkRow, NodeRow } from "./replica-payload"
import { createTenantTestDriver } from "./sqlite-test-driver"

/**
 * Migration 0037 (docs/tenant-root.md, step 3): every live `note` block
 * becomes a `text` block, and every picture a board added that no value has
 * taken is linked under its board, through the event log. Seeded as
 * production is: rows through the row door, and the pictures' `notes_id` as
 * a build before step 3 sends it, through the key-event door.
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
const link = (source: string, destination: string, sort_key: string): LinkRow => ({
  source_id: source,
  destination_id: destination,
  kind: "child",
  sort_key,
  updated_at: THEN,
})

/** Key events of an older build: a picture written in `board`. */
function pictures(ids: readonly string[], board: string): KeyEvent[] {
  let ms = THEN + 10
  const device = "dev.old"
  const row = (entityId: string, action: KeyEvent["action"], key: string, value: unknown) => {
    ms += 1
    return {
      id: `evt_${entityId}_${key || action}`,
      entity: "block" as const,
      entity_id: entityId,
      action,
      key,
      value,
      batch: "b_old",
      device,
      at: ms,
      hlc: encodeHlc({ ms, counter: 0, device }),
      v: 2,
    }
  }
  return ids.flatMap((id) => [
    row(id, "create", "", null),
    row(id, "set", "type", "image"),
    row(id, "set", "text", ""),
    row(id, "set", "notes_id", board),
  ])
}

async function open() {
  const driver = await createTenantTestDriver()
  const tenant = forTenant(driver, { id: 111, login: "u111", name: null })
  await ensureTenantMeta(tenant)
  return { driver, tenant }
}

/** A corpus as step 2 left it: two notes and a board the root holds, a
 * demoted note held by a block, a deleted note, and a board's pictures —
 * one untagged, one tagged, one whose value was deleted. */
async function seed(tenant: TenantDb) {
  await corpusPut(
    tenant,
    {
      nodes: [
        node(CORPUS_ROOT_ID, ROOT_TYPE, ""),
        node("home", "note", "Home"),
        node("h1page", "h1", "Customers"),
        node("wall", "board", "Wall"),
        node("old", "note", "Old note"),
        node("gone", "note", "Gone", THEN + 1),
        node("feat", "ul", "Location"),
        node("v1", "ul", "Lisbon"),
        node("v2", "ul", "Porto", THEN + 2),
      ],
      links: [
        link(CORPUS_ROOT_ID, "home", "a0"),
        link(CORPUS_ROOT_ID, "h1page", "a1"),
        link(CORPUS_ROOT_ID, "wall", "a2"),
        link("home", "old", "a0"),
        link("wall", "feat", "a0"),
        link("feat", "v1", "a0"),
        link("feat", "v2", "a1"),
      ],
      views: [],
    },
    THEN,
  )
  await appendClientKeyEvents(tenant, pictures(["pic_a", "pic_b", "pic_c"], "wall"), {
    actor: tenant.userId,
    origin: "replica",
    now: THEN + 100,
  })
  // pic_b carries a value; pic_c's value was deleted, its link retained.
  await corpusPut(
    tenant,
    { nodes: [], links: [link("v1", "pic_b", "a0"), link("v2", "pic_c", "a0")], views: [] },
    THEN + 200,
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
      "WHERE user_id = 111 AND append = 'migration_0037' ORDER BY seq",
  )

describe("migration 0037: the note type goes", () => {
  it("makes every live note a text block, and leaves a deleted one as it was", async () => {
    const { driver, tenant } = await open()
    await seed(tenant)
    await driver.execScript(migration0037)
    expect(await valueOf(driver, "block", "home", "type")).toBe('"text"')
    expect(await valueOf(driver, "block", "old", "type")).toBe('"text"')
    expect(await valueOf(driver, "block", "gone", "type")).toBe('"note"')
    expect(await valueOf(driver, "block", "h1page", "type")).toBe('"h1"')
    expect(await valueOf(driver, "block", "wall", "type")).toBe('"board"')
    // The page keeps its root link and its title.
    expect(await valueOf(driver, "link", "corpus_root|home|child", "deleted")).toBe("null")
    expect(await valueOf(driver, "block", "home", "text")).toBe('"Home"')
  })

  it("links an untagged picture under its board, after the board's children", async () => {
    const { driver, tenant } = await open()
    await seed(tenant)
    await driver.execScript(migration0037)
    expect(await valueOf(driver, "link", "wall|pic_a|child", "deleted")).toBe("null")
    expect(await valueOf(driver, "link", "wall|pic_c|child", "deleted")).toBe("null")
    // A tagged picture stays with its value.
    expect(await valueOf(driver, "link", "wall|pic_b|child", "deleted")).toBeUndefined()
    const keyA = JSON.parse(String(await valueOf(driver, "link", "wall|pic_a|child", "sort_key")))
    const keyC = JSON.parse(String(await valueOf(driver, "link", "wall|pic_c|child", "sort_key")))
    expect(keyA > "a0" && keyC > keyA).toBe(true)
  })

  it("writes one event per note and five per link, under its own stamp, and the log folds to the cache", async () => {
    const { driver, tenant } = await open()
    await seed(tenant)
    const before = await logCount(driver)
    await driver.execScript(migration0037)
    expect(await logCount(driver)).toBe(before + 2 + 2 * 5)
    const rows = await migrationRows(driver)
    expect(rows.every((row) => String(row.hlc).endsWith("-0000-migration:0037"))).toBe(true)
    expect(rows.every((row) => /^evt_root_0037_\d+$/.test(String(row.id)))).toBe(true)
    expect((await verifyLog(tenant)).ok).toBe(true)
  })

  it("keeps every compound SELECT within D1's five terms", () => {
    const terms = (sql: string) => sql.split(/\bUNION\b/i).length
    for (const statement of migration0037.split(";")) {
      expect(terms(statement)).toBeLessThanOrEqual(5)
    }
  })

  const cacheSeq = async (driver: SqlDriver) =>
    Number(
      (
        await driver.exec(
          "SELECT value FROM meta WHERE user_id = 111 AND key = 'cache_seq'",
        )
      )[0].value,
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
        "FROM events_log WHERE user_id = 111 AND append IS NOT 'migration_0037' " +
        "ORDER BY seq DESC LIMIT 1",
    )

  it("moves the watermark of an up-to-date tenant to its last row, once", async () => {
    const { driver, tenant } = await open()
    await seed(tenant)
    expect(await cacheSeq(driver)).toBe(await headSeq(driver))
    await driver.execScript(migration0037)
    const afterOne = await cacheSeq(driver)
    expect(afterOne).toBe(await headSeq(driver))
    await driver.execScript(migration0037)
    expect(await cacheSeq(driver)).toBe(afterOne)
  })

  it("leaves a tenant whose cache is behind as it is: no events, its notes typed note, its watermark held", async () => {
    const { driver, tenant } = await open()
    await seed(tenant)
    await fallBehind(driver)
    const held = await cacheSeq(driver)
    expect(held).toBeLessThan(await headSeq(driver))
    const before = await logCount(driver)
    await driver.execScript(migration0037)
    expect(await logCount(driver)).toBe(before)
    expect(await valueOf(driver, "block", "home", "type")).toBe('"note"')
    expect(await cacheSeq(driver)).toBe(held)
  })

  it("never moves the watermark past rows it did not project, on a second pass", async () => {
    const { driver, tenant } = await open()
    await seed(tenant)
    await driver.execScript(migration0037)
    // The tenant falls behind after the first pass; the second writes
    // nothing for it and must not jump the watermark to the head.
    await fallBehind(driver)
    const held = await cacheSeq(driver)
    await driver.execScript(migration0037)
    expect(await cacheSeq(driver)).toBe(held)
  })

  it("makes a board from before 0020 a board, not text", async () => {
    const { driver, tenant } = await open()
    await seed(tenant)
    await corpusPut(
      tenant,
      {
        nodes: [{ ...node("oldwall", "note", "Old wall"), props: '{"board":true}' }],
        links: [link(CORPUS_ROOT_ID, "oldwall", "a3")],
        views: [],
      },
      THEN + 300,
    )
    await driver.execScript(migration0037)
    expect(await valueOf(driver, "block", "oldwall", "type")).toBe('"board"')
    expect((await verifyLog(tenant)).ok).toBe(true)
  })

  it("accepts a board link tombstone stamped later, and does not write it again", async () => {
    const { driver, tenant } = await open()
    await seed(tenant)
    // A device whose clock is years ahead unlinked pic_a from the board.
    const later = Date.now() + 10 * 365 * 24 * 3600 * 1000
    await corpusPut(
      tenant,
      { nodes: [], links: [{ ...link("wall", "pic_a", "a5"), deleted_at: later }], views: [] },
      later,
    )
    await driver.execScript(migration0037)
    expect(await valueOf(driver, "link", "wall|pic_a|child", "deleted")).not.toBe("null")
    const after = await logCount(driver)
    await driver.execScript(migration0037)
    expect(await logCount(driver)).toBe(after)
  })

  it("writes nothing on a second pass", async () => {
    const { driver, tenant } = await open()
    await seed(tenant)
    await driver.execScript(migration0037)
    const after = await logCount(driver)
    await driver.execScript(migration0037)
    expect(await logCount(driver)).toBe(after)
    expect((await verifyLog(tenant)).ok).toBe(true)
  })
})
