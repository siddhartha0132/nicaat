import { Canvas } from '@react-three/fiber';
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { LineChart, SERIES } from '../components/Charts';
import Inspector from '../components/Inspector';
import {
  BeetleSwarm, BestBeacon, BestPath, BirdSwarm, CameraRig, DrapedRect, Landscape, OptimumMarker, PlayerDriver, SelectedOverlay,
  type CamMode, type Focus, type Player, type Sel,
} from '../components/LabScene';
import { Post, StudioEnv } from '../components/SceneKit';
import Tex from '../components/Tex';
import { BENCHMARKS, benchmarkById, makeBenchmarkProblem } from '../core/benchmarks';
import type { DboEvent } from '../core/dbo';
import { makePairedSessions } from '../core/session';
import { fmt, fmtVec } from '../core/types';
import { makeMap, worldPoint } from '../three/landscape';

type Mode = 'aha' | 'dbo' | 'duel';

export default function Lab() {
  const [fn, setFn] = useState('rastrigin');
  const [mode, setMode] = useState<Mode>('duel');
  const [n, setN] = useState(30);
  const [iters, setIters] = useState(100);
  const [seed, setSeed] = useState(2026);
  const [logH, setLogH] = useState<boolean | null>(null);
  const [cam, setCam] = useState<CamMode>('auto');
  const [ghosts, setGhosts] = useState(false);
  const [trails, setTrails] = useState(true);
  const [sel, setSelRaw] = useState<Sel | null>(null);
  const [inspOpen, setInspOpen] = useState(false);
  // selecting opens the inspector; picking a moving agent while auto-orbiting is fiddly, so stop orbiting
  const setSel = useCallback((s: Sel | null) => {
    setSelRaw(s);
    if (s) { setCam((c) => (c === 'auto' ? 'orbit' : c)); setInspOpen(true); }
  }, []);
  const [legendOpen, setLegendOpen] = useState(false);
  const [k, setK] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [epoch, setEpoch] = useState(0);

  const bench = benchmarkById(fn);
  const map = useMemo(() => makeMap(bench, 20, 3.6, logH ?? undefined), [bench, logH]);
  const sessions = useMemo(() => makePairedSessions(makeBenchmarkProblem(fn, 2), n, seed, iters), [fn, n, seed, iters, epoch]);
  const player = useRef<Player>({ k: 0, p: 1, playing: false, speed: 1 });
  const selPos = useRef<THREE.Vector3 | null>(null);

  useEffect(() => {
    player.current = { k: 0, p: 1, playing: false, speed: player.current.speed };
    setK(0); setPlaying(false); setSel(null);
  }, [sessions]);
  useEffect(() => { player.current.speed = speed; }, [speed]);

  const onIter = useCallback((kk: number, pl: boolean) => { setK(kk); setPlaying(pl); }, []);
  const play = () => {
    if (player.current.k >= iters) { player.current.k = 0; player.current.p = 1; setK(0); }
    player.current.playing = !player.current.playing;
    setPlaying(player.current.playing);
  };
  const stepTo = (kk: number, animate = false) => {
    const c = Math.max(0, Math.min(iters, kk));
    sessions.aha.ensure(c); sessions.dbo.ensure(c);
    player.current.k = c;
    player.current.p = animate ? 0 : 1;
    player.current.playing = false;
    setPlaying(false);
    setK(c);
  };
  const reset = () => stepTo(0);

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).tagName === 'INPUT' || (e.target as HTMLElement).tagName === 'SELECT') return;
      if (e.code === 'Space') { e.preventDefault(); play(); }
      if (e.code === 'ArrowRight') stepTo(player.current.k + 1, true);
      if (e.code === 'ArrowLeft') stepTo(player.current.k - 1);
      if (e.key === 'r' || e.key === 'R') reset();
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  });

  const showA = mode !== 'dbo', showD = mode !== 'aha';
  const recA = sessions.aha.records[Math.min(k, sessions.aha.records.length - 1)];
  const recD = sessions.dbo.records[Math.min(k, sessions.dbo.records.length - 1)];
  const series = [
    ...(showA ? [{ name: 'AHA', color: SERIES.AHA, points: sessions.aha.records.slice(0, k + 1).map((r) => [r.evals, r.bestFit] as [number, number]) }] : []),
    ...(showD ? [{ name: 'DBO', color: SERIES.DBO, points: sessions.dbo.records.slice(0, k + 1).map((r) => [r.evals, r.bestFit] as [number, number]) }] : []),
  ];
  const breed = showD ? ((sessions.dbo.events[k] ?? []) as DboEvent[]).find((e) => e.branch === 'breeding') : undefined;
  const forage = showD ? ((sessions.dbo.events[k] ?? []) as DboEvent[]).find((e) => e.branch === 'foraging') : undefined;
  const optimum = fn === 'rosenbrock' ? [1, 1] : [0, 0];
  const improvedKey = (sess: typeof sessions.aha) => {
    const r = sess.records, kk = Math.min(k, r.length - 1);
    return kk > 0 && r[kk].bestFit < r[kk - 1].bestFit ? kk : 0;
  };
  /** Population spread: mean distance to the centroid, as a share of the domain width. */
  const spread = (rec: typeof recA) => {
    const P = rec.positions, d = P[0].length;
    const c = Array(d).fill(0);
    for (const x of P) for (let j = 0; j < d; j++) c[j] += x[j] / P.length;
    let m = 0;
    for (const x of P) m += Math.hypot(...x.map((v, j) => v - c[j])) / P.length;
    return m / (bench.domain[1] - bench.domain[0]);
  };
  const spA = spread(recA), spD = spread(recD);
  const lead = recA.bestFit < recD.bestFit ? 'AHA' : recD.bestFit < recA.bestFit ? 'DBO' : 'tie';

  // camera focus for cinematic mode: centroid of the shown populations, robust radius (75th percentile)
  const focus = useRef<Focus | null>(null);
  {
    const pts = [...(showA ? recA.positions : []), ...(showD ? recD.positions : [])].map((x) => worldPoint(map, x, 0));
    const c = pts.reduce((a, p) => a.add(p), new THREE.Vector3()).multiplyScalar(1 / Math.max(1, pts.length));
    const ds = pts.map((p) => Math.hypot(p.x - c.x, p.z - c.z)).sort((a, b) => a - b);
    focus.current = { center: c, radius: ds[Math.floor(ds.length * 0.75)] ?? 0 };
  }

  const exportRun = () => {
    const data = {
      schema_version: 1, problem: fn, dimension: 2, population: n, iterations: iters, seed,
      note: 'Recorded traces from the in-browser AHA/DBO engines (reference ports).',
      AHA: { records: sessions.aha.records, events: sessions.aha.events },
      DBO: { records: sessions.dbo.records, events: sessions.dbo.events },
    };
    const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `natura_${fn}_seed${seed}_N${n}.json`;
    a.click();
  };

  return (
    <main className="lab">
      <div className="lab-top">
        <span className="crumb"><span className="hide-md">Lab 01 / </span><b>Benchmark landscapes</b></span>
        <select value={fn} onChange={(e) => setFn(e.target.value)} aria-label="Benchmark function">
          {BENCHMARKS.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
        </select>
        <div className="seg" role="group" aria-label="Algorithm">
          <button className={mode === 'aha' ? 'on aha-on' : ''} onClick={() => setMode('aha')}>AHA</button>
          <button className={mode === 'dbo' ? 'on dbo-on' : ''} onClick={() => setMode('dbo')}>DBO</button>
          <button className={mode === 'duel' ? 'on' : ''} onClick={() => setMode('duel')}>Head-to-head</button>
        </div>
        <label className="crumb">N <select value={n} onChange={(e) => setN(+e.target.value)}>{[10, 20, 30, 50].map((v) => <option key={v}>{v}</option>)}</select></label>
        <label className="crumb">iters <select value={iters} onChange={(e) => setIters(+e.target.value)}>{[50, 100, 200, 300].map((v) => <option key={v}>{v}</option>)}</select></label>
        <label className="crumb">seed <input type="number" value={seed} onChange={(e) => setSeed(Math.max(0, Math.floor(+e.target.value || 0)))} style={{ width: 84 }} /></label>
        <button className="btn sm" onClick={() => setSeed(Math.floor(Math.random() * 1e6))} title="Unseen random seed">🎲</button>
        <label className="crumb">height <select value={logH === null ? 'auto' : logH ? 'log' : 'lin'} onChange={(e) => setLogH(e.target.value === 'auto' ? null : e.target.value === 'log')}>
          <option value="auto">auto</option><option value="lin">linear</option><option value="log">log₁₀(1+f)</option>
        </select></label>
      </div>

      <div className="lab-main">
        <div className="viewport">
          <Canvas dpr={[1, 1.6]} camera={{ position: [11, 10, 13.5], fov: 42 }} gl={{ antialias: true }} onPointerMissed={() => setSel(null)}>
            <Suspense fallback={null}>
              <color attach="background" args={['#050a10']} />
              <fog attach="fog" args={['#050a10', 30, 70]} />
              <ambientLight intensity={0.35} />
              <directionalLight position={[8, 14, 6]} intensity={2.2} />
              <pointLight position={[-12, 6, -8]} intensity={80} color="#37d3c3" distance={40} />
              <pointLight position={[12, 6, -8]} intensity={80} color="#f2a93b" distance={40} />
              <StudioEnv />
              <Landscape map={map} />
              <OptimumMarker map={map} x={optimum} />
              {showA && <BirdSwarm key={`a${epoch}${n}${seed}${fn}${iters}`} session={sessions.aha} map={map} player={player} selected={sel} onSelect={setSel} showGhosts={ghosts} showTrails={trails} selPos={selPos} />}
              {showD && <BeetleSwarm key={`d${epoch}${n}${seed}${fn}${iters}`} session={sessions.dbo} map={map} player={player} selected={sel} onSelect={setSel} showGhosts={ghosts} showTrails={trails} selPos={selPos} />}
              {showA && <BestPath session={sessions.aha} k={k} map={map} color="#5ff0df" />}
              {showD && <BestPath session={sessions.dbo} k={k} map={map} color="#ffc46b" />}
              {showA && <BestBeacon map={map} x={recA.best} color="#37d3c3" flashKey={improvedKey(sessions.aha)} />}
              {showD && <BestBeacon map={map} x={recD.best} color="#f2a93b" flashKey={improvedKey(sessions.dbo)} />}
              {breed && <DrapedRect map={map} L={breed.refs.L} U={breed.refs.U} color="#f2a93b" label="breeding area [L*, U*]" />}
              {forage && <DrapedRect map={map} L={forage.refs.L} U={forage.refs.U} color="#ffd38a" label="foraging area [L_b, U_b]" />}
              {sel && ((sel.algo === 'AHA' && showA) || (sel.algo === 'DBO' && showD)) && (
                <SelectedOverlay map={map} session={sel.algo === 'AHA' ? sessions.aha : sessions.dbo} k={k} sel={sel} />
              )}
              <PlayerDriver player={player} sessions={[sessions.aha, sessions.dbo]} onIter={onIter} />
              <CameraRig mode={cam} selPos={selPos} size={map.size} focus={focus} />
              <Post bloom={0.55} threshold={0.72} vignette={0.6} />
            </Suspense>
          </Canvas>

          {/* ---------- floating HUD ---------- */}
          <div className="hud-bench glass">
            <div className="hb-head"><b>{bench.name}</b><span>{bench.landscape}</span></div>
            <div className="vp-formula"><Tex>{bench.latex}</Tex></div>
            <div className="hb-foot"><span className="live-dot" />real traces · optimum {bench.optimum}</div>
          </div>

          <div className={`hud-score glass ${mode !== 'duel' ? 'solo' : ''}`}>
            {showA && (
              <div className={`sb-side aha ${lead === 'AHA' ? 'lead' : ''}`}>
                <div className="sb-name"><i />AHA<span>hummingbirds</span></div>
                <div className="sb-val mono">{fmt(recA.bestFit, 4)}</div>
                <div className="sb-spread" title="Population spread: mean distance to the centroid as a share of the domain. Falling = converging.">
                  <span className="bar"><i style={{ width: `${Math.min(100, spA * 250)}%` }} /></span><span className="mono">{(spA * 100).toFixed(1)}%</span>
                </div>
              </div>
            )}
            <div className="sb-mid">
              <div className="sb-it mono">{k}<span>/{iters}</span></div>
              <div className="sb-prog"><i style={{ width: `${(k / iters) * 100}%` }} /></div>
              <div className="sb-lead">{mode !== 'duel' ? 'iteration' : lead === 'tie' ? 'tied' : `${lead} leads`}</div>
            </div>
            {showD && (
              <div className={`sb-side dbo ${lead === 'DBO' ? 'lead' : ''}`}>
                <div className="sb-name"><span>dung beetles</span>DBO<i /></div>
                <div className="sb-val mono">{fmt(recD.bestFit, 4)}</div>
                <div className="sb-spread" title="Population spread: mean distance to the centroid as a share of the domain. Falling = converging.">
                  <span className="mono">{(spD * 100).toFixed(1)}%</span><span className="bar"><i style={{ width: `${Math.min(100, spD * 250)}%` }} /></span>
                </div>
              </div>
            )}
          </div>

          <div className="hud-tr">
            <div className="seg glass-seg" role="group" aria-label="Camera">
              <button className={cam === 'auto' ? 'on' : ''} onClick={() => setCam('auto')} title="Slow automatic orbit that closes in as the swarm converges">Cinematic</button>
              <button className={cam === 'orbit' ? 'on' : ''} onClick={() => setCam('orbit')}>Orbit</button>
              <button className={cam === 'top' ? 'on' : ''} onClick={() => setCam('top')}>Top</button>
              <button className={cam === 'follow' ? 'on' : ''} onClick={() => setCam('follow')} disabled={!sel} title={sel ? 'Follow the selected agent' : 'Select an agent first'}>Follow</button>
            </div>
            <div className="hud-row">
              <div className="seg glass-seg" role="group" aria-label="Overlays">
                <button className={trails ? 'on' : ''} onClick={() => setTrails(!trails)} aria-pressed={trails} title="Fading paths of the last 7 iterations">Trails</button>
                <button className={ghosts ? 'on' : ''} onClick={() => setGhosts(!ghosts)} aria-pressed={ghosts} title="Proposals that were evaluated but not accepted">Rejected</button>
              </div>
              <button className="glass-btn" onClick={exportRun} title="Export trace JSON" aria-label="Export trace JSON">⤓</button>
            </div>
          </div>

          <div className={`vp-legend glass ${legendOpen ? '' : 'closed'}`}>
            <button className="vp-legend-toggle" onClick={() => setLegendOpen(!legendOpen)} aria-expanded={legendOpen}>
              <span>Legend</span><span aria-hidden>{legendOpen ? '−' : '+'}</span>
            </button>
            {legendOpen && <>
              <div className="legend-row"><span className="swatch" style={{ background: 'var(--aha)' }} /><span><b>Hummingbird</b> · AHA food source x<sub>i</sub></span></div>
              <div className="legend-row"><span className="swatch" style={{ background: 'var(--dbo)' }} /><span><b>Beetle</b> · DBO position pX<sub>i</sub> (rollers carry a ball)</span></div>
              <div className="legend-row"><span className="swatch trail" /><span><b>Trail</b> · last 7 moves · <b>ripple</b> = agent improved</span></div>
              <div className="legend-row"><span className="swatch line" /><span><b>Bright line</b> · path of the best-so-far solution</span></div>
              <div className="legend-row"><span className="swatch" style={{ background: '#fff', borderRadius: 6 }} /><span><b>Beacon</b> · best so far · white ring = known minimum</span></div>
              {ghosts && <div className="legend-row"><span className="swatch" style={{ background: '#ff8b8b' }} /><span><b>Wire ghost</b> · rejected proposal</span></div>}
              <div className="legend-row dim" style={{ fontSize: 10.5 }}>Click any animal to open the calculation inspector.</div>
            </>}
          </div>

          <div className="hud-dock glass">
            <button className="dock-btn" onClick={reset} title="Reset (R)" aria-label="Reset">⏮</button>
            <button className="dock-btn" onClick={() => stepTo(k - 1)} title="Back one iteration (←)" aria-label="Back">◀</button>
            <button className="dock-btn play" onClick={play} title="Play/pause (Space)" aria-label={playing ? 'Pause' : 'Play'}>{playing ? '❚❚' : '▶'}</button>
            <button className="dock-btn" onClick={() => stepTo(k + 1, true)} title="Step one iteration (→)" aria-label="Step">▶|</button>
            <input className="dock-range" type="range" min={0} max={iters} value={k} onChange={(e) => stepTo(+e.target.value)} aria-label="Timeline"
              style={{ ['--fill' as string]: `${(k / iters) * 100}%` }} />
            <select className="dock-select" value={speed} onChange={(e) => setSpeed(+e.target.value)} aria-label="Speed" title="Playback speed">
              {[0.25, 0.5, 1, 2, 4, 8].map((v) => <option key={v} value={v}>{v}×</option>)}
            </select>
            <button className="dock-btn" onClick={() => setEpoch(epoch + 1)} title="Replay this seed (deterministic)" aria-label="Replay seed">↻</button>
          </div>

          <div className="hud-chart glass">
            <div className="hc-title">best-so-far f <span>· log scale vs evaluations</span></div>
            <LineChart series={series} height={84} compact markerX={showA ? recA.evals : recD.evals} xMax={n * (iters + 1) + (showA ? Math.floor(iters / (2 * n)) : 0)} />
          </div>
        </div>
        <Inspector sessions={sessions} sel={sel} k={k} open={inspOpen} setOpen={setInspOpen} />
      </div>
    </main>
  );
}
