import { useAtomValue, useStore } from "jotai"
import { useMemo, useRef, useSyncExternalStore } from "react"
import { toast } from "sonner"
import {
  DRAWING_MAX_BYTES,
  DRAWING_WARN_BYTES,
  drawingBytes,
  settledProps,
} from "../../blocks/diagram"
import type { BlockProps } from "../../blocks/types"
import { parseProps, propsJson } from "../../data/graph"
import { useApplyOps } from "../../data/store"
import { graphSnapshotAtom } from "../../global-state"

/**
 * **A diagram's writes** (docs/diagrams.md), shared by its page and its
 * editor: the block's props, the settle (one write of the settle diff,
 * `settledProps`, by ops of its own, never through the outline's doc) and
 * the size rule. Nothing else is written: a row in a note draws its
 * preview from the drawing itself (`diagram-figure.tsx`).
 */

const WIDE_QUERY = "(min-width: 640px)"

function subscribeWide(onChange: () => void): () => void {
  if (typeof window.matchMedia !== "function") return () => {}
  const list = window.matchMedia(WIDE_QUERY)
  list.addEventListener("change", onChange)
  return () => list.removeEventListener("change", onChange)
}

/** Is the screen wide enough to edit in place? Where `matchMedia` is
 * missing (jsdom) it is. */
export function useWide(): boolean {
  return useSyncExternalStore(
    subscribeWide,
    () => (typeof window.matchMedia === "function" ? window.matchMedia(WIDE_QUERY).matches : true),
    () => true,
  )
}

function subscribeTheme(onChange: () => void): () => void {
  const observer = new MutationObserver(onChange)
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] })
  return () => observer.disconnect()
}

/** The app's resolved theme, as `useColorScheme` sets it on the page. */
export function useTheme(): "light" | "dark" {
  return useSyncExternalStore(
    subscribeTheme,
    () => (document.documentElement.dataset.theme === "dark" ? "dark" : "light"),
    () => "light",
  )
}

export function useDiagram(id: string, readOnly: boolean) {
  const snapshot = useAtomValue(graphSnapshotAtom)
  const store = useStore()
  const apply = useApplyOps()
  const node = snapshot.nodes.get(id)
  // One object per stored value: the canvas merges a new drawing in when
  // this changes, so it must not change on every render.
  const stored = node?.props ?? null
  const props = useMemo(() => parseProps(stored), [stored])
  const tooLarge = drawingBytes(props) > DRAWING_MAX_BYTES

  /** The block's props as the graph holds them now (writes outrun renders). */
  const propsNow = (): BlockProps | null =>
    parseProps(store.get(graphSnapshotAtom).nodes.get(id)?.props ?? null)

  const writeProps = (next: BlockProps) =>
    apply([{ op: "setProps", id, props: propsJson(next) }], { cause: "diagram" })

  // Whether this edit session has said the drawing is large.
  const warned = useRef(false)

  /** A settled edit. `stop` leaves edit mode when the drawing grows past
   * the size rule. */
  const onSettle = (elements: readonly object[], appState: object, stop: () => void) => {
    const next = settledProps({ props: propsNow() }, elements, appState)
    if (!next) return
    writeProps(next)
    const bytes = drawingBytes(next)
    if (bytes > DRAWING_MAX_BYTES) {
      stop()
      toast.error("This diagram is too large to edit")
    } else if (bytes > DRAWING_WARN_BYTES && !warned.current) {
      warned.current = true
      toast("This diagram is large. Editing stops at 1.5 MB")
    }
  }

  return { node, props, tooLarge, onSettle }
}
