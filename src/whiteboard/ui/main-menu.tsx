// The standalone whiteboard's main menu (module 19619: cC, cE, cF, cG, cH):
// the File, Edit, View, Object, Arrange and Preferences sections, built from
// the board and the selection each time the menu opens.
import { useDelete, useDiagram, useSelection } from "diagram-ui"
import {
  ALIGNS,
  DISTRIBUTES,
  HORIZONTAL_ALIGNS,
  VERTICAL_ALIGNS,
  arrangeItems,
  type AlignEdge,
  type ArrangeStep,
  type DistributeAxis,
} from "../model/arrange"
import { canWrap, treeOf } from "../model/tree"
import type { Board, Item } from "../model/types"
import { MainMenu, type Keys, type MenuEntry, type MenuSection } from "./dropdown"
import { ALIGN_ICONS, DISTRIBUTE_ICONS } from "./icons"
import { modGlyph, modShiftGlyph, shiftGlyph, historyGlyphs } from "./keys"
import { REDO_KEYS, UNDO_KEYS } from "./history-buttons"
import { ZOOM_LIMITS, zoomToFit, zoomToPercent, zoomToSelection } from "./view-toolbar"

/** The view and behaviour settings the menu toggles. */
export interface WhiteboardSettings {
  grid: boolean
  snap: boolean
  reduceMotion: boolean
}

/** Whether the board has nothing on it (`cC`). */
export const isEmptyBoard = (board: Board): boolean =>
  !board.items.length && !board.connectors.length

/** A key hint for Mod+key (`cE`); `aria` names the key when the glyph differs. */
const modKeys = (shown: string, aria = shown): Keys => ({
  shown: `${modGlyph()}${shown}`,
  aria: `Control+${aria} Meta+${aria}`,
})

/** A key hint for Mod+Shift+key (`cF`). */
const modShiftKeys = (key: string): Keys => ({
  shown: `${modShiftGlyph()}${key}`,
  aria: `Control+Shift+${key} Shift+Meta+${key}`,
})

/** A key hint for Shift+key (`cG`). */
const shiftKeys = (key: string): Keys => ({
  shown: `${shiftGlyph()}${key}`,
  aria: `Shift+${key}`,
})

/** What the menu can do right now. */
interface MenuAbilities {
  undo: boolean
  redo: boolean
  paste: boolean
  /** Whether the selection can be grouped. */
  group: () => boolean
  /** How many selected top-level boxes there are, for align and distribute. */
  units: () => number
}

/** What the menu's entries run. */
interface MenuActions {
  clear: () => void
  undo: () => void
  redo: () => void
  clip: (what: "copy" | "cut") => void
  paste: () => void
  selectAll: () => void
  group: () => void
  ungroup: () => void
  wrap: () => void
  arrange: (step: ArrangeStep) => void
  align: (edge: AlignEdge) => void
  distribute: (axis: DistributeAxis) => void
  openShortcuts: () => void
}

export interface WhiteboardMenuProps {
  board: Board
  can: MenuAbilities
  settings: WhiteboardSettings
  /** Whether the system asks for reduced motion, which disables the toggle. */
  systemReduces: boolean
  onSettings: (change: Partial<WhiteboardSettings>) => void
  actions: MenuActions
  /** Where focus goes when the menu closes: an item's id, or nothing for the board. */
  onReturn: (id: string | undefined) => void
}

/** The main menu of a standalone whiteboard (`cH`). */
export function WhiteboardMenu({
  board,
  can,
  settings,
  systemReduces,
  onSettings,
  actions,
  onReturn,
}: WhiteboardMenuProps) {
  const api = useDiagram()
  const { remove } = useDelete()
  const { nodes, ids } = useSelection()
  const toggle = (change: Partial<WhiteboardSettings>, said: string) => () => {
    onSettings(change)
    api.announce(said)
  }
  return (
    <MainMenu
      sections={(): MenuSection[] => {
        const tree = treeOf(board)
        const byId = new Map<string, Item>(board.items.map((item) => [item.id, item]))
        const nothingSelected = ids.length === 0
        const empty = isEmptyBoard(board)
        const { zoom } = api.getViewport()
        const units = can.units()
        const [undoGlyph, redoGlyph] = historyGlyphs()
        const arrange = (step: ArrangeStep, name: string, keys: Keys): MenuEntry => ({
          name,
          keys,
          disabled: !nodes.length || !arrangeItems(board, nodes, step),
          run: () => actions.arrange(step),
        })
        return [
          { name: "File", parts: [[{ name: "New whiteboard", run: actions.clear }]] },
          {
            name: "Edit",
            parts: [
              [
                {
                  name: "Undo",
                  keys: { shown: undoGlyph, aria: UNDO_KEYS },
                  disabled: !can.undo,
                  run: actions.undo,
                },
                {
                  name: "Redo",
                  keys: { shown: redoGlyph, aria: REDO_KEYS },
                  disabled: !can.redo,
                  run: actions.redo,
                },
              ],
              [
                {
                  name: "Copy",
                  keys: modKeys("C"),
                  disabled: nothingSelected,
                  run: () => actions.clip("copy"),
                },
                {
                  name: "Cut",
                  keys: modKeys("X"),
                  disabled: nothingSelected,
                  run: () => actions.clip("cut"),
                },
                { name: "Paste", keys: modKeys("V"), disabled: !can.paste, run: actions.paste },
              ],
              [{ name: "Select all", keys: modKeys("A"), disabled: empty, run: actions.selectAll }],
            ],
          },
          {
            name: "View",
            parts: [
              [
                {
                  name: "Show grid",
                  checked: settings.grid,
                  run: toggle(
                    { grid: !settings.grid },
                    settings.grid ? "Grid hidden." : "Grid shown.",
                  ),
                },
              ],
              [
                {
                  name: "Zoom out",
                  keys: modKeys("−", "-"),
                  disabled: zoom <= ZOOM_LIMITS.min + 0.001,
                  run: () => api.zoomOut(),
                },
                {
                  name: "Zoom in",
                  keys: modKeys("+", "="),
                  disabled: zoom >= ZOOM_LIMITS.max - 0.001,
                  run: () => api.zoomIn(),
                },
                { name: "Zoom to 100%", keys: modKeys("0"), run: () => zoomToPercent(api, 100) },
                {
                  name: "Zoom to selection",
                  keys: shiftKeys("2"),
                  disabled: nothingSelected,
                  run: () => zoomToSelection(api, ids),
                },
                {
                  name: "Zoom to fit",
                  keys: shiftKeys("1"),
                  disabled: empty,
                  run: () => zoomToFit(api),
                },
              ],
            ],
          },
          {
            name: "Object",
            parts: [
              [
                { name: "Group", keys: modKeys("G"), disabled: !can.group(), run: actions.group },
                {
                  name: "Ungroup",
                  keys: modShiftKeys("G"),
                  disabled: !nodes.some((id) => tree.isGroup(id)),
                  run: actions.ungroup,
                },
              ],
              [
                {
                  name: "Wrap selection in a frame",
                  disabled: !canWrap(nodes, tree, byId),
                  run: actions.wrap,
                },
              ],
              [
                arrange("front", "Bring to front", modShiftKeys("]")),
                arrange("forward", "Bring forward", modKeys("]")),
                arrange("back", "Send to back", modShiftKeys("[")),
                arrange("backward", "Send backward", modKeys("[")),
              ],
              [
                {
                  name: "Delete",
                  keys: { shown: "⌫", aria: "Delete Backspace" },
                  disabled: nothingSelected,
                  run: () => remove(),
                },
              ],
            ],
          },
          {
            name: "Arrange",
            parts: [
              HORIZONTAL_ALIGNS.map((edge) => ({
                name: ALIGNS[edge].name,
                icon: ALIGN_ICONS[edge],
                disabled: units < 2,
                run: () => actions.align(edge),
              })),
              VERTICAL_ALIGNS.map((edge) => ({
                name: ALIGNS[edge].name,
                icon: ALIGN_ICONS[edge],
                disabled: units < 2,
                run: () => actions.align(edge),
              })),
              (Object.keys(DISTRIBUTES) as DistributeAxis[]).map((axis) => ({
                name: DISTRIBUTES[axis].name,
                icon: DISTRIBUTE_ICONS[axis],
                disabled: units < 3,
                run: () => actions.distribute(axis),
              })),
            ],
          },
          {
            name: "Preferences",
            parts: [
              [
                {
                  name: "Snap to grid",
                  checked: settings.snap,
                  run: toggle(
                    { snap: !settings.snap },
                    settings.snap ? "Snap to grid off." : "Snap to grid on.",
                  ),
                },
                {
                  name: "Reduce motion",
                  checked: settings.reduceMotion,
                  disabled: systemReduces,
                  run: toggle(
                    { reduceMotion: !settings.reduceMotion },
                    settings.reduceMotion ? "Reduce motion off." : "Reduce motion on.",
                  ),
                },
                {
                  name: "Keyboard shortcuts",
                  keys: { shown: "?", aria: "?" },
                  run: actions.openShortcuts,
                },
              ],
            ],
          },
        ]
      }}
      onReturn={onReturn}
      className="absolute top-2 left-2 lg:top-6 lg:left-6"
    />
  )
}
