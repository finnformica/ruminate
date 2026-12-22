// Ported from diagram-ui's docs-site bundle (module 47814). See README.md.
// The SVG namespace URI, used to build the <svg> that holds the cloned edges of a drag copy.
export let SVG_NS = "http://www.w3.org/2000/svg";
// Deep-clones a DOM element for the Alt-drag copy: strips id/tabindex/name/form/autofocus/data-id/data-diagram-* attributes, copies form and canvas state, marks the clone data-drag-copy.
export function cloneElementForDragCopy(a) {
  let b = a.cloneNode(true),
    c = [a, ...a.querySelectorAll("*")];
  for (let [a, d] of [b, ...b.querySelectorAll("*")].entries()) {
    for (let {
      name: a
    } of [...d.attributes]) ("id" === a || "tabindex" === a || "name" === a || "form" === a || "autofocus" === a || "data-id" === a || a.startsWith("data-diagram-")) && d.removeAttribute(a);
    let b = c[a];
    b && function (a, b) {
      if (a instanceof HTMLInputElement && b instanceof HTMLInputElement) b.checked = a.checked, "file" !== a.type && (b.value = a.value);else if (a instanceof HTMLTextAreaElement && b instanceof HTMLTextAreaElement) b.value = a.value;else if (a instanceof HTMLSelectElement && b instanceof HTMLSelectElement) b.selectedIndex = a.selectedIndex;else if (a instanceof HTMLOptionElement && b instanceof HTMLOptionElement) b.selected = a.selected;else if (a instanceof HTMLCanvasElement && b instanceof HTMLCanvasElement) try {
        b.getContext("2d")?.drawImage(a, 0, 0);
      } catch {}
    }(b, d);
  }
  return b.setAttribute("data-drag-copy", ""), b;
}
