import { useEffect, useState } from "react"
import { hasDrawing } from "../../blocks/diagram"
import { cx } from "../../utils/cx"
import { Button } from "../ui/button"
import { DiagramCanvas } from "./diagram-canvas"
import { DiagramEditor } from "./diagram-editor"
import { useDiagram, useTheme, useWide } from "./use-diagram"

/**
 * **A diagram opened as a page** (docs/diagrams.md): the drawing, drawn by
 * the canvas in view mode (pan and zoom), above the outline of the block's
 * children, under the title the page draws for it. **Edit** opens edit
 * mode: in place on a wide screen, and on a phone the full-screen editor
 * (`DiagramEditor`) with **Done**. An empty drawing opens in edit mode on a
 * wide screen, since there is nothing to look at. The writes — the settle,
 * the size rule, the preview — are the diagram's (`useDiagram`).
 */

export function DiagramPage({
  id,
  title,
  readOnly = false,
}: {
  id: string
  /** The diagram's title, for the phone editor's header. */
  title: string
  readOnly?: boolean
}) {
  const wide = useWide()
  const theme = useTheme()
  const diagram = useDiagram(id, readOnly)
  const { node, props, tooLarge, missingPreview } = diagram
  const canEdit = !readOnly && !tooLarge
  const [editing, setEditing] = useState(() => canEdit && wide && !hasDrawing({ props }))

  // In place, an edit session ends when edit mode does (the canvas settles
  // in the same commit, before this runs).
  useEffect(() => {
    if (!editing) diagram.finish()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing])

  useEffect(() => {
    if (missingPreview && !editing) void diagram.writePreview()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [missingPreview])

  // Drawn for a diagram only: the note page asks for every note it opens.
  if (!node || node.type !== "diagram") return null

  // On a phone the editor is the whole screen; the page keeps its view.
  const overlay = editing && !wide
  return (
    <div className="flex flex-col gap-2" data-testid="diagram-page">
      {canEdit ? (
        <div className="flex justify-end">
          <Button
            size="small"
            variant={editing ? "primary" : "secondary"}
            onClick={() => setEditing(!editing)}
          >
            {editing ? "Done" : "Edit"}
          </Button>
        </div>
      ) : null}
      <div
        className={cx(
          // Clipped, not hidden: a focus inside must not scroll the canvas.
          "relative w-full overflow-clip rounded-lg border border-border-secondary",
          // Short enough on a phone that a finger can still scroll the page
          // past it: the canvas takes every touch on it to pan and zoom.
          wide ? "h-[min(70vh,640px)]" : "h-[45vh]",
        )}
      >
        {overlay ? null : (
          <DiagramCanvas
            props={props}
            editing={editing}
            theme={theme}
            onSettle={(elements, appState) =>
              diagram.onSettle(elements, appState, () => setEditing(false))
            }
            onExit={() => setEditing(false)}
          />
        )}
      </div>
      {overlay ? (
        <DiagramEditor
          id={id}
          title={title}
          readOnly={readOnly}
          onClose={() => setEditing(false)}
        />
      ) : null}
    </div>
  )
}
