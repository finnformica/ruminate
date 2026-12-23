// The standalone whiteboard's view controls (module 19619: eR, eS, eT, eU, eV,
// eW, eX, eY, e$, e_): the history pill, the zoom bar with its percentage menu,
// and the minimap toggle.
import * as DropdownMenu from "@radix-ui/react-dropdown-menu"
import { Diagram, useDiagram, useSelection, useViewportListener } from "diagram-ui"
import type { DiagramApi, ItemId } from "diagram-ui"
import { ChevronDown, Map, Minus, Plus } from "lucide-react"
import { useId, useRef, useState } from "react"
import type { History } from "../model/history"
import { PRESS_SCALE } from "./classes"
import { HistoryButtons } from "./history-buttons"
import { modGlyph, shiftGlyph } from "./keys"
import { usePortalContainer } from "./portal-container"
import { LEVELS, RIGHT_OF_MENU } from "./shortcuts-help"
import {
  ICON_BUTTON,
  PANEL,
  PANEL_PADDED,
  TEXT_BUTTON,
  ToolButton,
  TooltipProvider,
} from "./tool-button"

/** A round button in the history pill (`eR`). */
const ROUND_BUTTON = `grid h-full w-8 shrink-0 place-content-center rounded-full text-landing-text outline-none hover:bg-landing-fill focus-visible:ring-2 focus-visible:ring-example-accent aria-disabled:text-landing-muted aria-disabled:hover:bg-transparent aria-expanded:bg-landing-fill [&>svg]:size-4 ${PRESS_SCALE}`

/** Where the history pill sits: top on a phone, the page level on a wide screen (`eS`). */
const HISTORY_BAR = `top-[0.9375rem] lg:top-auto ${LEVELS.page}`

/** The zoom buttons, hidden on the narrowest screens (`eU`). */
const ZOOM_BUTTON = `${ICON_BUTTON} max-[389px]:hidden`

/** The zoom levels the menu offers, in percent (`eV`). */
const ZOOM_STEPS = [25, 50, 75, 100, 150, 200]

/** The viewport's zoom range (`cK`). */
export const ZOOM_LIMITS = { min: 0.2, max: 2 }

/** A row of the zoom menu (`e$`). */
const ZOOM_ITEM =
  "flex cursor-default items-center justify-between gap-6 rounded-lg px-2 py-1.5 outline-none select-none data-highlighted:bg-landing-text/8 data-disabled:text-landing-muted"

/** Zooms to a percentage and says so (`eW`). */
export function zoomToPercent(api: DiagramApi, percent: number): void {
  api.zoomTo(percent / 100)
  api.announce(`Zoom ${percent}%.`)
}

/** Fits everything in view and says so (`eX`). */
export function zoomToFit(api: DiagramApi): void {
  api.fitView()
  api.announce("Zoomed to fit.")
}

/** Fits the selected items in view, or says there are none (`eY`). */
export function zoomToSelection(api: DiagramApi, ids: readonly ItemId[]): void {
  if (ids.length) {
    api.fitView({ ids: [...ids] })
    api.announce("Zoomed to selection.")
  } else api.announce("Nothing selected.")
}

/** The history pill and the zoom bar with its minimap, for a standalone whiteboard (`eT`). */
export function ViewBar<T>({ history }: { history: History<T> }) {
  const api = useDiagram()
  const [showMap, setShowMap] = useState(false)
  const mapId = useId()
  return (
    <TooltipProvider delayDuration={300}>
      <Diagram.Toolbar
        aria-label="History"
        className={`absolute flex h-8 items-center rounded-full border border-landing-line-strong bg-landing-surface text-landing-text shadow-float ${HISTORY_BAR} ${RIGHT_OF_MENU}`}
      >
        <HistoryButtons history={history} className={ROUND_BUTTON} />
      </Diagram.Toolbar>
      <div
        className={`absolute top-2 left-[3.875rem] flex w-max flex-col lg:top-auto lg:bottom-6 lg:left-6 lg:flex-col-reverse ${PANEL}`}
      >
        <Diagram.Toolbar aria-label="Zoom" className="flex items-center gap-1 p-1.5">
          <ToolButton
            name="Zoom out"
            shortcut={`${modGlyph()}−`}
            ariaKeys="Control+- Meta+-"
            className={ZOOM_BUTTON}
            onClick={() => api.zoomOut()}
          >
            <Minus />
          </ToolButton>
          <ZoomMenu />
          <ToolButton
            name="Zoom in"
            shortcut={`${modGlyph()}+`}
            ariaKeys="Control+= Meta+="
            className={ZOOM_BUTTON}
            onClick={() => api.zoomIn()}
          >
            <Plus />
          </ToolButton>
          <ToolButton
            name="Minimap"
            pressed={showMap}
            controls={mapId}
            onClick={() => setShowMap((value) => !value)}
          >
            <Map />
          </ToolButton>
        </Diagram.Toolbar>
        <div
          id={mapId}
          hidden={!showMap}
          className="h-[8.8125rem] w-full border-landing-line-strong p-1.5 contain-inline-size max-lg:border-t lg:border-b"
        >
          {showMap ? (
            // LIBRARY GAP: packages/diagram-ui/src/components/minimap.tsx:318 exports
            // MinimapRoot, MinimapEdges, MinimapNodes, MinimapMask and
            // MinimapViewportIndicator; the docs (and the chunk) use
            // Diagram.Minimap.Root, .Edges, .Nodes, .Mask, .ViewportIndicator.
            <Diagram.Minimap.MinimapRoot
              className="size-full overflow-hidden rounded-lg"
              padding={0.15}
            >
              <Diagram.Minimap.MinimapEdges className="text-landing-line-strong stroke-1" />
              <Diagram.Minimap.MinimapNodes className="fill-[color-mix(in_oklab,var(--landing-text)_22%,var(--landing-surface))] data-group:fill-none [&_[data-selected]]:fill-board-blue" />
              <Diagram.Minimap.MinimapMask className="fill-landing-canvas/55" />
              <Diagram.Minimap.MinimapViewportIndicator className="fill-none stroke-example-accent stroke-[1.5]" />
            </Diagram.Minimap.MinimapRoot>
          ) : null}
        </div>
      </div>
    </TooltipProvider>
  )
}

/** The zoom percentage, live, and its menu of levels (`e_`). */
function ZoomMenu() {
  const api = useDiagram()
  const ids = useSelection((selection) => selection.ids)
  const label = useRef<HTMLSpanElement | null>(null)
  useViewportListener((viewport) => {
    const text = `${Math.round(100 * viewport.zoom)}%`
    const node = label.current?.firstChild
    if (node && node.nodeValue !== text) node.nodeValue = text
  })
  // TODO(port): the site portalled into its <main>; the whiteboard's root stands in for it.
  const container = usePortalContainer()
  return (
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger asChild>
        <Diagram.ToolbarButton className={`${TEXT_BUTTON} justify-center gap-1 px-2`}>
          <span className="sr-only">Zoom level </span>
          <span ref={label} className="w-9 text-center tabular-nums">
            100%
          </span>
          <ChevronDown aria-hidden="true" className="size-3! opacity-70 max-sm:hidden" />
        </Diagram.ToolbarButton>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal container={container}>
        <DropdownMenu.Content
          aria-label="Zoom"
          side="top"
          align="start"
          sideOffset={12}
          alignOffset={-6}
          onKeyDown={(event) => event.stopPropagation()}
          className={`landing z-50 min-w-52 text-ui ${PANEL_PADDED} p-1`}
        >
          {ZOOM_STEPS.map((step) => (
            <DropdownMenu.Item
              key={step}
              className={ZOOM_ITEM}
              onSelect={() => zoomToPercent(api, step)}
            >
              {step}%
              {step === 100 ? <span className="text-landing-muted">{modGlyph()}0</span> : null}
            </DropdownMenu.Item>
          ))}
          <DropdownMenu.Separator className="-mx-1 my-1 h-px bg-landing-line-strong" />
          <DropdownMenu.Item
            className={ZOOM_ITEM}
            disabled={ids.length === 0}
            onSelect={() => zoomToSelection(api, ids)}
          >
            Zoom to selection
            <span className="text-landing-muted">{shiftGlyph()}2</span>
          </DropdownMenu.Item>
          <DropdownMenu.Item className={ZOOM_ITEM} onSelect={() => zoomToFit(api)}>
            Zoom to fit
            <span className="text-landing-muted">{shiftGlyph()}1</span>
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  )
}
