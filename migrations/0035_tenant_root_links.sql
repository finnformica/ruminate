-- Migration number: 0035    2026-12-13
--
-- The tenant root holds every note (docs/tenant-root.md, step 1). A note is
-- a position: a block is top level when the root — the block `corpus_root`,
-- one per tenant — holds it with a `child` link. Until now the root was
-- ordering-only (src/data/note-order.ts): it held the notes the user had
-- dragged into an order, and the lists fell back to the type for the rest.
-- This migration gives every live note of every tenant a live root link,
-- so the root is complete and a later step can read it as the truth.
--
-- Everything is written THROUGH THE EVENT LOG, as a device writes a batch
-- (`opsToKeyEvents`, src/data/key-events.ts), so every device converges by
-- the ordinary pull (docs/events-log-cache.md, "Sync is the log"):
--
-- 1. For a tenant with a live note and no live root block: the four events
--    a `create` op writes — the liveness row and a `set` of `type`, `text`
--    and `notes_id`.
-- 2. For every live note (type `note`, `board` or `tracker`) the root does
--    not hold with a live link: the five events a `link` op writes — the
--    liveness row and a `set` of `source_id`, `destination_id`, `kind` and
--    `sort_key`. The notes the root already holds keep their keys. The new
--    links come after them, in title order (the order the notes page shows
--    today), so the page does not change on the day.
-- 3. The cache rows of those events (`events_log_cache`), and the tenant's
--    `cache_seq` watermark where the cache was up to date before.
--
-- Every event carries the migration's own stamp — its clock, counter 0,
-- device `migration:0035` — and an id made of its seq (`evt_root_0035_<seq>`,
-- unique per tenant and short, whatever the note's id is), so a tombstoned root link (a note dragged once
-- and later deleted and restored, say) is revived under a stamp above the
-- tombstone's. A `create` on a dead entity is what revives it: its
-- liveness row reads `null` (`registerOf`, src/data/cache-rows.ts).
--
-- The sort keys: fractional indices (`fractional-indexing`), as every link
-- carries. The new keys extend the highest key the root holds (or `a0`, the
-- first key the library mints) by three characters from the digits that
-- sort after `0`, so each is a valid key, strictly above the held ones, in
-- rank order, and the library can generate between any two of them. Up to
-- 226,981 notes per tenant take distinct keys.
--
-- Re-runnable: a second pass finds every note held and writes nothing. Every
-- compound SELECT here has two terms (D1 allows five).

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
SELECT m.user_id, m.base + m.rn, 'evt_root_0035_' || (m.base + m.rn),
  'block', 'corpus_root', m.action, m.k, m.val, 2, 'migration_0035', 'system',
  'migration:0035', NULL, 'tenant_root', m.user_id, NULL, NULL,
  CAST(strftime('%s', 'now') AS INTEGER) * 1000, NULL,
  printf('%015d-0000-migration:0035', CAST(strftime('%s', 'now') AS INTEGER) * 1000),
  CAST(strftime('%s', 'now') AS INTEGER) * 1000, 'migration_0035', NULL, NULL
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
SELECT m.user_id, m.base + m.rn, 'evt_root_0035_' || (m.base + m.rn),
  'link', 'corpus_root|' || m.note_id || '|child', m.action, m.k, m.val, 2, 'migration_0035',
  'system', 'migration:0035', NULL, 'tenant_root', m.user_id, NULL, NULL,
  CAST(strftime('%s', 'now') AS INTEGER) * 1000, NULL,
  printf('%015d-0000-migration:0035', CAST(strftime('%s', 'now') AS INTEGER) * 1000),
  CAST(strftime('%s', 'now') AS INTEGER) * 1000, 'migration_0035', NULL, NULL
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
WHERE l.append = 'migration_0035'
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
WHERE l.append = 'migration_0035'
GROUP BY l.user_id
ON CONFLICT (user_id, key) DO UPDATE SET value = excluded.value
  WHERE CAST(meta.value AS INTEGER) + 1 >= (SELECT MIN(l.seq) FROM events_log l
    WHERE l.user_id = meta.user_id AND l.append = 'migration_0035');
