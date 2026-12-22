// Ported from diagram-ui's docs-site bundle (module 80391). See README.md.
import { pointAdd, pointDistance, pointScale, pointSub } from "../motion/path-geometry"
import { SHAPES_INSIDE_BOUNDS, sideAlignedEnd } from "./edge-ends"
import { resolveEdgeEnds } from "./edge-route"
import { ROUTE_EPSILON, axisDirection, orthogonalRouteCost, pickOrthogonalRoute, shrinkRect, simplifyRoute, smoothStepStub, turnCost, uniqueCoords } from "./orthogonal-route"

// Only the two ResolvedEnds (point + normal) of an edge, side-aligned for smoothStep; used for end transitions
export function resolveEdgeEndPoints(a, b, c, d = {}, e = {}) {
  let {
    a: f,
    b: g
  } = resolveEdgeEnds(a, b, c, undefined, d, e);
  return "smoothStep" !== a.type ? {
    from: f.end,
    to: g.end
  } : {
    from: sideAlignedEnd(f).end,
    to: sideAlignedEnd(g).end
  };
}
// smoothStep router: ends, pull distances for shapes inside their box, then the orthogonal route through given points or the automatic one (candidate corridors scored by bends, crossings and length)
export function routeSmoothStep(a, b, c, d, e, f, g, h = {
  start: false,
  end: false
}) {
  let i = sideAlignedEnd(b),
    j = sideAlignedEnd(c),
    k = a.radius ?? 8,
    l = e + f + g.start + g.end,
    [m, n] = d.length > 0 ? [0, 0] : function (a, b, c) {
      let d = ({
          node: {
            bounds: a,
            shape: b
          },
          end: {
            point: c,
            normal: d
          }
        }) => {
          if (!SHAPES_INSIDE_BOUNDS.has(b.kind)) return 0;
          let e = axisDirection(d),
            f = {
              x: a.x + a.width,
              y: a.y + a.height
            },
            g = e.x > 0 ? f.x - c.x : c.x - a.x,
            h = e.y > 0 ? f.y - c.y : c.y - a.y;
          return Math.max(0, e.x ? g : h);
        },
        [e, f] = [d(a), d(b)],
        [g, h] = [axisDirection(a.end.normal), axisDirection(b.end.normal)],
        i = (b.end.point.x - a.end.point.x) * g.x + (b.end.point.y - a.end.point.y) * g.y - c;
      return g.x + h.x === 0 && g.y + h.y === 0 && i > 0 && e + f > i ? [0, 0] : [e, f];
    }(i, j, l),
    o = {
      offset: a.offset ?? 16,
      startPull: e,
      endPull: f,
      startExtra: g.start + m,
      endExtra: g.end + n,
      boxes: [i.node.bounds, j.node.bounds],
      cross: h
    },
    p = d.length > 0 ? function (a, b, c, d) {
      let e = axisDirection(a.normal),
        f = axisDirection(b.normal),
        g = Math.max(0, d.offset),
        {
          startExtra: h = 0,
          endExtra: i = 0,
          startPull: j,
          endPull: k
        } = d,
        l = Math.max(1, g),
        m = d.cross,
        n = smoothStepStub(a.point, e, j, h, g, c[0], m?.start),
        o = smoothStepStub(b.point, f, k, i, g, c.at(-1), m?.end),
        {
          line: p,
          end: q,
          back: r
        } = n,
        {
          line: s,
          end: t,
          back: u
        } = o,
        v = Math.max(g, 2 * d.radius),
        w = d.boxes.map(a => shrinkRect(a, 0.5)),
        x = [q, ...c];
      u || x.push(t);
      let y = c[0],
        z = [r ? {
          dir: pointScale(e, -1),
          score: pointDistance(q, y),
          route: [p, q, y]
        } : {
          dir: e,
          score: 0,
          route: [p, q]
        }];
      for (let a = r ? 2 : 1; a < x.length; a++) {
        let b = 1 === a && pointDistance(p, q) - h < ROUTE_EPSILON ? 1e12 : l,
          c = x[a - 1],
          e = x[a],
          i = a !== x.length - 1 || u ? null : pointScale(f, -1),
          j = new Map();
        for (let a of z) {
          let f = function (a, b, c, d) {
            if (Math.abs(a.x - b.x) >= ROUTE_EPSILON && Math.abs(a.y - b.y) >= ROUTE_EPSILON) return false;
            let e = pointDistance(a, b),
              f = e < ROUTE_EPSILON ? c : pointScale(pointSub(b, a), 1 / e),
              g = a => f.x * a.x + f.y * a.y > -0.5;
            return g(c) && (!d || g(d));
          }(c, e, a.dir, i);
          for (let h of f ? [[e]] : function (a, b, c, d, e, f) {
            let g = [];
            if (Math.abs(a.x - b.x) < ROUTE_EPSILON || Math.abs(a.y - b.y) < ROUTE_EPSILON) g.push([b]);else {
              let d = [{
                  x: b.x,
                  y: a.y
                }, b],
                e = [{
                  x: a.x,
                  y: b.y
                }, b];
              Math.abs(c.y) > 0.5 ? g.push(e, d) : g.push(d, e);
            }
            let h = [a.x + d, a.x - d, b.x + d, b.x - d],
              i = [a.y + d, a.y - d, b.y + d, b.y - d];
            for (let a of f) h.push(a.x - e, a.x + a.width + e), i.push(a.y - e, a.y + a.height + e);
            for (let c of uniqueCoords(h)) g.push([{
              x: c,
              y: a.y
            }, {
              x: c,
              y: b.y
            }, b]);
            for (let c of uniqueCoords(i)) g.push([{
              x: a.x,
              y: c
            }, {
              x: b.x,
              y: c
            }, b]);
            return g;
          }(c, e, a.dir, v, g, d.boxes)) !function (a, b, c, d) {
            let e = b.score + d.cost + 0.001 * (c.length > 2),
              f = `${d.dir.x},${d.dir.y}`,
              g = a.get(f);
            (!g || e < g.score - ROUTE_EPSILON) && a.set(f, {
              dir: d.dir,
              score: e,
              route: [...b.route, ...c]
            });
          }(j, a, h, orthogonalRouteCost(c, a.dir, h, b, l, f ? [] : w));
        }
        z = [...j.values()];
      }
      let A = function (a, b, c, d, {
        back: e,
        bend: f,
        turn: g
      }) {
        let h = null;
        for (let i of a) {
          let a = e ? i.score + orthogonalRouteCost(b, i.dir, [c], f, f, []).cost : i.score + turnCost(i.dir, d, g);
          (!h || a < h.score - ROUTE_EPSILON) && (h = {
            ...i,
            score: a,
            route: e ? [...i.route, c] : i.route
          });
        }
        return h;
      }(z, x.at(-1), t, pointScale(f, -1), {
        back: u,
        bend: l,
        turn: pointDistance(t, s) - i < ROUTE_EPSILON ? 1e12 : l
      });
      return simplifyRoute([...(A?.route ?? [p, q, ...c, t]), s]);
    }(i.end, j.end, d, {
      ...o,
      radius: k
    }) : function (a, b, c) {
      var d, e, f, g, h, i;
      let j,
        k = axisDirection(a.normal),
        l = axisDirection(b.normal),
        m = pointAdd(a.point, pointScale(k, c.startPull)),
        n = pointAdd(b.point, pointScale(l, c.endPull)),
        o = c.startExtra ?? 0,
        p = c.endExtra ?? 0,
        q = (d = m, e = n, f = k, g = l, h = Math.max(0, c.offset), i = o + p, j = (e.x - d.x) * f.x + (e.y - d.y) * f.y, f.x + g.x !== 0 || f.y + g.y !== 0 || j <= 0 ? h : Math.min(h, Math.max(0, (j - i) / 2))),
        r = pointAdd(m, pointScale(k, q + o)),
        s = pointAdd(n, pointScale(l, q + p)),
        t = Math.min(r.x, s.x),
        u = Math.max(r.x, s.x),
        v = Math.min(r.y, s.y),
        w = Math.max(r.y, s.y);
      for (let a of c.boxes) t = Math.min(t, a.x - q), u = Math.max(u, a.x + a.width + q), v = Math.min(v, a.y - q), w = Math.max(w, a.y + a.height + q);
      let x = uniqueCoords([(r.x + s.x) / 2, r.x, s.x, u, t]),
        y = uniqueCoords([(r.y + s.y) / 2, r.y, s.y, w, v]),
        z = a => [{
          x: r.x,
          y: a
        }, {
          x: s.x,
          y: a
        }],
        A = a => [{
          x: a,
          y: r.y
        }, {
          x: a,
          y: s.y
        }],
        B = x.map(A);
      k.y && l.y && B.unshift(z((r.y + s.y) / 2));
      let C = (a, b) => [[{
          x: a,
          y: r.y
        }, {
          x: a,
          y: b
        }, {
          x: s.x,
          y: b
        }], [{
          x: r.x,
          y: b
        }, {
          x: a,
          y: b
        }, {
          x: a,
          y: s.y
        }]],
        D = k.x === l.x && k.y === l.y,
        E = [],
        [F, G] = function ([a, b]) {
          let c = (c, d) => {
            if (!a || !b) return null;
            let e = Math.min(a[c] + a[d], b[c] + b[d]),
              f = Math.max(a[c], b[c]);
            return e < f ? (e + f) / 2 : null;
          };
          return [c("x", "width"), c("y", "height")];
        }(c.boxes);
      !k.y != !l.y ? (null !== F && B.unshift(A(F)), null !== G && B.unshift(z(G))) : D && k.x && null !== F ? E.push(...y.flatMap(a => C(F, a))) : D && k.y && null !== G && E.push(...x.flatMap(a => C(a, G))), B.push(...y.map(z));
      let H = c.boxes.map(a => shrinkRect(a, 0.5)),
        I = pickOrthogonalRoute(B, m, r, s, n, k, l, q, H);
      if (!I || I.crossings > 0) {
        let a = pickOrthogonalRoute(x.flatMap(a => y.flatMap(b => C(a, b))), m, r, s, n, k, l, q, H);
        a && (!I || a.score < I.score - ROUTE_EPSILON) && (I = a);
      }
      let J = I && pickOrthogonalRoute(E, m, r, s, n, k, l, q, H);
      return J && I && Math.abs(J.score - I.score) < ROUTE_EPSILON && (I = J), I?.route ?? simplifyRoute([m, r, {
        x: r.x,
        y: s.y
      }, s, n]);
    }(i.end, j.end, o);
  return {
    a: i,
    b: j,
    points: p
  };
}
