// Ported from the docs site's "Sticky notes" example (module 19619 of its
// bundle): `WhiteboardExample`, the component the page mounts. Here it is
// `Whiteboard`, which takes the board as a prop and reports every change.
import "@fontsource-variable/geist"
import { Diagram } from "diagram-ui"
import type { ItemId, SelectionChangeDetails, Viewport } from "diagram-ui"
import { useEffect, useRef, useState, type CSSProperties } from "react"
import { useHistory } from "./model/history"
import { EMPTY_BOARD, SEED_BOARD, SEED_BOUNDS } from "./model/seed"
import { resolveSelection, topClosedOf, treeOf } from "./model/tree"
import type { Board } from "./model/types"
import { ExampleFrame, StandaloneFrame, type FrameRender } from "./ui/frame"
import { PortalContainerContext } from "./ui/portal-container"
import { LEVELS, ShortcutsChrome } from "./ui/shortcuts-help"
import {
  ChromeContext,
  MemoRender,
  STANDALONE_MESSAGES,
  ViewportChangeContext,
  WhiteboardEditor,
} from "./whiteboard-editor"

export interface WhiteboardProps {
  /**
   * The board to start from: items, connectors and groups (docs/whiteboard.md). Read once, when
   * the component mounts; every edit after that lives in the component's own history.
   */
  board?: Board
  /** Called with the whole board after every change, including undo and redo. */
  onChange?: (board: Board) => void
  /**
   * `true` draws the full board: the main menu, the history and zoom bars, the tools at the
   * bottom. `false` draws the docs site's landing embed: tools in a corner, the view framed for a
   * page beside it. @default true
   */
  standalone?: boolean
  className?: string
  style?: CSSProperties
}

/** The sticky-notes whiteboard: a board of items, groups and connectors on diagram-ui. */
export function Whiteboard({
  board,
  onChange,
  standalone = true,
  className,
  style,
}: WhiteboardProps) {
  // TODO(port): the example seeded its own board (`cb`, or `cc` when standalone); the prop takes
  // its place, and the seed stays the fallback.
  const history = useHistory<Board>(board ?? (standalone ? EMPTY_BOARD : SEED_BOARD))
  const [selection, setSelection] = useState<ItemId[]>([])
  const [open, setOpenState] = useState<string | null>(null)
  const openRef = useRef(open)
  const setOpen = (id: string | null) => {
    openRef.current = id
    setOpenState(id)
  }
  const tree = treeOf(history.present)
  const openGroup = open && tree.isGroup(open) ? open : null
  const shown = [...new Set(selection.map((id) => topClosedOf(tree, openGroup, id)))]
  if (shown.length !== selection.length || shown.some((id, index) => id !== selection[index]))
    setSelection(shown)

  const reported = useRef(history.present)
  useEffect(() => {
    if (reported.current === history.present) return
    reported.current = history.present
    onChange?.(history.present)
  })

  const [container, setContainer] = useState<HTMLDivElement | null>(null)

  const onSelectionChange = (ids: ItemId[], { reason }: SelectionChangeDetails) => {
    const current = treeOf(history.present)
    const within = current.isGroup(openRef.current ?? undefined) ? openRef.current : null
    const resolved = resolveSelection(current, within, ids, reason)
    if (resolved.open !== within) setOpen(resolved.open)
    setSelection(resolved.ids)
  }
  const renderBoard = (view: Viewport) => (
    <Diagram.Root
      gridSize={16}
      selection={selection}
      onSelectionChange={onSelectionChange}
      messages={standalone ? STANDALONE_MESSAGES : undefined}
    >
      <ShortcutsChrome level={standalone ? LEVELS.page : LEVELS.example}>
        <WhiteboardEditor
          view={view}
          select={setSelection}
          standalone={standalone}
          history={history}
          open={openGroup}
          setOpen={setOpen}
        />
      </ShortcutsChrome>
    </Diagram.Root>
  )
  const render: FrameRender = (view, chrome) => (
    <ViewportChangeContext.Provider value={chrome.onViewportChange}>
      <ChromeContext.Provider value={chrome}>
        <MemoRender view={view} render={renderBoard} />
      </ChromeContext.Provider>
    </ViewportChangeContext.Provider>
  )
  return (
    // TODO(port): the site's page is the `.landing` scope and its `<main>` the portal container;
    // here the board's own element is both.
    <div
      ref={setContainer}
      data-example="whiteboard"
      className={`landing landing-example relative size-full overflow-hidden font-landing ${className ?? ""}`}
      style={style}
    >
      <PortalContainerContext.Provider value={container}>
        {standalone ? (
          <StandaloneFrame>{render}</StandaloneFrame>
        ) : (
          <ExampleFrame bounds={SEED_BOUNDS} start={{ x: 0, y: -56 }} zoom={0.8}>
            {render}
          </ExampleFrame>
        )}
      </PortalContainerContext.Provider>
    </div>
  )
}
