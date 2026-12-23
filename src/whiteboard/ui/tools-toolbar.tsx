// The whiteboard's tools toolbar (module 19619: bC, eG, eH, eI, eJ, eK, eL,
// eO, eP, eQ): select, hand, the item tools, the arrow, the shape picker and,
// in the corner placement, undo and redo. The tool keys and the shortcut help
// lines live here too.
import * as DropdownMenu from "@radix-ui/react-dropdown-menu"
import type { ShortcutLine } from "diagram-ui"
import { ArrowUpRight, ChevronUp, Hand, MousePointer2 } from "lucide-react"
import { useRef } from "react"
import type { History } from "../model/history"
import { KINDS } from "../model/kinds"
import type { ItemKind, ShapeKind } from "../model/types"
import { HISTORY_SHORTCUTS, HistoryButtons } from "./history-buttons"
import { SHAPE_OPTIONS, SHAPE_TOOL_ITEMS, TOOL_ITEMS } from "./icons"
import { usePortalContainer } from "./portal-container"
import { walkMenuRows } from "./selection-toolbar"
import {
  ICON_BUTTON,
  PANEL_PADDED,
  ToolButton,
  ToolSeparator,
  ToolsToolbar,
  type ToolbarPlacement,
} from "./tool-button"

/** The active tool: select, hand, arrow, or the kind of item the next click adds. */
export type Tool = "select" | "hand" | "arrow" | ItemKind

/** Whether the tool draws an item (`bC`). */
export const isDrawTool = (tool: Tool): tool is ItemKind =>
  tool !== "select" && tool !== "hand" && tool !== "arrow"

/** The tool each letter key picks (`eI`). */
export const TOOL_KEYS: Record<string, Tool> = {
  v: "select",
  h: "hand",
  x: "arrow",
  ...Object.fromEntries(
    [...TOOL_ITEMS, ...SHAPE_TOOL_ITEMS].map(({ kind, key }) => [key.toLowerCase(), kind]),
  ),
}

// A tool's line in the shortcut help (`eJ`)
const toolLine = ({ name, key }: { name: string; key: string }): ShortcutLine => ({
  keys: [key],
  description: `${name} tool`,
})

/** The whiteboard's own shortcut lines, after the library's (`eK`). */
export const TOOL_SHORTCUTS: ShortcutLine[] = [
  { keys: ["V"], description: "Select tool" },
  { keys: ["H"], description: "Hand tool" },
  ...TOOL_ITEMS.map(toolLine),
  { keys: ["X"], description: "Arrow tool" },
  ...SHAPE_TOOL_ITEMS.map(toolLine),
  { keys: ["Shift+X"], description: "Add an arrow: M moves it, C and Shift+C move its ends" },
  { keys: ["F2"], description: "Edit text, or a connector’s label" },
  { keys: ["Mod+C"], description: "Copy" },
  { keys: ["Mod+X"], description: "Cut" },
  { keys: ["Mod+V"], description: "Paste" },
  { keys: ["Mod+D"], description: "Duplicate" },
  { keys: ["Mod+G"], description: "Group" },
  { keys: ["Mod+Shift+G"], description: "Ungroup" },
  { keys: ["Mod+]"], description: "Bring forward" },
  { keys: ["Mod+["], description: "Send backward" },
  { keys: ["Mod+Shift+]"], description: "Bring to front" },
  { keys: ["Mod+Shift+["], description: "Send to back" },
  { keys: ["Enter"], description: "On a group: select inside it" },
  { keys: ["Escape"], description: "Inside a group: select the group" },
  { keys: ["Shift"], description: "While drawing or resizing: keep the proportions" },
  { keys: ["Alt"], description: "While drawing or resizing: from the middle" },
  ...HISTORY_SHORTCUTS,
]

/** The standalone whiteboard's lines: the tools plus the zoom keys (`eL`). */
export const STANDALONE_SHORTCUTS: ShortcutLine[] = [
  ...TOOL_SHORTCUTS,
  { keys: ["Shift+1"], description: "Zoom to fit" },
  { keys: ["Shift+2"], description: "Zoom to selection" },
]

export interface ToolsBarProps<T> {
  tool: Tool
  /** The shape the shape tool draws. */
  shape: ShapeKind
  onTool: (tool: Tool) => void
  /** Adds an item of the kind where the view is, from a keyboard click. */
  onAdd: (kind: ItemKind) => void
  /** Adds an arrow where the view is, from a keyboard click. */
  onArrow: () => void
  history: History<T>
  placement: ToolbarPlacement
}

/** The tools toolbar (`eO`). A pointer click picks the tool; a keyboard click adds the item. */
export function ToolsBar<T>({
  tool,
  shape,
  onTool,
  onAdd,
  onArrow,
  history,
  placement,
}: ToolsBarProps<T>) {
  return (
    <ToolsToolbar label="Tools" placement={placement}>
      <ToolButton
        name="Select"
        hint="or drag to select"
        shortcut="V"
        pressed={tool === "select"}
        onClick={() => onTool("select")}
      >
        <MousePointer2 />
      </ToolButton>
      <ToolButton
        name="Hand"
        hint="drag to pan"
        shortcut="H"
        pressed={tool === "hand"}
        onClick={() => onTool("hand")}
      >
        <Hand />
      </ToolButton>
      <ToolSeparator />
      {TOOL_ITEMS.map(({ kind, name, icon, key }) => (
        <ToolButton
          key={kind}
          name={name}
          shortcut={key}
          pressed={tool === kind}
          onClick={(event) => (event.detail === 0 ? onAdd(kind) : onTool(kind))}
        >
          {icon}
        </ToolButton>
      ))}
      <ToolButton
        name="Arrow"
        hint="drag on the board or from an item"
        shortcut="X"
        pressed={tool === "arrow"}
        onClick={(event) => (event.detail === 0 ? onArrow() : onTool("arrow"))}
      >
        <ArrowUpRight />
      </ToolButton>
      <ShapeTool tool={tool} shape={shape} onTool={onTool} onAdd={onAdd} />
      {placement === "corner" ? (
        <>
          <ToolSeparator />
          <HistoryButtons history={history} />
        </>
      ) : null}
    </ToolsToolbar>
  )
}

/** The shape options in rows of four (`eP`). */
const SHAPE_ROWS = SHAPE_OPTIONS.flatMap((_, index) =>
  index % 4 ? [] : [SHAPE_OPTIONS.slice(index, index + 4)],
)

interface ShapeToolProps {
  tool: Tool
  shape: ShapeKind
  onTool: (tool: Tool) => void
  onAdd: (kind: ItemKind) => void
}

/** The shape tool's button and the grid of shapes that picks which one it draws (`eQ`). */
function ShapeTool({ tool, shape, onTool, onAdd }: ShapeToolProps) {
  const current = SHAPE_OPTIONS.find(({ value }) => value === shape)
  const button = useRef<HTMLButtonElement | null>(null)
  const byPointer = useRef(false)
  const picked = useRef<ShapeKind | null>(null)
  // TODO(port): the site portalled into its <main>; the whiteboard's root stands in for it.
  const container = usePortalContainer()
  return (
    <>
      <ToolButton
        ref={button}
        onFocus={(event) => {
          if (byPointer.current) event.preventDefault()
          byPointer.current = false
        }}
        name={KINDS[shape].name}
        shortcut={current?.key}
        pressed={tool === shape}
        onClick={(event) => (event.detail === 0 ? onAdd(shape) : onTool(shape))}
      >
        {current?.icon}
      </ToolButton>
      <DropdownMenu.Root modal={false}>
        <DropdownMenu.Trigger asChild>
          <ToolButton
            name="Shapes"
            className={`${ICON_BUTTON} data-[state=open]:bg-landing-text/8`}
          >
            <ChevronUp />
          </ToolButton>
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal container={container}>
          <DropdownMenu.Content
            side="top"
            sideOffset={12}
            collisionPadding={8}
            onPointerUpCapture={() => {
              byPointer.current = true
            }}
            onKeyDownCapture={(event) => {
              byPointer.current = false
              walkMenuRows(event)
            }}
            onKeyDown={(event) => event.stopPropagation()}
            onCloseAutoFocus={(event) => {
              const kind = picked.current
              picked.current = null
              if (kind) {
                event.preventDefault()
                if (byPointer.current) button.current?.focus({ preventScroll: true })
                else onAdd(kind)
              }
            }}
            className={`landing z-50 ${PANEL_PADDED}`}
          >
            <DropdownMenu.RadioGroup
              value={shape}
              aria-label="Shape"
              className="grid grid-cols-4 gap-1"
            >
              {SHAPE_ROWS.map((row) => (
                <div key={row[0]?.value} data-row="" className="contents">
                  {row.map(({ value, name, icon, key }) => (
                    <DropdownMenu.RadioItem
                      key={value}
                      value={value}
                      title={key ? `${name} (${key})` : name}
                      aria-label={name}
                      aria-keyshortcuts={key}
                      textValue={name}
                      className="grid size-9 cursor-default place-content-center rounded-lg text-landing-text outline-none select-none data-[state=checked]:text-example-accent data-highlighted:bg-landing-text/8 [&>svg]:size-5"
                      onSelect={() => {
                        picked.current = value
                        if (byPointer.current) onTool(value)
                      }}
                    >
                      {icon}
                    </DropdownMenu.RadioItem>
                  ))}
                </div>
              ))}
            </DropdownMenu.RadioGroup>
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
    </>
  )
}
