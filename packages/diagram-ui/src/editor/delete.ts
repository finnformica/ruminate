// Ported from diagram-ui's docs-site bundle (module 47814). See README.md.
// Deleting: Delete or Backspace on a focused item asks the app to remove the
// selection (or the focused item when it is not selected), announced once the
// items are gone. `remove` is also what `useDelete` calls.
import type { MutableRefObject } from "react"
import { isItemOrContainer } from "../components/item-selectors"
import type { DeleteKeyHandler, Engine } from "../engine/types"
import type { DeleteRequest, EdgeId, ItemId, NodeId } from "../types"
import { settledAnnouncer } from "./editor-dom-utils"
import { editorMessagesOf } from "./editor-messages"
import type { Store } from "./editor-types"
import { itemAccessibleName } from "./node-drag-helpers"
import { isThenable } from "./thenable"

export interface DeleteInstall {
  remove(ids: readonly ItemId[]): void
  key: DeleteKeyHandler
  dispose(): void
}

// The nodes (each followed by its descendants) and the edges (the chosen ones, then every edge of those nodes) a delete removes
function deleteRequestOf(store: Store, ids: readonly ItemId[]): DeleteRequest {
  const nodeIds = new Set<NodeId>()
  const edgeIds = new Set<EdgeId>()
  const visit = (id: NodeId, depth: number): void => {
    if (nodeIds.has(id) || depth > 64) return
    nodeIds.add(id)
    for (const child of store.childrenOf(id)) visit(child, depth + 1)
  }
  for (const id of ids) {
    if (store.getNode(id)) visit(id, 0)
    else if (store.getEdge(id)) edgeIds.add(id)
  }
  for (const nodeId of nodeIds) for (const edgeId of store.edgesOf(nodeId)) edgeIds.add(edgeId)
  return { nodeIds: [...nodeIds], edgeIds: [...edgeIds] }
}

// Installs deleting: the Delete key handler and `remove`, announcing through the store once the items are gone
export function installDelete(
  engine: Engine,
  onDelete: MutableRefObject<(request: DeleteRequest) => void | Promise<void>>,
): DeleteInstall {
  const { store, selection, focus, interaction } = engine
  const announcer = settledAnnouncer(store, (text: string) => engine.announce("delete", text))

  function remove(ids: readonly ItemId[]): void {
    store.flush()
    const request = deleteRequestOf(store, ids)
    if (request.nodeIds.length === 0 && request.edgeIds.length === 0) return
    const firstId = ids.find((id) => store.getNode(id) || store.getEdge(id))
    const name = firstId === undefined ? "" : itemAccessibleName(engine, firstId)
    const chosen = new Set(ids)
    const deletedMessage = (): string | null => {
      let items = 0
      let connections = 0
      for (const id of request.nodeIds) if (!store.getNode(id)) items++
      for (const id of request.edgeIds) {
        if (!store.getEdge(id)) {
          if (chosen.has(id)) items++
          else connections++
        }
      }
      return items === 0 && connections === 0
        ? null
        : editorMessagesOf(engine.messages.current).deleted(name, items, connections)
    }
    const announceDeleted = (): void => {
      store.flush()
      const text = deletedMessage()
      if (text === null) announcer.when(deletedMessage)
      else engine.announce("delete", text)
    }
    const result: unknown = onDelete.current({
      nodeIds: [...request.nodeIds],
      edgeIds: [...request.edgeIds],
    })
    if (isThenable(result)) result.then(announceDeleted, () => {})
    else announceDeleted()
  }

  return {
    remove,
    key(event, container) {
      if (
        (event.key !== "Delete" && event.key !== "Backspace") ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        !isItemOrContainer(event.target, container) ||
        interaction.active()
      )
        return false
      event.preventDefault()
      if (!event.repeat) {
        const selected: ItemId[] = selection.get()
        const focused: ItemId | null = focus.getFocused()
        remove(focused === null || selected.includes(focused) ? [...selected] : [focused])
      }
      return true
    },
    dispose: announcer.dispose,
  }
}
