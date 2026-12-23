// The whiteboard's main menu (module 19619: bn, bo, bp, bq): a Radix dropdown
// whose sections open as submenus to the side, with key hints and check marks.
import * as DropdownMenu from "@radix-ui/react-dropdown-menu"
import { Check, ChevronRight, Menu } from "lucide-react"
import { useRef, useState, type ReactNode } from "react"
import { usePortalContainer } from "./portal-container"
import { ICON_BUTTON, PANEL_PADDED } from "./tool-button"

/** A dropdown's panel (`bn`). */
const MENU_CONTENT =
  "landing z-50 max-h-(--radix-dropdown-menu-content-available-height) overflow-y-auto rounded-xl border border-landing-line-strong bg-landing-surface p-1.5 text-ui shadow-float"

/** A row of a dropdown (`bo`). */
const MENU_ITEM =
  "flex cursor-default items-center gap-2 rounded-lg px-2 py-1.5 outline-none select-none data-highlighted:bg-landing-text/8 data-[state=open]:bg-landing-text/8 data-disabled:text-landing-muted data-disabled:opacity-60 [&>svg]:size-4 [&>svg]:shrink-0"

/** A key hint: what the menu shows, and what `aria-keyshortcuts` says. */
export interface Keys {
  shown: string
  aria: string
}

export interface MenuEntry {
  name: string
  icon?: ReactNode
  keys?: Keys
  disabled?: boolean
  /** Present on a check item. */
  checked?: boolean
  run: () => void
}

/** A submenu: its name and its groups of entries, separated by lines. */
export interface MenuSection {
  name: string
  parts: MenuEntry[][]
}

export interface MainMenuProps {
  /** Built when the menu opens, so it reads the state of that moment. */
  sections: () => MenuSection[]
  /** Called with the item that had focus when the menu was opened by pointer, once it closes. */
  onReturn: (id: string | undefined) => void
  className: string
}

// The id of the diagram item focus is on, or of the selected one when focus
// is already in a menu, for the menu to hand focus back to
function focusedItemId(): string | undefined {
  const active = document.activeElement
  if (active?.closest('[role="menu"]'))
    return (
      document.querySelector<HTMLElement>(
        ':is([data-diagram-node], [data-diagram-edge])[data-selected][tabindex="0"]',
      )?.dataset.id ?? undefined
    )
  const item = active?.closest<HTMLElement>(
    "[data-diagram-node], [data-diagram-edge], [data-diagram-edge-content]",
  )
  return item?.dataset.id ?? item?.getAttribute("data-diagram-edge-content") ?? undefined
}

// How far from the menu a submenu opens: beside it, or pulled in so it stays
// inside the container
function subMenuOffset(content: HTMLElement | null, container: HTMLElement | null): number {
  const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize)
  const padding = 0.375 * rem + 1
  const right = content?.getBoundingClientRect().right ?? 0
  return Math.min(
    padding + 4,
    Math.floor(
      (container?.getBoundingClientRect().right ?? window.innerWidth) -
        8 -
        (right - padding) -
        15.5 * rem,
    ),
  )
}

/** The main menu button and its sections (`bp`). */
export function MainMenu({ sections, onReturn, className }: MainMenuProps) {
  const [open, setOpen] = useState(false)
  const [subOffset, setSubOffset] = useState(0)
  const trigger = useRef<HTMLButtonElement | null>(null)
  const content = useRef<HTMLDivElement | null>(null)
  const byPointer = useRef(false)
  const returnTo = useRef<string | undefined>(undefined)
  const chosen = useRef<(() => void) | null>(null)
  // TODO(port): the site portalled into its <main>; the whiteboard's root stands in for it.
  const container = usePortalContainer()
  return (
    <div className={`${PANEL_PADDED} ${className}`}>
      <DropdownMenu.Root modal={false} open={open} onOpenChange={setOpen}>
        <DropdownMenu.Trigger
          ref={trigger}
          aria-label="Main menu"
          onPointerDown={() => {
            byPointer.current = true
            if (!open) returnTo.current = focusedItemId()
          }}
          onMouseDown={(event) => event.preventDefault()}
          onKeyDown={() => {
            byPointer.current = false
          }}
          className={`${ICON_BUTTON} relative before:absolute before:-inset-1.5 before:content-[''] data-[state=open]:bg-landing-text/8`}
        >
          <Menu aria-hidden="true" />
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal container={container}>
          <DropdownMenu.Content
            ref={content}
            side="bottom"
            align="start"
            sideOffset={12}
            alignOffset={-6}
            collisionPadding={8}
            onKeyDown={(event) => event.stopPropagation()}
            onCloseAutoFocus={(event) => {
              event.preventDefault()
              const run = chosen.current
              chosen.current = null
              const active = document.activeElement
              if (!(active && active !== document.body)) {
                if (byPointer.current) onReturn(returnTo.current)
                else trigger.current?.focus({ preventScroll: true })
              }
              run?.()
            }}
            className={`${MENU_CONTENT} w-[10.5rem]`}
          >
            {open
              ? sections().map((section) => (
                  <DropdownMenu.Sub
                    key={section.name}
                    onOpenChange={() => setSubOffset(subMenuOffset(content.current, container))}
                  >
                    <DropdownMenu.SubTrigger className={MENU_ITEM}>
                      {section.name}
                      <ChevronRight aria-hidden="true" className="ml-auto opacity-70" />
                    </DropdownMenu.SubTrigger>
                    <DropdownMenu.Portal container={container}>
                      <DropdownMenu.SubContent
                        sideOffset={subOffset}
                        alignOffset={-5}
                        collisionPadding={8}
                        className={`${MENU_CONTENT} w-[15.5rem]`}
                      >
                        <MenuParts
                          parts={section.parts}
                          onChoose={(run) => {
                            chosen.current = run
                          }}
                        />
                      </DropdownMenu.SubContent>
                    </DropdownMenu.Portal>
                  </DropdownMenu.Sub>
                ))
              : null}
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
    </div>
  )
}

/** The groups of a submenu, each entry a plain or a check item; a chosen entry runs once the menu has closed (`bq`). */
function MenuParts({
  parts,
  onChoose,
}: {
  parts: MenuEntry[][]
  onChoose: (run: () => void) => void
}) {
  const hasChecks = parts.flat().some((entry) => entry.checked !== undefined)
  return parts.map((group, index) => (
    <DropdownMenu.Group key={group[0]?.name}>
      {index > 0 ? (
        <DropdownMenu.Separator className="-mx-1.5 my-1.5 h-px bg-landing-line-strong" />
      ) : null}
      {group.map(({ name, icon, keys, disabled = false, checked, run }) => {
        const shared = {
          disabled,
          "aria-keyshortcuts": keys?.aria,
          onSelect: () => onChoose(run),
          className: `${MENU_ITEM} relative ${hasChecks ? "pl-8" : ""}`,
        }
        const body = (
          <>
            {icon}
            {name}
            {keys ? (
              <span aria-hidden="true" className="ml-auto pl-4 text-landing-muted">
                {keys.shown}
              </span>
            ) : null}
          </>
        )
        return checked === undefined ? (
          <DropdownMenu.Item key={name} {...shared}>
            {body}
          </DropdownMenu.Item>
        ) : (
          <DropdownMenu.CheckboxItem key={name} checked={checked} {...shared}>
            <DropdownMenu.ItemIndicator className="absolute left-2 [&>svg]:size-4">
              <Check aria-hidden="true" />
            </DropdownMenu.ItemIndicator>
            {body}
          </DropdownMenu.CheckboxItem>
        )
      })}
    </DropdownMenu.Group>
  ))
}
