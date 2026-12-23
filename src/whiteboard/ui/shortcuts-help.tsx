// The docs site's keyboard-shortcuts chrome (module 1546 of its bundle, `bw`
// in the whiteboard chunk): the "?" button and its Radix popover with the
// searchable list of the diagram's shortcuts (`d`), the hook that opens it
// (`h`), the levels it sits at (`w`) and the offset past the main menu (`U`).
import * as PopoverPrimitive from "@radix-ui/react-popover"
import { useShortcuts } from "diagram-ui"
import type { ShortcutLine } from "diagram-ui"
import { ArrowBigUp, CornerDownLeft, Delete, QuestionMark, Search } from "lucide-react"
import {
  createContext,
  use,
  useCallback,
  useId,
  useRef,
  useState,
  type ComponentPropsWithoutRef,
  type ReactNode,
} from "react"
import { cx } from "../../utils/cx"
import { PRESS_SCALE } from "./classes"

/** A key cap in the shortcut list (`k`). */
function Kbd({ className, ...props }: ComponentPropsWithoutRef<"kbd">) {
  return (
    <kbd
      data-slot="kbd"
      className={cx(
        "pointer-events-none inline-flex h-5 w-fit min-w-5 items-center justify-center gap-1 rounded-sm bg-muted px-1 font-sans text-[0.75rem]/4 font-medium text-muted-foreground select-none",
        "[&_svg:not([class*='size-'])]:size-3",
        "[[data-slot=tooltip-content]_&]:bg-background/20 [[data-slot=tooltip-content]_&]:text-background dark:[[data-slot=tooltip-content]_&]:bg-background/10",
        className,
      )}
      {...props}
    />
  )
}

// ---- Popover wrappers (p, q, r)

function Popover({ ...props }: ComponentPropsWithoutRef<typeof PopoverPrimitive.Root>) {
  return <PopoverPrimitive.Root data-slot="popover" {...props} />
}

function PopoverTrigger({ ...props }: ComponentPropsWithoutRef<typeof PopoverPrimitive.Trigger>) {
  return <PopoverPrimitive.Trigger data-slot="popover-trigger" {...props} />
}

function PopoverContent({
  className,
  align = "center",
  sideOffset = 4,
  ...props
}: ComponentPropsWithoutRef<typeof PopoverPrimitive.Content>) {
  return (
    <PopoverPrimitive.Portal>
      <PopoverPrimitive.Content
        data-slot="popover-content"
        align={align}
        sideOffset={sideOffset}
        className={cx(
          "z-50 w-72 origin-(--radix-popover-content-transform-origin) rounded-[0.375rem] border bg-popover p-4 text-popover-foreground shadow-md outline-hidden data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95",
          className,
        )}
        {...props}
      />
    </PopoverPrimitive.Portal>
  )
}

// Whether the key press came from a field that takes typing (`t`)
function isEditable(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || target.matches("input, textarea, select"))
  )
}

/** How far up the "?" button sits on a wide screen: beside an example's toolbar, or the page's (`u`, export `w`). */
export const LEVELS = { example: "lg:bottom-[2.4375rem]", page: "lg:bottom-[1.9375rem]" } as const

const OpenShortcutsContext = createContext<() => void>(() => {})

/** The shortcut names the list shows, by the library's shortcut id (`w`). */
const SHORTCUT_NAMES: Record<string, string> = {
  tabOrder: "Next or previous item",
  navigate: "Item in direction",
  navigateSelect: "Select in direction",
  followEdges: "Follow connections",
  cycleEdges: "Cycle connections",
  enter: "Go inside",
  back: "Back out",
  select: "Toggle selection",
  selectAll: "Select all",
  selectionToolbar: "Selection toolbar",
  nudge: "Nudge",
  move: "Move",
  moveEdge: "Move connection",
  resize: "Resize",
  connect: "Connect",
  reconnect: "Reconnect",
  attach: "Attach point",
  freeEnd: "Free end",
  editPath: "Edit path",
  moveContent: "Move label",
  delete: "Delete",
  zoom: "Zoom",
  pan: "Pan",
  help: "Shortcuts",
}

const ARROW = /^[←↑→↓]$/

const KEY_ICONS: Record<string, typeof ArrowBigUp> = {
  Shift: ArrowBigUp,
  Enter: CornerDownLeft,
  Delete: Delete,
}

/** One part of a key combination: arrows side by side, an icon for Shift, Enter and Delete, else the text (`z`). */
function KeyPart({ part }: { part: string }) {
  const Icon = KEY_ICONS[part]
  const chars = [...part]
  if (chars.length > 1 && chars.every((char) => ARROW.test(char)))
    return (
      <span className="inline-flex gap-[0.1875rem]">
        {chars.map((char) => (
          <span key={char}>{char}</span>
        ))}
      </span>
    )
  if (Icon)
    return (
      <span>
        <Icon aria-hidden="true" className="size-[0.875rem]" />
        <span className="sr-only">{part}</span>
      </span>
    )
  return <span>{part}</span>
}

const GROUPS = ["Tools", "Navigate", "Select", "Edit", "View"]

const GROUP_OF: Record<string, string> = {
  tabOrder: "Navigate",
  navigate: "Navigate",
  navigateSelect: "Navigate",
  followEdges: "Navigate",
  cycleEdges: "Navigate",
  enter: "Navigate",
  back: "Navigate",
  select: "Select",
  selectAll: "Select",
  selectionToolbar: "Select",
  nudge: "Edit",
  move: "Edit",
  moveEdge: "Edit",
  resize: "Edit",
  connect: "Edit",
  reconnect: "Edit",
  attach: "Edit",
  freeEnd: "Edit",
  editPath: "Edit",
  moveContent: "Edit",
  delete: "Edit",
  zoom: "View",
  pan: "View",
  help: "View",
}

const TOOL_SUFFIX = / tool$/

const ZOOM_NAMES: Record<string, string> = { "=": "Zoom in", "-": "Zoom out", "0": "Zoom to fit" }

interface ShortcutRow {
  group: string
  name: string
  keys: string[]
}

// The rows a shortcut line becomes: the zoom line splits by key, the
// direction-select line splits off its Shift keys, the rest group by id or by
// their description's shape
function rowsOf(line: ShortcutLine): ShortcutRow[] {
  if (line.id === "zoom")
    return line.keys.map((key) => {
      const last = key.split("+").at(-1) ?? ""
      return {
        group: "View",
        name:
          (last === "0" && /100%/.test(line.description) ? "Zoom to 100%" : ZOOM_NAMES[last]) ??
          SHORTCUT_NAMES.zoom,
        keys: [key],
      }
    })
  if (line.id === "navigateSelect") {
    const shifted = line.keys.filter((key) => key.startsWith("Shift+"))
    return [
      {
        group: "Navigate",
        name: SHORTCUT_NAMES.navigateSelect,
        keys: line.keys.filter((key) => !shifted.includes(key)),
      },
      { group: "Navigate", name: "Add in direction", keys: shifted },
    ]
  }
  if (line.id) return [{ group: GROUP_OF[line.id], name: SHORTCUT_NAMES[line.id], keys: line.keys }]
  if (/^Zoom /.test(line.description))
    return [{ group: "View", name: line.description, keys: line.keys }]
  if (TOOL_SUFFIX.test(line.description))
    return [{ group: "Tools", name: line.description.replace(TOOL_SUFFIX, ""), keys: line.keys }]
  return [{ group: "Edit", name: line.description, keys: line.keys }]
}

// Whether every search word is in the row's group, name or keys
function rowMatches(group: string, name: string, keys: string[], words: string[]): boolean {
  const text = `${group} ${name} ${keys.join(" ")}`.toLowerCase()
  return words.every((word) => text.includes(word))
}

// Key combinations split into parts, with runs of arrow keys that share their
// modifiers merged into one cap ("←↑→↓")
function mergeArrowKeys(keys: string[]): string[][] {
  const caps: string[][] = []
  for (const key of keys) {
    const parts = key.split("+")
    const last = parts.at(-1) ?? ""
    const previous = caps.at(-1)
    if (
      ARROW.test(last) &&
      previous !== undefined &&
      previous.length === parts.length &&
      previous.slice(0, -1).join("+") === parts.slice(0, -1).join("+") &&
      [...(previous.at(-1) ?? "")].every((char) => ARROW.test(char))
    ) {
      previous[previous.length - 1] += last
      continue
    }
    caps.push(parts)
  }
  return caps
}

/** The searchable list of the diagram's shortcuts, grouped (`E`). */
function ShortcutList({ titleId }: { titleId: string }) {
  const lines = useShortcuts()
  const [query, setQuery] = useState("")
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const byGroup = new Map<string, Omit<ShortcutRow, "group">[]>()
  let count = 0
  for (const line of lines)
    for (const { group, ...row } of rowsOf(line))
      if (rowMatches(group, row.name, row.keys, words)) {
        byGroup.set(group, [...(byGroup.get(group) ?? []), row])
        count += 1
      }
  return (
    <>
      <div className="sticky top-0 z-10 bg-popover px-4 pt-[0.875rem] pb-1.5 after:pointer-events-none after:absolute after:inset-x-0 after:top-full after:h-12 after:bg-linear-to-b after:from-popover after:to-transparent after:opacity-0 after:transition-opacity after:duration-150 group-data-scrolled/list:after:opacity-100 motion-reduce:after:transition-none">
        <h2 id={titleId} className="text-ui font-medium">
          Keyboard shortcuts
        </h2>
        <div className="relative mt-2.5">
          <Search
            aria-hidden={true}
            className="pointer-events-none absolute top-1/2 left-2.5 size-[0.875rem] -translate-y-1/2 text-muted-foreground"
          />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search shortcuts"
            aria-label="Search shortcuts"
            aria-describedby={`${titleId}-count`}
            autoComplete="off"
            spellCheck={false}
            className="h-8 w-full rounded-[0.375rem] border border-input bg-transparent pr-2.5 pl-8 text-ui outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/50 [&::-webkit-search-cancel-button]:appearance-none"
          />
        </div>
        <p id={`${titleId}-count`} aria-live="polite" className="sr-only">
          {words.length > 0 ? `${count} ${count === 1 ? "shortcut" : "shortcuts"}` : ""}
        </p>
      </div>
      {count === 0 && words.length > 0 ? (
        <p className="px-4 pt-3 pb-4 text-ui text-muted-foreground">
          No shortcuts match “{query.trim()}”.
        </p>
      ) : null}
      <div className="px-4 pb-3">
        {GROUPS.filter((group) => byGroup.has(group)).map((group) => (
          <section key={group} aria-labelledby={`${titleId}-${group}`} className="pt-5 first:pt-2">
            <h3 id={`${titleId}-${group}`} className="pb-0.5 text-small text-muted-foreground">
              {group}
            </h3>
            <dl className="text-ui leading-5">
              {byGroup.get(group)?.map(({ name, keys }) => (
                <div
                  key={`${name} ${keys.join(" ")}`}
                  className="flex items-center justify-between gap-4 py-1"
                >
                  <dt>{name}</dt>
                  <dd className="flex shrink-0 gap-1">
                    {mergeArrowKeys(keys).map((parts, index) => (
                      <Kbd key={index} className="text-popover-foreground">
                        {parts.map((part, partIndex) => (
                          <KeyPart key={partIndex} part={part} />
                        ))}
                      </Kbd>
                    ))}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </>
  )
}

/** Space to the right of the main menu button, where the next control starts (`U`). */
export const RIGHT_OF_MENU = "right-16"

export interface ShortcutsChromeProps {
  children: ReactNode
  /** One of `LEVELS`. @default LEVELS.example */
  level?: string
}

/** The "?" button and popover of shortcuts; "?" anywhere inside toggles it, and focus goes back where it was (`d`). */
export function ShortcutsChrome({ children, level = LEVELS.example }: ShortcutsChromeProps) {
  const [open, setOpen] = useState(false)
  const titleId = useId()
  const returnTo = useRef<HTMLElement | null>(null)
  const openFromContext = useCallback(() => {
    const active = document.activeElement
    returnTo.current = active instanceof HTMLElement && active !== document.body ? active : null
    setOpen(true)
  }, [])
  return (
    <div
      className="contents"
      onKeyDownCapture={(event) => {
        if (
          event.key !== "?" ||
          event.ctrlKey ||
          event.metaKey ||
          event.altKey ||
          event.defaultPrevented ||
          isEditable(event.target)
        )
          return
        if (event.currentTarget.contains(event.target as Node)) {
          event.preventDefault()
          returnTo.current = event.target instanceof HTMLElement ? event.target : null
          setOpen((value) => !value)
        }
      }}
    >
      <OpenShortcutsContext value={openFromContext}>{children}</OpenShortcutsContext>
      <Popover
        open={open}
        onOpenChange={(value) => {
          if (value) returnTo.current = null
          setOpen(value)
        }}
      >
        <PopoverTrigger
          aria-label="Keyboard shortcuts"
          aria-keyshortcuts="?"
          className={`absolute top-[0.9375rem] right-6 grid size-8 place-content-center rounded-full border border-landing-line-strong bg-landing-surface text-landing-text shadow-float outline-none hover:bg-landing-fill focus-visible:ring-2 focus-visible:ring-example-accent aria-expanded:bg-landing-fill lg:top-auto ${level} ${PRESS_SCALE}`}
        >
          <QuestionMark aria-hidden={true} className="size-4" />
        </PopoverTrigger>
        <PopoverContent
          side="top"
          align="end"
          sideOffset={10}
          collisionPadding={16}
          aria-labelledby={titleId}
          tabIndex={0}
          className="group/list max-h-[min(32rem,var(--radix-popover-content-available-height))] w-72 max-w-[calc(100vw-(2rem))] overflow-y-auto overscroll-contain rounded-xl p-0 focus-visible:ring-2 focus-visible:ring-ring font-landing shadow-float/16"
          onScroll={(event) =>
            event.currentTarget.toggleAttribute("data-scrolled", event.currentTarget.scrollTop > 0)
          }
          onKeyDown={(event) => {
            if (isEditable(event.target)) return
            if (event.key !== "?" || event.ctrlKey || event.metaKey || event.altKey) return
            event.preventDefault()
            setOpen(false)
          }}
          onCloseAutoFocus={(event) => {
            const back = returnTo.current
            returnTo.current = null
            if (back?.isConnected) {
              event.preventDefault()
              back.focus({ preventScroll: true })
            }
          }}
        >
          <ShortcutList titleId={titleId} />
        </PopoverContent>
      </Popover>
    </div>
  )
}

/** Opens the shortcuts popover, remembering where focus was (`h`). */
export function useOpenShortcuts(): () => void {
  return use(OpenShortcutsContext)
}
