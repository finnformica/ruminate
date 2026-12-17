import { useAtomValue, useStore } from "jotai"
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react"
import { createPortal } from "react-dom"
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
import { cx } from "../../utils/cx"
import { Button } from "../ui/button"
import { DiagramCanvas, exportDiagramPng } from "./diagram-canvas"

/**
 * **A diagram opened as a page** (docs/diagrams.md): the drawing, drawn by
 * the canvas in view mode (pan and zoom), above the outline of the block's
 * children, under the title the page draws for it. **Edit** opens edit
 * mode: in place on a wide screen, and on a phone a full-screen editor with
 * **Done**. An empty drawing opens in edit mode on a wide screen, since
 * there is nothing to look at.
 *
 * Each settled edit is one write of the settle diff (`settledProps`): the
 * elements that changed, by ops of their own, never through the outline's
 * doc (src/data/ops.ts keeps a doc save off the drawing). When an edit
 * session ends, the preview — the PNG the row in a note draws — is made
 * again and stored through the image pipeline, with an image block's keys.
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
function useWide(): boolean {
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
function useTheme(): "light" | "dark" {
  return useSyncExternalStore(
    subscribeTheme,
    () => (document.documentElement.dataset.theme === "dark" ? "dark" : "light"),
    () => "light",
  )
}

const PREVIEW_KEYS = ["image", "width", "height", "thumbhash"] as const

export function DiagramPage({
  id,
  title,
  readOnly = false,
}: {
  id: string
  /** The diagram's title, for the phone editor's header. */
  title: string
  readOnly?: boolean
}) {
  const snapshot = useAtomValue(graphSnapshotAtom)
  const store = useStore()
  const apply = useApplyOps()
  const wide = useWide()
  const theme = useTheme()
  const node = snapshot.nodes.get(id)
  // One object per stored value: the canvas merges a new drawing in when
  // this changes, so it must not change on every render.
  const stored = node?.props ?? null
  const props = useMemo(() => parseProps(stored), [stored])
  const tooLarge = drawingBytes(props) > DRAWING_MAX_BYTES
  const canEdit = !readOnly && !tooLarge
  const [editing, setEditing] = useState(() => canEdit && wide && !hasDrawing({ props }))

  /** The block's props as the graph holds them now (writes outrun renders). */
  const propsNow = (): BlockProps | null =>
    parseProps(store.get(graphSnapshotAtom).nodes.get(id)?.props ?? null)

  const writeProps = (next: BlockProps) =>
    apply([{ op: "setProps", id, props: propsJson(next) }], { cause: "diagram" })

  // Whether this edit session changed the drawing, and whether it has said
  // the drawing is large.
  const changed = useRef(false)
  const warned = useRef(false)

  const onSettle = (elements: readonly object[], appState: object) => {
    const next = settledProps({ props: propsNow() }, elements, appState)
    if (!next) return
    writeProps(next)
    changed.current = true
    const bytes = drawingBytes(next)
    if (bytes > DRAWING_MAX_BYTES) {
      setEditing(false)
      toast.error("This diagram is too large to edit")
    } else if (bytes > DRAWING_WARN_BYTES && !warned.current) {
      warned.current = true
      toast("This diagram is large. Editing stops at 1.5 MB")
    }
  }

  // The preview: made again when an edit session that changed the drawing
  // ends, and made for a drawing that has none (one an agent drew, or one
  // whose upload failed). Signed out, offline or with images off, the row
  // keeps the preview it had, or its placeholder.
  const previewing = useRef(false)
  const writePreview = async () => {
    if (readOnly || !imagesEnabled || previewing.current) return
    previewing.current = true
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
      previewing.current = false
    }
  }

  useEffect(() => {
    if (editing || !changed.current) return
    changed.current = false
    void writePreview()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing])

  const missingPreview = hasDrawing({ props }) && !imagePropsOf({ props }).image
  useEffect(() => {
    if (missingPreview && !editing) void writePreview()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [missingPreview])

  // Drawn for a diagram only: the note page asks for every note it opens.
  if (!node || node.type !== "diagram") return null

  const canvas = (mode: boolean) => (
    <DiagramCanvas
      props={props}
      editing={mode}
      theme={theme}
      onSettle={onSettle}
      onExit={() => setEditing(false)}
    />
  )

  // On a phone the editor is the whole screen; the page keeps its view.
  const overlay = editing && !wide
  return (
    <div className="flex flex-col gap-2" data-testid="diagram-page">
      {canEdit ? (
        <div className="flex justify-end">
          <Button
            size="small"
            variant={editing ? "primary" : "secondary"}
            onClick={() => setEditing(!editing)}
          >
            {editing ? "Done" : "Edit"}
          </Button>
        </div>
      ) : null}
      <div
        className={cx(
          "relative w-full overflow-hidden rounded-lg border border-border-secondary",
          // Short enough on a phone that a finger can still scroll the page
          // past it: the canvas takes every touch on it to pan and zoom.
          wide ? "h-[min(70vh,640px)]" : "h-[45vh]",
        )}
      >
        {overlay ? null : canvas(editing)}
      </div>
      {overlay
        ? createPortal(
            <div
              data-testid="diagram-editor"
              className="fixed inset-0 z-modal flex flex-col bg-bg pb-[env(safe-area-inset-bottom)] pt-[env(safe-area-inset-top)]"
            >
              <div className="flex items-center gap-2 border-b border-border-secondary px-3 py-2">
                <span className="min-w-0 flex-1 truncate font-sans text-sm text-text-secondary">
                  {title.trim() || "Diagram"}
                </span>
                <Button size="small" variant="primary" onClick={() => setEditing(false)}>
                  Done
                </Button>
              </div>
              <div className="min-h-0 flex-1">{canvas(true)}</div>
            </div>,
            document.body,
          )
        : null}
    </div>
  )
}
