import { useAtomValue } from "jotai"
import React, { type ReactNode } from "react"
import { useDebounce } from "use-debounce"
import type { Block } from "../../blocks/types"
import { blockIndexAtom, sortedNotesAtom } from "../../global-state"
import { useOpenNote } from "../../hooks/open-note"
import { cx } from "../../utils/cx"
import { inlineText } from "../../utils/inline-text"
import { queryParts, runQueryBlock, type QueryPart } from "../../utils/query-block"
import { ExternalLinkIcon16 } from "../icons"
import { IconButton } from "../ui/icon-button"
import { BlockKey } from "./block-key"
import { HoverTools } from "./copy-code"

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

/** A scope chip in the query line: the inline code chip's shape
 * (`block-content.tsx`), a hairline of padding so the line box never grows
 * and the view keeps the textarea's height. */
const SCOPE_CHIP =
  "rounded-sm border box-decoration-clone px-1.5 py-px font-sans text-[0.85em] [overflow-wrap:anywhere]"

/**
 * The query line at rest (docs/query-block.md, Path chips): the text as
 * typed, but each `in:`, `under:` or `parent:` that names a note or a block
 * by id is a chip with the path it names (`in: DeltaVision › Bugs`). An id
 * that names nothing is the id, in a muted chip. The kind's `body`
 * (`block-kinds.tsx`) draws this only in view: while the block is being
 * edited, the textarea holds the raw text.
 */
export function QueryText({ text }: { text: string }) {
  const index = useAtomValue(blockIndexAtom)
  const notes = useAtomValue(sortedNotesAtom)
  const parts = React.useMemo(() => queryParts(text, { index, notes }), [text, index, notes])
  return (
    <>
      {parts.map((part, i) =>
        part.kind === "text" ? (
          <React.Fragment key={i}>{part.text}</React.Fragment>
        ) : (
          <ScopeChip key={i} part={part} />
        ),
      )}
    </>
  )
}

function ScopeChip({ part }: { part: Extract<QueryPart, { kind: "scope" }> }) {
  const known = part.targets.every((target) => target.path)
  return (
    <span
      data-testid="query-scope"
      data-token={part.token}
      title={part.token}
      className={cx(
        SCOPE_CHIP,
        known
          ? "border-border-secondary bg-bg-secondary text-text"
          : "border-dashed border-border-secondary text-text-tertiary",
      )}
    >
      <span className="text-text-tertiary">
        {part.exclude ? "-" : ""}
        {part.key}:
      </span>{" "}
      {part.targets.map((target, i) => (
        <React.Fragment key={target.value}>
          {i > 0 ? ", " : null}
          {target.path
            ? target.path.map((step, j) => (
                <React.Fragment key={j}>
                  {j > 0 ? <span className="px-1 text-text-tertiary">›</span> : null}
                  {step}
                </React.Fragment>
              ))
            : target.value}
        </React.Fragment>
      ))}
    </span>
  )
}

/**
 * The results of a query, read-only: each hit drawn as the block it is
 * (its key, its text, its note's name as a small suffix). A click on a row
 * is the query block's own, as on any part of it; the row's open button
 * (`OpenResultButton`) opens the hit in its note. They re-run when the text
 * changes and when the store does — the block index is a derived atom over
 * the graph — each settled for `QUERY_DEBOUNCE_MS` first, so a burst of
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
          <li
            key={hit.blockId}
            data-testid="query-result"
            className="group/result relative flex min-w-0 items-start gap-2 rounded-sm px-1 py-0.5 text-base leading-relaxed hover:bg-bg-secondary coarse:pr-10 max-sm:pr-10"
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
            <HoverTools className="invisible absolute right-1 top-0.5 opacity-0 transition-opacity duration-150 group-hover/result:visible group-hover/result:opacity-100 group-focus-within/result:visible group-focus-within/result:opacity-100 coarse:visible coarse:opacity-100 max-sm:visible max-sm:opacity-100">
              <OpenResultButton onOpen={() => openNote(hit.noteId, hit.blockId)} />
            </HoverTools>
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

/**
 * A result's open button, in the copy button's idiom (`copy-code.tsx`):
 * the small icon button on the hover surface at the row's top right, shown
 * while the pointer is over the row. A coarse pointer has no hover, so
 * there it shows at all times (`coarse:`, as the copy toolbar's rule); so
 * does the phone layout, below `sm` (`max-sm:`, as `new-menu.tsx`), where a
 * finger is the rule even when the browser reports no coarse pointer. A
 * button, so the row's surface treats it as
 * a control (`block-item.tsx`): its click never selects or edits the query.
 */
function OpenResultButton({ onOpen }: { onOpen: () => void }) {
  return (
    <IconButton
      size="small"
      tooltipSide="top"
      aria-label="Open block"
      data-testid="query-result-open"
      onMouseDown={(event: React.MouseEvent) => event.preventDefault()}
      onClick={(event) => {
        event.stopPropagation()
        onOpen()
      }}
      className="rounded-sm px-1.5 coarse:h-7 coarse:px-1.5"
    >
      <ExternalLinkIcon16 />
    </IconButton>
  )
}
