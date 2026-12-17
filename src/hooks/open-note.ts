import { useNavigate, useRouter } from "@tanstack/react-router"
import { atom, useAtomValue, useStore } from "jotai"
import React from "react"
import { isBoard } from "../data/boards"
import { opensAsNote, type GraphSnapshot } from "../data/graph"
import { layoutFromSearch, layoutToSearch, withPane, type FocusFrame } from "../data/panes"
import { rootFrame } from "../data/root-frame"
import { isTracker } from "../data/tracker"
import { graphSnapshotAtom } from "../global-state"
import type { NoteId } from "../schema"

/**
 * Where the palette opens a note or a block (`useFocusBlock`): a board or a
 * tracker on its own page, every other note on its outline — focused on a
 * block when one is given.
 * A pick restarts the stack (docs/graph-walk.md, section 1): the pane shows
 * Root › the note or block, not the old frames with it pushed on top. While
 * the page is split, that is the stack of the pane with the keyboard
 * (`useOpenFramesInPane`).
 */
export function useOpenNote() {
  const navigate = useNavigate()
  const openFramesInPane = useOpenFramesInPane()
  const focusBlock = useFocusBlock()
  return React.useCallback(
    (noteId: NoteId, block?: string) => {
      focusBlock(block ?? noteId, () => {
        if (openFramesInPane([rootFrame(), { noteId, root: block ?? null, selected: null }])) return
        void navigate({
          to: "/notes/$",
          params: { _splat: noteId },
          search: { query: undefined, block },
        })
      })
    },
    [navigate, openFramesInPane, focusBlock],
  )
}

/**
 * Open a whole stack in the pane with the
 * keyboard while the page is split: that pane's stack becomes the frames,
 * the other pane is left as it is. Returns whether it did — false when the
 * page is not a split note page, and the caller follows its link.
 */
export function useOpenFramesInPane() {
  const navigate = useNavigate()
  const router = useRouter()
  return React.useCallback(
    (frames: FocusFrame[]): boolean => {
      const page = router.state.matches.find((match) => match.routeId === "/_appRoot/notes_/$")
      const pageNote = (page?.params as { _splat?: string } | undefined)?._splat
      if (!page || !pageNote) return false
      const layout = layoutFromSearch(pageNote, page.search as Record<string, unknown>)
      if (layout.panes.length < 2) return false
      const { noteId: first, search } = layoutToSearch(withPane(layout, layout.active, { frames }))
      void navigate({
        to: "/notes/$",
        params: { _splat: first },
        search: { query: undefined, ...search },
      })
      return true
    },
    [navigate, router],
  )
}

/** The page of its own that a page's kind opens on: a board's
 * (docs/boards.md) or a tracker's (docs/trackers.md). Only a page has one —
 * a block the root holds, or a slice root (`opensAsNote`,
 * docs/tenant-root.md): a demoted board or tracker is a block, and focuses
 * in the outline that holds it. Null for every other block. */
export function kindPageOf(
  graph: GraphSnapshot,
  id: string,
): "/boards/$" | "/trackers/$" | null {
  if (!opensAsNote(graph, id)) return null
  if (isTracker(graph, id)) return "/trackers/$"
  if (isBoard(graph, id)) return "/boards/$"
  return null
}

/**
 * The one focus: every way to focus on a block calls it (F and ⌘., the
 * block menu, the phone edit bar, a crumb, the palette, a link). A board or
 * a tracker is never a focused frame: a focus on one opens its own page
 * (`kindPageOf`), as a new history entry, so Back returns to the view the
 * reader left. Any other block (or none) goes to `outline`, the caller's
 * own focus in the outline. `replace` puts the page in the place of the
 * history entry, for a link.
 */
export function useFocusBlock() {
  const navigate = useNavigate()
  const store = useStore()
  return React.useCallback(
    (id: string | null, outline: () => void, options: { replace?: boolean } = {}) => {
      const to = id === null ? null : kindPageOf(store.get(graphSnapshotAtom), id)
      if (to === null || id === null) return outline()
      void navigate({ to, params: { _splat: id }, ...(options.replace ? { replace: true } : {}) })
    },
    [navigate, store],
  )
}

/**
 * The note page's focus (`useFocusBlock`), and its link: a link to a board
 * or a tracker block (Copy link, an old URL) opens that page in the link's
 * place. In a split the pane keeps it, as those pages have no panes.
 */
export function useNotePageFocus(focusBlockId: string | null, split: boolean) {
  const focusBlock = useFocusBlock()
  const opensPage = useAtomValue(
    React.useMemo(
      () =>
        atom(
          (get) =>
            focusBlockId !== null && kindPageOf(get(graphSnapshotAtom), focusBlockId) !== null,
        ),
      [focusBlockId],
    ),
  )
  React.useEffect(() => {
    if (!opensPage || split) return
    focusBlock(focusBlockId, () => {}, { replace: true })
  }, [opensPage, focusBlockId, split, focusBlock])
  return focusBlock
}
