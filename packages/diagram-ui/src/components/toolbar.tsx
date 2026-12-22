// Ported from diagram-ui's docs-site bundle (module 25461). See README.md.
import {
  createContext,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentPropsWithoutRef,
  type FocusEvent,
  type KeyboardEvent,
  type ReactNode,
  type Ref,
  type RefObject,
} from "react"
import { withRef } from "../compat/with-ref"
import { InsideViewportContext, useEngine } from "../engine/contexts"
import { chainHandler, useMergedRefs } from "../engine/react-utils"
import { Slot } from "./slot"

export type ToolbarOrientation = "horizontal" | "vertical"

/** A toolbar of controls, as in Radix Toolbar: one tab stop, arrow keys between its controls. */
export interface ToolbarProps extends ComponentPropsWithoutRef<"div"> {
  /**
   * Which arrow keys move between its controls (Left/Right or Up/Down); also its
   * `aria-orientation` and `data-orientation`.
   * @default 'horizontal'
   */
  orientation?: ToolbarOrientation
  asChild?: boolean
}

/** A control in the toolbar; what it does is your `onClick`. */
export interface ToolbarButtonProps extends ComponentPropsWithoutRef<"button"> {
  asChild?: boolean
}

/** A line between groups of controls: `role="separator"`, across the toolbar's orientation. */
export interface ToolbarSeparatorProps extends ComponentPropsWithoutRef<"div"> {
  asChild?: boolean
}

/** The roving-focus controller a toolbar shares with its buttons and separators through `ToolbarContext`. */
export interface ToolbarController {
  orientation: ToolbarOrientation
  /** The display name of the component that owns it: Toolbar or SelectionToolbar.Root. */
  container: string
  /** The toolbar's buttons that are not disabled, in DOM order. */
  enabled(): HTMLElement[]
  /** The button that holds the roving tab stop. */
  active(): HTMLElement | null
  /** Re-reads the buttons and writes their tabIndex. */
  sync(): void
  setActive(button: HTMLElement | null): void
}

// next/previous arrow key names per toolbar orientation
const TOOLBAR_ARROW_KEYS: Record<ToolbarOrientation, { next: string; previous: string }> = {
  horizontal: { next: "ArrowRight", previous: "ArrowLeft" },
  vertical: { next: "ArrowDown", previous: "ArrowUp" },
}

// Context carrying the roving-focus toolbar controller to ToolbarButton/ToolbarSeparator
export const ToolbarContext = createContext<ToolbarController | null>(null)

// The index the key moves the roving focus to (Home, End, next/previous arrows wrap), or null when the key is not one of them
function rovingIndexFor(
  key: string,
  orientation: ToolbarOrientation,
  index: number,
  count: number,
): number | null {
  if (count === 0) return null
  const { next, previous } = TOOLBAR_ARROW_KEYS[orientation]
  if (key === "Home") return 0
  if (key === "End") return count - 1
  if (key === next) return index < 0 ? 0 : (index + 1) % count
  if (key === previous) return index < 0 ? count - 1 : (index - 1 + count) % count
  return null
}

// Builds the toolbar controller (enabled buttons, active button, tabIndex sync) and the Home/End/arrow key handler
export function useToolbarRovingFocus(
  containerRef: RefObject<HTMLElement>,
  orientation: ToolbarOrientation,
  container: string,
  tabbable = true,
): { toolbar: ToolbarController; handleKeyDown: (event: KeyboardEvent<HTMLElement>) => void } {
  const [toolbar] = useState<ToolbarController>(() => {
    let active: HTMLElement | null = null
    // The toolbar's own buttons: those whose nearest toolbar is this container, not a nested one's
    const buttons = (): HTMLElement[] =>
      Array.from(
        containerRef.current?.querySelectorAll<HTMLElement>("[data-diagram-toolbar-button]") ?? [],
      ).filter((button) => button.closest("[data-diagram-toolbar]") === containerRef.current)
    const controller: ToolbarController = {
      orientation,
      container,
      enabled: () => buttons().filter((button) => !button.matches(":disabled")),
      active: () => active,
      sync() {
        const all = buttons()
        const enabled = all.filter((button) => !button.matches(":disabled"))
        if (!(active && enabled.includes(active))) active = enabled[0] ?? null
        for (const button of all) button.tabIndex = tabbable && button === active ? 0 : -1
      },
      setActive(button) {
        active = button
        controller.sync()
      },
    }
    return controller
  })
  toolbar.orientation = orientation
  useLayoutEffect(() => toolbar.sync(), [toolbar])
  return {
    toolbar,
    handleKeyDown: function (event: KeyboardEvent<HTMLElement>) {
      if (event.defaultPrevented) return
      const enabled = toolbar.enabled()
      const index = enabled.indexOf(event.target as HTMLElement)
      if (index < 0) return
      const nextIndex = rovingIndexFor(event.key, toolbar.orientation, index, enabled.length)
      if (nextIndex !== null) {
        event.preventDefault()
        enabled[nextIndex]?.focus()
      }
    },
  }
}

// The Diagram.Toolbar component: role=toolbar with roving focus, must be outside Diagram.Viewport
export const Toolbar = withRef<HTMLDivElement, ToolbarProps>(
  "Diagram.Toolbar",
  function Toolbar({
    orientation = "horizontal",
    asChild = false,
    onKeyDown,
    children,
    ref,
    ...rest
  }) {
    useEngine("Diagram.Toolbar")
    if (useContext(InsideViewportContext)) {
      throw Error(
        "[diagram-ui] Diagram.Toolbar must be rendered outside Diagram.Viewport, inside Diagram.Root.",
      )
    }
    const elementRef = useRef<HTMLDivElement>(null)
    const mergedRef = useMergedRefs(ref, elementRef)
    const { toolbar, handleKeyDown } = useToolbarRovingFocus(
      elementRef,
      orientation,
      "Diagram.Toolbar",
    )
    const Component = asChild ? Slot : "div"
    return (
      <ToolbarContext.Provider value={toolbar}>
        <Component
          ref={mergedRef}
          role="toolbar"
          aria-orientation={orientation}
          data-orientation={orientation}
          data-diagram-toolbar=""
          {...rest}
          onKeyDown={chainHandler(onKeyDown, handleKeyDown)}
        >
          {children}
        </Component>
      </ToolbarContext.Provider>
    )
  },
)

// Reads ToolbarContext and throws unless it belongs to the named container (Toolbar or SelectionToolbar.Root)
function useToolbarContextOf(name: string, container: string): ToolbarController {
  const toolbar = useContext(ToolbarContext)
  if (!toolbar || toolbar.container !== container) {
    throw Error(`[diagram-ui] ${name} must be rendered inside ${container}.`)
  }
  return toolbar
}

// Shared body of ToolbarButton and SelectionToolbar.Button: a type=button with data-diagram-toolbar-button, data-disabled, becomes the active roving item on focus
export function renderToolbarButton(
  name: string,
  container: string,
  { asChild = false, disabled, onFocus, ...rest }: ToolbarButtonProps,
  ref: Ref<HTMLButtonElement> | undefined,
): ReactNode {
  // The body of a component (ToolbarButton, SelectionToolbar.Button), called unconditionally from their render
  // eslint-disable-next-line react-hooks/rules-of-hooks
  const toolbar = useToolbarContextOf(name, container)
  // eslint-disable-next-line react-hooks/rules-of-hooks
  useEngine(name)
  // eslint-disable-next-line react-hooks/rules-of-hooks
  useLayoutEffect(() => {
    toolbar.sync()
    return () => queueMicrotask(() => toolbar.sync())
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the bundle re-syncs when `disabled` changes
  }, [toolbar, disabled])
  const ariaDisabled = rest["aria-disabled"] === true || rest["aria-disabled"] === "true"
  const Component = asChild ? Slot : "button"
  return (
    <Component
      ref={ref}
      {...(asChild ? {} : { type: "button" })}
      data-diagram-toolbar-button=""
      data-disabled={disabled || ariaDisabled ? "" : undefined}
      disabled={disabled}
      {...rest}
      onFocus={function (event: FocusEvent<HTMLButtonElement>) {
        onFocus?.(event)
        toolbar.setActive(event.currentTarget)
      }}
    />
  )
}

// Shared body of ToolbarSeparator and SelectionToolbar.Separator: role=separator with the orientation perpendicular to the toolbar's
export function renderToolbarSeparator(
  name: string,
  container: string,
  { asChild = false, ...rest }: ToolbarSeparatorProps,
  ref: Ref<HTMLDivElement> | undefined,
): ReactNode {
  // The body of a component (ToolbarSeparator, SelectionToolbar.Separator), called unconditionally from their render
  // eslint-disable-next-line react-hooks/rules-of-hooks
  const toolbar = useToolbarContextOf(name, container)
  const orientation: ToolbarOrientation =
    toolbar.orientation === "horizontal" ? "vertical" : "horizontal"
  const Component = asChild ? Slot : "div"
  return (
    <Component
      ref={ref}
      role="separator"
      aria-orientation={orientation}
      data-orientation={orientation}
      data-diagram-toolbar-separator=""
      {...rest}
    />
  )
}

// The Diagram.ToolbarButton component
export const ToolbarButton = withRef<HTMLButtonElement, ToolbarButtonProps>(
  "Diagram.ToolbarButton",
  function ToolbarButton({ ref, ...props }) {
    return renderToolbarButton("Diagram.ToolbarButton", "Diagram.Toolbar", props, ref)
  },
)

// The Diagram.ToolbarSeparator component
export const ToolbarSeparator = withRef<HTMLDivElement, ToolbarSeparatorProps>(
  "Diagram.ToolbarSeparator",
  function ToolbarSeparator({ ref, ...props }) {
    return renderToolbarSeparator("Diagram.ToolbarSeparator", "Diagram.Toolbar", props, ref)
  },
)
