import { useEffect, useState } from "react"
import { createPortal } from "react-dom"
import { cx } from "../../utils/cx"
import { Button } from "../ui/button"
import { surface } from "../ui/surface"
import { DiagramCanvas } from "./diagram-canvas"
import { useDiagram, useTheme, useWide } from "./use-diagram"

/**
 * **The diagram editor** (docs/diagrams.md): the canvas in edit mode over
 * everything, with **Done** to close it — a modal over the note on a wide
 * screen, the whole screen on a phone. Opened by a click on a diagram in a
 * note (or Enter on its selected row), and by **Edit** on a diagram's page
 * on a phone. Escape with nothing selected closes it too.
 *
 * Closing settles the canvas first (the canvas writes what is waiting when
 * edit mode ends), then closes. The row in the note draws the new drawing
 * from what was written (`diagram-figure.tsx`).
 */
export function DiagramEditor({
  id,
  title,
  readOnly = false,
  onClose,
}: {
  id: string
  title: string
  readOnly?: boolean
  onClose: () => void
}) {
  const theme = useTheme()
  const wide = useWide()
  const diagram = useDiagram(id, readOnly)
  const [closing, setClosing] = useState(false)
  const close = () => setClosing(true)
  // After the canvas has left edit mode in this same commit, and so settled.
  useEffect(() => {
    if (!closing) return
    onClose()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [closing])

  if (!diagram.node) return null
  const name = title.trim() || "Diagram"
  return createPortal(
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions
    <div
      className={cx(
        "fixed inset-0 z-modal flex",
        wide ? "items-center justify-center bg-bg-scrim p-8" : "bg-bg",
      )}
      // A click on the scrim, outside the modal, closes it.
      onClick={(event) => {
        if (event.target === event.currentTarget) close()
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={name}
        data-testid="diagram-editor"
        className={cx(
          // Clipped, not hidden: Excalidraw focuses its text field, and a
          // hidden overflow still scrolls to it, pushing the header out.
          "flex size-full flex-col overflow-clip",
          wide
            ? cx(surface({ tier: "modal" }), "max-h-[860px] max-w-[1200px]")
            : "pb-[env(safe-area-inset-bottom)] pt-[env(safe-area-inset-top)]",
        )}
      >
        <div className="flex shrink-0 items-center gap-2 border-b border-border-secondary px-3 py-2">
          <span className="min-w-0 flex-1 truncate font-sans text-sm text-text-secondary">
            {name}
          </span>
          <Button size="small" variant="primary" onClick={close}>
            Done
          </Button>
        </div>
        <div className="min-h-0 flex-1 bg-bg">
          <DiagramCanvas
            props={diagram.props}
            editing={!closing && !readOnly && !diagram.tooLarge}
            theme={theme}
            onSettle={(elements, appState) => diagram.onSettle(elements, appState, close)}
            onExit={close}
          />
        </div>
      </div>
    </div>,
    document.body,
  )
}
