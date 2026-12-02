// Stacked time chart for recordings: one lane per param on a shared time axis, marks across
// all lanes. Canvas, so hour-long recordings stay smooth.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import type { Series } from "./api";
import { clock, formatValue } from "./format";

export interface Lane {
  series: Series;
  /// A second recording on the same lane (comparison), already shifted in time.
  compare?: Series;
  name: string;
  unit: string;
  /// A second parameter in the same lane (orange), with its own scale unless the units match.
  second?: { series: Series; compare?: Series; name: string; unit: string };
}

function visible(series: Series | undefined, t0: number, t1: number) {
  if (!series || series.t.length === 0) return null;
  const i0 = Math.max(0, before(series.t, t0));
  const i1 = Math.min(series.t.length - 1, before(series.t, t1) + 1);
  return i1 >= i0 ? { i0, i1 } : null;
}

interface Props {
  lanes: Lane[];
  durationMs: number;
  marks: { t: number; text: string }[];
  /// Marks of the compared recording, already shifted.
  compareMarks?: { t: number; text: string }[];
  codeTimes: number[];
  view: [number, number];
  onView(v: [number, number]): void;
  /// Render at 3× for print.
  print?: boolean;
  /// Lane height in px (default 76); the live charts use taller lanes.
  laneHeight?: number;
  /// Print each lane's visible min and max at its right edge.
  scale?: boolean;
  /// Colour of the compared line: red for a compared recording, grey for a reference.
  compareColor?: "red" | "grey";
  /// Time whose values the labels show when the cursor is not over the chart (default: right edge).
  idleAt?: number;
}

const DEFAULT_LANE_H = 76;
const AXIS_H = 26;
const MIN_SPAN = 2000;

const css = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

/// Index of the last point with t <= x.
function before(t: number[], x: number): number {
  let lo = 0, hi = t.length - 1, ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (t[mid] <= x) {
      ans = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return ans;
}

function niceStep(spanMs: number, px: number): number {
  const target = (spanMs / px) * 110;
  const steps = [100, 200, 500, 1000, 2000, 5000, 10_000, 15_000, 30_000, 60_000, 120_000, 300_000, 600_000, 1_800_000];
  return steps.find((s) => s >= target) ?? 3_600_000;
}

export function Chart({ lanes, durationMs, marks, compareMarks = [], codeTimes, view, onView, print, laneHeight, scale, compareColor = "red", idleAt }: Props) {
  const LANE_H = laneHeight ?? DEFAULT_LANE_H;
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [width, setWidth] = useState(800);
  const [hover, setHover] = useState<number | null>(null);
  const drag = useRef<{ x: number; view: [number, number] } | null>(null);
  const height = lanes.length * LANE_H + AXIS_H;
  const [t0, t1] = view;

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    setWidth(el.clientWidth);
    return () => ro.disconnect();
  }, []);

  const xOf = useCallback((t: number) => ((t - t0) / (t1 - t0)) * width, [t0, t1, width]);
  const tOf = useCallback((x: number) => t0 + (x / width) * (t1 - t0), [t0, t1, width]);

  const clamp = useCallback(
    (a: number, b: number): [number, number] => {
      const span = Math.min(Math.max(b - a, MIN_SPAN), Math.max(durationMs, MIN_SPAN));
      let s = Math.max(0, a);
      if (s + span > Math.max(durationMs, MIN_SPAN)) s = Math.max(durationMs, MIN_SPAN) - span;
      return [s, s + span];
    },
    [durationMs],
  );

  // Visible ranges per lane, computed once per view.
  const ranges = useMemo(() => {
    const span = (list: [Series | undefined, { i0: number; i1: number } | null][]) => {
      let lo = Infinity, hi = -Infinity;
      for (const [s, r] of list) {
        if (!s || !r) continue;
        for (let i = r.i0; i <= r.i1; i++) {
          lo = Math.min(lo, s.v[i]);
          hi = Math.max(hi, s.v[i]);
        }
      }
      if (!Number.isFinite(lo)) [lo, hi] = [0, 1];
      if (hi - lo < 1e-9) [lo, hi] = [lo - 1, hi + 1];
      const pad = (hi - lo) * 0.1;
      return { lo: lo - pad, hi: hi + pad };
    };
    return lanes.map(({ series, compare, unit, second }) => {
      const a = visible(series, t0, t1);
      const b = visible(compare, t0, t1);
      const c = second ? visible(second.series, t0, t1) : null;
      const d = second ? visible(second.compare, t0, t1) : null;
      const shared = second && second.unit === unit;
      const own = span(shared ? [[series, a], [compare, b], [second.series, c], [second.compare, d]] : [[series, a], [compare, b]]);
      const two = second ? (shared ? own : span([[second.series, c], [second.compare, d]])) : own;
      return { a, b, c, d, ...own, lo2: two.lo, hi2: two.hi, shared: !!shared };
    });
  }, [lanes, t0, t1]);

  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    const dpr = print ? 3 : window.devicePixelRatio || 1;
    c.width = Math.round(width * dpr);
    c.height = Math.round(height * dpr);
    const g = c.getContext("2d");
    if (!g) return;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const navy = css("--main"), red = css("--accent"), line = css("--line"), muted = css("--muted"), card = css("--card"), paper = css("--paper");
    const orange = css("--second");
    const cmpColor = compareColor === "grey" ? css("--ref") : red;
    g.clearRect(0, 0, width, height);

    // Time grid.
    const step = niceStep(t1 - t0, width);
    g.font = "12px " + css("--font-num");
    g.textBaseline = "middle";
    for (let t = Math.ceil(t0 / step) * step; t <= t1; t += step) {
      const x = Math.round(xOf(t)) + 0.5;
      g.strokeStyle = line;
      g.beginPath();
      g.moveTo(x, 0);
      g.lineTo(x, height - AXIS_H);
      g.stroke();
      g.fillStyle = muted;
      g.fillText(clock(t) + (step < 1000 ? "." + String(t % 1000).padStart(3, "0").slice(0, 1) : ""), x + 3, height - AXIS_H / 2);
    }

    lanes.forEach(({ series }, k) => {
      const y0 = k * LANE_H;
      const r = ranges[k];
      g.fillStyle = k % 2 ? paper : card;
      g.globalAlpha = 0.55;
      g.fillRect(0, y0, width, LANE_H);
      g.globalAlpha = 1;
      g.strokeStyle = line;
      g.beginPath();
      g.moveTo(0, y0 + LANE_H - 0.5);
      g.lineTo(width, y0 + LANE_H - 0.5);
      g.stroke();
      let yOf = (v: number) => y0 + 8 + (1 - (v - r.lo) / (r.hi - r.lo)) * (LANE_H - 16);

      const plot = (series: Series, r: { i0: number; i1: number } | null, color: string, widthPx: number) => {
        if (!r) return;
        g.strokeStyle = color;
        g.lineWidth = widthPx;
        g.lineJoin = "round";
        g.beginPath();
        const n = r.i1 - r.i0 + 1;
        if (n > width * 2) {
          // Min/max per pixel column.
          let col = -1, mn = 0, mx = 0;
          for (let i = r.i0; i <= r.i1; i++) {
            const x = Math.floor(xOf(series.t[i]));
            const v = series.v[i];
            if (x !== col) {
              if (col >= 0) {
                g.lineTo(col, yOf(mx));
                g.lineTo(col, yOf(mn));
              } else g.moveTo(x, yOf(v));
              col = x;
              mn = mx = v;
            } else {
              mn = Math.min(mn, v);
              mx = Math.max(mx, v);
            }
          }
          if (col >= 0) {
            g.lineTo(col, yOf(mx));
            g.lineTo(col, yOf(mn));
          }
        } else {
          for (let i = r.i0; i <= r.i1; i++) {
            const x = xOf(series.t[i]), y = yOf(series.v[i]);
            if (i === r.i0) g.moveTo(x, y);
            else g.lineTo(x, y);
          }
        }
        g.stroke();
      };
      if (lanes[k].compare) plot(lanes[k].compare as Series, r.b, cmpColor, 1.3);
      plot(series, r.a, navy, 1.6);
      const second = lanes[k].second;
      if (second) {
        const primary = yOf;
        yOf = (v: number) => y0 + 8 + (1 - (v - r.lo2) / (r.hi2 - r.lo2)) * (LANE_H - 16);
        if (second.compare) {
          g.setLineDash([5, 4]);
          plot(second.compare, r.d, cmpColor, 1.3);
          g.setLineDash([]);
        }
        plot(second.series, r.c, orange, 1.6);
        if (scale && r.c && !r.shared) {
          const pad = ((r.hi2 - r.lo2) / 1.2) * 0.1;
          g.fillStyle = orange;
          g.textAlign = "right";
          g.fillText(formatValue(second.series.id, r.hi2 - pad), width - 6, y0 + 26);
          g.fillText(formatValue(second.series.id, r.lo2 + pad), width - 6, y0 + LANE_H - 26);
          g.textAlign = "left";
        }
        yOf = primary;
      }
      g.lineWidth = 1;
      if (scale && r.a) {
        const pad = (r.hi - r.lo) / 1.2 * 0.1;
        g.fillStyle = muted;
        g.textAlign = "right";
        g.fillText(formatValue(series.id, r.hi - pad), width - 6, y0 + 12);
        g.fillText(formatValue(series.id, r.lo + pad), width - 6, y0 + LANE_H - 12);
        g.textAlign = "left";
      }
    });

    // Marks and fault code reads across all lanes.
    g.setLineDash([4, 3]);
    g.strokeStyle = red;
    for (const m of marks) {
      const x = Math.round(xOf(m.t)) + 0.5;
      if (x < 0 || x > width) continue;
      g.beginPath();
      g.moveTo(x, 0);
      g.lineTo(x, height - AXIS_H);
      g.stroke();
    }
    g.setLineDash([2, 5]);
    g.globalAlpha = 0.6;
    for (const m of compareMarks) {
      const x = Math.round(xOf(m.t)) + 0.5;
      if (x < 0 || x > width) continue;
      g.beginPath();
      g.moveTo(x, 0);
      g.lineTo(x, height - AXIS_H);
      g.stroke();
    }
    g.globalAlpha = 1;
    g.setLineDash([]);
    g.fillStyle = red;
    for (const t of codeTimes) {
      const x = xOf(t);
      if (x < 0 || x > width) continue;
      g.beginPath();
      g.moveTo(x, height - AXIS_H);
      g.lineTo(x - 5, height - 4);
      g.lineTo(x + 5, height - 4);
      g.fill();
    }

    if (hover !== null) {
      const x = Math.round(hover) + 0.5;
      g.strokeStyle = red;
      g.beginPath();
      g.moveTo(x, 0);
      g.lineTo(x, height - AXIS_H);
      g.stroke();
    }
  }, [lanes, ranges, width, height, t0, t1, hover, marks, compareMarks, codeTimes, xOf, print, LANE_H, scale, compareColor]);

  // Wheel zoom needs a non-passive listener.
  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const at = tOf(e.offsetX);
      const k = Math.exp(e.deltaY * 0.0015);
      onView(clamp(at - (at - t0) * k, at + (t1 - at) * k));
    };
    c.addEventListener("wheel", onWheel, { passive: false });
    return () => c.removeEventListener("wheel", onWheel);
  }, [tOf, t0, t1, clamp, onView]);

  const hoverT = hover === null ? null : tOf(hover);

  return (
    <div className="chart" ref={wrap}>
      <canvas
        ref={canvas}
        style={{ width, height }}
        onMouseDown={(e) => (drag.current = { x: e.nativeEvent.offsetX, view })}
        onMouseUp={() => (drag.current = null)}
        onMouseLeave={() => {
          drag.current = null;
          setHover(null);
        }}
        onMouseMove={(e) => {
          const x = e.nativeEvent.offsetX;
          setHover(x);
          if (drag.current) {
            const dt = ((drag.current.x - x) / width) * (drag.current.view[1] - drag.current.view[0]);
            onView(clamp(drag.current.view[0] + dt, drag.current.view[1] + dt));
          }
        }}
        onDoubleClick={() => onView(clamp(0, durationMs))}
      />
      {lanes.map(({ series, compare, name, unit, second }, k) => {
        const at = (s: Series | undefined) => {
          if (!s || s.t.length === 0) return undefined;
          // Without the cursor: the value at the right edge of the view.
          const i = before(s.t, hoverT ?? idleAt ?? t1);
          return i >= 0 ? s.v[i] : undefined;
        };
        return (
          <div key={series.id} className="lane-label" style={{ top: k * LANE_H + 6 }}>
            <span>{name}</span>
            <b className="num">
              {formatValue(series.id, at(series))} <small>{unit}</small>
            </b>
            {compare && (
              <b className={`num cmp ${compareColor}`}>
                {formatValue(series.id, at(compare))} <small>{unit}</small>
              </b>
            )}
            {second && (
              <>
                <span className="second-name">{second.name}</span>
                <b className="num second">
                  {formatValue(second.series.id, at(second.series))} <small>{second.unit}</small>
                </b>
                {second.compare && (
                  <b className={`num cmp ${compareColor}`}>
                    {formatValue(second.series.id, at(second.compare))} <small>{second.unit}</small>
                  </b>
                )}
              </>
            )}
          </div>
        );
      })}
      {marks.map((m, k) => {
        const x = xOf(m.t);
        if (x < 0 || x > width) return null;
        return (
          <span key={k} className="mark-label" style={{ left: x + 4, top: height - AXIS_H - 22 }}>
            {m.text}
          </span>
        );
      })}
      {hoverT !== null && (
        <span className="cursor-time num" style={{ left: Math.min(hover ?? 0, width - 60) + 4 }}>
          {clock(hoverT)}
        </span>
      )}
    </div>
  );
}
