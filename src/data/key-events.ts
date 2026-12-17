// The per-key event log's vocabulary and its arithmetic (docs/event-sourcing.md,
// "Per-key events", migrations/0028).
//
// Pure, like `events.ts`: no SQL, no clock, no ids of its own making. The
// Worker imports it to validate, expand, collapse and roll up what it appends
// (`worker/handlers/event-log.ts`); the browser turns its ops into per-key
// events with the same vocabulary (`opsToKeyEvents`) and folds its own log
// with the same folds.
//
// ## The model
//
// A **key event** is one change to ONE KEY of one entity. The entity kinds
// are the old log's (`block`, `link`, `view`); the keys are the entity's
// REGISTERS: a block's `type`, `text` and `notes_id`, and one `props.<name>`
// per entry of its props; a link's `source_id`, `destination_id`, `kind` and
// `sort_key`; a view's `root_id`, `filter`, `sort`, `pinned`, `sort_key` and
// `stack`. Five things can happen:
//
//   create   the entity comes into being (key "", value = `deleted_at` or null)
//   set      one key takes a value                      (value = the value)
//   unset    one props key is gone                      (value = null)
//   delete   the entity is tombstoned                   (key "", value = `deleted_at` or null)
//   restore  the entity is live again                   (key "", `ref_seq` = the moment)
//
// A run of key events rolls up per (entity, key): the last value of each key
// wins, by `seq` in the fold by `seq` and by stamp in the fold by stamp. Two
// devices that change two keys of one block both keep their change — which a
// whole-`props` patch could not give (docs/event-sourcing.md, "Patches are
// absolute values").
//
// ## The two shapes
//
// Every old event has a per-key reading (`expandEvent`): its liveness row,
// one `set` per field it names, and — for a whole-`props` patch — one `set`
// per key whose value differs from the props before it, plus one `unset` per
// key that disappeared. The migration's backfill spelled the same reading in
// SQL (`migrations/0028_events_log.sql`); a test pins the two together. The
// old shape is still read at two doors — a build from before key events, and
// the rows door, whose events are derived old-shaped (`rowsToEvents`) — and
// never written: since the cut-over (0029) the per-key log is the one log.
//
// ## Validation
//
// The wire and the stores accept only what `keyEventSchema` accepts: one
// zod schema per action, one per entity's registers, and one per block
// type's known props keys (`BLOCK_PROP_SCHEMAS`), with every props key held
// to `KEY_PATTERN`. An invalid event is refused at write, in the browser
// and at the replica; on read a bad row is logged and skipped
// (`parseStoredKeyEvent`), never thrown over: a log is forever.

import { z } from "zod"
import {
  eventStamp,
  linkEntityId,
  type Entity,
  type EventContext,
  type LogState,
  type RuminateEvent,
  type StampedEntity,
  type StampedState,
} from "./events"
import { CHILD_KIND, parseProps, type GraphSnapshot } from "./graph"
import { ELEMENT_PREFIX, isElementKey } from "../blocks/diagram"
import { decodeHlc } from "./hlc"
import type { Op } from "./ops"
import { trackerSeriesKeys } from "./tracker"

/** The shape per-key events are written in; the old log writes `1`. */
export const KEY_EVENT_VERSION = 2

type KeyAction = "create" | "set" | "unset" | "delete" | "restore"

/** The register a props entry lives in: `props.<name>`. */
const PROPS_PREFIX = "props."

/**
 * What a props key may be: a word of letters, digits, `_`, `.`, `:` and `-`,
 * starting with a letter or `_`, at most 128 long. The same pattern is a
 * CHECK on `events_log.key` and `delta_mat_values.key` (migrations/0028), spelled
 * as two GLOBs there. Every key the app writes (docs/metadata.md, the figure
 * and link props) matches; an agent's key that does not is refused at write.
 */
export const KEY_PATTERN = /^[A-Za-z_][A-Za-z0-9_.:-]{0,127}$/

/** The registers of each entity that are columns of its row. A block's
 * other registers are its `props.*` keys. */
const COLUMN_REGISTERS: Record<Entity, readonly string[]> = {
  block: ["type", "text", "notes_id"],
  link: ["source_id", "destination_id", "kind", "sort_key"],
  view: ["root_id", "filter", "sort", "pinned", "sort_key", "stack"],
}

const isPropsRegister = (key: string): boolean => key.startsWith(PROPS_PREFIX)
const propsRegister = (name: string): string => PROPS_PREFIX + name
const propNameOf = (register: string): string => register.slice(PROPS_PREFIX.length)

/** What every key event carries besides its change: the old envelope, plus
 * the old-shaped event it mirrors while both logs are written. */
export interface KeyEvent {
  /** Writer-minted, unique per tenant: the idempotency key. */
  id: string
  entity: Entity
  entity_id: string
  action: KeyAction
  /** A register name for `set` and `unset`; `""` for the liveness rows. */
  key: string
  /** The value set (JSON); null for an unset, and for a liveness row the
   * tombstone's stamp (`deleted_at`) or null. */
  value: unknown
  /** Assigned by the replica at append; absent on an event not yet pushed. */
  seq?: number
  batch: string
  device: string
  cause?: string
  base_seq?: number | null
  ref_seq?: number | null
  at: number
  tz?: number | null
  hlc?: string
  v: number
  /** The edit this row is one key of (`editsOf`): the old-shaped event it was
   * read out of, or the first row of its run. */
  event?: string
  /** On a row mirrored from the old log before the cut-over (0028), that
   * event's `seq` there; absent since. A row from before stamps derives its
   * stamp from it (`keyEventStamp`), so it resolves as the event did. */
  event_seq?: number
}

/** A key event as a device's log holds it once placed (`LoggedEvent`). */
export type LoggedKeyEvent = KeyEvent & {
  seq: number
  pending?: boolean
  origin?: string
  actor?: number
  received_at?: number
}

type PropsMap = Record<string, unknown>

/**
 * The stamp a key event resolves by: its own, or one derived as the old
 * event it mirrors derives it (`eventStamp`): from its `at` and the OLD
 * log's `seq`, so a backfilled row of an event from before stamps resolves
 * exactly as the event did.
 */
export function keyEventStamp(event: KeyEvent): string {
  if (event.hlc !== undefined) return event.hlc
  return eventStamp({ at: event.at, seq: event.event_seq ?? event.seq } as RuminateEvent)
}

// -----------------------------------------------------------------------------
// Props as keys
// -----------------------------------------------------------------------------

/** The live entries of a props object: a null value is no value, as the app
 * writes it (`notePropsOps`: a null removes the key). */
function liveEntries(props: PropsMap | null | undefined): PropsMap {
  const out: PropsMap = {}
  if (!props) return out
  for (const [key, value] of Object.entries(props)) {
    if (value !== null && value !== undefined) out[key] = value
  }
  return out
}

/** A props string as a map of its live entries, or null when it has none
 * (or is not JSON, which a bad row may be). */
const propsMapOf = (props: string | null | undefined): PropsMap | null => {
  if (props === null || props === undefined) return null
  const parsed = parseProps(props)
  return parsed === null ? null : liveEntries(parsed)
}

/** JSON with every object's keys sorted, at every depth: the one spelling of
 * a value, whatever order it was written in. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`
  if (value !== null && typeof value === "object") {
    const keys = Object.keys(value as object).sort()
    return `{${keys
      .map((key) => `${JSON.stringify(key)}:${canonicalJson((value as PropsMap)[key])}`)
      .join(",")}}`
  }
  return JSON.stringify(value) ?? "null"
}

/** Do two props strings say the same thing? The order of keys is not a
 * difference, and no live entry is the same as none. */
export function propsEqual(a: string | null | undefined, b: string | null | undefined): boolean {
  return canonicalJson(propsMapOf(a) ?? {}) === canonicalJson(propsMapOf(b) ?? {})
}

/**
 * The `props` column a set of `props.*` registers projects to: the live
 * keys in sorted order as one JSON object, or null when there are none —
 * the same spelling on every device and at the replica.
 */
export function derivedProps(fields: Readonly<Record<string, unknown>>): string | null {
  const keys = Object.keys(fields)
    .filter((key) => isPropsRegister(key) && fields[key] !== null && fields[key] !== undefined)
    .sort()
  if (keys.length === 0) return null
  const out: PropsMap = {}
  for (const key of keys) out[propNameOf(key)] = fields[key]
  return JSON.stringify(out)
}

// -----------------------------------------------------------------------------
// Expanding an old event, collapsing key events
// -----------------------------------------------------------------------------

const sameJson = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/**
 * The per-key reading of one old event, against the props the entity held
 * before it (`prior`: a block's live entries, null for none): its liveness
 * row, a `set` per field named, and for a whole-`props` patch a `set` per key
 * whose value differs and an `unset` per key gone. Keys that do not match
 * `KEY_PATTERN` are left out, as the SQL backfill leaves them out. Rows are
 * numbered in the order the SQL numbers them (liveness, the columns in
 * `COLUMN_REGISTERS` order, props sets by key, props unsets by key), and
 * `idOf` names each by that number: `<event id>#<n>` by default.
 */
export function expandEvent(
  event: RuminateEvent,
  prior: PropsMap | null,
  idOf: (n: number) => string = (n) => `${event.id}#${n}`,
): KeyEvent[] {
  const out: KeyEvent[] = []
  const envelope = {
    batch: event.batch,
    device: event.device,
    ...(event.cause !== undefined ? { cause: event.cause } : {}),
    ...(event.base_seq !== undefined ? { base_seq: event.base_seq } : {}),
    // A restore names what it returns to, or says it cannot (null): a row
    // derived from a pushed row (`rowsToEvents`) has no moment to name.
    ...(event.ref_seq !== undefined
      ? { ref_seq: event.ref_seq }
      : event.action === "restore"
        ? { ref_seq: null }
        : {}),
    at: event.at,
    ...(event.tz !== undefined ? { tz: event.tz } : {}),
    ...(event.hlc !== undefined ? { hlc: event.hlc } : {}),
    v: KEY_EVENT_VERSION,
    event: event.id,
    ...(event.seq !== undefined ? { event_seq: event.seq } : {}),
  }
  const row = (action: KeyAction, key: string, value: unknown) =>
    out.push({
      ...envelope,
      id: idOf(out.length),
      entity: event.entity,
      entity_id: event.entity_id,
      action,
      key,
      value,
    })
  const { deleted_at, ...patch } = event.patch as Record<string, unknown>
  if (event.action !== "update") {
    row(event.action, "", typeof deleted_at === "number" ? deleted_at : null)
  }
  for (const name of COLUMN_REGISTERS[event.entity]) {
    if (patch[name] !== undefined) row("set", name, patch[name])
  }
  if (event.entity === "block" && patch.props !== undefined) {
    const before = liveEntries(prior)
    const after = liveEntries(propsMapOf(patch.props as string | null))
    const sets = Object.keys(after)
      .filter(
        (key) => KEY_PATTERN.test(key) && (!(key in before) || !sameJson(before[key], after[key])),
      )
      .sort()
    for (const key of sets) row("set", propsRegister(key), after[key])
    const unsets = Object.keys(before)
      .filter((key) => KEY_PATTERN.test(key) && !(key in after))
      .sort()
    for (const key of unsets) row("unset", propsRegister(key), null)
  }
  return out
}

/**
 * The per-key reading of a whole old log, in `seq` order, each event read
 * against the props the fold by `seq` held before it — what the migration's
 * backfill does in SQL. The props before an event are the last whole-`props`
 * patch the block's events named, as the backfill reads them with `LAG`.
 */
export function expandLog(events: readonly RuminateEvent[]): KeyEvent[] {
  const out: KeyEvent[] = []
  const prior = new Map<string, PropsMap | null>()
  const sorted = [...events].sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0))
  for (const event of sorted) {
    out.push(...expandEvent(event, prior.get(event.entity_id) ?? null))
    if (event.entity === "block") {
      const props = (event.patch as { props?: string | null }).props
      if (props !== undefined) prior.set(event.entity_id, propsMapOf(props))
    }
  }
  return out
}

/**
 * The edit each key event belongs to — what the calendar counts as one
 * (`editOf`, day-changes.ts) and what an append keeps in one run
 * (`chunksByGroup`, worker/handlers/event-log.ts): one id per run of rows
 * of one (batch, entity, entity id). A `create` or a `restore` opens a run
 * that the sets and unsets after it in the batch join; sets and unsets with
 * none open form a run of their own; a `delete` is a run by itself and
 * closes the entity's, so a set after it in the same batch is an edit under
 * the tombstone. The id is the one the rows name (`event`, read out of an
 * old-shaped event) or the run's first id, so a re-sent push names the
 * same edits.
 */
export function editsOf(events: readonly KeyEvent[]): Map<string, string> {
  const out = new Map<string, string>()
  const open = new Map<string, string>()
  for (const event of events) {
    const key = `${event.batch}\x1f${event.entity}\x1f${event.entity_id}\x1f${event.event ?? ""}`
    const own = event.event ?? event.id
    if (event.action === "delete") {
      open.delete(key)
      out.set(event.id, own)
      continue
    }
    if (event.action === "create" || event.action === "restore") open.set(key, own)
    else if (!open.has(key)) open.set(key, own)
    out.set(event.id, open.get(key) as string)
  }
  return out
}

// -----------------------------------------------------------------------------
// The folds
// -----------------------------------------------------------------------------

interface KeyEntityState {
  fields: Record<string, unknown>
  deleted: boolean
  created_seq: number
  seq: number
  at: number
  deleted_at: number | null
}

type LinkFields = LogState["links"] extends Map<string, { fields: infer F }> ? F : never
type ViewFields = LogState["views"] extends Map<string, { fields: infer F }> ? F : never

export interface KeyLogState {
  blocks: Map<string, KeyEntityState>
  links: Map<string, KeyEntityState>
  views: Map<string, KeyEntityState>
  rejected: { event: KeyEvent; reason: string }[]
}

const tableOf = (state: KeyLogState, entity: Entity) =>
  entity === "block" ? state.blocks : entity === "link" ? state.links : state.views

const bySeq = (a: KeyEvent, b: KeyEvent) => (a.seq ?? 0) - (b.seq ?? 0)

/** The state a per-key log describes: a left fold in `seq` order, total as
 * `fold` is — an event on an entity it has never seen is set aside. */
export function foldKeys(
  events: readonly KeyEvent[],
  into: KeyLogState = { blocks: new Map(), links: new Map(), views: new Map(), rejected: [] },
): KeyLogState {
  for (const event of [...events].sort(bySeq)) {
    const table = tableOf(into, event.entity)
    const current = table.get(event.entity_id)
    // The state's `seq` is the old log's, as the rows hold it; this log's
    // own only orders the fold.
    const seq = event.event_seq ?? event.seq ?? 0
    if (event.action === "create") {
      const deletedAt = typeof event.value === "number" ? event.value : null
      table.set(event.entity_id, {
        fields: current ? { ...current.fields } : {},
        deleted: deletedAt !== null,
        created_seq: current?.created_seq ?? seq,
        seq,
        at: event.at,
        deleted_at: deletedAt,
      })
      continue
    }
    if (!current) {
      into.rejected.push({ event, reason: `${event.action}-on-missing` })
      continue
    }
    const next = { ...current, fields: { ...current.fields }, seq, at: event.at }
    switch (event.action) {
      case "set":
        next.fields[event.key] = event.value
        break
      case "unset":
        delete next.fields[event.key]
        break
      case "delete":
        next.deleted = true
        next.deleted_at = typeof event.value === "number" ? event.value : event.at
        break
      case "restore":
        next.deleted = false
        next.deleted_at = null
        break
    }
    table.set(event.entity_id, next)
  }
  return into
}

/** The per-key fold's state in the old fold's shape, props assembled, so
 * every reader of a `LogState` (`projectRows`, the calendar) reads it. */
export function assembleLogState(state: KeyLogState): LogState {
  const out: LogState = {
    blocks: new Map(),
    links: new Map(),
    views: new Map(),
    rejected: [],
  }
  for (const [id, block] of state.blocks) {
    const { fields } = block
    out.blocks.set(id, {
      ...block,
      fields: {
        type: String(fields.type ?? ""),
        text: String(fields.text ?? ""),
        props: derivedProps(fields),
        notes_id: (fields.notes_id as string | null | undefined) ?? null,
      },
    })
  }
  for (const [id, link] of state.links) {
    out.links.set(id, { ...link, fields: link.fields as unknown as LinkFields })
  }
  for (const [id, view] of state.views) {
    const { stack, ...fields } = view.fields
    out.views.set(id, {
      ...view,
      fields: {
        ...(fields as unknown as ViewFields),
        ...(stack === undefined ? {} : { stack: stack as string | null }),
      },
    })
  }
  return out
}

/** `stateAt` for key events: the fold of a prefix of the log, by its own
 * seq — the one order there is since the cut-over (migrations/0029). */
export function keyStateAt(events: readonly KeyEvent[], seq: number): KeyLogState {
  return foldKeys(events.filter((event) => (event.seq ?? 0) <= seq))
}

type AnyStamped = StampedEntity<Record<string, unknown>>

const stampedTableOf = (state: StampedState, entity: Entity) =>
  (entity === "block"
    ? state.blocks
    : entity === "link"
      ? state.links
      : state.views) as unknown as Map<string, AnyStamped>

/**
 * The fold by stamp of per-key events (`foldByStamp`, per key): each
 * register — a column, a `props.<name>`, and `alive` — is a last-writer-wins
 * register on the stamp of the event that set it. An unset key keeps its
 * stamp with a null value, so a later-arriving older set loses to it. The
 * entities hold the registers as they are; `assembleStamped` gives the
 * state in the old shape, props assembled.
 */
export function foldKeysByStamp(
  events: readonly KeyEvent[],
  into: StampedState = { blocks: new Map(), links: new Map(), views: new Map() },
): StampedState {
  for (const event of events) {
    const table = stampedTableOf(into, event.entity)
    const stamp = keyEventStamp(event)
    const entity: AnyStamped = table.get(event.entity_id) ?? {
      fields: {},
      stamps: {},
      alive: false,
      deleted_at: null,
      created: false,
      stamp: "",
      seq: 0,
      at: 0,
    }
    if (event.action === "set" || event.action === "unset") {
      if (stamp > (entity.stamps[event.key] ?? "")) {
        entity.fields[event.key] = event.action === "set" ? event.value : null
        entity.stamps[event.key] = stamp
      }
    } else {
      const tombstone = typeof event.value === "number" ? event.value : null
      const alive = event.action === "restore" || (event.action === "create" && tombstone === null)
      if (stamp > (entity.stamps.alive ?? "")) {
        entity.alive = alive
        entity.stamps.alive = stamp
        entity.deleted_at = alive ? null : (tombstone ?? event.at)
      }
      if (event.action === "create") entity.created = true
    }
    if (stamp > entity.stamp) {
      entity.stamp = stamp
      entity.at = event.at
    }
    entity.seq = Math.max(entity.seq, event.event_seq ?? event.seq ?? 0)
    table.set(event.entity_id, entity)
  }
  return into
}

/** The highest stamp among an entity's `props.*` registers, or undefined
 * when it has none: what the `props` register's stamp reads as. */
function propsStampOf(stamps: Readonly<Record<string, string | undefined>>): string | undefined {
  let top: string | undefined
  for (const [key, stamp] of Object.entries(stamps)) {
    if (isPropsRegister(key) && stamp !== undefined && (top === undefined || stamp > top))
      top = stamp
  }
  return top
}

/**
 * A per-key state in the old fold's shape: each block's `props.*` registers
 * become one `props` field (`derivedProps`) with the highest of their stamps,
 * so `readOutEntities` and `toGraphSnapshot` read it.
 */
export function assembleStamped(state: StampedState): StampedState {
  const blocks = new Map<string, AnyStamped>()
  for (const [id, block] of state.blocks as unknown as Map<string, AnyStamped>) {
    const fields: Record<string, unknown> = {}
    const stamps: Record<string, string> = {}
    for (const [key, value] of Object.entries(block.fields)) {
      if (!isPropsRegister(key)) fields[key] = value
    }
    for (const [key, stamp] of Object.entries(block.stamps)) {
      if (!isPropsRegister(key) && stamp !== undefined) stamps[key] = stamp
    }
    // A block's `props` is a field of the old shape whatever it holds: null
    // for no keys, as a row reads it.
    fields.props = derivedProps(block.fields)
    const propsStamp = propsStampOf(block.stamps)
    if (propsStamp !== undefined) stamps.props = propsStamp
    blocks.set(id, { ...block, fields, stamps })
  }
  return { ...state, blocks: blocks as unknown as StampedState["blocks"] }
}

// -----------------------------------------------------------------------------
// Ops → key events (the client's write path)
// -----------------------------------------------------------------------------

/**
 * The key events a batch of ops amounts to, against the snapshot it was
 * planned on (`opsToEvents`, per key). A block's `set*` ops fold into the
 * rows of its open create or update: a later value replaces the row's, and
 * a `setProps` is read against the props the batch has built so far, so one
 * gesture yields at most one row per key per entity.
 */
export function opsToKeyEvents(
  snapshot: GraphSnapshot,
  ops: readonly Op[],
  ctx: EventContext,
): KeyEvent[] {
  const events: KeyEvent[] = []
  interface Open {
    rows: Map<string, KeyEvent>
    props: PropsMap
  }
  const openBlock = new Map<string, Open>()
  const liveLink = (source: string, destination: string) =>
    (snapshot.childLinks.get(source) ?? []).find((link) => link.destination_id === destination)
  const linked = new Set<string>()

  const envelope = (baseSeq: number | null = null) => ({
    id: ctx.mintId(),
    batch: ctx.batch,
    device: ctx.device,
    ...(ctx.cause ? { cause: ctx.cause } : {}),
    base_seq: baseSeq,
    at: ctx.at,
    ...(ctx.tz === undefined ? {} : { tz: ctx.tz }),
    ...(ctx.stamp ? { hlc: ctx.stamp() } : {}),
    v: KEY_EVENT_VERSION,
  })
  const row = (
    entity: Entity,
    id: string,
    action: KeyAction,
    key: string,
    value: unknown,
    baseSeq: number | null = null,
  ): KeyEvent => {
    const event: KeyEvent = { ...envelope(baseSeq), entity, entity_id: id, action, key, value }
    events.push(event)
    return event
  }
  const openFor = (id: string): Open | null => {
    const open = openBlock.get(id)
    if (open) return open
    const node = snapshot.nodes.get(id)
    if (!node) return null
    const made: Open = { rows: new Map(), props: liveEntries(propsMapOf(node.props)) }
    openBlock.set(id, made)
    return made
  }
  const setKey = (id: string, key: string, action: "set" | "unset", value: unknown) => {
    const open = openFor(id)
    if (!open) return
    const held = open.rows.get(key)
    if (held) {
      held.action = action
      held.value = value
      return
    }
    open.rows.set(key, row("block", id, action, key, value, snapshot.nodes.get(id)?.seq ?? null))
  }

  for (const op of ops) {
    switch (op.op) {
      case "create": {
        row("block", op.id, "create", "", null)
        const open: Open = { rows: new Map(), props: {} }
        openBlock.set(op.id, open)
        for (const [key, value] of [
          ["type", op.type],
          ["text", op.text],
          ["notes_id", op.notesId ?? null],
        ] as const) {
          open.rows.set(key, row("block", op.id, "set", key, value))
        }
        for (const [name, value] of Object.entries(liveEntries(propsMapOf(op.props)))) {
          if (!KEY_PATTERN.test(name)) continue
          open.props[name] = value
          open.rows.set(propsRegister(name), row("block", op.id, "set", propsRegister(name), value))
        }
        break
      }
      case "setText":
        setKey(op.id, "text", "set", op.text)
        break
      case "setType":
        setKey(op.id, "type", "set", op.type)
        break
      case "setProps": {
        const open = openFor(op.id)
        if (!open) break
        const after = liveEntries(propsMapOf(op.props))
        for (const [name, value] of Object.entries(after)) {
          if (!KEY_PATTERN.test(name)) continue
          if (name in open.props && sameJson(open.props[name], value)) continue
          setKey(op.id, propsRegister(name), "set", value)
        }
        for (const name of Object.keys(open.props)) {
          if (!(name in after) && KEY_PATTERN.test(name))
            setKey(op.id, propsRegister(name), "unset", null)
        }
        open.props = after
        break
      }
      case "link": {
        const id = linkEntityId(op.source, op.destination)
        const existing = liveLink(op.source, op.destination)
        if (existing && existing.sort_key === op.sortKey) break
        const known = existing !== undefined || linked.has(id)
        linked.add(id)
        if (known) {
          row("link", id, "set", "sort_key", op.sortKey, existing?.seq ?? null)
        } else {
          row("link", id, "create", "", null)
          row("link", id, "set", "source_id", op.source)
          row("link", id, "set", "destination_id", op.destination)
          row("link", id, "set", "kind", CHILD_KIND)
          row("link", id, "set", "sort_key", op.sortKey)
        }
        break
      }
      case "unlink": {
        const existing = liveLink(op.source, op.destination)
        if (!existing && !linked.has(linkEntityId(op.source, op.destination))) break
        row(
          "link",
          linkEntityId(op.source, op.destination),
          "delete",
          "",
          null,
          existing?.seq ?? null,
        )
        break
      }
      case "delete": {
        if (!snapshot.nodes.has(op.id) && !openBlock.has(op.id)) break
        openBlock.delete(op.id)
        row("block", op.id, "delete", "", null, snapshot.nodes.get(op.id)?.seq ?? null)
        break
      }
    }
  }
  return events
}

/**
 * Coalesce a typing run of key events (`coalesceTyping`): consecutive `set
 * text` rows on one block from one device, each within `windowMs` of the
 * last, become the final one, keeping the first's `base_seq`. Any other row
 * on the block ends the run.
 */
export function coalesceTypingKeys(events: readonly KeyEvent[], windowMs = 30_000): KeyEvent[] {
  const out: KeyEvent[] = []
  const open = new Map<string, number>()
  const typing = (event: KeyEvent) =>
    event.entity === "block" && event.action === "set" && event.key === "text"
  for (const event of events) {
    if (event.entity !== "block") {
      out.push(event)
      continue
    }
    const at = open.get(event.entity_id)
    if (typing(event) && at !== undefined) {
      const previous = out[at]
      if (previous.device === event.device && event.at - previous.at <= windowMs) {
        out[at] = { ...event, base_seq: previous.base_seq }
        continue
      }
    }
    out.push(event)
    if (typing(event)) open.set(event.entity_id, out.length - 1)
    else open.delete(event.entity_id)
  }
  return out
}

// -----------------------------------------------------------------------------
// Validation: the schemas
// -----------------------------------------------------------------------------

const MAX_ID_LENGTH = 64
const MAX_LABEL_LENGTH = 128
const MAX_TZ_MINUTES = 15 * 60
const MAX_HLC_LENGTH = 96

const nullableString = z.string().nullable()
const nullableInteger = z.int().nullable()

/** The known props keys of each block type, each with the shape the app
 * writes it in (`src/blocks/figure.ts`, `image.ts`, `link.ts`, the note's
 * metadata in docs/metadata.md, a diagram's drawing in `diagram.ts`, a tracker's series in
 * `src/data/tracker.ts`). Other keys are allowed with any JSON value, held
 * to `KEY_PATTERN`. */
const BLOCK_PROP_SCHEMAS = {
  // A tracker's series is a bullet block (docs/trackers.md), or a text block
  // from before 2026-10-28; its entries are text, with no keys of their own.
  text: trackerSeriesKeys,
  ul: trackerSeriesKeys,
  note: z.object({
    title: z.string().optional(),
    font: z.string().optional(),
    width: z.union([z.string(), z.number()]).optional(),
    updated_at: z.string().optional(),
  }),
  board: z.object({ title: z.string().optional(), updated_at: z.string().optional() }),
  image: z.object({
    image: z.string().optional(),
    src: z.string().optional(),
    width: z.number().optional(),
    height: z.number().optional(),
    thumbhash: z.string().optional(),
    align: z.enum(["left", "right"]).optional(),
    size: z.number().optional(),
  }),
  link: z.object({
    url: z.string().optional(),
    description: z.string().optional(),
    image: z.string().optional(),
    favicon: z.string().optional(),
    site: z.string().optional(),
    align: z.enum(["left", "right"]).optional(),
    size: z.number().optional(),
  }),
  code: z.object({ language: z.string().optional() }),
  // A diagram (docs/diagrams.md, `src/blocks/diagram.ts`): its settings,
  // and a preview with an image block's keys and shapes. Its elements are
  // keys of their own, `xel.<id>`, held to `DIAGRAM_ELEMENT` by prefix.
  diagram: z.object({
    xel_meta: z
      .object({
        v: z.literal(1),
        appState: z.object({
          viewBackgroundColor: z.string().optional(),
          gridSize: z.number().nullable().optional(),
        }),
      })
      .optional(),
    image: z.string().optional(),
    width: z.number().optional(),
    height: z.number().optional(),
    thumbhash: z.string().optional(),
    align: z.enum(["left", "right"]).optional(),
    size: z.number().optional(),
  }),
} as const

/** A diagram's element, `props.xel.<id>` (`src/blocks/diagram.ts`): an
 * Excalidraw element, of which its id, type and versions are checked; the
 * rest is Excalidraw's. A key's name is a prefix, not a fixed key, so it is
 * checked by `propShapeOf` rather than through `BLOCK_PROP_SCHEMAS`. */
const DIAGRAM_ELEMENT = z.looseObject({
  id: z.string().min(1).max(MAX_ID_LENGTH),
  type: z.string().min(1).max(MAX_LABEL_LENGTH),
  version: z.number(),
  versionNonce: z.number(),
})

/** Every known props key with the union of the shapes its types give it —
 * what a `set props.<key>` is held to, since a key event does not say its
 * block's type. */
const KNOWN_PROP_VALUES: Record<string, z.ZodType> = {}
for (const schema of Object.values(BLOCK_PROP_SCHEMAS)) {
  for (const [key, value] of Object.entries(schema.shape)) {
    const inner = (value as z.ZodOptional<z.ZodType>).unwrap()
    KNOWN_PROP_VALUES[key] =
      key in KNOWN_PROP_VALUES ? z.union([KNOWN_PROP_VALUES[key], inner]) : inner
  }
}

/** The shape a props key is held to, by its name: a known key's, an
 * element's for a diagram element key (whose id must be the key's), or
 * none for any other key. */
function propShapeOf(name: string): z.ZodType | undefined {
  if (isElementKey(name)) {
    const id = name.slice(ELEMENT_PREFIX.length)
    return DIAGRAM_ELEMENT.refine((element) => element.id === id, {
      message: `props.${name} is not the element ${id}`,
    })
  }
  return KNOWN_PROP_VALUES[name]
}

/** Is `props` a props object a block of `type` may carry? */
export function validateProps(
  type: string,
  props: PropsMap,
): { ok: true } | { ok: false; message: string } {
  for (const key of Object.keys(props)) {
    if (!KEY_PATTERN.test(key)) return { ok: false, message: `props key "${key}" is not a key` }
  }
  for (const [key, value] of Object.entries(liveEntries(props))) {
    if (!isElementKey(key)) continue
    if (!propShapeOf(key)?.safeParse(value).success) {
      return { ok: false, message: `props.${key} is not a diagram element` }
    }
  }
  const schema = (BLOCK_PROP_SCHEMAS as Record<string, z.ZodObject<z.ZodRawShape>>)[type]
  if (!schema) return { ok: true }
  const result = schema.loose().safeParse(liveEntries(props))
  return result.success
    ? { ok: true }
    : { ok: false, message: result.error.issues.map((issue) => issue.message).join("; ") }
}

/** A JSON value: what a `value` column may hold. */
const jsonValue: z.ZodType<unknown> = z.lazy(() =>
  z.union([
    z.string(),
    z.number(),
    z.boolean(),
    z.null(),
    z.array(jsonValue),
    z.record(z.string(), jsonValue),
  ]),
)

const COLUMN_VALUES: Record<Entity, Record<string, z.ZodType>> = {
  block: { type: z.string(), text: z.string(), notes_id: nullableString },
  link: {
    source_id: z.string(),
    destination_id: z.string(),
    kind: z.string(),
    sort_key: z.string(),
  },
  view: {
    root_id: z.string(),
    filter: nullableString,
    sort: nullableString,
    pinned: z.boolean(),
    sort_key: nullableString,
    stack: nullableString,
  },
}

const envelopeSchema = z.object({
  id: z.string().min(1).max(MAX_ID_LENGTH),
  entity: z.enum(["block", "link", "view"]),
  entity_id: z
    .string()
    .min(1)
    .max(MAX_LABEL_LENGTH * 3),
  batch: z.string().min(1).max(MAX_ID_LENGTH),
  device: z.string().min(1).max(MAX_ID_LENGTH),
  cause: z.string().min(1).max(MAX_LABEL_LENGTH).optional(),
  base_seq: nullableInteger.optional(),
  ref_seq: nullableInteger.optional(),
  at: z.number(),
  tz: z.number().int().min(-MAX_TZ_MINUTES).max(MAX_TZ_MINUTES).nullable().optional(),
  hlc: z
    .string()
    .min(1)
    .max(MAX_HLC_LENGTH)
    .refine((hlc) => decodeHlc(hlc) !== null, "not a stamp")
    .optional(),
  v: z.literal(KEY_EVENT_VERSION),
  event: z
    .string()
    .min(1)
    .max(MAX_ID_LENGTH * 2)
    .optional(),
  event_seq: z.int().optional(),
})

const liveness = { key: z.literal(""), value: z.int().nullable() }

/** The schema of one key event: the envelope, and by action what key and
 * value it may carry, the value held to the register's shape. */
const keyEventSchema = envelopeSchema
  .and(
    z.discriminatedUnion("action", [
      z.object({ action: z.literal("create"), ...liveness }),
      z.object({ action: z.literal("delete"), ...liveness }),
      z.object({ action: z.literal("restore"), key: z.literal(""), value: z.null() }),
      z.object({
        action: z.literal("set"),
        key: z
          .string()
          .min(1)
          .max(MAX_LABEL_LENGTH + PROPS_PREFIX.length),
        value: jsonValue,
      }),
      z.object({
        action: z.literal("unset"),
        key: z
          .string()
          .min(1)
          .max(MAX_LABEL_LENGTH + PROPS_PREFIX.length),
        value: z.null(),
      }),
    ]),
  )
  .superRefine((event, ctx) => {
    if (event.action === "restore" && event.ref_seq === undefined) {
      ctx.addIssue({ code: "custom", message: "a restore names what it returns to" })
    }
    if (event.entity === "link" && event.action === "set" && event.key !== "sort_key") {
      // A link's key is spelled by its create and never changes: its three
      // columns may be set only on the create, and must agree with its id.
      if (!["source_id", "destination_id", "kind"].includes(event.key)) {
        ctx.addIssue({ code: "custom", message: `a link has no key "${event.key}"` })
      }
    }
    if (event.action !== "set" && event.action !== "unset") return
    if (isPropsRegister(event.key)) {
      if (event.entity !== "block") {
        ctx.addIssue({ code: "custom", message: `a ${event.entity} has no props` })
        return
      }
      const name = propNameOf(event.key)
      if (!KEY_PATTERN.test(name)) {
        ctx.addIssue({ code: "custom", message: `"${name}" is not a props key` })
        return
      }
      if (event.action === "set") {
        if (event.value === null) {
          ctx.addIssue({ code: "custom", message: "a props key set to null is an unset" })
          return
        }
        const known = propShapeOf(name)
        if (known && !known.safeParse(event.value).success) {
          ctx.addIssue({ code: "custom", message: `props.${name} is not of its shape` })
        }
      }
      return
    }
    if (event.action === "unset") {
      ctx.addIssue({ code: "custom", message: "only a props key can be unset" })
      return
    }
    const shape = COLUMN_VALUES[event.entity][event.key]
    if (!shape) {
      ctx.addIssue({ code: "custom", message: `a ${event.entity} has no key "${event.key}"` })
      return
    }
    if (!shape.safeParse(event.value).success) {
      ctx.addIssue({ code: "custom", message: `${event.key} is not of its shape` })
    }
  })

/**
 * One key event as a client may push it, or null. Built from the parse, so
 * anything a client adds beyond the schema is dropped and `seq` stays the
 * replica's to assign.
 */
export function parseKeyEvent(raw: unknown): KeyEvent | null {
  const result = keyEventSchema.safeParse(raw)
  if (!result.success) return null
  const x = result.data
  const event: KeyEvent = {
    id: x.id,
    entity: x.entity,
    entity_id: x.entity_id,
    action: x.action,
    key: x.key,
    value: x.value,
    batch: x.batch,
    device: x.device,
    at: x.at,
    v: KEY_EVENT_VERSION,
  }
  if (x.cause !== undefined) event.cause = x.cause
  if (x.base_seq !== undefined) event.base_seq = x.base_seq
  if (x.ref_seq !== undefined) event.ref_seq = x.ref_seq
  if (x.tz !== undefined) event.tz = x.tz
  if (x.hlc !== undefined) event.hlc = x.hlc
  if (x.event !== undefined) event.event = x.event
  if (x.event_seq !== undefined) event.event_seq = x.event_seq
  return event
}

/** Why a key event is refused, for a message; null when it is not. */
export function keyEventProblem(raw: unknown): string | null {
  const result = keyEventSchema.safeParse(raw)
  if (result.success) return null
  const issue = result.error.issues[0]
  return issue ? `${issue.path.join(".") || "event"}: ${issue.message}` : "invalid event"
}

/** Body of a per-key `PUT /api/replica/events`. */
export interface KeyEventsPutPayload {
  events: KeyEvent[]
  cursor?: string
}

/** Body of a successful per-key `PUT /api/replica/events`: as
 * `EventsPutResult`, each `seqs` entry adding the old log's seq of the
 * event the key event mirrors — the order the row cursors count in. */
export interface KeyEventsPutResult {
  ok: true
  appended: number
  stale: number
  seqs: [id: string, seq: number][]
  cursor: string | null
}

/** The most key events one push may carry. */
export const MAX_KEY_EVENTS_PER_PUT = 2_000

/** The body of a per-key push, or null when any part of it is not what a
 * client of this build sends. All or nothing, as the old door is. */
export function parseKeyEventsPayload(body: unknown): KeyEventsPutPayload | null {
  if (typeof body !== "object" || body === null) return null
  const x = body as Record<string, unknown>
  if (!Array.isArray(x.events) || x.events.length > MAX_KEY_EVENTS_PER_PUT) return null
  if (!(x.cursor === undefined || typeof x.cursor === "string")) return null
  const events: KeyEvent[] = []
  for (const raw of x.events) {
    const event = parseKeyEvent(raw)
    if (event === null) return null
    events.push(event)
  }
  return x.cursor === undefined ? { events } : { events, cursor: x.cursor }
}

/** Is every event of a push in the per-key shape? A push is one shape or
 * the other, never both. */
export const isKeyEventsBody = (body: unknown): boolean =>
  typeof body === "object" &&
  body !== null &&
  Array.isArray((body as { events?: unknown }).events) &&
  ((body as { events: unknown[] }).events.length === 0 ||
    (body as { events: { v?: unknown }[] }).events.every((event) => event?.v === KEY_EVENT_VERSION))

/**
 * A stored row read back as a key event, or null — with the reason logged —
 * when the row is not one. A reader skips such a row and goes on: the log
 * is forever, and one bad row must not make it unreadable.
 */
export function parseStoredKeyEvent(
  raw: Record<string, unknown>,
  report: (message: string) => void = (message) =>
    console.error(`[ruminate] events_log: ${message}`),
): LoggedKeyEvent | null {
  let value: unknown
  try {
    value = typeof raw.value === "string" ? JSON.parse(raw.value) : null
  } catch {
    report(`row ${String(raw.id)} holds a value that is not JSON`)
    return null
  }
  const candidate = {
    id: raw.id,
    entity: raw.entity,
    entity_id: raw.entity_id,
    action: raw.action,
    key: raw.key,
    value,
    batch: raw.batch,
    device: raw.device,
    ...(raw.cause === null || raw.cause === undefined ? {} : { cause: raw.cause }),
    // Null is "the writer did not say" (`EventEnvelope.base_seq`), kept as
    // the old store read it back.
    base_seq: raw.base_seq === null || raw.base_seq === undefined ? null : Number(raw.base_seq),
    ...(raw.ref_seq !== null && raw.ref_seq !== undefined
      ? { ref_seq: Number(raw.ref_seq) }
      : raw.action === "restore"
        ? { ref_seq: null }
        : {}),
    at: Number(raw.at),
    ...(raw.tz === null || raw.tz === undefined ? {} : { tz: Number(raw.tz) }),
    ...(raw.hlc === null || raw.hlc === undefined ? {} : { hlc: String(raw.hlc) }),
    v: Number(raw.v),
    ...(raw.event_id === null || raw.event_id === undefined ? {} : { event: String(raw.event_id) }),
    ...(raw.event_seq === null || raw.event_seq === undefined
      ? {}
      : { event_seq: Number(raw.event_seq) }),
  }
  const problem = keyEventProblem(candidate)
  if (problem !== null) {
    report(`row ${String(raw.id)} skipped: ${problem}`)
    return null
  }
  const event = parseKeyEvent(candidate) as LoggedKeyEvent
  event.seq = raw.seq === null || raw.seq === undefined ? 0 : Number(raw.seq)
  if (raw.origin !== null && raw.origin !== undefined) event.origin = String(raw.origin)
  if (raw.actor !== null && raw.actor !== undefined) event.actor = Number(raw.actor)
  if (raw.received_at !== null && raw.received_at !== undefined) {
    event.received_at = Number(raw.received_at)
  }
  return event
}

// -----------------------------------------------------------------------------
// Rows the per-key fold projects to
// -----------------------------------------------------------------------------
