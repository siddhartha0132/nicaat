import { useEffect, useRef, useState } from 'react';
import type { AhaEvent } from '../core/aha';
import type { DboEvent } from '../core/dbo';
import type { RunSession } from '../core/session';
import { fmt } from '../core/types';
import type { Sel } from './LabScene';
import Tex, { n, nv } from './Tex';

function VisitTable({ table, row, col }: { table: number[][]; row: number; col: number | null }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const N = table.length;
    const px = Math.max(4, Math.floor(300 / N));
    c.width = N * px; c.height = N * px;
    const g = c.getContext('2d')!;
    let mx = 1;
    for (const r of table) for (const v of r) if (v === v && v > mx) mx = v;
    for (let i = 0; i < N; i++)
      for (let j = 0; j < N; j++) {
        const v = table[i][j];
        if (v !== v) g.fillStyle = '#05080c';
        else {
          const t = Math.sqrt(v / mx);
          g.fillStyle = `rgb(${Math.round(12 + t * 30)}, ${Math.round(40 + t * 170)}, ${Math.round(55 + t * 140)})`;
        }
        g.fillRect(j * px, i * px, px - (px > 5 ? 1 : 0), px - (px > 5 ? 1 : 0));
      }
    g.strokeStyle = '#ece6d6'; g.lineWidth = 1.5;
    g.strokeRect(0.75, row * px + 0.75, N * px - 1.5, px - 1.5);
    if (col !== null) { g.strokeStyle = '#ff8b8b'; g.strokeRect(col * px + 0.75, 0.75, px - 1.5, N * px - 1.5); }
  }, [table, row, col]);
  return <canvas ref={ref} style={{ width: '100%', imageRendering: 'pixelated', borderRadius: 6, border: '1px solid var(--line)' }} aria-label="AHA visit table heatmap" />;
}

function Mask({ D }: { D: number[] }) {
  return <span className="mask">{D.map((v, j) => <span key={j} className={v ? 'on' : ''}>{v}</span>)}</span>;
}

function Vec({ x, flags }: { x: number[]; flags?: boolean[] }) {
  return <span>({x.map((v, j) => <span key={j} style={{ color: flags?.[j] ? 'var(--bad)' : undefined }}>{j ? ', ' : ''}{fmt(v, 5)}</span>)})</span>;
}

function AhaDetail({ ev, session, k }: { ev: AhaEvent; session: RunSession; k: number }) {
  const [full, setFull] = useState(false);
  const p = full ? 10 : 3;
  const reinit = ev.reinit.some(Boolean);
  let sym = '', sub = '';
  if (ev.foraging === 'guided') {
    sym = '\\mathbf{v}_i = \\mathbf{x}_{tar} + a\\,\\mathbf{D}\\odot(\\mathbf{x}_i - \\mathbf{x}_{tar})';
    sub = `= ${nv(ev.targetPos!, p)} + (${n(ev.r, p)})\\,${nv(ev.D, 0)}\\odot\\left(${nv(ev.old, p)} - ${nv(ev.targetPos!, p)}\\right) = ${nv(ev.raw, p)}`;
  } else if (ev.foraging === 'territorial') {
    sym = '\\mathbf{v}_i = \\mathbf{x}_i + b\\,\\mathbf{D}\\odot\\mathbf{x}_i';
    sub = `= ${nv(ev.old, p)} + (${n(ev.r, p)})\\,${nv(ev.D, 0)}\\odot${nv(ev.old, p)} = ${nv(ev.raw, p)}`;
  } else {
    sym = '\\mathbf{x}_{worst} = LB + \\mathbf{u}\\odot(UB - LB)';
    sub = `= ${nv(ev.raw, p)}`;
  }
  const visits = session.visits[k];
  const explain = ev.foraging === 'guided'
    ? `Bird #${ev.agent} looked at its visit table and picked flower #${ev.target}, the one it had not visited for the longest time (ties go to the better flower). It scaled the gap to that flower by a random normal number a = ${ev.r.toFixed(3)}, changing only the axes that D switches on (${ev.flight} flight). The new spot ${ev.accepted ? 'scored lower, so the bird moved there' : 'scored no better, so the bird stayed and only its visit counters changed'}.`
    : ev.foraging === 'territorial'
    ? `Bird #${ev.agent} searched near its own flower, perturbing its current position by b = ${ev.r.toFixed(3)} times itself on the axes in D (${ev.flight} flight). ${ev.accepted ? 'It found nectar with a lower cost and moved.' : 'Nothing better turned up, so it stayed.'}`
    : `Migration: bird #${ev.agent} held the worst food source, so it was replaced by a fresh random position. This happens every 2N = ${2 * session.opt.n} iterations.`;
  return (
    <>
      <div className="kv">
        <span>Behaviour</span><span>{ev.foraging}{ev.flight ? ` · ${ev.flight}` : ''}</span>
        <span>Direction D</span><span><Mask D={ev.D} /></span>
        {ev.target !== null && <><span>Target flower</span><span>#{ev.target}</span></>}
        {ev.foraging !== 'migration' && <><span>{ev.foraging === 'guided' ? 'a' : 'b'} ~ N(0,1)</span><span>{fmt(ev.r, 6)}</span></>}
        <span>Evaluations used</span><span>{ev.evals}</span>
      </div>
      <Tex block>{sym}</Tex>
      <Tex block>{sub}</Tex>
      <div className="kv">
        <span>x (before)</span><span><Vec x={ev.old} /></span>
        <span>raw v</span><span><Vec x={ev.raw} flags={ev.reinit} /></span>
        <span>bounded v</span><span><Vec x={ev.bounded} flags={ev.reinit} /></span>
      </div>
      {reinit && <p className="dim" style={{ fontSize: 12 }}>Red coordinates left [LB, UB] and were re-sampled uniformly (reference SpaceBound).</p>}
      <div className="kv">
        <span>f(x) old</span><span>{fmt(ev.oldFit, 6)}</span>
        <span>f(v) new</span><span>{fmt(ev.newFit, 6)}</span>
      </div>
      <div className={`verdict ${ev.accepted ? 'ok' : 'no'}`}><span>{ev.foraging === 'migration' ? 'Replaced (migration)' : ev.accepted ? 'Accepted: f(v) < f(x)' : 'Rejected: f(v) ≥ f(x)'}</span><span>{ev.accepted ? '✓' : '✕'}</span></div>
      <div className="explain">{explain}</div>
      <div>
        <div className="dim" style={{ fontSize: 11.5, marginBottom: 6 }}>VISIT TABLE row #{ev.agent} (time since visiting each source): before → after</div>
        <div className="mono" style={{ fontSize: 11, lineHeight: 1.7, wordBreak: 'break-all' }}>
          {ev.visitRowAfter.map((v, j) => {
            const b = ev.visitRowBefore[j];
            const changed = b !== v && !(Number.isNaN(b) && Number.isNaN(v));
            return <span key={j} style={{ color: j === ev.target ? 'var(--bad)' : changed ? 'var(--aha)' : 'var(--ink3)', marginRight: 6 }}>{Number.isNaN(v) ? '–' : v}</span>;
          })}
        </div>
      </div>
      {visits && (
        <div>
          <div className="dim" style={{ fontSize: 11.5, marginBottom: 6 }}>FULL N×N VISIT TABLE after iteration {k} (brighter = longer unvisited; white row = this bird; red column = target)</div>
          <VisitTable table={visits} row={ev.agent} col={ev.target} />
        </div>
      )}
      <button className="btn sm ghost" onClick={() => setFull(!full)}>{full ? 'Rounded values' : 'Full precision'}</button>
    </>
  );
}

function DboDetail({ ev }: { ev: DboEvent }) {
  const [full, setFull] = useState(false);
  const p = full ? 10 : 3;
  const d = ev.draws, r = ev.refs;
  let sym = '', sub = '', explain = '';
  const clamped = ev.raw.map((v, j) => v !== ev.bounded[j]);
  switch (ev.branch) {
    case 'rolling':
      sym = '\\mathbf{x}(t{+}1) = \\mathbf{x}(t) + \\alpha k\\,\\mathbf{x}(t{-}1) + b\\,|\\mathbf{x}(t) - \\mathbf{x}^w|';
      sub = `= ${nv(ev.old, p)} + (${d.alpha})(0.1)${nv(r.prev, p)} + 0.3\\left|${nv(ev.old, p)} - ${nv(r.worst, p)}\\right| = ${nv(ev.raw, p)}`;
      explain = `Roller #${ev.agent} rolls its ball. The step grows with its distance from the worst beetle, b·|x − x_w|, and carries a little momentum from its previous position, k·x(t−1). α = ${d.alpha} sets the direction (+1 with probability 0.9).`;
      break;
    case 'dancing':
      sym = '\\mathbf{x}(t{+}1) = \\mathbf{x}(t) + \\tan\\theta\\,|\\mathbf{x}(t) - \\mathbf{x}(t{-}1)|';
      sub = `= ${nv(ev.old, p)} + \\tan(${d.thetaDeg}^\\circ)\\left|${nv(ev.old, p)} - ${nv(r.prev, p)}\\right| = ${nv(ev.raw, p)}`;
      explain = `This iteration the roller group drew r₂ ≥ 0.9, so every roller "danced": climbed on its ball and re-oriented. The new heading uses tan(${d.thetaDeg}°) = ${n(d.tanTheta as number, 3)} times the last step size.`;
      break;
    case 'breeding':
      sym = '\\mathbf{B}(t{+}1) = X^* + \\mathbf{b}_1\\odot(\\mathbf{B} - L^*) + \\mathbf{b}_2\\odot(\\mathbf{B} - U^*)';
      sub = `= ${nv(r.localBest, p)} + ${nv(d.b1 as number[], p)}\\odot\\left(${nv(ev.old, p)} - ${nv(r.L, p)}\\right) + ${nv(d.b2 as number[], p)}\\odot\\left(${nv(ev.old, p)} - ${nv(r.U, p)}\\right) = ${nv(ev.raw, p)}`;
      explain = `Breeder #${ev.agent} lays a brood ball inside the spawning area around the local best X*. That area is [L*, U*] = X*·(1 ∓ R) with R = ${n(d.R as number, 3)}, and it shrinks as iterations pass, which steadily turns exploration into exploitation.`;
      break;
    case 'foraging':
      sym = '\\mathbf{x}(t{+}1) = \\mathbf{x} + C_1(\\mathbf{x} - L^b) + \\mathbf{C}_2\\odot(\\mathbf{x} - U^b)';
      sub = `= ${nv(ev.old, p)} + (${n(d.C1 as number, p)})\\left(${nv(ev.old, p)} - ${nv(r.L, p)}\\right) + ${nv(d.C2 as number[], p)}\\odot\\left(${nv(ev.old, p)} - ${nv(r.U, p)}\\right) = ${nv(ev.raw, p)}`;
      explain = `Small beetle #${ev.agent} forages around the global best's area [L_b, U_b] (R = ${n(d.R as number, 3)}). C₁ is a single normal draw and C₂ a uniform vector.`;
      break;
    case 'stealing':
      sym = '\\mathbf{x}(t{+}1) = X^b + S\\,\\mathbf{g}\\odot(|\\mathbf{x} - X^*| + |\\mathbf{x} - X^b|)';
      sub = `= ${nv(r.globalBest, p)} + 0.5\\,${nv(d.g as number[], p)}\\odot\\left(|${nv(ev.old, p)} - ${nv(r.localBest, p)}| + |${nv(ev.old, p)} - ${nv(r.globalBest, p)}|\\right) = ${nv(ev.raw, p)}`;
      explain = `Thief #${ev.agent} jumps to the best ball (global best X_b) and samples around it. The spread is proportional to how far the thief was from the local and global bests.`;
      break;
  }
  return (
    <>
      <div className="kv">
        <span>Role</span><span>{ev.role}</span>
        <span>Branch</span><span>{ev.branch}</span>
        {Object.entries(d).filter(([, v]) => typeof v === 'number').map(([kk, v]) => <span key={kk} style={{ display: 'contents' }}><span>{kk}</span><span>{fmt(v as number, 6)}</span></span>)}
        <span>Evaluations used</span><span>{ev.evals}</span>
      </div>
      <Tex block>{sym}</Tex>
      <Tex block>{sub}</Tex>
      <div className="kv">
        <span>pX (stored)</span><span><Vec x={ev.old} /></span>
        <span>raw x</span><span><Vec x={ev.raw} flags={clamped} /></span>
        <span>bounded x</span><span><Vec x={ev.bounded} flags={clamped} /></span>
        {r.L && <><span>L (lower box)</span><span><Vec x={r.L} /></span><span>U (upper box)</span><span><Vec x={r.U} /></span></>}
      </div>
      {clamped.some(Boolean) && <p className="dim" style={{ fontSize: 12 }}>Red coordinates were clamped (reference Bounds: lower first, then upper).</p>}
      <div className="kv">
        <span>pFit (memory)</span><span>{fmt(ev.oldFit, 6)}</span>
        <span>f(proposal)</span><span>{fmt(ev.newFit, 6)}</span>
      </div>
      <div className={`verdict ${ev.accepted ? 'ok' : 'no'}`}><span>{ev.accepted ? 'Memory updated: pX ← x' : 'Memory kept: proposal not better'}</span><span>{ev.accepted ? '✓' : '✕'}</span></div>
      <div className="explain dbo">{explain}</div>
      <button className="btn sm ghost" onClick={() => setFull(!full)}>{full ? 'Rounded values' : 'Full precision'}</button>
    </>
  );
}

export default function Inspector({ sessions, sel, k, open, setOpen }: {
  sessions: { aha: RunSession; dbo: RunSession }; sel: Sel | null; k: number; open: boolean; setOpen: (o: boolean) => void;
}) {
  const session = sel ? (sel.algo === 'AHA' ? sessions.aha : sessions.dbo) : null;
  const evs = session && sel ? (session.events[k] ?? []).filter((e) => e.agent === sel.agent) : [];
  const [copied, setCopied] = useState(false);
  return (
    <aside className={`inspector ${open ? '' : 'closed'}`} aria-label="Calculation inspector">
      <div className="inspector-head">
        {open && <b style={{ fontSize: 13 }}>Calculation inspector</b>}
        <button className="icon-btn" onClick={() => setOpen(!open)} aria-label={open ? 'Collapse inspector' : 'Expand inspector'}>{open ? '›' : '‹'}</button>
      </div>
      {open && (
        <div className="inspector-body">
          {!sel && (
            <div className="explain">
              <b>Click any hummingbird or beetle</b> to inspect its exact update for the current iteration: the symbolic equation, the substituted numbers,
              random draws, boundary handling, old and new fitness, and the accept/reject decision. For AHA you also get the visit table.
              <div style={{ marginTop: 8 }} className="dim">Keyboard: Space play/pause · → step · ← back · R reset</div>
            </div>
          )}
          {sel && session && (
            <>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <div className={`eyebrow ${sel.algo === 'DBO' ? 'dbo' : ''}`}>{sel.algo} · agent #{sel.agent}</div>
                  <div className="dim" style={{ fontSize: 12 }}>iteration {k} of {session.maxIter}</div>
                </div>
                {evs.length > 0 && (
                  <button className="btn sm" onClick={() => { navigator.clipboard?.writeText(JSON.stringify(evs, null, 2)); setCopied(true); setTimeout(() => setCopied(false), 1200); }}>
                    {copied ? 'Copied ✓' : 'Copy JSON'}
                  </button>
                )}
              </div>
              {k === 0 && <div className="explain">Iteration 0 is the shared random initial population, x = LB + u(UB − LB). Press play or step to see the first update.</div>}
              {k > 0 && evs.length === 0 && <div className="explain">No event for this agent in this iteration.</div>}
              {evs.map((ev, i) => (
                <div key={i} style={{ display: 'grid', gap: 12 }}>
                  {ev.algo === 'AHA' ? <AhaDetail ev={ev} session={session} k={k} /> : <DboDetail ev={ev} />}
                </div>
              ))}
              {sel.algo === 'AHA' && 'migrationIn' in session.opt && (
                <div className="kv"><span>Migration clock</span><span>every {2 * session.opt.n} its · next at {Math.ceil((k + 1) / (2 * session.opt.n)) * 2 * session.opt.n}</span></div>
              )}
            </>
          )}
        </div>
      )}
    </aside>
  );
}
