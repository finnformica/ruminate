// Ported from diagram-ui's docs-site bundle (module 48670). See README.md.
// The layers store (the inner IIFE at 4635 of the original): per Edges container (layer) and
// z value, the <g> edges render into and the div their contents portal to, and the z values in use.
import { DEFAULT_Z_VALUES } from "./contexts"

export interface LayersStore {
  /** The <g> of a layer at a z value; null until the container mounts it. */
  group(layer: string, z: number): Element | null
  /** The edge-contents element of a layer at a z value; null until the container mounts it. */
  labels(layer: string, z: number): HTMLElement | null
  setGroup(layer: string, z: number, element: Element | null): void
  setLabels(layer: string, z: number, element: HTMLElement | null): void
  /** Counts an edge at a z value of a layer (0 is always there); returns the release. */
  retainZ(layer: string, z: number): () => void
  /** The z values a layer renders, ascending, 0 first. */
  zValues(layer: string): number[]
  subscribe(listener: () => void): () => void
}

// Builds the layers store: the <g>/labels element slots per layer and z, the retained z values per layer, one subscription for all of it
export function createLayersStore(): LayersStore {
  const groups = new Map<string, Element>()
  const labels = new Map<string, HTMLElement>()
  const retained = new Map<string, Map<number, number>>()
  const zValues = new Map<string, number[]>()
  const listeners = new Set<() => void>()
  const notify = (): void => {
    for (const listener of listeners) listener()
  }
  const updateZValues = (layer: string): void => {
    const counts = retained.get(layer)
    if (counts)
      zValues.set(
        layer,
        [...new Set([0, ...counts.keys()])].sort((a, b) => a - b),
      )
    else zValues.delete(layer)
  }
  return {
    group: (layer, z) => groups.get(`${layer}:${z}`) ?? null,
    labels: (layer, z) => labels.get(`${layer}:${z}`) ?? null,
    setGroup(layer, z, element) {
      const key = `${layer}:${z}`
      if ((groups.get(key) ?? null) !== element) {
        if (element) groups.set(key, element)
        else groups.delete(key)
        notify()
      }
    },
    setLabels(layer, z, element) {
      const key = `${layer}:${z}`
      if ((labels.get(key) ?? null) !== element) {
        if (element) labels.set(key, element)
        else labels.delete(key)
        notify()
      }
    },
    retainZ(layer, z) {
      let counts = retained.get(layer)
      if (!counts) {
        counts = new Map()
        retained.set(layer, counts)
      }
      counts.set(z, (counts.get(z) ?? 0) + 1)
      if (counts.get(z) === 1 && z !== 0) {
        updateZValues(layer)
        notify()
      }
      let released = false
      return () => {
        if (released) return
        released = true
        const count = (counts.get(z) ?? 1) - 1
        if (count > 0) counts.set(z, count)
        else {
          counts.delete(z)
          if (counts.size === 0) retained.delete(layer)
          if (z !== 0) {
            updateZValues(layer)
            notify()
          }
        }
      }
    },
    zValues: (layer) => zValues.get(layer) ?? DEFAULT_Z_VALUES,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}
