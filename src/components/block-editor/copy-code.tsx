import type { MouseEvent, ReactNode } from "react"
import { useCopied } from "../../hooks/copied"
import { cx } from "../../utils/cx"
import { CheckIcon16, CopyIcon16 } from "../icons"
import { IconButton } from "../ui/icon-button"

/**
 * **Copy a piece of code** — a code block's text (`code-panel.tsx`) or an
 * inline code chip's (`block-content.tsx`) — shown while the pointer is over
 * it, and a tick for a moment once it has copied. A button, so the row's
 * surface treats it as a control (`block-item.tsx`): a click on it never
 * selects or opens the row.
 */
export function CopyCodeButton({
  text,
  icon,
  ghost,
  className,
}: {
  text: string
  /** Classes for the icon (a smaller one in an inline chip). */
  icon?: string
  /** No hover or pressed fill, only the icon (and the tick once copied) —
   * an inline chip's button, where a fill collided with the chip's border. */
  ghost?: boolean
  className?: string
}) {
  const [copyText, copied] = useCopied()
  return (
    <IconButton
      size="small"
      tabIndex={-1}
      tooltipSide="top"
      aria-label={copied ? "Copied" : "Copy code"}
      data-testid="copy-code"
      onMouseDown={(event: MouseEvent) => event.preventDefault()}
      onClick={(event) => {
        event.stopPropagation()
        copyText(text)
      }}
      className={cx(
        "rounded-sm px-1.5",
        ghost &&
          "enabled:hover:bg-transparent enabled:active:bg-transparent data-[popup-open]:bg-transparent",
        className,
      )}
    >
      {copied ? <CheckIcon16 className={icon} /> : <CopyIcon16 className={icon} />}
    </IconButton>
  )
}

/**
 * The small floating surface a hover tool stands on — the code panel's copy
 * button read only (`code-panel.tsx`), a query result's open button
 * (`query-results.tsx`): the overlay's backdrop, ring and shadow. The caller
 * places it and says when it shows.
 */
export function HoverTools({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <div
      className={cx(
        "flex p-0.5",
        "rounded-[6px] bg-bg-overlay-backdrop shadow-lg ring-1 ring-[var(--neutral-a3)] backdrop-blur-lg dark:ring-inset",
        className,
      )}
    >
      {children}
    </div>
  )
}
