import { useMemo, useRef, useState } from 'react';

/** Validated chart palette (dark surface #0b1520): teal / amber, CVD ΔE ≥ 15. */
export const SERIES = { AHA: '#2bb5a7', DBO: '#d0861c' } as const;

export interface Series {
  name: string;
  color: string;
  points: [number, number][];
  band?: [number, number, number][];
}

const fmtTick = (v: number) => {
  const a = Math.abs(v);
  if (a === 0) return '0';
  if (a >= 1e4 || a < 1e-2) return v.toExponential(0).replace('e+', 'e');
  return +v.toPrecision(3) + '';
};

export function LineChart({ series, logY = true, height = 160, xLabel = 'objective evaluations', yLabel = 'best-so-far f', markerX, compact = false }: {
  series: Series[]; logY?: boolean; height?: number; xLabel?: string; yLabel?: string; markerX?: number; compact?: boolean;
}) {
  const ref = useRef<SVGSVGElement>(null);
  const [hover, setHover] = useState<number | null>(null);
  const W = 600;
  const H = height;
  const pad = { l: compact ? 44 : 54, r: 64, t: 10, b: compact ? 24 : 34 };
  const floor = 1e-16;
  const belowFloor = logY && series.some((s) => s.points.some(([, y]) => y < floor));
  const tY = (v: number) => (logY ? Math.log10(Math.max(v, floor)) : v);

  const dom = useMemo(() => {
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const s of series) {
      for (const [x, y] of s.points) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, tY(y)); y1 = Math.max(y1, tY(y)); }
      for (const [, lo, hi] of s.band ?? []) { y0 = Math.min(y0, tY(lo)); y1 = Math.max(y1, tY(hi)); }
    }
    if (!Number.isFinite(x0)) return null;
    if (y1 - y0 < 1e-9) { y0 -= 1; y1 += 1; }
    if (x1 === x0) x1 = x0 + 1;
    return { x0, x1, y0: logY ? Math.floor(y0) : y0, y1: logY ? Math.ceil(y1) : y1 + (y1 - y0) * 0.05 };
  }, [series, logY]);

  if (!dom) return <div className="dim" style={{ fontSize: 12, height }}>No data yet.</div>;
  const sx = (x: number) => pad.l + ((x - dom.x0) / (dom.x1 - dom.x0)) * (W - pad.l - pad.r);
  const sy = (y: number) => pad.t + (1 - (tY(y) - dom.y0) / (dom.y1 - dom.y0)) * (H - pad.t - pad.b);
  const yTicks: number[] = [];
  if (logY) {
    const step = Math.max(1, Math.ceil((dom.y1 - dom.y0) / 5));
    for (let e = dom.y0; e <= dom.y1; e += step) yTicks.push(10 ** e);
  } else for (let k = 0; k <= 4; k++) yTicks.push(dom.y0 + ((dom.y1 - dom.y0) * k) / 4);
  const xTicks = Array.from({ length: 5 }, (_, k) => dom.x0 + ((dom.x1 - dom.x0) * k) / 4);

  const path = (pts: [number, number][]) => pts.map(([x, y], i) => `${i ? 'L' : 'M'}${sx(x).toFixed(1)},${sy(y).toFixed(1)}`).join('');
  const bandPath = (b: [number, number, number][]) =>
    b.map(([x, , hi], i) => `${i ? 'L' : 'M'}${sx(x).toFixed(1)},${sy(hi).toFixed(1)}`).join('') +
    [...b].reverse().map(([x, lo]) => `L${sx(x).toFixed(1)},${sy(lo).toFixed(1)}`).join('') + 'Z';

  const valueAt = (s: Series, x: number) => {
    let v: number | null = null;
    for (const [px, py] of s.points) { if (px <= x) v = py; else break; }
    return v;
  };
  const onMove = (e: React.MouseEvent) => {
    const r = ref.current!.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * W;
    if (x < pad.l || x > W - pad.r) return setHover(null);
    setHover(dom.x0 + ((x - pad.l) / (W - pad.l - pad.r)) * (dom.x1 - dom.x0));
  };

  // direct end labels, nudged apart
  const ends = series.filter((s) => s.points.length).map((s) => ({ s, y: sy(s.points[s.points.length - 1][1]) }));
  ends.sort((a, b) => a.y - b.y);
  for (let i = 1; i < ends.length; i++) if (ends[i].y - ends[i - 1].y < 13) ends[i].y = ends[i - 1].y + 13;

  return (
    <div style={{ position: 'relative' }}>
      <svg ref={ref} viewBox={`0 0 ${W} ${H}`} width="100%" height={H} onMouseMove={onMove} onMouseLeave={() => setHover(null)} role="img"
        aria-label={`${yLabel} versus ${xLabel}${logY ? ' (log scale)' : ''}: ${series.map((s) => `${s.name} final ${s.points.length ? fmtTick(s.points[s.points.length - 1][1]) : 'n/a'}`).join(', ')}`}>
        {yTicks.map((v, i) => (
          <g key={i}>
            <line x1={pad.l} x2={W - pad.r} y1={sy(v)} y2={sy(v)} stroke="rgba(160,200,210,0.09)" />
            <text x={pad.l - 6} y={sy(v) + 3.5} fill="#6f7f87" fontSize="10" textAnchor="end">{fmtTick(v)}</text>
          </g>
        ))}
        {xTicks.map((v, i) => (
          <text key={i} x={sx(v)} y={H - pad.b + 13} fill="#6f7f87" fontSize="10" textAnchor="middle">{Math.round(v)}</text>
        ))}
        <line x1={pad.l} x2={W - pad.r} y1={H - pad.b} y2={H - pad.b} stroke="rgba(160,200,210,0.25)" />
        {!compact && <text x={(pad.l + W - pad.r) / 2} y={H - 4} fill="#6f7f87" fontSize="10" textAnchor="middle">{xLabel}</text>}
        <text x={10} y={pad.t + 4} fill="#6f7f87" fontSize="10" transform={`rotate(-90 10 ${pad.t + 4})`} textAnchor="end">{yLabel}{logY ? ' (log)' : ''}</text>
        {series.map((s) => s.band && <path key={s.name + 'b'} d={bandPath(s.band)} fill={s.color} opacity={0.16} />)}
        {series.map((s) => <path key={s.name} d={path(s.points)} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" />)}
        {ends.map(({ s, y }) => (
          <text key={s.name + 'l'} x={W - pad.r + 6} y={y + 3.5} fill="#ece6d6" fontSize="10.5">
            <tspan fill={s.color}>●</tspan> {s.name}
          </text>
        ))}
        {belowFloor && <text x={W - pad.r} y={H - pad.b - 4} fill="#6f7f87" fontSize="9.5" textAnchor="end">values below 1e-16 drawn at the floor</text>}
        {markerX !== undefined && <line x1={sx(markerX)} x2={sx(markerX)} y1={pad.t} y2={H - pad.b} stroke="rgba(236,230,214,0.35)" strokeDasharray="3 3" />}
        {hover !== null && (
          <g>
            <line x1={sx(hover)} x2={sx(hover)} y1={pad.t} y2={H - pad.b} stroke="rgba(236,230,214,0.5)" />
            {series.map((s) => { const v = valueAt(s, hover); return v === null ? null : <circle key={s.name} cx={sx(hover)} cy={sy(v)} r={4} fill={s.color} stroke="#0b1520" strokeWidth={2} />; })}
          </g>
        )}
      </svg>
      {hover !== null && (
        <div className="panel" style={{ position: 'absolute', top: 4, left: `${Math.min(70, (sx(hover) / W) * 100 + 2)}%`, padding: '6px 10px', fontSize: 11.5, pointerEvents: 'none', whiteSpace: 'nowrap' }}>
          <div className="dim">{xLabel}: {Math.round(hover)}</div>
          {series.map((s) => { const v = valueAt(s, hover); return v === null ? null : <div key={s.name}><span style={{ color: s.color }}>●</span> {s.name}: <b className="mono">{v.toExponential(3)}</b></div>; })}
        </div>
      )}
    </div>
  );
}
