-- Migration number: 0037    2026-12-17
--
-- Tenant root, step 3 (docs/tenant-root.md, section 5): the note type goes.
-- A page is a block the tenant root holds, of any type, and nothing reads a
-- block's `type` to ask whether it is a page, or its `notes_id` to ask which
-- note it was written in. Two kinds of row still carry what the old rules
-- said, and this pass rewrites them through the event log, so every
-- device's `events_log_cache` converges by the ordinary pull:
--
-- 1. Every live block of type `note` becomes a `text` block: one `set` of
--    `type`. A page keeps its root link, its title (`text`) and its props;
--    a demoted note held by a block becomes a plain row there. A board from
--    before migrations/0020 — a `note` whose props carry `board: true`
--    (`isLegacyBoard`, src/data/graph.ts) — becomes a `board`, not text.
-- 2. Every picture a board added that no value has taken yet — a live image
--    block whose `notes_id` names a live `board`, held by no live block —
--    is linked under that board: the five events a `link` op writes, after
--    the board's last child, in id order. A board's untagged pictures are
--    its own children from step 3 on (docs/boards.md); before, they were
--    found in the board's Unassigned basket by `notes_id`.
-- 3. The cache rows of those events, by stamp.
-- 4. The tenant's `cache_seq` watermark, where the cache was up to date.
--
-- Every event carries this migration's stamp: its clock, counter 0, device
-- `migration:0037`, append and batch `migration_0037`, event ids
-- `evt_root_0037_<seq>`. A tombstoned board link is revived by the create,
-- under a stamp above the tombstone's.
--
-- Only a tenant whose cache is up to date is written: its `cache_seq` is
-- at or above the highest seq of its log rows that this migration did not
-- write. Steps 1 and 2 read the cache, and a cache that is behind can say
-- something the log no longer does. A tenant that is behind keeps its live
-- `note` blocks until a later pass: the app reads a stored `note` as
-- `text` (`asBlockType`), so nothing breaks meanwhile.
--
-- It only appends: events to `events_log`, and the cache rows they fold to.
-- Nothing is deleted or rewritten. It is re-runnable: a second pass finds no
-- live `note` block and no untagged picture outside its board, and writes
-- nothing; the `ON CONFLICT` clauses make a repeated row a no-op. A block or
-- a board link that already has an event of this migration is not written
-- again: where a stamp in the future (a device clock ahead) beat this
-- migration's, the later stamp stands, as it does for any edit, and a re-run
-- accepts it rather than append a second losing event. Every compound SELECT
-- has two terms (D1 allows five). A deleted `note` block is left as it is:
-- Recently deleted reads its type to restore a delete made before migration
-- 0035 (src/data/deleted-notes.ts).

-- 1. `type` = `text` (or `board`, for a board from before 0020) for every
-- live block of type `note`.
INSERT INTO events_log (user_id, seq, id, entity, entity_id, action, key, value, v, batch,
  origin, device, client, cause, actor, base_seq, ref_seq, at, tz, hlc, received_at, append,
  event_id, event_seq)
WITH fresh AS (
  SELECT m.user_id FROM meta m
  WHERE m.key = 'cache_seq' AND CAST(m.value AS INTEGER) >= (SELECT COALESCE(MAX(l.seq), 0)
    FROM events_log l WHERE l.user_id = m.user_id AND l.append IS NOT 'migration_0037')
),
notes AS (
  SELECT c.user_id, c.entity_id,
    CASE WHEN EXISTS (SELECT 1 FROM events_log_cache b
      WHERE b.user_id = c.user_id AND b.entity = 'block' AND b.entity_id = c.entity_id
        AND b.key = 'props.board' AND b.value = 'true') THEN '"board"' ELSE '"text"' END AS type
  FROM events_log_cache c
  WHERE c.entity = 'block' AND c.key = 'type' AND c.value = '"note"'
    AND c.user_id IN (SELECT user_id FROM fresh)
    AND EXISTS (SELECT 1 FROM events_log_cache d
      WHERE d.user_id = c.user_id AND d.entity = 'block' AND d.entity_id = c.entity_id
        AND d.key = 'deleted' AND d.value = 'null')
    -- Written once: a later stamp that beat it stands.
    AND NOT EXISTS (SELECT 1 FROM events_log w
      WHERE w.user_id = c.user_id AND w.append = 'migration_0037' AND w.entity = 'block'
        AND w.entity_id = c.entity_id)
),
numbered AS (
  SELECT n.*,
    ROW_NUMBER() OVER (PARTITION BY n.user_id ORDER BY n.entity_id) AS rn,
    (SELECT COALESCE(MAX(l.seq), 0) FROM events_log l WHERE l.user_id = n.user_id) AS base
  FROM notes n
)
SELECT m.user_id, m.base + m.rn, 'evt_root_0037_' || (m.base + m.rn),
  'block', m.entity_id, 'set', 'type', m.type, 2, 'migration_0037', 'system',
  'migration:0037', NULL, 'tenant_root', m.user_id, NULL, NULL,
  CAST(strftime('%s', 'now') AS INTEGER) * 1000, NULL,
  printf('%015d-0000-migration:0037', CAST(strftime('%s', 'now') AS INTEGER) * 1000),
  CAST(strftime('%s', 'now') AS INTEGER) * 1000, 'migration_0037', NULL, NULL
FROM numbered m WHERE true
ON CONFLICT DO NOTHING;

-- 2. A link from its board for every untagged picture the board added.
INSERT INTO events_log (user_id, seq, id, entity, entity_id, action, key, value, v, batch,
  origin, device, client, cause, actor, base_seq, ref_seq, at, tz, hlc, received_at, append,
  event_id, event_seq)
WITH fresh AS (
  SELECT m.user_id FROM meta m
  WHERE m.key = 'cache_seq' AND CAST(m.value AS INTEGER) >= (SELECT COALESCE(MAX(l.seq), 0)
    FROM events_log l WHERE l.user_id = m.user_id AND l.append IS NOT 'migration_0037')
),
pictures AS (
  SELECT c.user_id, c.entity_id AS image_id, json_extract(h.value, '$') AS board_id
  FROM events_log_cache c
  JOIN events_log_cache h ON h.user_id = c.user_id AND h.entity = 'block'
    AND h.entity_id = c.entity_id AND h.key = 'notes_id'
  JOIN events_log_cache b ON b.user_id = c.user_id AND b.entity = 'block'
    AND b.entity_id = json_extract(h.value, '$') AND b.key = 'type' AND b.value = '"board"'
  WHERE c.entity = 'block' AND c.key = 'type' AND c.value = '"image"'
    AND c.user_id IN (SELECT user_id FROM fresh)
    -- Written once: a tombstone stamped later than this link stands.
    AND NOT EXISTS (SELECT 1 FROM events_log w
      WHERE w.user_id = c.user_id AND w.append = 'migration_0037' AND w.entity = 'link'
        AND w.entity_id = json_extract(h.value, '$') || '|' || c.entity_id || '|child')
    AND EXISTS (SELECT 1 FROM events_log_cache d
      WHERE d.user_id = c.user_id AND d.entity = 'block' AND d.entity_id = c.entity_id
        AND d.key = 'deleted' AND d.value = 'null')
    AND EXISTS (SELECT 1 FROM events_log_cache d
      WHERE d.user_id = c.user_id AND d.entity = 'block' AND d.entity_id = b.entity_id
        AND d.key = 'deleted' AND d.value = 'null')
    -- Held by no live block: no live link to it whose source is live.
    AND NOT EXISTS (SELECT 1 FROM events_log_cache p
      JOIN events_log_cache pd ON pd.user_id = p.user_id AND pd.entity = 'link'
        AND pd.entity_id = p.entity_id AND pd.key = 'deleted' AND pd.value = 'null'
      JOIN events_log_cache ps ON ps.user_id = p.user_id AND ps.entity = 'link'
        AND ps.entity_id = p.entity_id AND ps.key = 'source_id'
      JOIN events_log_cache sd ON sd.user_id = p.user_id AND sd.entity = 'block'
        AND sd.entity_id = json_extract(ps.value, '$') AND sd.key = 'deleted'
        AND sd.value = 'null'
      WHERE p.user_id = c.user_id AND p.entity = 'link' AND p.key = 'destination_id'
        AND p.value = json_quote(c.entity_id))
),
-- The highest key among each board's live children.
base AS (
  SELECT s.user_id, json_extract(s.value, '$') AS board_id, MAX(json_extract(k.value, '$')) AS key
  FROM events_log_cache s
  JOIN events_log_cache d ON d.user_id = s.user_id AND d.entity = 'link'
    AND d.entity_id = s.entity_id AND d.key = 'deleted' AND d.value = 'null'
  JOIN events_log_cache k ON k.user_id = s.user_id AND k.entity = 'link'
    AND k.entity_id = s.entity_id AND k.key = 'sort_key'
  WHERE s.entity = 'link' AND s.key = 'source_id'
    AND s.value IN (SELECT json_quote(p.board_id) FROM pictures p WHERE p.user_id = s.user_id)
  GROUP BY s.user_id, json_extract(s.value, '$')
),
ranked AS (
  SELECT p.user_id, p.image_id, p.board_id,
    COALESCE(b.key, 'a0')
      || substr('123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz',
        ((p.rn - 1) / 3721) % 61 + 1, 1)
      || substr('123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz',
        ((p.rn - 1) / 61) % 61 + 1, 1)
      || substr('123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz',
        (p.rn - 1) % 61 + 1, 1) AS sort_key
  FROM (
    SELECT p.*, ROW_NUMBER() OVER (PARTITION BY p.user_id, p.board_id ORDER BY p.image_id) AS rn
    FROM pictures p
  ) AS p
  LEFT JOIN base b ON b.user_id = p.user_id AND b.board_id = p.board_id
),
rows AS (
  SELECT r.user_id, r.image_id, r.board_id, r.sort_key, 'create' AS action, '' AS k,
    'null' AS val, 0 AS n
  FROM ranked r
  UNION ALL
  SELECT r.user_id, r.image_id, r.board_id, r.sort_key, 'set', json_extract(j.value, '$.k'),
    CASE json_extract(j.value, '$.k')
      WHEN 'source_id' THEN json_quote(r.board_id)
      WHEN 'destination_id' THEN json_quote(r.image_id)
      WHEN 'kind' THEN '"child"'
      ELSE json_quote(r.sort_key)
    END,
    json_extract(j.value, '$.n')
  FROM ranked r, json_each('[{"k":"source_id","n":1},{"k":"destination_id","n":2},
    {"k":"kind","n":3},{"k":"sort_key","n":4}]') AS j
),
numbered AS (
  SELECT r.*,
    ROW_NUMBER() OVER (PARTITION BY r.user_id ORDER BY r.board_id, r.sort_key, r.image_id, r.n)
      AS rn,
    (SELECT COALESCE(MAX(l.seq), 0) FROM events_log l WHERE l.user_id = r.user_id) AS base
  FROM rows r
)
SELECT m.user_id, m.base + m.rn, 'evt_root_0037_' || (m.base + m.rn),
  'link', m.board_id || '|' || m.image_id || '|child', m.action, m.k, m.val, 2,
  'migration_0037', 'system', 'migration:0037', NULL, 'tenant_root', m.user_id, NULL, NULL,
  CAST(strftime('%s', 'now') AS INTEGER) * 1000, NULL,
  printf('%015d-0000-migration:0037', CAST(strftime('%s', 'now') AS INTEGER) * 1000),
  CAST(strftime('%s', 'now') AS INTEGER) * 1000, 'migration_0037', NULL, NULL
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
WHERE l.append = 'migration_0037'
ON CONFLICT (user_id, entity, entity_id, key) DO UPDATE SET value = excluded.value,
  hlc = excluded.hlc, seq = excluded.seq, updated_at = excluded.updated_at
  WHERE excluded.hlc > events_log_cache.hlc;

-- 4. The watermark moves forward to the end of this pass's rows, for a
-- tenant whose cache was up to date before them: its `cache_seq` + 1 is the
-- lowest seq of this migration above the watermark. A pass that wrote
-- nothing for a tenant finds no such row and leaves the watermark alone, and
-- the watermark never moves back. A tenant that was behind keeps its
-- watermark, and the next append projects the rows above it
-- (`catchUpStatements`), as it would have anyway.
INSERT INTO meta (user_id, key, value)
SELECT l.user_id, 'cache_seq', CAST(MAX(l.seq) AS TEXT)
FROM events_log l
WHERE l.append = 'migration_0037'
GROUP BY l.user_id
ON CONFLICT (user_id, key) DO UPDATE SET value = excluded.value
  WHERE CAST(excluded.value AS INTEGER) > CAST(meta.value AS INTEGER)
    AND CAST(meta.value AS INTEGER) + 1 = (SELECT MIN(l.seq) FROM events_log l
      WHERE l.user_id = meta.user_id AND l.append = 'migration_0037'
        AND l.seq > CAST(meta.value AS INTEGER));
