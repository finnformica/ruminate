// Ported from diagram-ui's docs-site bundle (module 48670). See README.md.

// A tiny get/set/subscribe store for one value; used for the background, overlay, edge-handles and content element slots
export function createSlotStore<T = HTMLElement>() {
  let value: T | null = null
  const listeners = new Set<() => void>()
  return {
    get: (): T | null => value,
    set(next: T | null): void {
      if (next === value) return
      value = next
      for (const listener of listeners) listener()
    },
    subscribe(listener: () => void): () => void {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}
