// Ported from diagram-ui's docs-site bundle (module 47814). See README.md.

// The SVG namespace URI, used to build the <svg> that holds the cloned edges of a drag copy.
export const SVG_NS = "http://www.w3.org/2000/svg"

// Attributes a clone must not carry: ids, focus order, form wiring and the diagram's own markers.
function isStrippedAttribute(name: string): boolean {
  return (
    name === "id" ||
    name === "tabindex" ||
    name === "name" ||
    name === "form" ||
    name === "autofocus" ||
    name === "data-id" ||
    name.startsWith("data-diagram-")
  )
}

// Copies the live state a cloneNode leaves behind: form values, checks, selections and canvas pixels.
function copyLiveState(source: Element, clone: Element): void {
  if (source instanceof HTMLInputElement && clone instanceof HTMLInputElement) {
    clone.checked = source.checked
    if (source.type !== "file") clone.value = source.value
  } else if (source instanceof HTMLTextAreaElement && clone instanceof HTMLTextAreaElement) {
    clone.value = source.value
  } else if (source instanceof HTMLSelectElement && clone instanceof HTMLSelectElement) {
    clone.selectedIndex = source.selectedIndex
  } else if (source instanceof HTMLOptionElement && clone instanceof HTMLOptionElement) {
    clone.selected = source.selected
  } else if (source instanceof HTMLCanvasElement && clone instanceof HTMLCanvasElement) {
    try {
      clone.getContext("2d")?.drawImage(source, 0, 0)
    } catch {
      // A tainted or lost canvas cannot be read: the copy stays blank.
    }
  }
}

// Deep-clones a DOM element for the Alt-drag copy: strips id/tabindex/name/form/autofocus/data-id/data-diagram-* attributes, copies form and canvas state, marks the clone data-drag-copy.
export function cloneElementForDragCopy<E extends Element>(element: E): E {
  const clone = element.cloneNode(true) as E
  const sources: Element[] = [element, ...element.querySelectorAll("*")]
  for (const [index, cloned] of [clone, ...clone.querySelectorAll("*")].entries()) {
    for (const { name } of [...cloned.attributes]) {
      if (isStrippedAttribute(name)) cloned.removeAttribute(name)
    }
    const source = sources[index]
    if (source) copyLiveState(source, cloned)
  }
  clone.setAttribute("data-drag-copy", "")
  return clone
}
