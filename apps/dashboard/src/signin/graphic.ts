import geoDesktop from './geo-desktop.json';
import geoPhone from './geo-phone.json';

const NS = 'http://www.w3.org/2000/svg';
const INK = 'var(--hb-ink)';
const ORANGE = 'var(--hb-orange)';
const MUTED = 'var(--hb-muted)';

type Point = [number, number];

type GeoContour = { kind: string; d: string };
type GeoFlow = { d: string; pts: number[][] };
type Geo = { contours: GeoContour[]; flow: GeoFlow[] };

type Crop = { x: number; y: number; w: number; h: number };

type GraphicLayout = {
  w: number;
  h: number;
  map: { x: number; y: number; w: number; h: number };
  period: number;
  coastW: number;
  coastOp: number;
  flowW: number;
  flowOp: number;
  wakeLen: number;
  traceSoftW: number;
  traceMidW: number;
  traceLeadW: number;
  traceLen: number;
  still: number;
  flowColor: string;
  flowDash: string;
  coastColor: string;
  outOp: number;
  retOp: number;
  outHaloOp: number;
  retHaloOp: number;
  traceOp: number;
};

type Line = { pts: Point[]; cum: number[]; len: number };
type PathObj = { pts: Point[]; cum: number[]; len: number };

const DESKTOP: GraphicLayout = {
  w: 521,
  h: 556,
  map: { x: 10, y: 300, w: 500, h: 189.7 },
  period: 8,
  coastW: 0.85,
  coastOp: 0.26,
  flowW: 0.8,
  flowOp: 0.42,
  wakeLen: 62,
  traceSoftW: 0.9,
  traceMidW: 1.5,
  traceLeadW: 2.05,
  traceLen: 140,
  still: 3.5,
  flowColor: MUTED,
  flowDash: '5 6',
  coastColor: MUTED,
  outOp: 0.62,
  retOp: 0.74,
  outHaloOp: 0.06,
  retHaloOp: 0.1,
  traceOp: 0.7,
};

const PHONE: GraphicLayout = {
  w: 358,
  h: 250,
  map: { x: 8, y: 112, w: 342, h: 129.7 },
  period: 8,
  coastW: 0.75,
  coastOp: 0.26,
  flowW: 0.7,
  flowOp: 0.42,
  wakeLen: 42,
  traceSoftW: 0.78,
  traceMidW: 1.25,
  traceLeadW: 1.7,
  traceLen: 96,
  still: 3.5,
  flowColor: MUTED,
  flowDash: '3.5 4.5',
  coastColor: MUTED,
  outOp: 0.62,
  retOp: 0.74,
  outHaloOp: 0.06,
  retHaloOp: 0.1,
  traceOp: 0.7,
};

const CROP_DESKTOP: Crop = { x: -14, y: 262, w: 544, h: 236 };
const CROP_PHONE: Crop = { x: -16, y: 94, w: 388, h: 156 };

const GEO = {
  desktop: geoDesktop as Geo,
  phone: geoPhone as Geo,
};

function el(
  name: string,
  attrs: Record<string, string | number> = {},
  parent?: Element,
): SVGElement {
  const node = document.createElementNS(NS, name);
  for (const [key, value] of Object.entries(attrs)) {
    node.setAttribute(key, String(value));
  }
  if (parent) parent.appendChild(node);
  return node;
}

function clamp(v: number, a = 0, b = 1): number {
  return Math.min(b, Math.max(a, v));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function mod(a: number, n: number): number {
  return ((a % n) + n) % n;
}

function smooth(t: number): number {
  t = clamp(t);
  return t * t * (3 - 2 * t);
}

function easeOutPow(t: number, p = 2.15): number {
  return 1 - Math.pow(1 - clamp(t), p);
}

function easeInOutPow(t: number, p = 1.9): number {
  t = clamp(t);
  return t < 0.5
    ? 0.5 * Math.pow(2 * t, p)
    : 1 - 0.5 * Math.pow(2 * (1 - t), p);
}

function sinceWrap(t: number, t0: number, T: number): number {
  return mod(t - t0, T);
}

const LON0 = -168;
const LON1 = 180;
const LAT0 = 76;
const LAT1 = -56;

function projFlat(map: GraphicLayout['map']) {
  return (lon: number, lat: number): Point => [
    map.x + ((lon - LON0) / (LON1 - LON0)) * map.w,
    map.y + ((LAT0 - lat) / (LAT0 - LAT1)) * map.h,
  ];
}

function asPoints(pts: number[][]): Point[] {
  return pts.map((pt) => [pt[0] ?? 0, pt[1] ?? 0]);
}

function polyLen(pts: Point[]): number[] {
  const cum = [0];
  for (let i = 1; i < pts.length; i++) {
    const prev = pts[i - 1];
    const cur = pts[i];
    if (!prev || !cur) continue;
    cum.push(
      (cum[i - 1] ?? 0) + Math.hypot(cur[0] - prev[0], cur[1] - prev[1]),
    );
  }
  return cum;
}

function polyAt(
  pts: Point[],
  cum: number[],
  s: number,
): { p: Point; a: number; i: number } {
  const total = cum[cum.length - 1] ?? 0;
  s = clamp(s, 0, total);
  let i = 1;
  while (i < cum.length - 1 && (cum[i] ?? 0) < s) i++;
  const prevCum = cum[i - 1] ?? 0;
  const curCum = cum[i] ?? prevCum;
  const seg = curCum - prevCum || 1;
  const f = (s - prevCum) / seg;
  const prev = pts[i - 1] ?? pts[0] ?? [0, 0];
  const cur = pts[i] ?? prev;
  const x = lerp(prev[0], cur[0], f);
  const y = lerp(prev[1], cur[1], f);
  const i0 = Math.max(0, i - 1);
  const i1 = Math.min(pts.length - 1, i);
  const a0 = pts[i0] ?? prev;
  const a1 = pts[i1] ?? cur;
  const a = (Math.atan2(a1[1] - a0[1], a1[0] - a0[0]) * 180) / Math.PI;
  return { p: [x, y], a, i };
}

type CubicPoints = readonly [Point, Point, Point, Point];

function polySeg({
  pts,
  cum,
  s0,
  s1,
}: {
  pts: Point[];
  cum: number[];
  s0: number;
  s1: number;
}): string {
  if (Math.abs(s1 - s0) < 0.3) return '';
  const forward = s1 >= s0;
  const a = forward ? s0 : s1;
  const b = forward ? s1 : s0;
  const out: Point[] = [polyAt(pts, cum, a).p];
  for (let i = 0; i < pts.length; i++) {
    const at = cum[i] ?? 0;
    const point = pts[i];
    if (point && at > a && at < b) out.push(point);
  }
  out.push(polyAt(pts, cum, b).p);
  if (!forward) out.reverse();
  return (
    'M' + out.map((p) => p[0].toFixed(2) + ' ' + p[1].toFixed(2)).join(' L')
  );
}

function cubicBez([p0, p1, p2, p3]: CubicPoints, t: number): Point {
  const u = 1 - t;
  const tt = t * t;
  const uu = u * u;
  return [
    uu * u * p0[0] + 3 * uu * t * p1[0] + 3 * u * tt * p2[0] + tt * t * p3[0],
    uu * u * p0[1] + 3 * uu * t * p1[1] + 3 * u * tt * p2[1] + tt * t * p3[1],
  ];
}

function sampleCubic(points: CubicPoints, steps = 32): Point[] {
  const pts: Point[] = [];
  for (let i = 0; i <= steps; i++) pts.push(cubicBez(points, i / steps));
  return pts;
}

function catmullPts(ctrl: Point[], stepsPerSeg = 24): Point[] {
  const pts: Point[] = [];
  const n = ctrl.length - 1;
  for (let seg = 0; seg < n; seg++) {
    const p1 = ctrl[seg];
    const p2 = ctrl[seg + 1];
    if (!p1 || !p2) continue;
    const p0 = ctrl[Math.max(0, seg - 1)] ?? p1;
    const p3 = ctrl[Math.min(n, seg + 2)] ?? p2;
    const m = seg === n - 1 ? stepsPerSeg : stepsPerSeg - 1;
    for (let k = 0; k <= m; k++) {
      const t = k / stepsPerSeg;
      const t2 = t * t;
      const t3 = t2 * t;
      const cr = ([a, b, c, d]: readonly [number, number, number, number]) =>
        0.5 *
        (2 * b +
          (-a + c) * t +
          (2 * a - 5 * b + 4 * c - d) * t2 +
          (-a + 3 * b - 3 * c + d) * t3);
      pts.push([
        cr([p0[0], p1[0], p2[0], p3[0]]),
        cr([p0[1], p1[1], p2[1], p3[1]]),
      ]);
    }
  }
  return pts;
}

function buildMap({
  svg,
  L,
  clipId,
  geo,
}: {
  svg: SVGElement;
  L: GraphicLayout;
  clipId: string;
  geo: Geo;
}) {
  const defs = el('defs', {}, svg);
  const cp = el('clipPath', { id: clipId }, defs);
  el(
    'rect',
    {
      x: (L.map.x - 10).toFixed(1),
      y: 0,
      width: (L.map.w + 20).toFixed(1),
      height: L.h,
    },
    cp,
  );

  const gMap = el('g', { 'clip-path': 'url(#' + clipId + ')' }, svg);
  const gCoast = el('g', {}, gMap);
  for (const contour of geo.contours) {
    if (contour.kind === 'coast') {
      el(
        'path',
        {
          d: contour.d,
          fill: 'none',
          stroke: L.coastColor,
          'stroke-width': L.coastW,
          'stroke-opacity': L.coastOp,
          'stroke-linejoin': 'round',
        },
        gCoast,
      );
    }
  }

  const gFlow = el('g', {}, gMap);
  const lines: Line[] = geo.flow.map((flow) => {
    const pts = asPoints(flow.pts);
    const cum = polyLen(pts);
    const path = el(
      'path',
      {
        d: flow.d,
        fill: 'none',
        stroke: L.flowColor,
        'stroke-width': L.flowW,
        'stroke-linecap': 'butt',
        opacity: L.flowOp,
      },
      gFlow,
    );
    path.setAttribute('stroke-dasharray', L.flowDash);
    return { pts, cum, len: cum[cum.length - 1] ?? 0 };
  });

  return { gMap, lines };
}

function sAtX(ln: Line, xx: number): number {
  let bi = 0;
  let bd = 1e9;
  for (let k = 0; k < ln.pts.length; k++) {
    const d = Math.abs((ln.pts[k]?.[0] ?? 0) - xx);
    if (d < bd) {
      bd = d;
      bi = k;
    }
  }
  return ln.cum[bi] ?? 0;
}

function yAtX(ln: Line, xx: number): number {
  return polyAt(ln.pts, ln.cum, sAtX(ln, xx)).p[1];
}

function pickLineIdx(lines: Line[], x: number, y: number): number {
  let best = 0;
  let bd = 1e9;
  for (let j = 0; j < lines.length; j++) {
    const line = lines[j];
    if (!line) continue;
    const dy = Math.abs(yAtX(line, x) - y);
    if (dy < bd) {
      bd = dy;
      best = j;
    }
  }
  return best;
}

function buildFlowPath({
  ln,
  srcPt,
  dstPt,
  L,
  reverseDir = false,
}: {
  ln: Line;
  srcPt: Point;
  dstPt: Point;
  L: GraphicLayout;
  reverseDir?: boolean;
}): PathObj {
  const dir = reverseDir ? -1 : 1;
  const dx = Math.abs(dstPt[0] - srcPt[0]);
  const mergeDx = clamp(dx * 0.2, L.w < 420 ? 20 : 28, L.w < 420 ? 48 : 70);
  const joinX = clamp(
    srcPt[0] + dir * mergeDx,
    L.map.x + 6,
    L.map.x + L.map.w - 6,
  );
  const sJoin = sAtX(ln, joinX);
  const sEnd = sAtX(ln, clamp(dstPt[0], L.map.x + 4, L.map.x + L.map.w - 4));
  const joinQ = polyAt(ln.pts, ln.cum, sJoin);
  const joinRad = (joinQ.a * Math.PI) / 180;

  const h1 = mergeDx * 0.54;
  const h2 = mergeDx * 0.46;
  const c1: Point = [srcPt[0] + dir * h1, lerp(srcPt[1], joinQ.p[1], 0.2)];
  const c2: Point = [
    joinQ.p[0] - Math.cos(joinRad) * h2 * dir,
    joinQ.p[1] - Math.sin(joinRad) * h2 * dir,
  ];
  const mergePts = sampleCubic([srcPt, c1, c2, joinQ.p], 16);

  const flowDist = Math.abs(sEnd - sJoin);
  const flowSteps = Math.max(18, Math.round(flowDist / 6.5));
  const flowPts: Point[] = [];
  for (let k = 1; k <= flowSteps; k++) {
    const f = k / flowSteps;
    const s = lerp(sJoin, sEnd, f);
    const q = polyAt(ln.pts, ln.cum, s).p;
    const peel = smooth((f - 0.85) / 0.15);
    flowPts.push([lerp(q[0], dstPt[0], peel), lerp(q[1], dstPt[1], peel)]);
  }

  const pts = mergePts.concat(flowPts);
  const cum = polyLen(pts);
  return { pts, cum, len: cum[cum.length - 1] ?? 0 };
}

function taperSeg({
  pts,
  cum,
  s0,
  s1,
  w0,
  w1,
}: {
  pts: Point[];
  cum: number[];
  s0: number;
  s1: number;
  w0: number;
  w1: number;
}): string {
  const span = s1 - s0;
  if (span < 0.4) return '';
  const n = Math.max(4, Math.ceil(span / 2.2));
  const left: Point[] = [];
  const right: Point[] = [];
  for (let k = 0; k <= n; k++) {
    const f = k / n;
    const sc = s0 + span * f;
    const q = polyAt(pts, cum, sc);
    const qa = polyAt(pts, cum, Math.max(0, sc - 1.2)).p;
    const qb = polyAt(pts, cum, sc + 1.2).p;
    const ang = Math.atan2(qb[1] - qa[1], qb[0] - qa[0]);
    const nx = -Math.sin(ang);
    const ny = Math.cos(ang);
    const w = (w0 + (w1 - w0) * Math.pow(f, 1.25)) / 2;
    left.push([q.p[0] + nx * w, q.p[1] + ny * w]);
    right.push([q.p[0] - nx * w, q.p[1] - ny * w]);
  }
  right.reverse();
  return (
    'M' +
    left
      .concat(right)
      .map((p) => p[0].toFixed(2) + ' ' + p[1].toFixed(2))
      .join(' L') +
    ' Z'
  );
}

function createStreak({
  gLayer,
  pathObj,
  cfg,
  L,
}: {
  gLayer: Element;
  pathObj: PathObj;
  cfg: {
    t0: number;
    dur: number;
    orange: boolean;
    isReturn: boolean;
    easePow: number;
  };
  L: GraphicLayout;
}) {
  const color = cfg.orange ? ORANGE : INK;
  const halo = el('path', { fill: color, stroke: 'none', opacity: 0 }, gLayer);
  const body = el('path', { fill: color, stroke: 'none', opacity: 0 }, gLayer);
  const dur = cfg.dur;
  const easeP = cfg.easePow;

  function hide() {
    halo.setAttribute('opacity', '0');
    body.setAttribute('opacity', '0');
  }

  function update(t: number, T: number) {
    const lt = sinceWrap(t, cfg.t0, T);
    if (lt < 0 || lt >= dur) {
      hide();
      return;
    }

    const u = lt / dur;
    const prog = easeOutPow(u, easeP);
    const sNow = prog * pathObj.len;

    const du = 0.015;
    const progPrev = easeOutPow(Math.max(0, u - du), easeP);
    const speedNorm = clamp((prog - progPrev) / du / 1.85, 0.3, 1.35);

    const env = smooth(u / 0.06) * (1 - smooth((u - 0.86) / 0.14));

    const baseWake = L.wakeLen * (cfg.isReturn ? 0.92 : 1);
    const sTail = Math.max(0, sNow - baseWake * speedNorm);
    const grow = clamp(sNow / (baseWake * 0.35), 0, 1);
    const wHead = 1.9 * (cfg.isReturn ? 0.92 : 1) * lerp(0.55, 1, grow);
    const wTail = 0.22;

    body.setAttribute(
      'd',
      taperSeg({
        pts: pathObj.pts,
        cum: pathObj.cum,
        s0: sTail,
        s1: sNow,
        w0: wTail,
        w1: wHead,
      }),
    );
    halo.setAttribute(
      'd',
      taperSeg({
        pts: pathObj.pts,
        cum: pathObj.cum,
        s0: sTail,
        s1: sNow,
        w0: wTail + 0.5,
        w1: wHead + 1.1,
      }),
    );
    body.setAttribute(
      'opacity',
      (env * (cfg.orange ? L.retOp : L.outOp)).toFixed(3),
    );
    halo.setAttribute(
      'opacity',
      (env * (cfg.orange ? L.retHaloOp : L.outHaloOp)).toFixed(3),
    );
  }

  return { update };
}

function createExchangePair({
  gPieces,
  lines,
  srcPt,
  dstPt,
  returnPt,
  cfg,
  L,
  T,
}: {
  gPieces: Element;
  lines: Line[];
  srcPt: Point;
  dstPt: Point;
  returnPt: Point;
  cfg: { t0: number; outDur: number; retDur: number; retDelay: number };
  L: GraphicLayout;
  T: number;
}) {
  const outIdx = pickLineIdx(lines, dstPt[0], dstPt[1]);
  const retOffset = outIdx < lines.length - 1 ? 1 : -1;
  const retIdx = clamp(outIdx + retOffset, 0, lines.length - 1);
  const outLine = lines[outIdx] ?? lines[0];
  if (!outLine) throw new Error('exchange pair requires at least one line');
  const retLine = lines[retIdx] ?? outLine;
  const alignedRet: Point = [returnPt[0], yAtX(retLine, returnPt[0])];

  const outPath = buildFlowPath({
    ln: outLine,
    srcPt,
    dstPt,
    L,
    reverseDir: false,
  });
  const retPath = buildFlowPath({
    ln: retLine,
    srcPt: dstPt,
    dstPt: alignedRet,
    L,
    reverseDir: true,
  });

  const outStreak = createStreak({
    gLayer: gPieces,
    pathObj: outPath,
    cfg: {
      t0: mod(cfg.t0, T),
      dur: cfg.outDur,
      orange: false,
      isReturn: false,
      easePow: 2,
    },
    L,
  });
  const retStreak = createStreak({
    gLayer: gPieces,
    pathObj: retPath,
    cfg: {
      t0: mod(cfg.t0 + cfg.outDur + cfg.retDelay, T),
      dur: cfg.retDur,
      orange: true,
      isReturn: true,
      easePow: 1.85,
    },
    L,
  });

  return {
    update(t: number) {
      outStreak.update(t, T);
      retStreak.update(t, T);
    },
  };
}

function buildGraphic({
  svg,
  L,
  clipId,
  geo,
}: {
  svg: SVGElement;
  L: GraphicLayout;
  clipId: string;
  geo: Geo;
}) {
  const T = L.period;
  const { gMap, lines } = buildMap({ svg, L, clipId, geo });
  const P = projFlat(L.map);
  const mx = L.map.x;
  const my = L.map.y;
  const mw = L.map.w;
  const mh = L.map.h;

  const traces = [
    {
      t0: 0,
      dur: 4.4,
      pts: catmullPts(
        [
          [mx - 14, my + mh * 0.2],
          [mx + mw * 0.16, my + mh * 0.06],
          [mx + mw * 0.4, my + mh * 0.3],
          [mx + mw * 0.66, my + mh * 0.1],
          [mx + mw * 0.88, my + mh * 0.24],
          [mx + mw + 16, my + mh * 0.14],
        ],
        28,
      ),
      exchanges: [
        { u: 0.14, lon: 18, lat: 50, outDur: 2.25, retDur: 1.95 },
        { u: 0.2, lon: 22, lat: 6, outDur: 2.35, retDur: 2 },
        { u: 0.4, lon: 79, lat: 21, outDur: 2.15, retDur: 2.15 },
        { u: 0.46, lon: 118, lat: 36, outDur: 2.25, retDur: 2.25 },
        { u: 0.3, lon: 50, lat: 30, outDur: 2.25, retDur: 2.05 },
        { u: 0.56, lon: 140, lat: 45, outDur: 2.25, retDur: 2.15 },
      ],
    },
    {
      t0: 4,
      dur: 4.4,
      pts: catmullPts(
        [
          [mx - 14, my + mh * 0.56],
          [mx + mw * 0.18, my + mh * 0.38],
          [mx + mw * 0.46, my + mh * 0.66],
          [mx + mw * 0.7, my + mh * 0.42],
          [mx + mw * 0.9, my + mh * 0.58],
          [mx + mw + 16, my + mh * 0.46],
        ],
        28,
      ),
      exchanges: [
        { u: 0.14, lon: 24, lat: -18, outDur: 2.35, retDur: 2.05 },
        { u: 0.2, lon: 34, lat: 44, outDur: 2.35, retDur: 2 },
        { u: 0.42, lon: 102, lat: 14, outDur: 2.2, retDur: 2.15 },
        { u: 0.48, lon: 138, lat: -25, outDur: 2.3, retDur: 2.25 },
        { u: 0.3, lon: 62, lat: -30, outDur: 2.3, retDur: 2.05 },
        { u: 0.57, lon: 112, lat: -8, outDur: 2.25, retDur: 2.15 },
      ],
    },
  ];

  const gTrace = el('g', {}, gMap);
  const gPieces = el('g', {}, gMap);
  const exchangeCount = traces.reduce((n, tr) => n + tr.exchanges.length, 0);
  let exchangeStart = 0;

  const traceObjs = traces.map((tr) => {
    const cum = polyLen(tr.pts);
    const len = cum[cum.length - 1] ?? 0;
    const tailSoft = el(
      'path',
      {
        fill: 'none',
        stroke: INK,
        'stroke-width': L.traceSoftW,
        'stroke-linecap': 'butt',
        opacity: 0,
      },
      gTrace,
    );
    const tailMid = el(
      'path',
      {
        fill: 'none',
        stroke: INK,
        'stroke-width': L.traceMidW,
        'stroke-linecap': 'butt',
        opacity: 0,
      },
      gTrace,
    );
    const tailLead = el(
      'path',
      {
        fill: 'none',
        stroke: INK,
        'stroke-width': L.traceLeadW,
        'stroke-linecap': 'butt',
        opacity: 0,
      },
      gTrace,
    );

    const progOf = (u: number) => easeInOutPow(u, 1.3);
    const ordered = [...tr.exchanges].sort((a, b) => a.u - b.u);
    const pairs = ordered.map((ex) => {
      const start = (exchangeStart++ * T) / exchangeCount;
      const sRel = progOf(ex.u) * len;
      const q = polyAt(tr.pts, cum, sRel);
      const dst = P(ex.lon, ex.lat);
      const retPt: Point = [mx + 4, dst[1]];
      return createExchangePair({
        gPieces,
        lines,
        srcPt: q.p,
        dstPt: dst,
        returnPt: retPt,
        cfg: {
          t0: mod(start, T),
          outDur: ex.outDur,
          retDur: ex.retDur,
          retDelay: 0,
        },
        L,
        T,
      });
    });

    return { tr, cum, len, tailSoft, tailMid, tailLead, progOf, pairs };
  });

  function update(t: number) {
    for (const to of traceObjs) {
      for (const pair of to.pairs) pair.update(t);
      const lt = sinceWrap(t, to.tr.t0, T);
      if (lt < 0 || lt > to.tr.dur) {
        to.tailSoft.setAttribute('opacity', '0');
        to.tailMid.setAttribute('opacity', '0');
        to.tailLead.setAttribute('opacity', '0');
        continue;
      }
      const u = lt / to.tr.dur;
      const sNow = to.progOf(u) * to.len;
      const env = smooth(u / 0.1) * (1 - smooth((u - 0.86) / 0.14));

      const softLen = L.traceLen;
      const midLen = softLen * 0.42;
      const leadLen = softLen * 0.14;

      to.tailSoft.setAttribute(
        'd',
        polySeg({
          pts: to.tr.pts,
          cum: to.cum,
          s0: Math.max(0, sNow - softLen),
          s1: sNow,
        }),
      );
      to.tailMid.setAttribute(
        'd',
        polySeg({
          pts: to.tr.pts,
          cum: to.cum,
          s0: Math.max(0, sNow - midLen),
          s1: sNow,
        }),
      );
      to.tailLead.setAttribute(
        'd',
        polySeg({
          pts: to.tr.pts,
          cum: to.cum,
          s0: Math.max(0, sNow - leadLen),
          s1: sNow,
        }),
      );

      to.tailSoft.setAttribute('opacity', (env * 0.24 * L.traceOp).toFixed(3));
      to.tailMid.setAttribute('opacity', (env * 0.56 * L.traceOp).toFixed(3));
      to.tailLead.setAttribute('opacity', (env * 0.9 * L.traceOp).toFixed(3));
    }
  }

  return { update, period: T, still: L.still };
}

/** Draw the decorative world-map graphic and return a disposer. */
export function mountSignInGraphic(
  host: HTMLElement,
  phone: boolean,
  clipId: string,
): { update: (t: number) => void; dispose: () => void } {
  const L = phone ? PHONE : DESKTOP;
  const crop = phone ? CROP_PHONE : CROP_DESKTOP;
  const geo = phone ? GEO.phone : GEO.desktop;

  host.replaceChildren();
  host.style.aspectRatio = `${crop.w} / ${crop.h}`;

  const svg = el('svg', {
    viewBox: `${crop.x} ${crop.y} ${crop.w} ${crop.h}`,
    width: '100%',
    height: '100%',
    preserveAspectRatio: 'xMidYMid meet',
    'aria-hidden': 'true',
    focusable: 'false',
  }) as SVGSVGElement;
  host.appendChild(svg);

  const graphic = buildGraphic({ svg, L, clipId, geo });
  graphic.update(L.still);

  return {
    update: graphic.update,
    dispose() {
      host.replaceChildren();
    },
  };
}
