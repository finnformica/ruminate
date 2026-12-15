import { ContextMenu } from "@base-ui/react/context-menu"
import { Menu } from "@base-ui/react/menu"
import React from "react"
import { FIGURE_ALIGNS, type FigureAlign } from "../../blocks/figure"
import type { RowPivot } from "../../blocks/commands"
import type { BlockType } from "../../blocks/types"
import { cx } from "../../utils/cx"
import type { BlockActions } from "./block-actions"
import { DropdownMenu } from "../ui/dropdown-menu"
import { Sheet } from "../ui/sheet"
import { Surface } from "../ui/surface"

/**
 * The block's right-click menu: the standard actions on one row, the same
 * commands the keyboard runs, so nothing here has a second meaning. Opened
 * by the editor on any row it owns; the editor supplies the row (`target`)
 * and the actions, this file the menu. A read-only editor has no menu of
 * its own — unless its host says what a row's menu holds (`entriesFor`: the
 * palette's rows, whose menus are the sidebar's), in which case the
 * popup and the sheet draw that list through the same renderers. The
 * actions are the editor's one set (`block-actions.ts`), the same object
 * the selection bar and the keys run, each over the rows the menu is for
 * (`target.keys`): the row alone, or the selection it is in — in which case
 * the item says how many blocks it takes.
 *
 * Removing is graph-aware. A row is one place a block appears. In a note's
 * outline the menu offers **Unlink** (what ⌫ does: the row goes, the block
 * stays — held wherever else it is, or in the note's Unassigned basket) and
 * **Delete**, which removes the block itself from every place it appears
 * (`deleteBlockOps`), with the place count beside it when there is more
 * than one. Where a row's removal is the delete — the basket, and editors
 * with no graph behind them — there is only **Delete** (⌫); the basket adds
 * **Delete with contents** on a block that holds something, since
 * its plain Delete leaves what the block held as new basket roots.
 *
 * **Pin** keeps the block to hand — a row in the sidebar's Pinned list
 * (`src/data/pins.ts`), from where it opens focused on; on a pinned block
 * the item reads Unpin.
 *
 * **Promote to note** and **Demote** move a block to the top level and back
 * (docs/tenant-root.md): a note is a block the tenant root holds. Promote
 * is offered on a row the root does not hold; Demote on a note it does. A
 * board or a tracker is not offered Demote in this step: its type is its
 * kind and the lists read the type until step 2 (`canDemote`).
 *
 * The menu carries only what nothing else on the row does. Editing is a
 * click or a tap; collapsing is the chevron; indent, outdent, focus and the
 * block types are keys on a desktop and the edit bar's buttons on a phone
 * (`mobile-edit-bar.tsx`). What is left — the moves, duplicate, copy, the
 * links and figures' own actions, pin, share, delete — is one list on two
 * surfaces, the popup and the sheet, with keys beside it on the popup. It
 * runs in sections, ruled apart: copying first, then the row's own link or
 * figure actions, arranging (move, duplicate), pin and share, and removing
 * last.
 */

/** The row the menu was opened on. */
export interface BlockMenuTarget {
  key: string
  id: string
  type: BlockType
  hasChildren: boolean
  /** The rows the block actions act on: the selected range's roots when
   * the row is one of them, else the row alone — a list of one. */
  keys: string[]
  /** Whether any of `keys`' subtrees holds a folded block with children —
   * what "Expand all" shows for. */
  hasCollapsedDescendant: boolean
  /** How many places the block appears across the corpus (1 = only here). */
  places: number
  /** Pinned (`src/data/pins.ts`): listed in the sidebar's Pinned. */
  pinned: boolean
  /** The tenant root holds the block — it is a top-level note
   * (docs/tenant-root.md). Absent = it does not. */
  rootHeld?: boolean
  /** A tap opens the row (`BlockEditor.tapOpens`), so the menu offers an
   * entry to edit its text in place: Rename on a note (a root row), Edit on
   * a block below one. */
  opens?: "rename" | "edit"
  /** A figure row's layout (`src/blocks/figure.ts`): the side its picture
   * or card keeps to, and whether it has been dragged to a size of its own. */
  figure?: { align: FigureAlign; sized: boolean }
  /** The web links in the row's text (docs/links.md), for "Edit link" and
   * "Turn into link block"; a link block's own address. */
  links?: { href: string; title: string }[]
  /** The row's pivot (`rowPivotOf`); absent on a row that offers none (a
   * looped row). */
  pivot?: RowPivot
}

/** The Align submenu's items, in the order the figure's toolbar has them. */
const ALIGN_LABELS: Record<FigureAlign, string> = {
  left: "Left",
  center: "Centre",
  right: "Right",
}

/** The menu and its submenus are drawn on the same surface as every other
 * menu in the app (src/components/ui/surface.tsx). */
const popup = (
  <Surface className="grid place-items-stretch overflow-hidden print:hidden outline-hidden" />
)

export function BlockContextMenu({
  target,
  actions,
  entriesFor = menuEntries,
  onOpenChange,
  children,
}: {
  target: BlockMenuTarget | null
  actions: BlockActions
  /** What the menu holds for a row: the editor's own list, unless the host
   * supplies one. */
  entriesFor?: (target: BlockMenuTarget, actions: BlockActions) => MenuEntry[]
  /** Open or closed, and the event that did it (a `contextmenu` for a
   * right-click; the `touchstart` of a press-and-hold, Base UI's own 500ms
   * one, which never yields a `contextmenu` on a phone). The editor reads
   * the row from its target, and whether a finger is still down. */
  onOpenChange?: (open: boolean, event: Event | undefined) => void
  children: React.ReactNode
}) {
  return (
    <ContextMenu.Root onOpenChange={(open, details) => onOpenChange?.(open, details.event)}>
      <ContextMenu.Trigger>{children}</ContextMenu.Trigger>
      <ContextMenu.Portal>
        <ContextMenu.Positioner className="z-popup outline-none">
          <ContextMenu.Popup data-testid="block-context-menu" render={popup} style={{ width: 240 }}>
            {/* A pointer's menu keeps to a modest height; a phone's, with 40px
                rows, would otherwise hide the last items (Unlink, Delete) in a
                scroll no one finds — it may take most of the screen instead. */}
            <div className="grid max-h-[45svh] scroll-py-1 overflow-auto p-1 coarse:max-h-[80svh]">
              {target ? <MenuItems entries={entriesFor(target, actions)} /> : null}
            </div>
          </ContextMenu.Popup>
        </ContextMenu.Positioner>
      </ContextMenu.Portal>
    </ContextMenu.Root>
  )
}

/**
 * A list row's right-click (or press-and-hold) menu, away from the editor:
 * the sidebar's Pinned rows, whose menu is the same list as their ⋯ button.
 */
export function RowContextMenu({
  entries,
  children,
}: {
  entries: readonly MenuEntry[]
  children: React.ReactNode
}) {
  return (
    <ContextMenu.Root>
      <ContextMenu.Trigger>{children}</ContextMenu.Trigger>
      <ContextMenu.Portal>
        <ContextMenu.Positioner className="z-popup outline-none">
          <ContextMenu.Popup data-testid="row-context-menu" render={popup} style={{ width: 240 }}>
            <div className="grid max-h-[45svh] scroll-py-1 overflow-auto p-1 coarse:max-h-[80svh]">
              <MenuItems entries={entries} />
            </div>
          </ContextMenu.Popup>
        </ContextMenu.Positioner>
      </ContextMenu.Portal>
    </ContextMenu.Root>
  )
}

/**
 * What the menu holds for a row, as data: one list for both renderers — the
 * pointer's popup (`Items`) and the touch screen's sheet (`BlockMenuSheet`).
 * Each entry is an action, a rule between groups, or a group of choices
 * (the popup's submenu; the sheet's inline group).
 */
export type MenuEntry =
  | {
      kind: "item"
      label: string
      onSelect: () => void
      shortcut?: string[]
      danger?: boolean
      selected?: boolean
      /** Greyed and inert — offered, so the reader learns it exists, but not
       * theirs to run (a shared note's Rename). */
      disabled?: boolean
      /** A leading icon, where the list has them (the sidebar's menus). */
      icon?: React.ReactNode
      trailing?: React.ReactNode
    }
  | { kind: "separator" }
  | {
      kind: "group"
      label: string
      testId?: string
      width?: number
      items: { label: React.ReactNode; onSelect: () => void; selected?: boolean; key: string }[]
    }

function menuEntries(target: BlockMenuTarget, actions: BlockActions): MenuEntry[] {
  const { keys } = target
  // A range's actions say how many blocks they take: "Delete 3 blocks".
  const many = keys.length > 1 ? ` ${keys.length} blocks` : ""
  const shared = target.places > 1 && keys.length === 1
  const image = target.type === "image"
  const link = target.type === "link"
  const figure = target.figure !== undefined
  const links = target.links ?? []
  const entries: MenuEntry[] = []
  // The menu is sections, a rule between each two that have something in
  // them: a section a row has nothing for (a plain paragraph has no link or
  // figure actions, a shared note's block no Pin) leaves no doubled or dangling rule.
  let ruleDue = false
  const section = () => {
    ruleDue = entries.length > 0
  }
  const push = (entry: MenuEntry) => {
    if (ruleDue) entries.push({ kind: "separator" })
    ruleDue = false
    entries.push(entry)
  }
  const item = (e: Omit<Extract<MenuEntry, { kind: "item" }>, "kind">) =>
    push({ kind: "item", ...e })

  // A row a tap opens has no tap left to edit it: Rename (a note, as its
  // menu has it in the sidebar) or Edit (a block) does, first.
  if (target.opens && keys.length === 1 && actions.editText) {
    item({
      label: target.opens === "rename" ? "Rename" : "Edit",
      onSelect: () => actions.editText?.(keys),
    })
    section()
  }

  // Copying, first: what a hold is most often for.
  item({ label: `Copy${many}`, shortcut: ["⌘", "C"], onSelect: () => actions.copy(keys) })
  if (actions.copyLink)
    item({ label: "Copy link to block", onSelect: () => actions.copyLink?.(keys) })

  // The row's own kind of thing: its links, its picture, its card.
  section()
  // A link's card, for a screen with nothing to hover with: the one link
  // straight away, several by their display text.
  if (links.length === 1 && actions.editLink) {
    item({ label: "Edit link", onSelect: () => actions.editLink?.(keys, links[0].href) })
  } else if (links.length > 1 && actions.editLink) {
    push({
      kind: "group",
      label: "Edit link",
      testId: "edit-link-menu",
      width: 200,
      items: links.map((l, index) => ({
        key: `${index}:${l.href}`,
        label: <span className="truncate">{l.title}</span>,
        onSelect: () => actions.editLink?.(keys, l.href),
      })),
    })
  }
  if (image && actions.openImage)
    item({ label: "Open image", onSelect: () => actions.openImage?.(keys) })
  if (image && actions.downloadImage)
    item({ label: "Download image", onSelect: () => actions.downloadImage?.(keys) })
  if (link && actions.openLink)
    item({ label: "Open link", onSelect: () => actions.openLink?.(keys) })
  if (link && actions.refreshPreview)
    item({ label: "Refresh preview", onSelect: () => actions.refreshPreview?.(keys) })
  // A figure's layout: the side it keeps to (the frame's own toolbar offers
  // the same), and its natural width back after a drag.
  if (figure && actions.alignFigure) {
    push({
      kind: "group",
      label: "Align",
      testId: "figure-align-menu",
      width: 160,
      items: FIGURE_ALIGNS.map((align) => ({
        key: align,
        label: ALIGN_LABELS[align],
        selected: target.figure?.align === align,
        onSelect: () => actions.alignFigure?.(keys, align),
      })),
    })
  }
  if (figure && target.figure?.sized && actions.resetFigureSize) {
    item({
      label: image ? "Original size" : "Full width",
      onSelect: () => actions.resetFigureSize?.(keys),
    })
  }
  // A link block goes back to the inline link it was made from; a row with
  // a link in its text makes a link block of the first one, in place or
  // beneath (docs/links.md). A figure is its picture or its page, so it is
  // never turned into anything else.
  if (link && actions.linkToInline)
    item({ label: "Turn into inline", onSelect: () => actions.linkToInline?.(keys) })
  if (!figure && links.length > 0 && actions.turnIntoLink) {
    item({
      label: "Turn into link block",
      onSelect: () => actions.turnIntoLink?.(keys, links[0].href, links[0].title),
    })
  }

  // Arranging: where the block sits, and a second of it.
  section()
  item({ label: "Move up", shortcut: ["⌥", "↑"], onSelect: () => actions.moveUp(keys) })
  item({ label: "Move down", shortcut: ["⌥", "↓"], onSelect: () => actions.moveDown(keys) })
  item({
    label: `Duplicate${many}`,
    shortcut: ["⌥", "⇧", "↓"],
    onSelect: () => actions.duplicate(keys),
  })
  if (target.hasCollapsedDescendant)
    item({ label: "Expand all", onSelect: () => actions.expandAll(keys) })

  // Linking: a second place for the block, by name rather than by clipboard
  // — another block beneath this one (downstream), or this one beneath
  // another (upstream), picked in the palette. One row at a time: a
  // selection of several has no one block to be the source or the target.
  // First, the pivot (docs/graph-walk.md, 3.10): show what holds the block
  // on a row that shows what it holds, and the other way round. Showing
  // the way the row would walk anyway clears the pivot.
  section()
  const pivot = target.pivot
  if (keys.length === 1 && actions.pivot && pivot) {
    const next = (pivot.pivot ?? pivot.inherited) === "down" ? "up" : "down"
    item({
      label: next === "up" ? "Show upstream" : "Show downstream",
      shortcut: ["P"],
      onSelect: () => actions.pivot?.(keys, next === pivot.inherited ? null : next),
    })
  }
  if (keys.length === 1 && actions.linkDownstream)
    item({ label: "Add downstream link", onSelect: () => actions.linkDownstream?.(keys) })
  if (keys.length === 1 && actions.linkUpstream)
    item({ label: "Add upstream link", onSelect: () => actions.linkUpstream?.(keys) })

  // Beyond the note: the sidebar, and other people.
  section()
  if (actions.pin)
    item({
      label: target.pinned ? "Unpin" : "Pin",
      onSelect: () => actions.pin?.(keys),
    })
  // The top level (docs/tenant-root.md): one row at a time, as the links
  // are. Demote only where it changes something in this step: a `note`.
  if (keys.length === 1 && actions.promote && !target.rootHeld)
    item({ label: "Promote to note", onSelect: () => actions.promote?.(keys) })
  if (keys.length === 1 && actions.demote && target.rootHeld && target.type === "note")
    item({ label: "Demote", onSelect: () => actions.demote?.(keys) })
  if (actions.share) item({ label: "Share", onSelect: () => actions.share?.(keys) })

  // Removing, last and apart.
  section()
  if (actions.deleteEverywhere) {
    item({ label: `Unlink${many}`, shortcut: ["⌫"], onSelect: () => actions.remove(keys) })
    item({
      label: `Delete${many}`,
      danger: true,
      trailing: shared ? (
        <span className="text-sm text-text-secondary">{target.places} places</span>
      ) : undefined,
      onSelect: () => actions.deleteEverywhere?.(keys),
    })
  } else {
    item({
      label: `Delete${many}`,
      danger: true,
      shortcut: ["⌫"],
      onSelect: () => actions.remove(keys),
    })
    if (actions.deleteSubtree && target.hasChildren) {
      item({
        label: `Delete${many} with contents`,
        danger: true,
        onSelect: () => actions.deleteSubtree?.(keys),
      })
    }
  }
  return entries
}

/**
 * A pointer's menu from its entries: Base UI menu items and submenus, inside
 * any menu popup — the editor's right-click menu, and the sidebar's ⋯ menus,
 * which draw the same lists (`note-actions-menu.tsx`, `block-view-menu.tsx`).
 */
export function MenuItems({ entries }: { entries: readonly MenuEntry[] }) {
  return (
    <>
      {entries.map((entry, index) => {
        if (entry.kind === "separator") return <DropdownMenu.Separator key={index} />
        if (entry.kind === "group") {
          return (
            <Menu.SubmenuRoot key={index}>
              <DropdownMenu.SubmenuTrigger>{entry.label}</DropdownMenu.SubmenuTrigger>
              <Menu.Portal>
                <Menu.Positioner className="z-popup" side="right" align="start" sideOffset={4}>
                  <Menu.Popup render={popup} style={{ width: entry.width ?? 200 }}>
                    <div className="grid p-1" data-testid={entry.testId}>
                      {entry.items.map((it) => (
                        <DropdownMenu.Item
                          key={it.key}
                          selected={it.selected}
                          onClick={it.onSelect}
                        >
                          {it.label}
                        </DropdownMenu.Item>
                      ))}
                    </div>
                  </Menu.Popup>
                </Menu.Positioner>
              </Menu.Portal>
            </Menu.SubmenuRoot>
          )
        }
        return (
          <DropdownMenu.Item
            key={index}
            icon={entry.icon}
            shortcut={entry.shortcut}
            variant={entry.danger ? "danger" : undefined}
            disabled={entry.disabled}
            trailingVisual={entry.trailing}
            onClick={entry.onSelect}
          >
            {entry.label}
          </DropdownMenu.Item>
        )
      })}
    </>
  )
}

/**
 * The touch screen's block menu: a sheet that rises from the bottom
 * (docs/mobile.md), opened by the editor on a press-and-hold, where a popup
 * anchored under a finger opened and shut again as the finger lifted. The
 * same entries, laid out for a thumb: 44px rows, groups inline under a
 * small heading with the current choice marked, the row's text at the top
 * so it is clear which block the sheet is for. A pick closes the sheet;
 * so does a swipe down or a tap on the page.
 *
 * The sheet rises while the finger that held the row is still down, so its
 * rows take no pick until that finger has lifted (`holding`): the lift, and
 * the click the browser owes it, land on whatever row is under the finger
 * by then, and are not a choice.
 */
export function BlockMenuSheet({
  target,
  title,
  actions,
  entriesFor = menuEntries,
  holding = false,
  open,
  onOpenChange,
}: {
  target: BlockMenuTarget | null
  /** The block's text, for the sheet's heading. */
  title: string
  actions: BlockActions
  /** As `BlockContextMenu`'s: the host's list, or the editor's own. */
  entriesFor?: (target: BlockMenuTarget, actions: BlockActions) => MenuEntry[]
  /** The finger that opened the sheet is still down (or only just up). */
  holding?: boolean
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const entries = target ? entriesFor(target, actions) : []
  const pick = (run: () => void) => () => {
    if (holding) return
    onOpenChange(false)
    run()
  }
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <Sheet.Content
        data-testid="block-menu-sheet"
        className="select-none [-webkit-touch-callout:none]"
        // A pick that starts an edit (Rename) has put the caret in a row's
        // text by the time the sheet goes: the sheet leaves focus there,
        // as a desktop's popup does, rather than hand it back and end the
        // edit.
        onCloseAutoFocus={(event) => {
          if (document.activeElement instanceof HTMLTextAreaElement) event.preventDefault()
        }}
        size="fit"
        handle
        titleVisible
        title={title.trim() || "Block"}
      >
        <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
          {entries.map((entry, index) => {
            if (entry.kind === "separator") {
              return <div key={index} className="mx-3 my-1 h-px bg-border-secondary" />
            }
            if (entry.kind === "group") {
              // A group's choices as chips in a row, the current one
              // filled: seven block types read at a glance, where seven
              // rows would push the rest of the sheet off the screen.
              return (
                <div key={index} className="py-1" data-testid={entry.testId}>
                  <div className="px-3 pt-2 pb-1.5 text-xs font-medium text-text-tertiary">
                    {entry.label}
                  </div>
                  <div className="flex flex-wrap gap-2 px-3 pb-1">
                    {entry.items.map((it) => (
                      <button
                        key={it.key}
                        type="button"
                        aria-pressed={it.selected}
                        onClick={pick(it.onSelect)}
                        className={cx(
                          "h-9 max-w-full cursor-pointer select-none truncate rounded-full px-3 text-[14px] ring-1 ring-inset active:bg-bg-active",
                          it.selected
                            ? "bg-bg-secondary text-text ring-transparent"
                            : "text-text-secondary ring-border-secondary",
                        )}
                      >
                        {it.label}
                      </button>
                    ))}
                  </div>
                </div>
              )
            }
            return (
              <SheetRow
                key={index}
                danger={entry.danger}
                disabled={entry.disabled}
                onSelect={pick(entry.onSelect)}
                trailing={entry.trailing}
              >
                {entry.label}
              </SheetRow>
            )
          })}
        </div>
      </Sheet.Content>
    </Sheet>
  )
}

function SheetRow({
  children,
  onSelect,
  danger,
  disabled,
  trailing,
}: {
  children: React.ReactNode
  onSelect: () => void
  danger?: boolean
  disabled?: boolean
  trailing?: React.ReactNode
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onSelect}
      className={cx(
        "flex h-11 w-full cursor-pointer select-none items-center gap-3 rounded px-3 text-left text-[15px] active:bg-bg-active disabled:cursor-not-allowed disabled:opacity-50",
        danger ? "text-text-danger" : "text-text",
      )}
    >
      <span className="min-w-0 grow truncate">{children}</span>
      {trailing}
    </button>
  )
}
