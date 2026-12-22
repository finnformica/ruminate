// Ported from diagram-ui's docs-site bundle (module 1668). See README.md.
import { cloneElement, isValidElement } from "react"
import { useMergedRefs } from "../engine/react-utils"

// asChild helper: clones the single child with merged handlers, style, className and ref
export let Slot = function ({
  children: a,
  ref: b,
  ...d
}) {
  let e = isValidElement(a) ? a : undefined,
    f = useMergedRefs(b, e ? e.props.ref : undefined);
  return e ? cloneElement(e, {
    ...function (a, b) {
      let c = {
        ...a,
        ...b
      };
      for (let d of Object.keys(a)) {
        let e = a[d],
          f = b[d];
        /^on[A-Z]/.test(d) && "function" == typeof e && "function" == typeof f ? c[d] = (...a) => {
          f(...a), e(...a);
        } : "style" === d && e && f ? c[d] = {
          ...e,
          ...f
        } : "className" === d && e && f && (c[d] = `${String(e)} ${String(f)}`);
      }
      return c;
    }(d, e.props),
    ref: f
  }) : null;
};
