// The docs site's tool buttons and their tooltips (modules 81558 `ba` and
// 58679 `a9` of its bundle): the Radix tooltip wrappers (af, ag, ah, ai, aj),
// the panel and button class strings (am, an, ao, ap, aq, ar, as), the
// ToolButton (at), the toolbar (`a`) and its separator (`m`).
import * as TooltipPrimitive from "@radix-ui/react-tooltip"
import { Diagram } from "diagram-ui"
import type { ComponentPropsWithoutRef, ReactNode, Ref } from "react"
import { cx } from "../../utils/cx"
import { PRESS_SCALE } from "./classes"
import { RIGHT_OF_MENU } from "./shortcuts-help"

// ---- Tooltip wrappers (module 58679)

/** Radix's tooltip provider with no delay by default (`af`, export `g`). */
export function TooltipProvider({
  delayDuration = 0,
  ...props
}: ComponentPropsWithoutRef<typeof TooltipPrimitive.Provider>) {
  return (
    <TooltipPrimitive.Provider
      data-slot="tooltip-provider"
      delayDuration={delayDuration}
      {...props}
    />
  )
}

/** One tooltip (`ag`, export `W`). */
function Tooltip({ ...props }: ComponentPropsWithoutRef<typeof TooltipPrimitive.Root>) {
  return <TooltipPrimitive.Root data-slot="tooltip" {...props} />
}

/** The element a tooltip describes (`ah`, export `y`). */
function TooltipTrigger({ ...props }: ComponentPropsWithoutRef<typeof TooltipPrimitive.Trigger>) {
  return <TooltipPrimitive.Trigger data-slot="tooltip-trigger" {...props} />
}

/** The tooltip's bubble, dark with an arrow (`ai`, export `Y`). */
function TooltipContent({
  className,
  sideOffset = 0,
  children,
  ...props
}: ComponentPropsWithoutRef<typeof TooltipPrimitive.Content>) {
  return (
    <TooltipPrimitive.Portal>
      <TooltipPrimitive.Content
        data-slot="tooltip-content"
        sideOffset={sideOffset}
        className={cx(
          "z-50 flex w-fit items-center gap-2 rounded-[0.375rem] bg-inverse px-2.5 py-1.5 text-[0.75rem]/4 text-balance text-inverse-foreground shadow-[0_4px_12px_rgb(0_0_0/0.2)]",
          className,
        )}
        {...props}
      >
        {children}
        <TooltipPrimitive.Arrow className="z-50 fill-inverse" width={10} height={5} />
      </TooltipPrimitive.Content>
    </TooltipPrimitive.Portal>
  )
}

/** A key cap inside a tooltip (`aj`, export `A`). */
function Kbd({ className, ...props }: ComponentPropsWithoutRef<"kbd">) {
  return (
    <kbd
      data-slot="kbd"
      className={cx(
        "inline-flex h-5 min-w-5 items-center justify-center rounded-sm bg-[#fff]/12 px-1 font-sans text-label font-medium text-[oklch(87.1%_0.006_286.286)]",
        className,
      )}
      {...props}
    />
  )
}

// ---- Panels and buttons (module 81558)

/** Where a tools toolbar sits: the page's corner, or the bottom middle (`am`). */
const PLACEMENTS = {
  corner: `top-2 ${RIGHT_OF_MENU} max-w-[calc(100%-(5rem))] lg:top-auto lg:bottom-8`,
  bottom:
    "bottom-6 left-1/2 max-w-[calc(100%-(2rem))] -translate-x-1/2 max-sm:max-w-[calc(100%-(1rem))] max-sm:gap-px",
} as const

export type ToolbarPlacement = keyof typeof PLACEMENTS

/** A raised panel: rounded, bordered, on the surface colour (`an`, export `I`). */
export const PANEL = "rounded-xl border border-landing-line-strong bg-landing-surface shadow-float"

/** The panel with its padding (`ao`, export `g`). */
export const PANEL_PADDED = `${PANEL} p-1.5`

/** The tools toolbar's own classes (`ap`). */
const TOOLBAR = `absolute flex items-center max-lg:overflow-x-auto max-lg:[scrollbar-width:none] gap-1 ${PANEL_PADDED}`

/** What every tool button shares: colour, hover, focus ring, disabled look (`aq`). */
const BUTTON_BASE = `text-landing-text outline-none hover:bg-landing-text/8 focus-visible:ring-2 focus-visible:ring-example-accent aria-disabled:text-landing-muted aria-disabled:hover:bg-transparent ${PRESS_SCALE}`

/** A square icon button (`ar`, export `_`). */
export const ICON_BUTTON = `grid size-8 shrink-0 place-content-center rounded-lg ${BUTTON_BASE} aria-pressed:bg-example-accent aria-pressed:text-landing-canvas [&>svg]:size-[1.125rem]`

/** A button with text (`as`, export `s`). */
export const TEXT_BUTTON = `inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-ui ${BUTTON_BASE} [&>svg]:size-4`

export interface ToolButtonProps extends ComponentPropsWithoutRef<"button"> {
  ref?: Ref<HTMLButtonElement>
  /** The accessible name, and the tooltip's first words. */
  name: string
  /** Muted words after the name in the tooltip. */
  hint?: string
  /** The key cap the tooltip shows. */
  shortcut?: string
  /** `aria-keyshortcuts`; the shortcut by default. */
  ariaKeys?: string
  pressed?: boolean
  disabled?: boolean
  expanded?: boolean
  controls?: string
}

/** A toolbar button with a tooltip of its name, hint and key (`at`, export `f`). */
export function ToolButton({
  name,
  hint,
  shortcut,
  ariaKeys = shortcut,
  pressed,
  disabled,
  expanded,
  controls,
  className = ICON_BUTTON,
  onClick,
  children,
  ...rest
}: ToolButtonProps) {
  const isExpanded = rest["aria-expanded"] === true
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Diagram.ToolbarButton
          aria-label={name}
          aria-keyshortcuts={ariaKeys}
          aria-pressed={pressed}
          aria-disabled={disabled}
          aria-expanded={expanded}
          aria-controls={controls}
          className={className}
          onClick={onClick}
          {...rest}
        >
          {children}
        </Diagram.ToolbarButton>
      </TooltipTrigger>
      {isExpanded ? null : (
        <TooltipContent side="top" sideOffset={8}>
          <span>
            {name}
            {hint ? <span className="text-inverse-muted"> {hint}</span> : null}
          </span>
          {shortcut ? <Kbd>{shortcut}</Kbd> : null}
        </TooltipContent>
      )}
    </Tooltip>
  )
}

export interface ToolsToolbarProps extends ComponentPropsWithoutRef<"div"> {
  label: string
  /** @default "corner" */
  placement?: ToolbarPlacement
  children: ReactNode
}

/** The floating toolbar of tool buttons, with tooltips after 300 ms (export `a`). */
export function ToolsToolbar({
  label,
  placement = "corner",
  children,
  ...rest
}: ToolsToolbarProps) {
  return (
    <TooltipProvider delayDuration={300}>
      <Diagram.Toolbar
        aria-label={label}
        className={`${TOOLBAR} ${PLACEMENTS[placement]}`}
        {...rest}
      >
        {children}
      </Diagram.Toolbar>
    </TooltipProvider>
  )
}

/** A line between groups of tool buttons (export `m`). */
export function ToolSeparator() {
  return <Diagram.ToolbarSeparator className="mx-1 h-6 w-px shrink-0 bg-landing-line-strong" />
}
