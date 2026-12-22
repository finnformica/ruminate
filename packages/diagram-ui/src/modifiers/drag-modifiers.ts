const factory = (a) => {
  var b = a.i(40663),
    c = a.i(43809),
    d = a.i(1668);
  function e(a, b) {
    return function (c, d) {
      return Array.isArray(c) ? a(c, d) : b(c, d);
    };
  }
  function f(a, b, c, e = (a) => a) {
    let g = d.p[b.handle],
      h = { ...a };
    for (let d of ["x", "y"]) {
      let f = g[d];
      if (0 === f) continue;
      let i = "x" === d ? "width" : "height",
        j = a[d],
        k = j + a[i];
      if (b.fromCenter) {
        let b = a[i] / 2,
          g = j + b,
          l = Math.max(
            0,
            e(f * (c(d, f > 0 ? k : j, g, f) - g), -f * (c(d, f > 0 ? j : k, g, -f) - g), b),
          );
        ((h[d] = g - l), (h[i] = 2 * l));
        continue;
      }
      let l = f > 0 ? c(d, k, j, 1) : c(d, j, k, -1);
      ((h[d] = f > 0 ? j : l), (h[i] = f > 0 ? l - j : k - l));
    }
    return h;
  }
  function g(a, b, c) {
    if (void 0 === b) return { x: 0, y: 0 };
    let d = c ?? a.bounds(b);
    if (!d) return;
    let e = a.insets(b);
    return { x: d.x + e.left, y: d.y + e.top };
  }
  function h(a, b) {
    let c = a.bounds(b.id);
    if (!c) return;
    let d = g(a, a.parent(b.id)) ?? { x: 0, y: 0 };
    return { x: d.x + b.x, y: d.y + b.y, width: c.width, height: c.height };
  }
  function i(a, b) {
    let c = 1 / 0,
      d = 1 / 0,
      e = -1 / 0,
      f = -1 / 0;
    for (let g of b) {
      let b = h(a, g);
      b &&
        ((c = Math.min(c, b.x)),
        (d = Math.min(d, b.y)),
        (e = Math.max(e, b.x + b.width)),
        (f = Math.max(f, b.y + b.height)));
    }
    if (1 / 0 !== c) return { x: c, y: d, width: e - c, height: f - d };
  }
  function j(a, b, c) {
    return 0 === b && 0 === c ? a : a.map((a) => ({ id: a.id, x: a.x + b, y: a.y + c }));
  }
  let k = (a, b) => [a, a + b / 2, a + b];
  function l(a, b, c) {
    let d = null,
      e = 1 / 0;
    for (let f of b)
      for (let b of a)
        for (let a of f) {
          let f = a - b;
          Math.abs(f) <= c && Math.abs(f) < e && ((d = f), (e = Math.abs(f)));
        }
    return d;
  }
  function m(a, b, d) {
    let e = b;
    for (let b = 0; void 0 !== e && b <= c.r; b++) {
      if (d.has(e)) return !0;
      e = a.parent(e);
    }
    return !1;
  }
  function n(a, b, c) {
    let d = new Map(),
      e = (a) => ("x" === c ? k(a.x, a.width) : k(a.y, a.height)),
      f = (a) => ("x" === c ? [a.y, a.y + a.height] : [a.x, a.x + a.width]),
      g = e(a);
    for (let c of b)
      for (let b of e(c)) {
        let e = g.find((a) => 1e-6 >= Math.abs(a - b));
        if (void 0 === e) continue;
        let [h, i] = f(a),
          [j, k] = f(c),
          l = d.get(e) ?? [h, i];
        d.set(e, [Math.min(l[0], j), Math.max(l[1], k)]);
      }
    return [...d].map(([a, [b, d]]) =>
      "x" === c
        ? [
            { x: a, y: b },
            { x: a, y: d },
          ]
        : [
            { x: b, y: a },
            { x: d, y: a },
          ],
    );
  }
  function o(a, b, c) {
    let d = new Set(c),
      e = [];
    for (let c of a.nodesIn(b)) {
      if (m(a, c, d)) continue;
      let b = a.bounds(c);
      b && e.push(b);
    }
    return e;
  }
  function p(a, b, c) {
    for (let [d, e] of [...n(a, b, "x"), ...n(a, b, "y")]) c(d, e);
  }
  let q = (a, b) =>
      a.x < b.x + b.width - 1e-6 &&
      b.x < a.x + a.width - 1e-6 &&
      a.y < b.y + b.height - 1e-6 &&
      b.y < a.y + a.height - 1e-6,
    r = (a, b) => ({ x: a.x - b, y: a.y - b, width: a.width + 2 * b, height: a.height + 2 * b }),
    s = (a, b) => (a > b ? a : Math.min(Math.max(0, a), b));
  function t(a, b, c) {
    let d = a.parent(b);
    return void 0 !== d && m(a, d, c);
  }
  function u(a) {
    if ("object" != typeof a) {
      let b = a ?? 0;
      return { top: b, right: b, bottom: b, left: b };
    }
    let { top: b = 0, right: c = 0, bottom: d = 0, left: e = 0 } = a;
    return { top: b, right: c, bottom: d, left: e };
  }
  function v(a, b) {
    let d = 0;
    for (let e = a.parent(b); void 0 !== e && d < c.r; e = a.parent(e)) d++;
    return d;
  }
  let w = (a, b, c, d) => a.get(b) ?? { x: (c?.x ?? d.x) - d.x, y: (c?.y ?? d.y) - d.y };
  function x(a, b, c, d, e) {
    let f = a.x + a.width,
      g = a.y + a.height,
      h = (a, b) => d[b] + (a ? 0 : c[b]);
    return {
      left: a.x - h(e && a.x < b.x + c.left, "left"),
      top: a.y - h(e && a.y < b.y + c.top, "top"),
      right: f + h(e && f > b.x + b.width - c.right, "right"),
      bottom: g + h(e && g > b.y + b.height - c.bottom, "bottom"),
    };
  }
  function y(a, b, c, d, e) {
    let f = [],
      h = (b) => {
        (void 0 === b || f.includes(b) || f.push(b), f.sort((b, c) => v(a, c) - v(a, b)));
      };
    for (let a of b) h(a);
    let i = !1;
    for (let b = f.shift(); void 0 !== b; b = f.shift())
      (function (a, b, c, d, e) {
        let f = a.bounds(b);
        if (!f) return !1;
        let h = (function (a, b, c, d, e, f) {
            let g = c.x,
              h = c.y,
              i = c.x + c.width,
              j = c.y + c.height,
              k = a.insets(b),
              l = { x: c.x + k.left, y: c.y + k.top };
            for (let m of a.children(b)) {
              let b = a.bounds(m);
              if (!b) continue;
              let n = w(d, m, b, l),
                o = e.get(m) ?? b,
                p = x(
                  { x: l.x + n.x, y: l.y + n.y, width: o.width, height: o.height },
                  c,
                  k,
                  f,
                  !d.has(m),
                );
              ((g = Math.min(g, p.left)),
                (h = Math.min(h, p.top)),
                (i = Math.max(i, p.right)),
                (j = Math.max(j, p.bottom)));
            }
            return { x: g, y: h, width: i - g, height: j - h };
          })(a, b, f, c, d, e),
          i = h.x - f.x,
          j = h.y - f.y;
        if (0 === i && 0 === j && h.width === f.width && h.height === f.height) return !1;
        let k = g(a, a.parent(b)) ?? { x: 0, y: 0 };
        if (
          (c.set(b, { x: h.x - k.x, y: h.y - k.y }),
          d.set(b, { width: h.width, height: h.height }),
          0 !== i || 0 !== j)
        ) {
          let d = g(a, b, f) ?? f;
          for (let e of a.children(b)) {
            let b = w(c, e, a.bounds(e), d);
            c.set(e, { x: b.x - i, y: b.y - j });
          }
        }
        return !0;
      })(a, b, c, d, e) && ((i = !0), h(a.parent(b)));
    return i;
  }
  let z = (a, b, c = []) =>
      [...a]
        .filter(([a]) => !c.includes(a))
        .map(([a, c]) => ({ id: a, x: c.x, y: c.y, ...b.get(a) })),
    A = (a, b, c) =>
      a.every((a) => b <= a.x0 + 1e-6 || b >= a.x1 - 1e-6 || c <= a.y0 + 1e-6 || c >= a.y1 - 1e-6);
  a.s([
    "L",
    0,
    function (a = {}) {
      return e(
        (b, c) => {
          let d = a.size ?? c.gridSize,
            e = i(c.query, b);
          return e && d > 0
            ? j(b, Math.round(e.x / d) * d - e.x, Math.round(e.y / d) * d - e.y)
            : b;
        },
        (b, c) => {
          let d = a.size ?? c.gridSize;
          if (!(d > 0)) return b;
          let e = c.fromCenter ? d / 2 : d;
          return f(b, c, (a, b, c, f) => {
            let g = Math.round(b / d) * d,
              h = f > 0 ? Math.ceil((c + e) / d - 1e-6) * d : Math.floor((c - e) / d + 1e-6) * d;
            return f > 0 ? Math.max(g, h) : Math.min(g, h);
          });
        },
      );
    },
    "O",
    0,
    function (a = {}) {
      return (b, c) => {
        let d,
          { query: e, ids: g, start: h } = c,
          [i] = g;
        if (1 !== g.length || void 0 === i) return b;
        let j = e.insets(i),
          k = u(a.padding);
        for (let a of e.children(i)) {
          let b = e.bounds(a);
          if (!b) continue;
          let c = x(b, h, j, k, !0);
          d = d
            ? {
                left: Math.min(d.left, c.left),
                top: Math.min(d.top, c.top),
                right: Math.max(d.right, c.right),
                bottom: Math.max(d.bottom, c.bottom),
              }
            : c;
        }
        if (!d) return b;
        let l = d;
        return f(
          b,
          c,
          (a, b, c, d) => {
            let e = "x" === a ? l.left : l.top,
              f = "x" === a ? l.right : l.bottom,
              g = h[a] + (d > 0 ? h["x" === a ? "width" : "height"] : 0);
            return d > 0 ? Math.max(b, Math.min(f, g)) : Math.min(b, Math.max(e, g));
          },
          Math.max,
        );
      };
    },
    "S",
    0,
    function (a = {}) {
      return (b, c) => {
        let { query: d } = c,
          e = u(a.padding),
          f = new Set(b.map((a) => a.id)),
          g = -1 / 0,
          i = 1 / 0,
          k = -1 / 0,
          l = 1 / 0;
        for (let a of b) {
          let b = d.parent(a.id);
          if (void 0 === b || t(d, a.id, f)) continue;
          let c = d.bounds(b),
            j = h(d, a);
          if (!c || !j) continue;
          let m = (function (a, b, c) {
            let d = a.insets(b);
            return {
              top: d.top + c.top,
              right: d.right + c.right,
              bottom: d.bottom + c.bottom,
              left: d.left + c.left,
            };
          })(d, b, e);
          ((g = Math.max(g, c.x + m.left - j.x)),
            (i = Math.min(i, c.x + c.width - m.right - j.x - j.width)),
            (k = Math.max(k, c.y + m.top - j.y)),
            (l = Math.min(l, c.y + c.height - m.bottom - j.y - j.height)));
        }
        return -1 / 0 === g ? b : j(b, s(g, i), s(k, l));
      };
    },
    "W",
    0,
    function (a = {}) {
      return e(
        (b, c) => {
          let { query: d } = c,
            e = i(d, b);
          if (!e) return b;
          let f = o(
              d,
              c.visible,
              b.map((a) => a.id),
            ),
            g = 0,
            h = 0;
          if ("pointer" === c.reason) {
            let j = (a.threshold ?? 4) / c.zoom,
              m = f.map((a) => k(a.x, a.width)),
              n = f.map((a) => k(a.y, a.height)),
              o =
                i(
                  d,
                  (function (a, b) {
                    if (0 === b.length) return [...a];
                    let c = new Map(b.map((a) => [a.id, a]));
                    return a.map((a) => c.get(a.id) ?? a);
                  })(b, c.proposed),
                ) ?? e,
              p = l(k(o.x, o.width), m, j),
              q = l(k(o.y, o.height), n, j);
            ((g = null === p ? (l(k(e.x, e.width), m, j) ?? 0) : o.x + p - e.x),
              (h = null === q ? (l(k(e.y, e.height), n, j) ?? 0) : o.y + q - e.y));
          }
          return (p({ ...e, x: e.x + g, y: e.y + h }, f, c.guide), j(b, g, h));
        },
        (b, c) => {
          let d = o(c.query, c.visible, c.ids),
            e = b;
          if ("pointer" === c.reason) {
            let g = (a.threshold ?? 4) / c.zoom,
              h = d.map((a) => k(a.x, a.width)),
              i = d.map((a) => k(a.y, a.height)),
              { proposed: j } = c;
            e = f(
              b,
              c,
              (a, b, c, d) => {
                let e = "x" === a ? h : i,
                  f = "x" === a ? j.width : j.height,
                  k = j[a] + (d > 0 ? f : 0),
                  m = l([k], e, g);
                return null !== m ? k + m : b + (l([b], e, g) ?? 0);
              },
              (a, b, c) => {
                let d = [a, b].filter((a) => Math.abs(a - c) > 1e-6);
                return d.reduce((a, b) => (Math.abs(b - c) < Math.abs(a - c) ? b : a), d[0] ?? c);
              },
            );
          }
          return (p(e, d, c.guide), e);
        },
      );
    },
    "a",
    0,
    function (a = {}) {
      return (b, c) => {
        let { query: d } = c,
          e = Math.max(0, a.gap ?? 0),
          f = new Set(b.map((a) => a.id)),
          g = new Map(c.start.map((a) => [a.id, a])),
          k = i(d, b);
        if (!k) return b;
        let l = Math.max(k.width, k.height) + 2 * e,
          n = (function (a, b, c, d) {
            let e = [];
            for (let f of a.nodesIn(b)) {
              if (m(a, f, c)) continue;
              let b = a.bounds(f);
              b && e.push({ id: f, box: r(b, d) });
            }
            return e;
          })(d, r(k, l + e), f, e),
          o = (function (a, b) {
            if (A(a, 0, 0)) return { x: 0, y: 0 };
            let c = [0, ...a.flatMap((a) => [a.x0, a.x1])].filter((a) => Math.abs(a) <= b),
              d = [0, ...a.flatMap((a) => [a.y0, a.y1])].filter((a) => Math.abs(a) <= b),
              e = null,
              f = 1 / 0;
            for (let b of c)
              for (let c of d) {
                let d = Math.hypot(b, c);
                d < f && A(a, b, c) && ((e = { x: b, y: c }), (f = d));
              }
            return e;
          })(
            b
              .filter((a) => !t(d, a.id, f))
              .flatMap((a) =>
                (function (a, b, c, d) {
                  let e = h(a, b);
                  if (!e) return [];
                  let f = c ? h(a, c) : void 0,
                    g = [];
                  for (let { id: c, box: h } of d)
                    !m(a, b.id, new Set([c])) &&
                      ((f && q(f, h)) ||
                        g.push({
                          x0: h.x - e.x - e.width,
                          x1: h.x + h.width - e.x,
                          y0: h.y - e.y - e.height,
                          y1: h.y + h.height - e.y,
                        }));
                  return g;
                })(d, a, g.get(a.id), n),
              ),
            l,
          );
        return o ? j(b, o.x, o.y) : c.start.length > 0 ? c.start.map((a) => ({ ...a })) : b;
      };
    },
    "k",
    0,
    function (a = {}) {
      let b = u(a.padding);
      return function (a, c) {
        if (Array.isArray(a)) {
          let { query: d } = c,
            e = new Map(),
            f = new Map(),
            g = new Set(a.map((a) => a.id));
          for (let b of a) e.set(b.id, { x: b.x, y: b.y });
          let h = a.filter((a) => !t(d, a.id, g)).map((a) => d.parent(a.id));
          return y(d, h, e, f, b) ? z(e, f) : a;
        }
        return (function (a, b, c) {
          let { query: d, ids: e, start: f } = b,
            h = new Map(),
            i = new Map(),
            j = f.width > 0 ? a.width / f.width : 1,
            k = f.height > 0 ? a.height / f.height : 1;
          for (let b of e) {
            let c = d.bounds(b),
              l = d.parent(b),
              m = void 0 === l ? void 0 : g(d, l);
            if (!c || !m) continue;
            let n =
              1 === e.length
                ? a
                : {
                    x: a.x + (c.x - f.x) * j,
                    y: a.y + (c.y - f.y) * k,
                    width: c.width * j,
                    height: c.height * k,
                  };
            (h.set(b, { x: n.x - m.x, y: n.y - m.y }),
              i.set(b, { width: n.width, height: n.height }));
          }
          let l = e.map((a) => d.parent(a));
          return y(d, l, h, i, c) ? { box: a, changes: z(h, i, e) } : a;
        })(a, c, b);
      };
    },
    "n",
    0,
    function () {
      return (a, c) => {
        let { query: d } = c,
          e = new Set(a.map((a) => a.id));
        return a.map((a) => {
          let c = d.parent(a.id);
          if (void 0 === c || t(d, a.id, e)) return a;
          let f = d.bounds(c),
            g = h(d, a);
          if (!f || !g) return a;
          let i = { x: f.x + f.width / 2, y: f.y + f.height / 2 },
            j = { x: g.x + g.width / 2, y: g.y + g.height / 2 },
            k = (0, b.j)(d.shape(c)).intersect(f, i, j);
          return k ? { id: a.id, x: a.x + k.x - j.x, y: a.y + k.y - j.y } : a;
        });
      };
    },
  ]);
};
