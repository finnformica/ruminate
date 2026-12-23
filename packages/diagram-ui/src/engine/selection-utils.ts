// Ported from diagram-ui's docs-site bundle (module 48670). See README.md.
import type { ItemId } from "../types"

/** The Root's `selectionMode`. */
type SelectionMode = "none" | "single" | "multiple"

// Deduplicates an id array preserving order
export const uniqueIds = (ids: readonly ItemId[]): ItemId[] => [...new Set(ids)]

// {added, removed} between two id arrays
export function diffIds(
  before: readonly ItemId[],
  after: readonly ItemId[],
): { added: ItemId[]; removed: ItemId[] } {
  const beforeSet = new Set(before)
  const afterSet = new Set(after)
  return {
    added: [...afterSet].filter((id) => !beforeSet.has(id)),
    removed: [...beforeSet].filter((id) => !afterSet.has(id)),
  }
}

// Next selection for a pointer press: unchanged in mode 'none', toggled with a modifier key, else just the pressed id
export function selectionAfterClick(
  selection: ItemId[],
  id: ItemId,
  toggle: boolean,
  mode: SelectionMode,
): ItemId[] {
  if (mode === "none") return selection
  return toggle ? toggleInSelection(selection, id, mode) : [id]
}

// Toggles an id in the selection per mode ('none' leaves it, 'single' replaces, 'multiple' adds/removes)
export function toggleInSelection(selection: ItemId[], id: ItemId, mode: SelectionMode): ItemId[] {
  if (mode === "none") return selection
  const selected = selection.includes(id)
  if (mode === "single") return selected ? [] : [id]
  return selected ? selection.filter((other) => other !== id) : [...selection, id]
}
