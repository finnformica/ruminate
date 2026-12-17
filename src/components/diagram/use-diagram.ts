import { useAtomValue, useStore } from "jotai"
import { useMemo, useRef, useSyncExternalStore } from "react"
import { toast } from "sonner"
import {
  DRAWING_MAX_BYTES,
  DRAWING_WARN_BYTES,
  drawingBytes,
  hasDrawing,
  settledProps,
} from "../../blocks/diagram"
import { imagePropsOf } from "../../blocks/image"
import type { BlockProps } from "../../blocks/types"
import { parseProps, propsJson } from "../../data/graph"
import { imagesEnabled, primeImageObjectUrl, uploadImage } from "../../data/images"
import { useApplyOps } from "../../data/store"
import { graphSnapshotAtom } from "../../global-state"
import { exportDiagramPng } from "./diagram-canvas"

/**
 * **A diagram's writes** (docs/diagrams.md), shared by its page and its
 * editor: the block's props, the settle (one write of the settle diff,
 * `settledProps`, by ops of its own, never through the outline's doc), the
 * size rule, and the preview — the PNG a row in a note draws, made again
 * when an edit session that changed the drawing ends (`finish`) and stored
 * through the image pipeline with an image block's keys.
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

const PREVIEW_KEYS = ["image", "width", "height", "thumbhash"] as const

/** The diagrams whose preview is being made: one flight each, whichever of
 * the page and the editor asked. */
const previewing = new Set<string>()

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

  // Whether this edit session changed the drawing, and whether it has said
  // the drawing is large.
  const changed = useRef(false)
  const warned = useRef(false)

  /** A settled edit. `stop` leaves edit mode when the drawing grows past
   * the size rule. */
  const onSettle = (elements: readonly object[], appState: object, stop: () => void) => {
    const next = settledProps({ props: propsNow() }, elements, appState)
    if (!next) return
    writeProps(next)
    changed.current = true
    const bytes = drawingBytes(next)
    if (bytes > DRAWING_MAX_BYTES) {
      stop()
      toast.error("This diagram is too large to edit")
    } else if (bytes > DRAWING_WARN_BYTES && !warned.current) {
      warned.current = true
      toast("This diagram is large. Editing stops at 1.5 MB")
    }
  }

  // The preview: made again when a session that changed the drawing ends,
  // and made for a drawing that has none (one an agent drew, or one whose
  // upload failed). Signed out, offline or with images off, the row keeps
  // the preview it had, or its placeholder.
  const writePreview = async () => {
    if (readOnly || !imagesEnabled || previewing.has(id)) return
    previewing.add(id)
    try {
      const before = propsNow()
      if (!hasDrawing({ props: before })) {
        if (!imagePropsOf({ props: before }).image) return
        const cleared: BlockProps = { ...before }
        for (const key of PREVIEW_KEYS) delete cleared[key]
        writeProps(cleared)
        return
      }
      const blob = await exportDiagramPng(before)
      if (!blob) return
      const file = new File([blob], "diagram.png", { type: "image/png" })
      const asset = await uploadImage(file)
      primeImageObjectUrl(asset.id, file)
      const now: BlockProps = { ...propsNow() }
      for (const key of PREVIEW_KEYS) delete now[key]
      writeProps({
        ...now,
        image: asset.id,
        ...(asset.width && asset.height ? { width: asset.width, height: asset.height } : {}),
        ...(asset.thumbhash ? { thumbhash: asset.thumbhash } : {}),
      })
    } catch {
      // The preview is a convenience: the drawing is written, and the next
      // session makes the preview again.
    } finally {
      previewing.delete(id)
    }
  }

  /** An edit session ended (the canvas has settled): make the preview again
   * when the session changed the drawing. */
  const finish = () => {
    if (!changed.current) return
    changed.current = false
    void writePreview()
  }

  const missingPreview = hasDrawing({ props }) && !imagePropsOf({ props }).image

  return { node, props, tooLarge, onSettle, finish, writePreview, missingPreview }
}
