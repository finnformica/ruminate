import type React from "react"
import { useState, type ReactNode } from "react"
import { hasDrawing } from "../../blocks/diagram"
import { imagePropsOf } from "../../blocks/image"
import type { Block } from "../../blocks/types"
import type { Occurrence } from "../../blocks/view"
import { cx } from "../../utils/cx"
import { DiagramIcon16 } from "../icons"
import { Picture, type PictureState } from "../picture"
import type { BlockEditorApi } from "./block-item"
import { FigureFrame } from "./figure-frame"

/**
 * A diagram in a note (docs/diagrams.md): its preview — a PNG of the
 * drawing, stored as an image block's picture is — set in the figure
 * frame every figure has, with its caption beneath. Never the live canvas:
 * that loads only when the diagram opens. Before there is a preview (a new,
 * empty diagram, or one whose preview has not been made yet) a placeholder
 * card stands in. As an image block's picture opens its lightbox, a click
 * on the preview (or the placeholder) selects the row and opens the diagram
 * in its editor, over the note (`DiagramEditor`); a click on the row beside
 * it is the row's, as on any row. The preview follows the theme: in the
 * dark it takes Excalidraw's own dark filter.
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
  /** The caption line (the row's body), or null for an untitled diagram
   * that is not being edited. */
  caption: ReactNode
}) {
  const { image, width, height } = imagePropsOf(block)
  const [state, setState] = useState<PictureState>({
    uploading: false,
    ready: false,
    missing: false,
  })
  const FIGURE_MAX_HEIGHT = "20rem"
  const naturalWidth =
    image && width && height
      ? `min(${width / 2}px, 100%, calc(${FIGURE_MAX_HEIGHT} * ${width / height}))`
      : image
        ? undefined
        : // The placeholder is a card, not the row: the row beside it takes
          // its own clicks, as beside a picture.
          "min(100%, 20rem)"
  const title = block.text.trim()

  const open = (event: React.MouseEvent) => {
    event.stopPropagation()
    // A row that opens something (a search result) opens it; in a note the
    // diagram opens in its editor, its row selected, as a picture's click
    // selects its row and opens the lightbox (`image-figure.tsx`).
    if (api.activate) {
      api.activate(occurrence.key)
      return
    }
    if (!api.readOnly) api.select(occurrence.key)
    api.openDiagram?.(occurrence.key)
  }

  return (
    <FigureFrame
      block={block}
      occurrence={occurrence}
      api={api}
      noun="diagram"
      naturalWidth={naturalWidth}
      controls={!api.readOnly && (image === undefined || state.ready)}
      caption={caption}
    >
      {({ boxed }) => (
        <button
          type="button"
          tabIndex={-1}
          aria-label={title ? `Open diagram: ${title}` : "Open diagram"}
          onClick={open}
          className={cx(
            "block max-w-full cursor-pointer overflow-hidden rounded-lg",
            (boxed || !image) && "w-full",
          )}
        >
          {image ? (
            <Picture
              block={block}
              name="diagram-preview"
              fit={boxed ? "cover" : "natural"}
              detail="auto"
              lazy
              // One PNG, exported light. In the dark theme it takes the filter
              // Excalidraw draws its own dark canvas with (`THEME_FILTER`,
              // `.excalidraw.theme--dark canvas`), so the preview and the
              // open canvas show the same colours.
              className={cx(
                "bg-[#ffffff] dark:[filter:invert(93%)_hue-rotate(180deg)]",
                boxed && "w-full",
              )}
              maxHeight={boxed ? undefined : FIGURE_MAX_HEIGHT}
              onState={setState}
            />
          ) : (
            <span
              data-testid="diagram-placeholder"
              className="flex h-32 w-full flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-border-secondary bg-bg-card text-sm text-text-tertiary"
            >
              <DiagramIcon16 className="size-5" />
              {hasDrawing(block) ? "Diagram" : "Empty diagram"}
            </span>
          )}
        </button>
      )}
    </FigureFrame>
  )
}
