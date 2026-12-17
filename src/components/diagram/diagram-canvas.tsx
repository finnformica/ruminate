import { lazy, Suspense } from "react"
import type { BlockProps } from "../../blocks/types"
import { Skeleton } from "../ui/skeleton"

/**
 * The diagram canvas, loaded only when a diagram opens: Excalidraw is the
 * app's one large lazy chunk (`excalidraw-canvas.tsx`), kept out of the
 * main bundle and precached by the service worker beside it, so a diagram
 * opens offline. Its fonts are served from the app (`public/excalidraw/`),
 * not from Excalidraw's CDN, for the same reason.
 */

export interface DiagramCanvasProps {
  /** The block's props: the drawing (src/blocks/diagram.ts). */
  props: BlockProps | null | undefined
  /** Edit mode; otherwise the canvas only pans and zooms. */
  editing: boolean
  theme: "light" | "dark"
  /** A settled edit: what the canvas holds, for the page to diff and write. */
  onSettle: (elements: readonly object[], appState: object) => void
  /** Escape with nothing selected: leave edit mode. */
  onExit?: () => void
}

// Excalidraw reads its fonts from here (its `fonts/<Family>/…` paths).
if (typeof window !== "undefined") {
  const assets = window as { EXCALIDRAW_ASSET_PATH?: string }
  assets.EXCALIDRAW_ASSET_PATH = "/excalidraw/"
}

const ExcalidrawCanvas = lazy(() => import("./excalidraw-canvas"))

/** The preview PNG of a stored drawing (`exportDiagramPng`), through the
 * same lazy chunk. */
export async function exportDiagramPng(props: BlockProps | null | undefined): Promise<Blob | null> {
  return (await import("./excalidraw-canvas")).exportDiagramPng(props)
}

export function DiagramCanvas(props: DiagramCanvasProps) {
  return (
    <Suspense fallback={<Skeleton className="size-full rounded-none" />}>
      <ExcalidrawCanvas {...props} />
    </Suspense>
  )
}
