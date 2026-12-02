// Round dials drawn after the FX35 2003 instrument cluster (owner's photos, 2026-12-02): dark face,
// orange scale, red needle, 270° sweep from bottom left to bottom right. The scales are the
// cluster's; the red zone start is read off the photo and is a picture, not a limit.

import { formatValue } from "./format";

interface Scale {
  min: number;
  max: number;
  /// Long tick.
  major: number;
  /// Every this many units the long tick gets a number.
  label: number;
  /// Medium tick (0 = none).
  mid: number;
  /// Short tick.
  minor: number;
  /// Number shown at a major tick: value / divisor.
  divisor: number;
  /// Start of the red zone, if the dial has one.
  redFrom?: number;
}

/// Tachometer: 0–8 ×1000 r/min, ticks every 250, red zone from about 6600 (photo).
export const TACH: Scale = { min: 0, max: 8000, major: 1000, label: 1000, mid: 500, minor: 250, divisor: 1000, redFrom: 6600 };
/// Speedometer in km/h: numbers every 40 and long ticks every 20 as on the cluster's km/h scale,
/// which runs to about 260 km/h (160 mph).
export const SPEEDO: Scale = { min: 0, max: 260, major: 20, label: 40, mid: 0, minor: 10, divisor: 1 };

const SWEEP = 270;
const START = -135;
const R = 100;

function angle(s: Scale, v: number) {
  const k = (Math.min(Math.max(v, s.min), s.max) - s.min) / (s.max - s.min);
  return START + SWEEP * k;
}

function polar(deg: number, r: number) {
  const a = ((deg - 90) * Math.PI) / 180;
  return [R + r * Math.cos(a), R + r * Math.sin(a)];
}

function arc(from: number, to: number, r: number) {
  const [x0, y0] = polar(from, r);
  const [x1, y1] = polar(to, r);
  const large = to - from > 180 ? 1 : 0;
  return `M ${x0} ${y0} A ${r} ${r} 0 ${large} 1 ${x1} ${y1}`;
}

interface Props {
  scale: Scale;
  /// Parameter id, for the digital readout's format.
  id: string;
  value?: number;
  /// Text in the middle of the face, e.g. "x1000r/min" or "km/h".
  label: string;
  /// Small caption under the dial.
  title: string;
  alarm?: boolean;
}

export function Gauge({ scale, id, value, label, title, alarm }: Props) {
  const ticks = [];
  for (let v = scale.min; v <= scale.max + 1e-9; v += scale.minor) {
    const major = Math.abs(v / scale.major - Math.round(v / scale.major)) < 1e-9;
    const mid = !major && scale.mid > 0 && Math.abs(v / scale.mid - Math.round(v / scale.mid)) < 1e-9;
    const a = angle(scale, v);
    const len = major ? 12 : mid ? 8 : 5;
    const red = scale.redFrom !== undefined && v >= scale.redFrom;
    const [x0, y0] = polar(a, 92);
    const [x1, y1] = polar(a, 92 - len);
    ticks.push(
      <line key={`t${v}`} x1={x0} y1={y0} x2={x1} y2={y1} className={`g-tick ${major ? "major" : ""} ${red ? "red" : ""}`} />,
    );
    const labeled = Math.abs(v / scale.label - Math.round(v / scale.label)) < 1e-9;
    if (labeled) {
      const [tx, ty] = polar(a, 68);
      ticks.push(
        <text key={`n${v}`} x={tx} y={ty} className="g-num" textAnchor="middle" dominantBaseline="central">
          {Math.round(v / scale.divisor)}
        </text>,
      );
    }
  }
  const needle = value === undefined ? scale.min : value;
  return (
    <figure className={`gauge ${alarm ? "alarm" : ""}`}>
      <svg viewBox="0 0 200 200" role="img" aria-label={`${title}: ${formatValue(id, value)}`}>
        <circle cx={R} cy={R} r={98} className="g-face" />
        <circle cx={R} cy={R} r={96} className="g-rim" />
        {scale.redFrom !== undefined && (
          <path d={arc(angle(scale, scale.redFrom), angle(scale, scale.max), 89)} className="g-red" />
        )}
        {ticks}
        <text x={R} y={R - 30} className="g-label" textAnchor="middle">
          {label}
        </text>
        <text x={R} y={R + 46} className="g-readout num" textAnchor="middle">
          {formatValue(id, value)}
        </text>
        <g className="g-needle" style={{ transform: `rotate(${angle(scale, needle)}deg)` }}>
          <line x1={R} y1={R + 14} x2={R} y2={R - 86} />
        </g>
        <circle cx={R} cy={R} r={9} className="g-hub" />
      </svg>
      <figcaption>{title}</figcaption>
    </figure>
  );
}
