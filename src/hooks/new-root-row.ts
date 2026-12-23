import { useNavigate } from "@tanstack/react-router"
import { atom, useSetAtom } from "jotai"
import { useCallback } from "react"
import { CORPUS_ROOT_ID } from "../data/graph"

/**
 * A new row asked for at the end of the notes page (⌘⇧O, docs/tenant-root.md):
 * set from anywhere, and taken by the Root frame's page once its rows are
 * there, which asks its editor for a block at the end as a click on the
 * page's foot does. The row is a page as any top-level row is.
 */
export const newRootRowAtom = atom(false)

/** Open the notes page with a new row at its end, ready to be written. */
export function useNewRootRow(): () => void {
  const navigate = useNavigate()
  const request = useSetAtom(newRootRowAtom)
  return useCallback(() => {
    request(true)
    navigate({ to: "/notes/$", params: { _splat: CORPUS_ROOT_ID }, search: { query: undefined } })
  }, [navigate, request])
}
