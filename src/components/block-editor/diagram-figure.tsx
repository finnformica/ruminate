import { useMemo, useState, type ReactNode } from "react"
import { isBlankDiagram, readDiagram } from "../../blocks/diagram"
import type { Block } from "../../blocks/types"
import type { Occurrence } from "../../blocks/view"
import { Button } from "../ui/button"
import type { BlockEditorApi } from "./block-item"
import { DiagramView } from "./diagram-view"
import { FigureFrame } from "./figure-frame"

/** The view is fitted again when the panel's width moves by this much. */
const WIDTH_STEP = 16

/**
 * A diagram block's figure (docs/whiteboard.md): its board drawn live and
 * read-only in the row (`DiagramView`), at a fixed readable height and the
 * row's full width until dragged, with the caption — the block's text —
 * beneath it, as a picture has. It sits in the frame every figure has
 * (`figure-frame.tsx`), so it is laid out, moved, copied and deleted as
 * they are.
 *
 * **Open** in its corner opens the board on its own page to edit
 * (`api.openDiagram`). It fades in while the pointer is over the figure or
 * focus is inside it, as a query result's open button does
 * (`query-results.tsx`), and stays shown where there is no hover (a touch
 * screen, `no-hover`, `coarse`, a phone's width). It fades, never hides, so Tab still reaches it;
 * absent in a view that cannot edit, and for a diagram a newer build wrote
 * (`readDiagram`), which is a notice here and is not opened to be saved
 * over. The view is fitted to the board once,
 * so it is drawn again (`key`) when the board changes or the panel's width
 * does.
 */
export function DiagramFigure({
  block,
  occurrence,
  api,
  caption,
}: {
  block: Block
  occurrence: Occurrence
  api: BlockEditorApi
  caption: ReactNode
}) {
  const { board, newer } = readDiagram(block)
  const boardKey = useMemo(() => JSON.stringify(board), [board])
  const [width, setWidth] = useState(0)
  const open = newer ? undefined : api.openDiagram

  return (
    <FigureFrame
      block={block}
      occurrence={occurrence}
      api={api}
      noun="diagram"
      naturalWidth="100%"
      controls={!api.readOnly}
      caption={caption}
    >
      {() => (
        <div
          data-testid="diagram-panel"
          ref={(element) => {
            if (!element || typeof ResizeObserver === "undefined") return
            const observer = new ResizeObserver(([entry]) =>
              setWidth(Math.round(entry.contentRect.width / WIDTH_STEP)),
            )
            observer.observe(element)
            return () => observer.disconnect()
          }}
          className="group/diagram relative w-full overflow-hidden rounded-lg border border-border-secondary"
        >
          {board === null ? (
            <div className="flex h-24 items-center justify-center px-4 text-center text-sm text-text-tertiary">
              Made in a newer version of Ruminate. Update to see it.
            </div>
          ) : isBlankDiagram(board) ? (
            <div className="flex h-24 items-center justify-center text-sm text-text-tertiary">
              Empty diagram
            </div>
          ) : (
            <DiagramView
              key={`${boardKey}:${width}`}
              board={board}
              className="h-72 bg-[var(--landing-canvas)] coarse:h-56"
            />
          )}
          {open ? (
            <Button
              size="small"
              data-testid="diagram-open"
              className="absolute bottom-2 right-2 opacity-0 shadow-sm transition-opacity duration-150 group-hover/diagram:opacity-100 group-focus-within/diagram:opacity-100 no-hover:opacity-100 coarse:opacity-100 max-sm:opacity-100"
              onClick={(event) => {
                event.stopPropagation()
                open(block.id)
              }}
            >
              Open
            </Button>
          ) : null}
        </div>
      )}
    </FigureFrame>
  )
}
