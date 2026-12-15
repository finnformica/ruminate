// Test-only engine for the worker suites: a `SqlDriver` over `node:sqlite`,
// plus a D1-shaped facade over it and the real corpus schema on top.
//
// This deliberately duplicates the *loading* trick of
// `src/data/sql-node-test-driver.ts` instead of importing it: that module has
// `import type * as nodeSqlite from "node:sqlite"`, which `check:worker`
// (compiled against workers-types only, no node types) cannot resolve — so
// the minimal surface is hand-typed here, the same pattern `replica.test.ts`
// has always used.

import migration0001 from "../../migrations/0001_init.sql?raw"
import migration0002 from "../../migrations/0002_nodes.sql?raw"
import migration0004 from "../../migrations/0004_tenant_columns.sql?raw"
import migration0005 from "../../migrations/0005_row_seq.sql?raw"
import migration0006 from "../../migrations/0006_notes_id.sql?raw"
import migration0015 from "../../migrations/0015_views.sql?raw"
import migration0016 from "../../migrations/0016_retire_view_props.sql?raw"
import migration0020 from "../../migrations/0020_board_type.sql?raw"
import migration0021 from "../../migrations/0021_note_views.sql?raw"
import migration0023 from "../../migrations/0023_events.sql?raw"
import migration0024 from "../../migrations/0024_event_hlc.sql?raw"
import migration0025 from "../../migrations/0025_projection_stamps.sql?raw"
import migration0027 from "../../migrations/0027_view_stack.sql?raw"
import migration0028 from "../../migrations/0028_events_log.sql?raw"
import migration0029 from "../../migrations/0029_backfill_delta_mat_values.sql?raw"
import migration0031 from "../../migrations/0031_drop_views.sql?raw"
import migration0032 from "../../migrations/0032_events_log_cache.sql?raw"
import migration0034 from "../../migrations/0034_cache_pinned_index.sql?raw"
import migration0035 from "../../migrations/0035_tenant_root_links.sql?raw"
import migration0036 from "../../migrations/0036_tenant_root_links_again.sql?raw"
import migration0003 from "../../migrations/0003_control_plane.sql?raw"
import migration0010 from "../../migrations/0010_user_email.sql?raw"
import migration0011 from "../../migrations/0011_user_email_required.sql?raw"
import migration0013 from "../../migrations/0013_feature_flags.sql?raw"
import migration0014 from "../../migrations/0014_invites.sql?raw"
import migration0018 from "../../migrations/0018_anthropic_keys.sql?raw"
import migration0019 from "../../migrations/0019_ai_usage.sql?raw"
import migration0022 from "../../migrations/0022_ai_history.sql?raw"
import { ensureCorpusSchema } from "../../src/data/corpus-schema"
import type { SqlDriver, SqlValue } from "../../src/data/sql-driver"

interface SqliteStatement {
  run(...params: (string | number | null)[]): unknown
  all(...params: (string | number | null)[]): Record<string, unknown>[]
}
interface SqliteDatabase {
  prepare(sql: string): SqliteStatement
  exec(sql: string): void
}
const proc = (globalThis as { process?: { getBuiltinModule?: (id: string) => unknown } }).process
const sqlite = proc?.getBuiltinModule?.("node:sqlite") as
  { DatabaseSync: new (path: string) => SqliteDatabase } | undefined

/** An in-memory real-SQLite `SqlDriver` — the engine behind the worker-side
 * conformance tests (tenancy, corpus ops, migration, routing). */
export function createTestSqlDriver(): SqlDriver {
  if (!sqlite) throw new Error("node:sqlite is unavailable — tests require Node >= 22.5")
  const db = new sqlite.DatabaseSync(":memory:")
  return {
    exec: (sql, params = []) => {
      const statement = db.prepare(sql)
      // What returns rows, not what a statement opens with. `WITH RECURSIVE …
      // SELECT` is a query, and so is `UPDATE … RETURNING`; reading either
      // with `.run()` hands back `[]` rather than rows. D1 does not care, so a
      // statement that works in production would silently return nothing here
      // — the worst way for a test to lie.
      if (/^\s*(?:select|with|explain)\b/i.test(sql) || /\breturning\b/i.test(sql)) {
        return Promise.resolve(statement.all(...params) as Record<string, SqlValue>[])
      }
      statement.run(...params)
      return Promise.resolve([])
    },
    batch: (statements) => {
      db.exec("BEGIN")
      try {
        for (const { sql, params = [] } of statements) {
          db.prepare(sql).run(...params)
        }
        db.exec("COMMIT")
      } catch (error) {
        db.exec("ROLLBACK")
        throw error
      }
      return Promise.resolve()
    },
    execScript: (sql) => {
      db.exec(sql)
      return Promise.resolve()
    },
    close: () => Promise.resolve(),
  }
}

/**
 * A database in the **exact shape production D1 is in**: the real migration
 * files, applied by the shared ladder in its `"columns"` mode, in the order
 * D1 applies them. Nothing in the worker suites hand-writes corpus DDL, so a
 * schema change that would break the deployed database breaks the tests
 * first.
 */
export async function createTenantTestDriver(
  options: { views?: boolean; tenantRoot?: boolean } = {},
): Promise<SqlDriver> {
  const driver = createTestSqlDriver()
  await ensureCorpusSchema(
    driver,
    {
      init: migration0001,
      nodes: migration0002,
      tenantColumns: migration0004,
      rowSeq: migration0005,
      notesId: migration0006,
      views: migration0015,
      retireViewProps: migration0016,
      boardType: migration0020,
      noteViews: migration0021,
      events: migration0023,
      eventHlc: migration0024,
      projectionStamps: migration0025,
      viewStack: migration0027,
      eventsLog: migration0028,
    },
    "columns",
  )
  // D1 only: a data migration (the backfill of `delta_mat_values` from the
  // props column), with no local step to pair with.
  await driver.execScript(migration0029)
  // D1 only: the `views` table dropped (docs/removing-views.md). `views`
  // keeps it, for a suite that runs 0030's genesis first, as production did.
  if (!options.views) await driver.execScript(migration0031)
  // D1 only: the cache of the log and its backfill (docs/events-log-cache.md).
  // The local ladder's v18 step makes the browser's copy without the
  // backfill: a device takes a snapshot of the replica's instead.
  await driver.execScript(migration0032)
  // D1 only: the pinned-nodes index the first screen reads on; the local
  // ladder's v18 step made the browser's.
  await driver.execScript(migration0034)
  // D1 only: a root link for every live note (docs/tenant-root.md, step 1),
  // a data migration with no local step. `tenantRoot: false` keeps it for a
  // suite that seeds notes first and runs it itself, as production did.
  // The same backfill again before step 2 reads the root (0036).
  if (options.tenantRoot !== false) {
    await driver.execScript(migration0035)
    await driver.execScript(migration0036)
  }
  return driver
}

/**
 * The control plane in the exact shape production D1 is in: the real 0003,
 * 0010, 0011, 0013 and 0014 files in order — `users` (address mandatory),
 * `feature_flags`, then `invites` (0014 also drops the allowlist 0003 made).
 * Feature tables (MCP tokens, shares) are applied by the suites that need them.
 */
export async function applyControlPlane(driver: SqlDriver): Promise<void> {
  await driver.execScript(migration0003)
  await driver.execScript(migration0010)
  await driver.execScript(migration0011)
  await driver.execScript(migration0013)
  await driver.execScript(migration0014)
  await driver.execScript(migration0018)
  await driver.execScript(migration0019)
  await driver.execScript(migration0022)
}

/**
 * An account as the sign-in callback leaves it: a `users` row with the
 * address `<login>@example.com`. The API path cannot provision a row (the
 * address is mandatory and only the callback carries one), so a suite that
 * drives the API as a user signs that user in here first.
 */
export async function signInUser(
  driver: SqlDriver,
  githubId: number,
  login = `u${githubId}`,
): Promise<void> {
  await driver.exec(
    "INSERT INTO users (github_id, login, created_at, email) VALUES (?1, ?2, 1, ?3) " +
      "ON CONFLICT (github_id) DO NOTHING",
    [githubId, login, `${login}@example.com`],
  )
}

/**
 * Wrap a `SqlDriver` in just enough of the `D1Database` surface for
 * `createD1SqlDriver` (worker/d1-sql-driver.ts) to run against it — so tests
 * drive the exact production code path (`requireSession` → `resolveTenancy`,
 * the tenant data path) with a real SQL engine behind the fake binding.
 */
export function asFakeD1(driver: SqlDriver): D1Database {
  interface FakeStatement {
    bind(...params: SqlValue[]): FakeStatement
    all(): Promise<{ results: Record<string, SqlValue>[] }>
    first(): Promise<Record<string, SqlValue> | null>
    run(): Promise<unknown>
  }
  const prepare = (sql: string): FakeStatement => {
    const withParams = (params: SqlValue[]): FakeStatement => ({
      bind: (...next: SqlValue[]) => withParams(next),
      all: async () => ({ results: await driver.exec(sql, params) }),
      first: async () => (await driver.exec(sql, params))[0] ?? null,
      run: async () => {
        await driver.exec(sql, params)
        return {}
      },
    })
    return withParams([])
  }
  const fake = {
    prepare,
    batch: (statements: FakeStatement[]) =>
      Promise.all(statements.map((statement) => statement.run())),
    exec: (sql: string) => driver.execScript(sql),
  }
  return fake as unknown as D1Database
}
