// Ported from diagram-ui's docs-site bundle (module 48670). See README.md.
// The selection store (the inner IIFE at 4697 of the original): the selected ids, controlled or
// not, with per-item subscriptions, the selectable flags and the box's preview.
import { diffIds, uniqueIds } from "./selection-utils"
import type { ItemId, PortId, SelectionChangeReason } from "../types"

export type SelectionMode = "none" | "single" | "multiple"

/** What a selection change reports: the new ids, the difference, why; `navigation` when an arrow key moved it. */
export interface SelectionChange {
  ids: ItemId[]
  added: ItemId[]
  removed: ItemId[]
  reason: SelectionChangeReason | undefined
  navigation?: boolean
}

/** The Root's selection props. */
interface SelectionOptions {
  controlled: boolean
  mode: SelectionMode
  onChange: ((change: SelectionChange) => void) | undefined
}

export interface SelectionStoreOptions {
  isPort?: (id: ItemId) => boolean
  dev?: boolean
  warn?: (message: string) => void
}

export interface SelectionStore {
  get(): ItemId[]
  isSelected(id: ItemId): boolean
  getMode(): SelectionMode
  setOptions(options: SelectionOptions): void
  /** The controlled value: applies it (through a pending request's commit when it matches). */
  setValue(ids: ItemId[]): void
  /** An interaction asks for a selection: applied unless controlled, and reported through `onChange`. */
  request(ids: ItemId[], reason: SelectionChangeReason, navigation?: boolean): void
  /** Drops unmounted items from the selection (reason 'unmount'). */
  removeItems(ids: ItemId[]): void
  setSelectable(id: ItemId, selectable: boolean): () => void
  isSelectable(id: ItemId): boolean
  subscribe(id: ItemId, listener: (selected: boolean) => void): () => void
  subscribeAll(listener: (change: SelectionChange) => void): () => void
  /** The selection box's candidates, shown as previewed. */
  setPreview(ids: ItemId[]): void
  isPreviewed(id: ItemId): boolean
  /** Ports that turned up in the selection are dropped (ports are never selected). */
  dropPorts(ids: PortId[]): void
  subscribePreview(id: ItemId, listener: (previewed: boolean) => void): () => void
}

// Builds the selection store: get/request/setValue with the controlled/uncontrolled commit, per-item and whole-selection subscriptions, selectable flags, the preview
export function createSelectionStore(
  initial: ItemId[],
  storeOptions: SelectionStoreOptions = {},
): SelectionStore {
  const isPort = storeOptions.isPort ?? (() => false)
  // The development warning for a port id in the selection was stripped from the bundle
  function warnPort(_id: ItemId): void {}
  function withoutPorts(ids: ItemId[]): ItemId[] {
    const result: ItemId[] = []
    for (const id of uniqueIds(ids)) {
      if (isPort(id)) warnPort(id)
      else result.push(id)
    }
    return result
  }
  // `storeOptions.dev` and `storeOptions.warn` were read here and never used (the stripped warning)
  let selected = withoutPorts(initial)
  let selectedSet = new Set(selected)
  let options: SelectionOptions = { controlled: false, mode: "multiple", onChange: undefined }
  const itemListeners = new Map<ItemId, Set<(selected: boolean) => void>>()
  const listeners = new Set<(change: SelectionChange) => void>()
  /** A request waiting for the controlled value: commits with the request's reason when the value matches. */
  let pendingCommit: ((ids: ItemId[]) => void) | null = null
  const unselectable = new Map<ItemId, number>()
  let previewed = new Set<ItemId>()
  const previewListeners = new Map<ItemId, Set<(previewed: boolean) => void>>()

  function setValue(ids: ItemId[]): void {
    const apply = pendingCommit ?? commit
    pendingCommit = null
    apply(withoutPorts(ids))
  }

  function commit(ids: ItemId[], reason?: SelectionChangeReason, navigation = false): void {
    const { added, removed } = diffIds(selected, ids)
    if (added.length === 0 && removed.length === 0) return
    selected = ids
    selectedSet = new Set(ids)
    for (const id of removed) for (const listener of itemListeners.get(id) ?? []) listener(false)
    for (const id of added) for (const listener of itemListeners.get(id) ?? []) listener(true)
    const change: SelectionChange = { ids, added, removed, reason }
    if (navigation) change.navigation = true
    for (const listener of listeners) listener(change)
  }

  function request(ids: ItemId[], reason: SelectionChangeReason, navigation = false): void {
    const next = withoutPorts(ids)
    const { added, removed } = diffIds(selected, next)
    if (added.length === 0 && removed.length === 0) return
    pendingCommit = (value) => {
      if (value.length === next.length && value.every((id) => next.includes(id)))
        commit(value, reason, navigation)
      else commit(value)
    }
    if (!options.controlled) setValue(next)
    options.onChange?.({ ids: next, added, removed, reason })
  }

  return {
    get: () => selected,
    isSelected: (id) => selectedSet.has(id),
    getMode: () => options.mode,
    setOptions(next) {
      options = next
    },
    setValue,
    request,
    removeItems(ids) {
      const removed = new Set(ids)
      if (selected.some((id) => removed.has(id))) {
        request(
          selected.filter((id) => !removed.has(id)),
          "unmount",
        )
      }
    },
    setSelectable(id, selectable) {
      if (selectable) return () => {}
      unselectable.set(id, (unselectable.get(id) ?? 0) + 1)
      let released = false
      return () => {
        if (released) return
        released = true
        const count = (unselectable.get(id) ?? 1) - 1
        if (count > 0) unselectable.set(id, count)
        else unselectable.delete(id)
      }
    },
    isSelectable: (id) => !unselectable.has(id),
    subscribe(id, listener) {
      let set = itemListeners.get(id)
      if (!set) {
        set = new Set()
        itemListeners.set(id, set)
      }
      set.add(listener)
      return () => {
        set.delete(listener)
        if (set.size === 0) itemListeners.delete(id)
      }
    },
    subscribeAll: (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    setPreview(ids) {
      const next = new Set(ids)
      const previous = previewed
      previewed = next
      for (const id of previous) {
        if (!next.has(id)) for (const listener of previewListeners.get(id) ?? []) listener(false)
      }
      for (const id of next) {
        if (!previous.has(id)) for (const listener of previewListeners.get(id) ?? []) listener(true)
      }
    },
    isPreviewed: (id) => previewed.has(id),
    dropPorts(ids) {
      const ports = ids.filter((id) => selectedSet.has(id))
      if (ports.length === 0) return
      for (const id of ports) warnPort(id)
      const dropped = new Set(ports)
      commit(
        selected.filter((id) => !dropped.has(id)),
        "unmount",
      )
    },
    subscribePreview(id, listener) {
      let set = previewListeners.get(id)
      if (!set) {
        set = new Set()
        previewListeners.set(id, set)
      }
      set.add(listener)
      return () => {
        set.delete(listener)
        if (set.size === 0) previewListeners.delete(id)
      }
    },
  }
}
