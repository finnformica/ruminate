// Ported from diagram-ui's docs-site bundle (module 58491, `useDelete`). See README.md.
import { useContext, useMemo } from "react"
import { EditorContext, EngineContext } from "./engine/contexts"
import type { ItemId } from "./types"

/**
 * The editor's delete, for a button of your own: `remove(ids)` asks the Editor
 * to delete the ids (the selection when none are given), through its `onDelete`.
 */
export function useDelete(): { remove(ids?: readonly ItemId[]): void } {
  const editor = useContext(EditorContext)
  const engine = useContext(EngineContext)
  const remove = editor?.remove
  return useMemo(
    () => ({
      remove(ids?: readonly ItemId[]) {
        const fn = remove?.current
        if (fn) fn(ids ?? engine?.selection.get() ?? [])
      },
    }),
    [remove, engine],
  )
}
