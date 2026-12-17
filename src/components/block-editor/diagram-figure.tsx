import type React from "react"
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react"
import { drawingSignature, hasDrawing } from "../../blocks/diagram"
import type { Block, BlockProps } from "../../blocks/types"
import type { Occurrence } from "../../blocks/view"
import { useNearView } from "../../hooks/in-view"
import { cx } from "../../utils/cx"
import { useTheme } from "../diagram/use-diagram"
import { DiagramIcon16 } from "../icons"
import type { BlockEditorApi } from "./block-item"
import { FigureFrame } from "./figure-frame"

/**
 * A diagram in a note (docs/diagrams.md): the drawing itself, drawn as an
 * SVG from the block's elements, set in the figure frame every figure has,
 * with its caption beneath. Nothing is stored for it: the SVG is made by
 * Excalidraw's own export (`diagram-render.ts`), in the app's theme, when
 * the figure first comes near the screen — a figure under a folded row, or
 * far down the page, costs nothing until then — and made again when the
 * drawing or the theme changes. Never the live canvas: that loads only in
 * the editor. Until there is an SVG (an empty diagram, or one not drawn
 * yet) a placeholder card stands in.
 *
 * As an image block's picture opens its lightbox, a click on the drawing
 * (or the placeholder) selects the row and opens it in its editor, over
 * the note (`DiagramEditor`); a click on the row beside it is the row's,
 * as on any row.
 */

/** How close to the screen a figure is before it is drawn: a lazy
 * picture's margin (`picture.tsx`), a screenful above and below. */
const NEAR_MARGIN = "100% 0px"

const FIGURE_MAX_HEIGHT = "20rem"

interface BuiltSvg {
  /** The theme and the drawing it was made from (`drawingSignature`). */
  key: string
  svg: SVGSVGElement
  width: number
  height: number
}

/** The last SVG each diagram was drawn as, by block id: a row that mounts
 * again (a fold opened, a note opened again) draws it at once, with no
 * export, while the drawing and the theme are the same. */
const built = new Map<string, BuiltSvg>()

/**
 * A diagram's SVG: none until the figure is `near` the screen and has a
 * drawing; then built once (the export module loaded on first need, once
 * per page) and kept — scrolled away and back, it is not built again. It is
 * built again only when the drawing or the theme changes, and the one it
 * had stays on screen meanwhile.
 */
function useDiagramSvg(
  id: string,
  props: BlockProps | null | undefined,
  dark: boolean,
  near: boolean,
): BuiltSvg | null {
  const drawn = hasDrawing({ props })
  const key = useMemo(() => `${dark ? "dark" : "light"}|${drawingSignature(props)}`, [dark, props])
  const [svg, setSvg] = useState<BuiltSvg | null>(() => built.get(id) ?? null)
  useEffect(() => {
    if (!near || !drawn) return
    const cached = built.get(id)
    if (cached?.key === key) {
      setSvg(cached)
      return
    }
    let live = true
    void import("../diagram/diagram-render")
      .then((render) => render.renderDiagramSvg(props, dark))
      .then((element) => {
        if (!element) return
        const box = element.viewBox.baseVal
        // Sized by the figure, its shape kept by the viewBox.
        element.removeAttribute("width")
        element.removeAttribute("height")
        const entry = { key, svg: element, width: box.width, height: box.height }
        built.set(id, entry)
        if (live) setSvg(entry)
      })
      .catch(() => {
        // Nothing drawn: the placeholder stays.
      })
    return () => {
      live = false
    }
    // `props` is read through `key`, which is all of it that is drawn.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, key, near, drawn])
  return drawn ? svg : null
}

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
  const dark = useTheme() === "dark"
  const { ref: observe, near } = useNearView<HTMLButtonElement>(NEAR_MARGIN)
  const svg = useDiagramSvg(block.id, block.props, dark, near)
  // The element in the DOM is a copy: the one in `built` is the cache, and
  // a diagram can be on screen in two rows at once. A callback ref, so a
  // host the frame mounts again gets its copy too.
  const host = useCallback(
    (element: HTMLSpanElement | null) => {
      if (!element || !svg) return
      const copy = svg.svg.cloneNode(true) as SVGSVGElement
      copy.setAttribute("aria-hidden", "true")
      copy.style.cssText = `display:block;width:100%;height:auto;max-height:${FIGURE_MAX_HEIGHT}`
      element.replaceChildren(copy)
    },
    [svg],
  )

  // The frame is the drawing's natural width — its own size, no wider than
  // the row, and no wider than its height cap allows — so the SVG fills it
  // with no bands beside it. The placeholder is a card, not the row: the
  // row beside it takes its own clicks, as beside a picture.
  const naturalWidth = svg
    ? `min(${svg.width}px, 100%, calc(${FIGURE_MAX_HEIGHT} * ${svg.width / svg.height}))`
    : "min(100%, 20rem)"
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
      controls={!api.readOnly && svg !== null}
      caption={caption}
    >
      {({ boxed }) => (
        <button
          ref={observe}
          type="button"
          tabIndex={-1}
          aria-label={title ? `Open diagram: ${title}` : "Open diagram"}
          onClick={open}
          className="block w-full max-w-full cursor-pointer overflow-hidden rounded-lg"
        >
          {svg ? (
            <span
              ref={host}
              data-testid="diagram-preview"
              // The drawing's own links never take the click: the figure's
              // click opens the editor.
              className={cx("pointer-events-none block", boxed && "w-full")}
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
