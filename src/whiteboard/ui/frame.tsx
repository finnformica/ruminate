// The frames a whiteboard renders inside: the docs site's example frame
// (module 11506 of its bundle, `bx.A`, with its layout `d` and visit context
// `I`) and the standalone frame of the whiteboard chunk (`cz`, with `cx` and
// `cy` in module 19619). Each gives the render function the starting view and
// the viewport chrome (the controlled viewport and the insets the UI covers).
import type { Insets, Point, Rect, Viewport } from "diagram-ui"
import { createContext, use, useState, type ReactNode } from "react"

/** The viewport chrome the frame controls: the viewport, its setter and the insets of the UI around it. */
interface FrameChrome {
  viewport: Viewport
  onViewportChange: (viewport: Viewport) => void
  insets: Insets
}

/** What a frame renders: the board, given the starting view and the chrome. */
export type FrameRender = (view: Viewport, chrome: FrameChrome) => ReactNode

// ---- The example frame (module 11506)

/** Counts visits of the example; a new visit puts the view back to its start (`I`). */
const FrameVisitContext = createContext(0)

// The area of the frame the board is framed in: all of it on a narrow screen,
// else the right part beside the page's text (`d`)
function frameArea(width: number, height: number): Rect {
  if (width < 1024) return { x: 0, y: 0, width, height }
  const left = Math.min(Math.max(width / 2, 720), 880)
  return { x: left, y: 32, width: width - left, height: height - 144 }
}

interface ExampleFrameOptions {
  /** The box around the board's content. */
  bounds: Rect
  /** Where the view starts; `bounds` by default. */
  start?: Point
  /** @default 0.9 */
  zoom?: number
}

// The first viewport: the content at the frame area's left margin, centred
// vertically when it fits, zoomed by the window's width
function startViewport(
  { bounds, start = bounds, zoom = 0.9 }: ExampleFrameOptions,
  width: number,
  height: number,
): Viewport {
  const wide = width >= 1024
  const area = frameArea(width, height)
  const margin = wide ? 40 : 24
  const scale = wide ? zoom * Math.min(1.25, Math.max(1, width / 1440)) : 0.75 * zoom
  const fits = bounds.height * scale <= area.height - 2 * margin
  return {
    zoom: scale,
    x: area.x + margin - start.x * scale,
    y: fits
      ? area.y + area.height / 2 - (bounds.y + bounds.height / 2) * scale
      : area.y + margin - start.y * scale,
  }
}

interface FrameView {
  first: Viewport
  current: Viewport
  visit: number
}

export interface ExampleFrameProps extends ExampleFrameOptions {
  children: FrameRender
}

/** The docs site's frame: measures itself, frames the content beside the page's text, and resets on a new visit (`A`). */
export function ExampleFrame({ children, ...options }: ExampleFrameProps) {
  const visit = use(FrameVisitContext)
  const [view, setView] = useState<FrameView | null>(null)
  const [insets, setInsets] = useState<Insets>({ top: 0, right: 0, bottom: 0, left: 0 })
  if (view && view.visit !== visit) setView({ ...view, current: view.first, visit })
  const [onViewportChange] = useState(
    () => (viewport: Viewport) => setView((state) => state && { ...state, current: viewport }),
  )
  return (
    <div
      className="size-full"
      ref={(element) => {
        if (!element) return
        const measure = () => {
          const width = element.clientWidth
          const height = element.clientHeight
          const area = frameArea(width, height)
          const next: Insets = {
            top: area.y,
            left: area.x,
            right: width - area.x - area.width,
            bottom: height - area.y - area.height,
          }
          setInsets((previous) =>
            previous.top === next.top &&
            previous.right === next.right &&
            previous.bottom === next.bottom &&
            previous.left === next.left
              ? previous
              : next,
          )
        }
        measure()
        if (!view) {
          const first = startViewport(options, element.clientWidth, element.clientHeight)
          setView({ first, current: first, visit })
        }
        const observer = new ResizeObserver(measure)
        observer.observe(element)
        return () => observer.disconnect()
      }}
    >
      {view ? children(view.first, { viewport: view.current, onViewportChange, insets }) : null}
    </div>
  )
}

// ---- The standalone frame (module 19619: cx, cy, cz)

/** Where a standalone whiteboard's view starts (`cx`). */
const START_VIEW: Viewport = { x: 0, y: 0, zoom: 1 }

/** The bottom toolbar's height, kept clear of the view (`cy`). */
const STANDALONE_INSETS: Insets = { top: 0, right: 0, bottom: 96, left: 0 }

/** The standalone whiteboard's frame: fills its box, starts at the origin at 100% (`cz`). */
export function StandaloneFrame({ children }: { children: FrameRender }) {
  const [viewport, setViewport] = useState<Viewport>(START_VIEW)
  return (
    <div className="size-full">
      {children(START_VIEW, {
        viewport,
        onViewportChange: setViewport,
        insets: STANDALONE_INSETS,
      })}
    </div>
  )
}
