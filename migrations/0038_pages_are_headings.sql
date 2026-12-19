-- Migration number: 0038    2026-12-19
--
-- Pages are headings (docs/tenant-root.md, section 5.3). Migration 0037 made
-- every live `note` block a `text` block. Finn's ruling (2026-12-19): a page
-- is a header section, not a paragraph. This pass gives every page that
-- 0037 left a paragraph the type `h1`, through the event log, so every
-- device's `events_log_cache` converges by the ordinary pull:
--
-- 1. Every live block of type `text` that the tenant root (`corpus_root`)
--    holds through a live `child` link becomes an `h1` block: one `set` of
--    `type`. A page keeps its root link, its title (`text`) and its props.
--    A board, a tracker and a page of any other type stay as they are, and
--    so does a `text` block that the root does not hold.
-- 2. The cache rows of those events, by stamp.
-- 3. The tenant's `cache_seq` watermark, where the cache was up to date.
--
-- Every event carries this migration's stamp: its clock, counter 0, device
-- `migration:0038`, append and batch `migration_0038`, event ids
-- `evt_root_0038_<seq>`.
--
-- Only a tenant whose cache is up to date is written: its `cache_seq` is
-- at or above the highest seq of its log rows that this migration did not
-- write. Step 1 reads the cache, and a cache that is behind can say
-- something the log no longer does. A tenant that is behind keeps its
-- `text` pages until a later pass: a page of any type draws, so nothing
-- breaks meanwhile.
--
-- It only appends: events to `events_log`, and the cache rows they fold to.
-- Nothing is deleted or rewritten. It is re-runnable: a second pass finds no
-- live root-held `text` block, and writes nothing; the `ON CONFLICT` clauses
-- make a repeated row a no-op. A block that already has an event of this
-- migration is not written again: where a stamp in the future (a device
-- clock ahead) beat this migration's, the later stamp stands, as it does for
-- any edit, and a re-run accepts it rather than append a second losing
-- event. No compound SELECT (D1 allows five terms).

-- 1. `type` = `h1` for every live `text` block the root holds.
INSERT INTO events_log (user_id, seq, id, entity, entity_id, action, key, value, v, batch,
  origin, device, client, cause, actor, base_seq, ref_seq, at, tz, hlc, received_at, append,
  event_id, event_seq)
WITH fresh AS (
  SELECT m.user_id FROM meta m
  WHERE m.key = 'cache_seq' AND CAST(m.value AS INTEGER) >= (SELECT COALESCE(MAX(l.seq), 0)
    FROM events_log l WHERE l.user_id = m.user_id AND l.append IS NOT 'migration_0038')
),
pages AS (
  SELECT c.user_id, c.entity_id
  FROM events_log_cache c
  WHERE c.entity = 'block' AND c.key = 'type' AND c.value = '"text"'
    AND c.user_id IN (SELECT user_id FROM fresh)
    AND EXISTS (SELECT 1 FROM events_log_cache d
      WHERE d.user_id = c.user_id AND d.entity = 'block' AND d.entity_id = c.entity_id
        AND d.key = 'deleted' AND d.value = 'null')
    -- Held by the root: its live `child` link from `corpus_root`.
    AND EXISTS (SELECT 1 FROM events_log_cache r
      WHERE r.user_id = c.user_id AND r.entity = 'link'
        AND r.entity_id = 'corpus_root|' || c.entity_id || '|child'
        AND r.key = 'deleted' AND r.value = 'null')
    -- Written once: a later stamp that beat it stands.
    AND NOT EXISTS (SELECT 1 FROM events_log w
      WHERE w.user_id = c.user_id AND w.append = 'migration_0038' AND w.entity = 'block'
        AND w.entity_id = c.entity_id)
),
numbered AS (
  SELECT p.*,
    ROW_NUMBER() OVER (PARTITION BY p.user_id ORDER BY p.entity_id) AS rn,
    (SELECT COALESCE(MAX(l.seq), 0) FROM events_log l WHERE l.user_id = p.user_id) AS base
  FROM pages p
)
SELECT m.user_id, m.base + m.rn, 'evt_root_0038_' || (m.base + m.rn),
  'block', m.entity_id, 'set', 'type', '"h1"', 2, 'migration_0038', 'system',
  'migration:0038', NULL, 'tenant_root', m.user_id, NULL, NULL,
  CAST(strftime('%s', 'now') AS INTEGER) * 1000, NULL,
  printf('%015d-0000-migration:0038', CAST(strftime('%s', 'now') AS INTEGER) * 1000),
  CAST(strftime('%s', 'now') AS INTEGER) * 1000, 'migration_0038', NULL, NULL
FROM numbered m WHERE true
ON CONFLICT DO NOTHING;

-- 2. The cache rows of the events above, by stamp, as the Worker's append
-- writes them (`CACHE_UPSERT`, worker/handlers/event-log.ts).
INSERT INTO events_log_cache (user_id, entity, entity_id, key, value, hlc, seq, updated_at)
SELECT l.user_id, l.entity, l.entity_id, l.key, l.value, l.hlc, l.seq, l.at
FROM events_log l
WHERE l.append = 'migration_0038'
ON CONFLICT (user_id, entity, entity_id, key) DO UPDATE SET value = excluded.value,
  hlc = excluded.hlc, seq = excluded.seq, updated_at = excluded.updated_at
  WHERE excluded.hlc > events_log_cache.hlc;

-- 3. The watermark moves forward to the end of this pass's rows, for a
-- tenant whose cache was up to date before them: its `cache_seq` + 1 is the
-- lowest seq of this migration above the watermark. A pass that wrote
-- nothing for a tenant finds no such row and leaves the watermark alone, and
-- the watermark never moves back.
INSERT INTO meta (user_id, key, value)
SELECT l.user_id, 'cache_seq', CAST(MAX(l.seq) AS TEXT)
FROM events_log l
WHERE l.append = 'migration_0038'
GROUP BY l.user_id
ON CONFLICT (user_id, key) DO UPDATE SET value = excluded.value
  WHERE CAST(excluded.value AS INTEGER) > CAST(meta.value AS INTEGER)
    AND CAST(meta.value AS INTEGER) + 1 = (SELECT MIN(l.seq) FROM events_log l
      WHERE l.user_id = meta.user_id AND l.append = 'migration_0038'
        AND l.seq > CAST(meta.value AS INTEGER));
