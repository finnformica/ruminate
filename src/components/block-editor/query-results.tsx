import { useAtomValue } from "jotai"
import React, { type ReactNode } from "react"
import { useDebounce } from "use-debounce"
import type { Block } from "../../blocks/types"
import { blockIndexAtom, sortedNotesAtom } from "../../global-state"
import { useOpenNote } from "../../hooks/open-note"
import { cx } from "../../utils/cx"
import { inlineText } from "../../utils/inline-text"
import { runQueryBlock } from "../../utils/query-block"
import { BlockKey } from "./block-key"

/** How long the results wait for the text, or the store, to settle. */
export const QUERY_DEBOUNCE_MS = 250

/**
 * A query block's row (docs/query-block.md): its content line — the query,
 * which edits as any text does — and under it the live results. The kind's
 * `wrap` (`block-kinds.tsx`) puts the line here, so the row, its key and
 * its children are the editor's own; only the results are this file's.
 */
export function QueryBlock({ content, block }: { content: ReactNode; block: Block }) {
  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <div className="flex min-w-0">{content}</div>
      <QueryResults text={block.text} selfId={block.id} />
    </div>
  )
}

/**
 * The results of a query, read-only: each hit drawn as the block it is
 * (its key, its text, its note's name as a small suffix), opening in its
 * note on a click, as a search hit does. They re-run when the text changes
 * and when the store does — the block index is a derived atom over the
 * graph — each settled for `QUERY_DEBOUNCE_MS` first, so a burst of
 * keystrokes or pulled pages runs the query once. Nothing is stored.
 */
export function QueryResults({ text, selfId }: { text: string; selfId: string }) {
  const index = useAtomValue(blockIndexAtom)
  const notes = useAtomValue(sortedNotesAtom)
  const corpus = React.useMemo(() => ({ index, notes }), [index, notes])
  const [settledText] = useDebounce(text, QUERY_DEBOUNCE_MS)
  const [settledCorpus] = useDebounce(corpus, QUERY_DEBOUNCE_MS)
  const result = React.useMemo(
    () => runQueryBlock(settledText, settledCorpus, selfId),
    [settledText, settledCorpus, selfId],
  )
  const openNote = useOpenNote()

  if (result.kind === "message") {
    return (
      <p data-testid="query-message" className="py-0.5 font-sans text-sm text-text-tertiary">
        {result.message}
      </p>
    )
  }
  const more = result.total - result.hits.length
  return (
    <div data-testid="query-results" className="flex min-w-0 flex-col pt-0.5">
      <ul aria-label="Query results" className="flex min-w-0 flex-col">
        {result.hits.map((hit) => (
          <li key={hit.blockId} className="min-w-0">
            <button
              type="button"
              data-testid="query-result"
              className="flex w-full min-w-0 items-start gap-2 rounded-sm px-1 py-0.5 text-left text-base leading-relaxed hover:bg-bg-secondary focus-visible:bg-bg-secondary focus-visible:outline-none"
              onClick={() => openNote(hit.noteId, hit.blockId)}
            >
              <span className="flex h-[1lh] w-[15px] shrink-0 items-center justify-center">
                <BlockKey type={hit.type} />
              </span>
              <span
                className={cx(
                  "min-w-0 flex-1 [overflow-wrap:anywhere]",
                  hit.type === "done" && "text-text-secondary line-through",
                )}
              >
                {inlineText(hit.text)}
                <span className="ml-2 whitespace-nowrap font-sans text-xs text-text-tertiary no-underline">
                  {hit.note.displayName}
                </span>
              </span>
            </button>
          </li>
        ))}
      </ul>
      {more > 0 ? (
        <p data-testid="query-more" className="px-1 py-0.5 font-sans text-sm text-text-tertiary">
          {more} more
        </p>
      ) : null}
    </div>
  )
}
