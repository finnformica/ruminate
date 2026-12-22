// Ported from diagram-ui's docs-site bundle (module 1668). See README.md.
import { memo, useContext, useId, useLayoutEffect, useRef, type ReactNode } from "react"
import { createPortal } from "react-dom"
import { backgroundStepsOf } from "../background/background-grid"
import { useEffectEvent } from "../compat/use-effect-event"
import { withRef } from "../compat/with-ref"
import { backgroundPatternOf } from "../engine/background-pattern"
import { GridSizeContext, useEngine } from "../engine/contexts"
import { findChangedProp } from "../engine/memo-compare"
import { useSubscription } from "../engine/react-utils"
import type { Engine } from "../engine/types"
import type { GapSpec, GridStep, Viewport } from "../types"

export type BackgroundVariant = "dots" | "lines" | "cross"

/** One pattern layer; render several to stack them (later ones on top). Other props are passed to the `<svg>`. */
export interface BackgroundProps extends React.ComponentPropsWithoutRef<"svg"> {
  /** @default 'dots' */
  variant?: BackgroundVariant
  /** In diagram units. @default the Root's `gridSize` */
  gap?: GapSpec
  /** Zoom-dependent layers, each fading in over its own zoom range; used instead of `gap`. */
  steps?: GridStep[]
  /** Dot radius or line width, in screen pixels. @default 1 */
  size?: number
  /** Custom tile, drawn once per cell: diagram units in a `gap × gap` cell starting on a grid point. */
  children?: ReactNode
}

/** The elements of one step's layer, written to directly as the viewport moves. */
interface BackgroundLayer {
  pattern: SVGPatternElement | null
  content: SVGGElement | null
  path: SVGPathElement | null
  rect: SVGRectElement | null
  /** The rect is translated (panning) rather than re-tiled. */
  sliding: boolean
}

type BackgroundPattern = ReturnType<typeof backgroundPatternOf>

// Writes a pattern onto a layer: while panning, slides the oversized rect; on a zoom change or settle, re-tiles the pattern
function applyBackgroundPattern(
  layer: BackgroundLayer,
  pattern: BackgroundPattern,
  retile: boolean,
): void {
  const { pattern: patternElement, content, path, rect } = layer
  const { x, y, size } = pattern.tile
  if (!retile) {
    if (!rect) return
    if (!layer.sliding) {
      layer.sliding = true
      patternElement?.setAttribute("x", "0")
      patternElement?.setAttribute("y", "0")
      rect.setAttribute("x", String(-size))
      rect.setAttribute("y", String(-size))
      rect.style.width = `calc(100% + ${size}px)`
      rect.style.height = `calc(100% + ${size}px)`
      rect.style.willChange = "transform"
    }
    rect.style.transform = `translate(${x}px, ${y}px)`
    return
  }
  if (rect && layer.sliding) {
    layer.sliding = false
    rect.style.transform = ""
    rect.style.willChange = ""
  }
  patternElement?.setAttribute("x", String(x))
  patternElement?.setAttribute("y", String(y))
  patternElement?.setAttribute("width", String(size))
  patternElement?.setAttribute("height", String(size))
  content?.setAttribute("transform", pattern.content)
  if (path && pattern.d) path.setAttribute("d", pattern.d)
  if (rect) {
    rect.setAttribute("opacity", String(pattern.opacity))
    if (pattern.opacity > 0) rect.removeAttribute("visibility")
    else rect.setAttribute("visibility", "hidden")
  }
}

// The mark drawn once per cell for the dots and cross variants
function cellMarkOf(variant: BackgroundVariant, size: number) {
  if (variant === "cross") {
    const arm = 4 * size
    return (
      <path
        d={`M${-arm} 0H${arm}M0 ${-arm}V${arm}`}
        fill="none"
        stroke="currentColor"
        strokeWidth={size}
      />
    )
  }
  return <circle r={size} fill="currentColor" />
}

// Diagram.Background: memoised SVG pattern layers (dots/lines/cross or a custom tile), portalled into the background element; pans by sliding the rect, re-tiles on zoom settle
export const Background = memo(
  withRef<SVGSVGElement, BackgroundProps>(
    "Diagram.Background",
    function Background({ ref, ...rest }) {
      const { variant = "dots", gap, steps, size, children, style, ...svgProps } = rest
      const id = useId()
      const { viewport, background }: Engine = useEngine("Diagram.Background")
      const gridSize = useContext(GridSizeContext)
      useRef(false) // a development-only check whose body was stripped from the bundle
      const gridSteps = backgroundStepsOf(gap, steps, gridSize)
      const hasCustomTile = children != null && children !== false
      const layersRef = useRef<BackgroundLayer[]>([])
      const container: HTMLElement | null = useSubscription(background.subscribe, background.get)
      const applyViewport = (value: Viewport, retile: boolean) => {
        gridSteps.forEach((step, index) => {
          const layer = layersRef.current[index]
          if (layer) {
            applyBackgroundPattern(
              layer,
              backgroundPatternOf(step, value, variant, hasCustomTile),
              retile,
            )
          }
        })
      }
      const onViewport = useEffectEvent(applyViewport)
      const lastZoom = useRef<number>(NaN)
      useLayoutEffect(
        () => {
          if (!container) return
          const unsubscribe = viewport.subscribe((value: Viewport) => {
            const zoomChanged = value.zoom !== lastZoom.current
            lastZoom.current = value.zoom
            onViewport(value, zoomChanged)
          })
          const unsubscribeSettled = viewport.subscribeSettled((value: Viewport) =>
            onViewport(value, true),
          )
          return () => {
            unsubscribe()
            unsubscribeSettled()
          }
        },
        // `onViewport` is an effect event (stable); the original listed only the viewport and the container.
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [viewport, container],
      )
      useLayoutEffect(() => {
        if (!container) return
        const value: Viewport = viewport.get()
        lastZoom.current = value.zoom
        onViewport(value, true)
      })
      if (!container) return null
      const current: Viewport = viewport.get()
      const patternIdBase = `diagram-grid${id.replace(/[^\w-]/g, "")}`
      layersRef.current.length = gridSteps.length
      return createPortal(
        <svg
          ref={ref}
          aria-hidden="true"
          data-diagram-background={hasCustomTile ? "custom" : variant}
          {...svgProps}
          style={{
            position: "absolute",
            inset: 0,
            width: "100%",
            height: "100%",
            display: "block",
            overflow: "hidden",
            pointerEvents: "none",
            ...style,
          }}
        >
          {gridSteps.map((step, index) => {
            const pattern = backgroundPatternOf(step, current, variant, hasCustomTile)
            const patternId = `${patternIdBase}-${index}`
            const layer: BackgroundLayer = layersRef.current[index] ?? {
              pattern: null,
              content: null,
              path: null,
              rect: null,
              sliding: false,
            }
            layersRef.current[index] = layer
            return (
              <g
                key={index}
                className={step.className}
                data-diagram-background-step=""
                data-gap={step.gap}
              >
                <pattern
                  ref={(element) => {
                    layer.pattern = element
                  }}
                  id={patternId}
                  patternUnits="userSpaceOnUse"
                  x={pattern.tile.x}
                  y={pattern.tile.y}
                  width={pattern.tile.size}
                  height={pattern.tile.size}
                >
                  <g
                    ref={(element) => {
                      layer.content = element
                    }}
                    transform={pattern.content}
                  >
                    {hasCustomTile && children}
                    {!hasCustomTile && variant === "lines" && (
                      <path
                        ref={(element) => {
                          layer.path = element
                        }}
                        d={pattern.d}
                        fill="none"
                        stroke="currentColor"
                        strokeWidth={step.size ?? size ?? 1}
                      />
                    )}
                    {!hasCustomTile &&
                      variant !== "lines" &&
                      cellMarkOf(variant, step.size ?? size ?? 1)}
                  </g>
                </pattern>
                <rect
                  ref={(element) => {
                    layer.rect = element
                  }}
                  width="100%"
                  height="100%"
                  fill={`url(#${patternId})`}
                  opacity={pattern.opacity}
                  visibility={pattern.opacity > 0 ? undefined : "hidden"}
                />
              </g>
            )
          })}
        </svg>,
        container,
      )
    },
  ),
  (previous, next) => findChangedProp(previous, next, ["gap", "steps"]) === null,
)
