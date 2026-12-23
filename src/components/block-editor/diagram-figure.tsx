import { useMemo, useState, type ReactNode } from "react"
import { diagramOf, isBlankDiagram } from "../../blocks/diagram"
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
 * **Open** in its corner, always shown (a touch screen has no hover to
 * reveal it), opens the board on its own page to edit (`api.openDiagram`);
 * absent in a view that cannot edit. The view is fitted to the board once,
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
  const board = diagramOf(block)
  const blank = isBlankDiagram(board)
  const boardKey = useMemo(() => JSON.stringify(board), [board])
  const [width, setWidth] = useState(0)
  const open = api.openDiagram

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
          className="relative w-full overflow-hidden rounded-lg border border-border-secondary"
        >
          {blank ? (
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
              className="absolute bottom-2 right-2 shadow-sm"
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
