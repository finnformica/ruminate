import { BlockNoteEditor } from "./block-editor/block-note-editor"
import { Details } from "./ui/details"
import { useBasketDoc } from "../hooks/note-doc"
import { CORPUS_ROOT_ID } from "../data/graph"
import { useOpenDiagram } from "../hooks/diagram"

/**
 * The **Unassigned** basket (docs/graph-schema-v2.md, "Delete";
 * docs/tenant-root.md, step 3): beneath the notes page, every block the
 * root no longer reaches — a row removed from an outline (⌫, Cut, Unlink)
 * with everything beneath it, what a deleted block held, a demoted page held
 * by nothing. There is one, and only the notes page draws it. Folded by
 * default, and absent while there is nothing in it.
 *
 * The rows are the editor's own: type in them, copy one and paste it onto a
 * block in the outline to link it back (which takes it out of the basket),
 * or remove it, which here is the delete for good (`rowRemoval`). Folds are
 * kept apart from the outline's.
 */
export function UnassignedBasket() {
  const { doc, count, setDoc } = useBasketDoc()
  const openDiagram = useOpenDiagram()
  if (count === 0) return null
  return (
    <div data-testid="unassigned-basket" className="mt-8 print:hidden">
      <Details defaultOpen={false}>
        <Details.Summary>Unassigned ({count})</Details.Summary>
        <BlockNoteEditor
          key="unassigned"
          noteId={CORPUS_ROOT_ID}
          doc={doc}
          onChange={setDoc}
          noteTitle="Unassigned"
          starter={false}
          rowRemoval="delete"
          onOpenDiagram={openDiagram}
        />
      </Details>
    </div>
  )
}
