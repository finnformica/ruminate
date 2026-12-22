// Ported from diagram-ui's docs-site bundle (module 44572). See README.md.
import { useId, useLayoutEffect, useRef, useSyncExternalStore } from "react"
import { useEffectEvent } from "../compat/use-effect-event"
import { useDiagramContext } from "../hooks"
import type { Messages, ShortcutLine } from "../types"

/** A `{ subscribe, get }` store of the shortcut lines the help lists (the engine's `shortcuts`). */
interface ShortcutLineStore {
  subscribe: (listener: () => void) => () => void
  get: () => ShortcutLine[]
}

// Frozen-by-convention empty array returned as the server snapshot
const EMPTY_SHORTCUT_LINES: ShortcutLine[] = []
const getEmptyShortcutLines = () => EMPTY_SHORTCUT_LINES
// useSyncExternalStore(store.subscribe, store.get, empty server snapshot) over a { subscribe, get } store
function useStoreValue(store: ShortcutLineStore): ShortcutLine[] {
  return useSyncExternalStore(store.subscribe, store.get, getEmptyShortcutLines)
}

export interface ShortcutHelpDialogProps {
  messages: Pick<Messages, "helpTitle" | "helpClose">
  store: ShortcutLineStore
  onClose: () => void
}

// The modal <dialog data-diagram-help> opened by `?`: title, a <dl> of ShortcutLine kbd rows (data-shortcut / data-app-shortcut), a close button; restores focus and calls onClose on close
export function ShortcutHelpDialog({ messages, store, onClose }: ShortcutHelpDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const titleId = `diagram-help${useId().replace(/[^\w-]/g, "")}`
  const onCloseEvent = useEffectEvent(onClose)
  useLayoutEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    const previouslyFocused = document.activeElement as HTMLOrSVGElement | null
    const restoreFocus = () => {
      previouslyFocused?.focus?.({
        preventScroll: true,
      })
      onCloseEvent()
    }
    dialog.addEventListener("close", restoreFocus)
    if (!dialog.open) dialog.showModal?.()
    return () => dialog.removeEventListener("close", restoreFocus)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- onCloseEvent is an effect event (stable)
  }, [dialogRef])
  const lines = useStoreValue(store)
  return (
    <dialog ref={dialogRef} aria-labelledby={titleId} data-diagram-help="">
      <h2 id={titleId}>{messages.helpTitle}</h2>
      <dl>
        {lines.map(({ id, keys, description }, index) => (
          <div key={id ?? index} data-shortcut={id} data-app-shortcut={id ? undefined : ""}>
            <dt>
              {keys.map((key, keyIndex) => (
                <span key={keyIndex}>
                  {keyIndex > 0 ? " " : null}
                  <kbd>{key}</kbd>
                </span>
              ))}
            </dt>
            <dd>{description}</dd>
          </div>
        ))}
      </dl>
      <button type="button" onClick={() => dialogRef.current?.close()}>
        {messages.helpClose}
      </button>
    </dialog>
  )
}
// True for an element with tabIndex >= 0 that is not :disabled and not a hidden input; used by the Viewport module (L15173, L15375, L15410)
export function isFocusableElement(element: Element & HTMLOrSVGElement): boolean {
  return (
    !(element.tabIndex < 0 || element.matches(":disabled")) &&
    !(element instanceof HTMLInputElement && "hidden" === element.type)
  )
}
// Public hook: the ShortcutLine[] the help lists, read from context.shortcuts through useStoreValue
export function useShortcuts(): ShortcutLine[] {
  return useStoreValue(useDiagramContext("useShortcuts").shortcuts)
}
