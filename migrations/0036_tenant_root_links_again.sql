-- Migration number: 0036    2026-12-15
--
-- The backfill of migrations/0035, run again (docs/tenant-root.md, step 2,
-- open question 7). Step 2 reads the tenant root as the truth for "what is
-- a note": a note is a block the root — the block `corpus_root`, one per
-- tenant — holds with a live `child` link, and a note the root does not
-- hold is not listed anywhere. Between step 1 and step 2 the MCP server
-- could make a note (`create_note`) without a root link: its row door
-- writes one only from step 2 on. This pass gives every such note its root
-- link before the read side ships, so no note leaves the lists.
--
-- The statements are those of 0035, with this migration's own stamp —
-- device `migration:0036`, append and batch `migration_0036`, event ids
-- `evt_root_0036_<seq>`. What 0035 says holds here:
--
-- 1. For a tenant with a live note and no live root block: the four events
--    a `create` op writes.
-- 2. For every live note (type `note`, `board` or `tracker`) the root does
--    not hold with a live link: the five events a `link` op writes, after
--    the held ones, in title order.
-- 3. The cache rows of those events, by stamp.
-- 4. The tenant's `cache_seq` watermark, where the cache was up to date.
--
-- It only appends: events to `events_log`, and the cache rows they fold to.
-- Nothing is deleted or rewritten. It is re-runnable: a pass finds every
-- note the root holds and writes nothing, and the `ON CONFLICT` clauses
-- make a repeated row a no-op. On prod on 2026-12-15, after 0035, every
-- live note of every tenant had a live root link, so this pass writes
-- nothing unless the MCP server made a note since. Every compound SELECT
-- has two terms (D1 allows five).
--
-- It runs once, before the step 2 Worker. After that, Demote leaves a
-- block's type as it is, so a demoted `note` is a live note-typed block the
-- root does not hold: a later pass of this backfill would promote it again.
-- The migration ledger runs it once; do not copy it into a later migration.

-- 1. The root block, where a tenant with a live note has no live root.
INSERT INTO events_log (user_id, seq, id, entity, entity_id, action, key, value, v, batch,
  origin, device, client, cause, actor, base_seq, ref_seq, at, tz, hlc, received_at, append,
  event_id, event_seq)
WITH tenants AS (
  SELECT DISTINCT c.user_id
  FROM events_log_cache c
  WHERE c.entity = 'block' AND c.key = 'type'
    AND c.value IN ('"note"', '"board"', '"tracker"')
    AND EXISTS (SELECT 1 FROM events_log_cache d
      WHERE d.user_id = c.user_id AND d.entity = 'block' AND d.entity_id = c.entity_id
        AND d.key = 'deleted' AND d.value = 'null')
    AND NOT EXISTS (SELECT 1 FROM events_log_cache r
      WHERE r.user_id = c.user_id AND r.entity = 'block' AND r.entity_id = 'corpus_root'
        AND r.key = 'deleted' AND r.value = 'null')
),
rows AS (
  SELECT t.user_id, 'create' AS action, '' AS k, 'null' AS val, 0 AS n FROM tenants t
  UNION ALL
  SELECT t.user_id, 'set', json_extract(j.value, '$.k'), j.value -> '$.v',
    json_extract(j.value, '$.n')
  FROM tenants t, json_each('[{"k":"type","v":"corpus_root","n":1},{"k":"text","v":"","n":2},
    {"k":"notes_id","v":null,"n":3}]') AS j
),
numbered AS (
  SELECT r.*,
    ROW_NUMBER() OVER (PARTITION BY r.user_id ORDER BY r.n) AS rn,
    (SELECT COALESCE(MAX(l.seq), 0) FROM events_log l WHERE l.user_id = r.user_id) AS base
  FROM rows r
)
SELECT m.user_id, m.base + m.rn, 'evt_root_0036_' || (m.base + m.rn),
  'block', 'corpus_root', m.action, m.k, m.val, 2, 'migration_0036', 'system',
  'migration:0036', NULL, 'tenant_root', m.user_id, NULL, NULL,
  CAST(strftime('%s', 'now') AS INTEGER) * 1000, NULL,
  printf('%015d-0000-migration:0036', CAST(strftime('%s', 'now') AS INTEGER) * 1000),
  CAST(strftime('%s', 'now') AS INTEGER) * 1000, 'migration_0036', NULL, NULL
FROM numbered m WHERE true
ON CONFLICT DO NOTHING;

-- 2. A root link for every live note the root does not hold.
INSERT INTO events_log (user_id, seq, id, entity, entity_id, action, key, value, v, batch,
  origin, device, client, cause, actor, base_seq, ref_seq, at, tz, hlc, received_at, append,
  event_id, event_seq)
WITH notes AS (
  SELECT c.user_id, c.entity_id AS note_id,
    COALESCE((SELECT json_extract(x.value, '$') FROM events_log_cache x
      WHERE x.user_id = c.user_id AND x.entity = 'block' AND x.entity_id = c.entity_id
        AND x.key = 'text'), '') AS title
  FROM events_log_cache c
  WHERE c.entity = 'block' AND c.key = 'type'
    AND c.value IN ('"note"', '"board"', '"tracker"')
    AND EXISTS (SELECT 1 FROM events_log_cache d
      WHERE d.user_id = c.user_id AND d.entity = 'block' AND d.entity_id = c.entity_id
        AND d.key = 'deleted' AND d.value = 'null')
    AND NOT EXISTS (SELECT 1 FROM events_log_cache l
      WHERE l.user_id = c.user_id AND l.entity = 'link'
        AND l.entity_id = 'corpus_root|' || c.entity_id || '|child'
        AND l.key = 'deleted' AND l.value = 'null')
),
-- The live links the root holds, and the highest key among them per tenant.
held AS (
  SELECT s.user_id, s.entity_id
  FROM events_log_cache s
  WHERE s.entity = 'link' AND s.key = 'source_id' AND s.value = '"corpus_root"'
    AND EXISTS (SELECT 1 FROM events_log_cache d
      WHERE d.user_id = s.user_id AND d.entity = 'link' AND d.entity_id = s.entity_id
        AND d.key = 'deleted' AND d.value = 'null')
),
base AS (
  SELECT h.user_id, MAX(json_extract(k.value, '$')) AS key
  FROM held h JOIN events_log_cache k
    ON k.user_id = h.user_id AND k.entity = 'link' AND k.entity_id = h.entity_id
      AND k.key = 'sort_key'
  GROUP BY h.user_id
),
ranked AS (
  SELECT n.user_id, n.note_id,
    COALESCE(b.key, 'a0')
      || substr('123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz',
        ((n.rn - 1) / 3721) % 61 + 1, 1)
      || substr('123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz',
        ((n.rn - 1) / 61) % 61 + 1, 1)
      || substr('123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz',
        (n.rn - 1) % 61 + 1, 1) AS sort_key
  FROM (
    SELECT n.*, ROW_NUMBER() OVER (PARTITION BY n.user_id ORDER BY lower(n.title), n.note_id) AS rn
    FROM notes n
  ) AS n
  LEFT JOIN base b ON b.user_id = n.user_id
),
rows AS (
  SELECT r.user_id, r.note_id, r.sort_key, 'create' AS action, '' AS k, 'null' AS val, 0 AS n
  FROM ranked r
  UNION ALL
  SELECT r.user_id, r.note_id, r.sort_key, 'set', json_extract(j.value, '$.k'),
    CASE json_extract(j.value, '$.k')
      WHEN 'source_id' THEN '"corpus_root"'
      WHEN 'destination_id' THEN json_quote(r.note_id)
      WHEN 'kind' THEN '"child"'
      ELSE json_quote(r.sort_key)
    END,
    json_extract(j.value, '$.n')
  FROM ranked r, json_each('[{"k":"source_id","n":1},{"k":"destination_id","n":2},
    {"k":"kind","n":3},{"k":"sort_key","n":4}]') AS j
),
numbered AS (
  SELECT r.*,
    ROW_NUMBER() OVER (PARTITION BY r.user_id ORDER BY r.sort_key, r.note_id, r.n) AS rn,
    (SELECT COALESCE(MAX(l.seq), 0) FROM events_log l WHERE l.user_id = r.user_id) AS base
  FROM rows r
)
SELECT m.user_id, m.base + m.rn, 'evt_root_0036_' || (m.base + m.rn),
  'link', 'corpus_root|' || m.note_id || '|child', m.action, m.k, m.val, 2, 'migration_0036',
  'system', 'migration:0036', NULL, 'tenant_root', m.user_id, NULL, NULL,
  CAST(strftime('%s', 'now') AS INTEGER) * 1000, NULL,
  printf('%015d-0000-migration:0036', CAST(strftime('%s', 'now') AS INTEGER) * 1000),
  CAST(strftime('%s', 'now') AS INTEGER) * 1000, 'migration_0036', NULL, NULL
FROM numbered m WHERE true
ON CONFLICT DO NOTHING;

-- 3. The cache rows of the events above, by stamp, as the Worker's append
-- writes them (`CACHE_UPSERT`, worker/handlers/event-log.ts): a `set` its
-- register, a `create` the liveness row `deleted` as `null`.
INSERT INTO events_log_cache (user_id, entity, entity_id, key, value, hlc, seq, updated_at)
SELECT l.user_id, l.entity, l.entity_id,
  CASE WHEN l.action = 'set' THEN l.key ELSE 'deleted' END,
  CASE WHEN l.action = 'set' THEN l.value ELSE 'null' END,
  l.hlc, l.seq, l.at
FROM events_log l
WHERE l.append = 'migration_0036'
ON CONFLICT (user_id, entity, entity_id, key) DO UPDATE SET value = excluded.value,
  hlc = excluded.hlc, seq = excluded.seq, updated_at = excluded.updated_at
  WHERE excluded.hlc > events_log_cache.hlc;

-- 4. The watermark moves to the end of the log for a tenant whose cache was
-- up to date before (its `cache_seq` was the seq before this migration's
-- first row). A tenant that was behind keeps its watermark, and the next
-- append projects the rows above it (`catchUpStatements`), as it would
-- have anyway.
INSERT INTO meta (user_id, key, value)
SELECT l.user_id, 'cache_seq', CAST(MAX(l.seq) AS TEXT)
FROM events_log l
WHERE l.append = 'migration_0036'
GROUP BY l.user_id
ON CONFLICT (user_id, key) DO UPDATE SET value = excluded.value
  WHERE CAST(meta.value AS INTEGER) + 1 >= (SELECT MIN(l.seq) FROM events_log l
    WHERE l.user_id = meta.user_id AND l.append = 'migration_0036');
