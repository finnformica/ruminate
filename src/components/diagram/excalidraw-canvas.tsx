import "@excalidraw/excalidraw/index.css"
import "./excalidraw-chrome.css"
import {
  CaptureUpdateAction,
  Excalidraw,
  MainMenu,
  exportToBlob,
  getSceneVersion,
  reconcileElements,
  restoreElements,
} from "@excalidraw/excalidraw"
import type { ClipboardData } from "@excalidraw/excalidraw/clipboard"
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types"
import type { AppState, ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types"
import { useEffect, useMemo, useRef, type KeyboardEvent } from "react"
import { elementsOf, metaOf, type StoredElement } from "../../blocks/diagram"
import type { BlockProps } from "../../blocks/types"
import type { DiagramCanvasProps } from "./diagram-canvas"
import { createSettler } from "./settle"

/**
 * **The canvas** (docs/diagrams.md): Excalidraw, loaded only when a diagram
 * opens (`diagram-canvas.tsx` imports this module lazily), with every menu
 * action turned off by its own props, and no editor UI of our own. The
 * little chrome no prop turns off — the empty menu button, the empty bottom
 * bar in view mode, the extra-tools button — is hidden by one small rule
 * (`excalidraw-chrome.css`). What stays is the canvas and the shape toolbar.
 *
 * The drawing comes in as the block's props and goes out as settles
 * (`settle.ts`): the canvas hands the page its elements and app state, and
 * the page writes the diff. A drawing that changes underneath — a pull from
 * another device, an agent's edit — is merged into the open canvas element
 * by element (`reconcileElements`), as Excalidraw's own collaboration does.
 */

/** A stored drawing as Excalidraw's own elements: in their order (each
 * one's fractional index), with invalid indices made good and bindings
 * repaired (`restoreElements`), which a merge of two devices can leave
 * out of step. */
function restored(props: BlockProps | null | undefined): readonly ExcalidrawElement[] {
  const stored = elementsOf({ props }) as unknown as ExcalidrawElement[]
  return restoreElements(stored, null, { repairBindings: true })
}

/** The stored app state parts as Excalidraw takes them: a grid size of
 * null (an older Excalidraw's "no grid") is its default. */
function drawingAppState(props: BlockProps | null | undefined) {
  const { viewBackgroundColor, gridSize } = metaOf({ props }).appState
  return {
    ...(viewBackgroundColor !== undefined ? { viewBackgroundColor } : {}),
    ...(typeof gridSize === "number" ? { gridSize } : {}),
  }
}

/** The drawing's app state parts, to tell a drawing change from a view
 * change (a selection, a scroll, a zoom), which is not written. */
const drawingStateOf = (state: Pick<AppState, "viewBackgroundColor" | "gridSize">) =>
  `${state.viewBackgroundColor}|${state.gridSize}`

/** Phase 1 holds no pictures inside a diagram (docs/diagrams.md): a paste
 * that carries one is refused whole. */
function pastesPicture(data: ClipboardData): boolean {
  if (data.files && Object.keys(data.files).length > 0) return true
  if (data.elements?.some((element) => element.type === "image")) return true
  return data.mixedContent?.some((part) => part.type === "imageUrl") ?? false
}

/**
 * The preview of a stored drawing (docs/diagrams.md): a PNG at twice the
 * drawing's size, never past 2400 px a side, on a white ground whatever
 * the theme; null for an empty drawing. Made from the props, not from an
 * open canvas, so a page can make one for a drawing it only shows.
 */
export async function exportDiagramPng(props: BlockProps | null | undefined): Promise<Blob | null> {
  const elements = restored(props).filter((element) => !element.isDeleted)
  if (elements.length === 0) return null
  return exportToBlob({
    elements,
    appState: { ...drawingAppState(props), exportBackground: true, exportWithDarkMode: false },
    files: null,
    mimeType: "image/png",
    exportPadding: 16,
    getDimensions: (width, height) => {
      const scale = Math.min(2, 2400 / Math.max(width, height, 1))
      return { width: width * scale, height: height * scale, scale }
    },
  })
}

export default function ExcalidrawCanvas({
  props,
  editing,
  theme,
  onSettle,
  onExit,
}: DiagramCanvasProps) {
  const apiRef = useRef<ExcalidrawImperativeAPI | null>(null)
  const onSettleRef = useRef(onSettle)
  onSettleRef.current = onSettle
  const editingRef = useRef(editing)
  editingRef.current = editing

  // Read once: after the first frame the canvas holds the drawing, and a
  // change underneath is merged in (below), never handed in again.
  const initialData = useMemo(
    () => ({
      elements: restored(props),
      appState: { ...drawingAppState(props), theme },
      scrollToContent: true,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  )

  const settler = useMemo(
    () =>
      createSettler(() => {
        const api = apiRef.current
        if (!api) return
        onSettleRef.current(api.getSceneElementsIncludingDeleted(), api.getAppState())
      }),
    [],
  )

  // What the drawing was at the last change seen, to leave out a change
  // that is not the drawing's.
  const seen = useRef<string | null>(null)
  const onChange = (elements: readonly ExcalidrawElement[], state: AppState) => {
    const key = `${getSceneVersion(elements)}|${drawingStateOf(state)}`
    if (seen.current === null) seen.current = key
    if (key === seen.current) return
    seen.current = key
    if (editingRef.current) settler.change()
  }

  // Settle at once when the editor closes, the window loses focus or the
  // tab is hidden: those are where a phone kills a page.
  useEffect(() => {
    if (!editing) settler.flush()
  }, [editing, settler])
  useEffect(() => {
    const flush = () => settler.flush()
    const hidden = () => {
      if (document.visibilityState === "hidden") settler.flush()
    }
    window.addEventListener("blur", flush)
    document.addEventListener("visibilitychange", hidden)
    return () => {
      window.removeEventListener("blur", flush)
      document.removeEventListener("visibilitychange", hidden)
      settler.flush()
      settler.dispose()
    }
  }, [settler])

  // A drawing changed underneath: merged in, element by element. An element
  // the last drawing held and this one does not was removed elsewhere, so it
  // goes here too; one the canvas made since is kept. Our own settle comes
  // back as a drawing the canvas already holds, and changes nothing.
  const heldRef = useRef(props)
  useEffect(() => {
    const api = apiRef.current
    const before = heldRef.current
    heldRef.current = props
    if (!api || before === props) return
    const remote = restored(props)
    const local = api.getSceneElementsIncludingDeleted()
    const byId = new Map(local.map((element) => [element.id, element]))
    const removed = new Set(
      elementsOf({ props: before })
        .map((element: StoredElement) => element.id)
        .filter((id) => !remote.some((element) => element.id === id)),
    )
    const same =
      removed.size === 0 &&
      remote.every((element) => {
        const mine = byId.get(element.id)
        return mine?.version === element.version && mine.versionNonce === element.versionNonce
      })
    if (same) return
    const kept = local.filter((element) => !removed.has(element.id))
    const merged = reconcileElements(
      kept as Parameters<typeof reconcileElements>[0],
      remote as Parameters<typeof reconcileElements>[1],
      api.getAppState(),
    )
    api.updateScene({ elements: merged, captureUpdate: CaptureUpdateAction.NEVER })
  }, [props])

  // The outline's keys and the app's own shortcuts must not see what is
  // typed on the canvas (as the code language field keeps its keys,
  // `code-language.tsx`). Escape with nothing selected and no text open
  // leaves edit mode.
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    event.stopPropagation()
    if (event.key !== "Escape" || !onExit) return
    const state = apiRef.current?.getAppState()
    const busy =
      state &&
      (state.editingTextElement !== null ||
        state.newElement !== null ||
        Object.keys(state.selectedElementIds).length > 0)
    if (!busy) onExit()
  }

  return (
    // eslint-disable-next-line jsx-a11y/no-static-element-interactions
    <div
      className="size-full"
      data-testid="diagram-canvas"
      onKeyDown={onKeyDown}
      // A picture dropped on the canvas is refused, as a pasted one is.
      onDropCapture={(event) => {
        if (event.dataTransfer.files.length > 0) {
          event.preventDefault()
          event.stopPropagation()
        }
      }}
    >
      <Excalidraw
        excalidrawAPI={(api) => {
          apiRef.current = api
        }}
        initialData={initialData}
        onChange={onChange}
        onPointerUpdate={({ button }) => settler.pointer(button === "down")}
        onPaste={(data) => !pastesPicture(data)}
        viewModeEnabled={!editing}
        // No zen mode: on a wide canvas (the editor's modal) it hides the
        // panel of a selected element (its colours) and undo and redo,
        // which Finn keeps (docs/diagrams.md).
        theme={theme}
        UIOptions={{
          canvasActions: {
            changeViewBackgroundColor: false,
            clearCanvas: false,
            export: false,
            loadScene: false,
            saveToActiveFile: false,
            toggleTheme: false,
            saveAsImage: false,
          },
          tools: { image: false },
        }}
        aiEnabled={false}
      >
        <MainMenu />
      </Excalidraw>
    </div>
  )
}
