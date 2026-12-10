import { Html, Line, OrbitControls } from '@react-three/drei';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { LineChart, SERIES } from '../components/Charts';
import { Post, StudioEnv } from '../components/SceneKit';
import Tex from '../components/Tex';
import { aStar, evaluatePath, makeEnv, makePathProblem, MAPS, pointBlocked, WORLD, type Obstacle, type PathEnv, type PathEval, type PathMode, type PathWeights } from '../core/path';
import { makePairedSessions, type RunSession } from '../core/session';
import { DungBall, DungBeetle } from '../three/beetle';
import { makeBloom, makeGrass, makeRock, makeTree } from '../three/flora';
import { Hummingbird } from '../three/hummingbird';
import { buildingMap, grassMap } from '../three/textures';

type Tool = 'view' | 'start' | 'goal' | 'rock' | 'erase';
const H = WORLD / 2;
const w3 = (p: [number, number], y = 0) => new THREE.Vector3(p[0] - H, y, p[1] - H);

/* ------------------------------------------------------------ world */

/** Place the camera so the whole board fits the viewport at any aspect ratio (re-runs on resize only). */
function FitBoard() {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  const size = useThree((s) => s.size);
  useEffect(() => {
    const aspect = size.width / Math.max(1, size.height);
    const halfV = THREE.MathUtils.degToRad(camera.fov / 2);
    const halfH = Math.atan(Math.tan(halfV) * aspect);
    // board seen at ~50° elevation: its projected half-extent is ~11.6 deep and ~12.4 wide (incl. trees)
    const dist = Math.max(11.6 / Math.tan(halfV), 12.4 / Math.tan(halfH)) * 0.86;
    const dir = new THREE.Vector3(0, 0.78, 0.63).normalize();
    camera.position.copy(dir.multiplyScalar(dist)).add(new THREE.Vector3(0, 0, 0.9));
    camera.lookAt(0, 0, 0.9);
    camera.updateProjectionMatrix();
  }, [camera, size.width, size.height]);
  return null;
}

function ObstacleMesh({ o, idx, margin, onErase, tool }: { o: Obstacle; idx: number; margin: number; onErase: (i: number) => void; tool: Tool }) {
  const obj = useMemo(() => {
    if (o.type === 'circle') return o.kind === 'tree' ? makeTree(o.r, idx + 3) : makeRock(o.r, idx + 3);
    const g = new THREE.Group();
    const tex = buildingMap().clone();
    tex.repeat.set(Math.max(1, o.hw), Math.max(1, o.h / 1.2));
    tex.needsUpdate = true;
    const box = new THREE.Mesh(new THREE.BoxGeometry(o.hw * 2, o.h, o.hd * 2),
      o.kind === 'building' ? new THREE.MeshStandardMaterial({ map: tex, roughness: 0.8 }) : new THREE.MeshStandardMaterial({ color: '#7d766c', roughness: 0.95 }));
    box.position.y = o.h / 2;
    box.castShadow = true; box.receiveShadow = true;
    g.add(box);
    if (o.kind === 'building') {
      const roof = new THREE.Mesh(new THREE.BoxGeometry(o.hw * 2 + 0.1, 0.08, o.hd * 2 + 0.1), new THREE.MeshStandardMaterial({ color: '#2c3238' }));
      roof.position.y = o.h + 0.04;
      g.add(roof);
    }
    return g;
  }, [o, idx]);
  return (
    <group position={w3([o.x, o.z])} onPointerDown={(e) => { if (tool === 'erase') { e.stopPropagation(); onErase(idx); } }}>
      <primitive object={obj} />
      {o.type === 'circle' ? (
        <mesh rotation-x={-Math.PI / 2} position-y={0.02}>
          <ringGeometry args={[o.r, o.r + margin, 40]} />
          <meshBasicMaterial color="#ff6b6b" transparent opacity={0.22} depthWrite={false} />
        </mesh>
      ) : (
        <mesh rotation-x={-Math.PI / 2} position-y={0.02}>
          <planeGeometry args={[o.hw * 2 + margin * 2, o.hd * 2 + margin * 2]} />
          <meshBasicMaterial color="#ff6b6b" transparent opacity={0.16} depthWrite={false} />
        </mesh>
      )}
    </group>
  );
}

function Ground({ env, tool, onPlace }: { env: PathEnv; tool: Tool; onPlace: (x: number, z: number) => void }) {
  const tex = useMemo(() => { const t = grassMap().clone(); t.repeat.set(6, 6); t.needsUpdate = true; return t; }, []);
  const grass = useMemo(() => makeGrass(5000, () => {
    const x = Math.random() * WORLD, z = Math.random() * WORLD;
    return pointBlocked(x, z, env, 0.05) ? null : [x - H, 0, z - H];
  }, '#4a8a3a', 0.28), [env]);
  useFrame((s) => { grass.uniforms.uTime.value = s.clock.elapsedTime; });
  return (
    <group>
      <mesh rotation-x={-Math.PI / 2} receiveShadow onPointerDown={(e) => { if (tool === 'view' || tool === 'erase') return; e.stopPropagation(); onPlace(e.point.x + H, e.point.z + H); }}>
        <planeGeometry args={[WORLD, WORLD]} />
        <meshStandardMaterial map={tex} roughness={1} />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} position-y={-0.01}>
        <planeGeometry args={[90, 90]} />
        <meshStandardMaterial color="#0c140d" roughness={1} />
      </mesh>
      <primitive object={grass.mesh} />
      <lineSegments position-y={0.01}>
        <edgesGeometry args={[new THREE.BoxGeometry(WORLD, 0.001, WORLD)]} />
        <lineBasicMaterial color="#a9b4b8" transparent opacity={0.5} />
      </lineSegments>
    </group>
  );
}

function StartGoal({ env }: { env: PathEnv }) {
  const bloom = useMemo(() => makeBloom(1.6), []);
  return (
    <>
      <group position={w3(env.start)}>
        <mesh position-y={0.6}><cylinderGeometry args={[0.04, 0.04, 1.2, 8]} /><meshStandardMaterial color="#cfd8dc" /></mesh>
        <mesh rotation-x={-Math.PI / 2} position-y={0.03}><ringGeometry args={[0.3, 0.42, 32]} /><meshBasicMaterial color="#7be0a0" side={THREE.DoubleSide} /></mesh>
        <Html zIndexRange={[10, 0]} position={[0, 1.5, 0]} center className="axis-label"><span>start</span></Html>
      </group>
      <group position={w3(env.goal)}>
        <primitive object={bloom} position-y={0.05} />
        <mesh rotation-x={-Math.PI / 2} position-y={0.03}><ringGeometry args={[0.3, 0.42, 32]} /><meshBasicMaterial color="#ffd23a" side={THREE.DoubleSide} /></mesh>
        <Html zIndexRange={[10, 0]} position={[0, 1.5, 0]} center className="axis-label"><span>goal</span></Html>
      </group>
    </>
  );
}

/* ------------------------------------------------------------ optimisation visuals */

function PopulationPaths({ session, env, mode, weights, color, version }: { session: RunSession; env: PathEnv; mode: PathMode; weights: PathWeights; color: string; version: number }) {
  const line = useMemo(() => {
    const g = new THREE.BufferGeometry();
    return new THREE.LineSegments(g, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.45, depthWrite: false }));
  }, []);
  useEffect(() => {
    const pos: number[] = [], col: number[] = [];
    const c = new THREE.Color(color), bad = new THREE.Color('#8a3a3a');
    for (const x of session.last.positions) {
      const ev = evaluatePath(x, env, mode, weights);
      const cc = ev.feasible ? c : bad;
      for (let s = 0; s < ev.points.length - 1; s++) {
        const a = w3(ev.points[s], 0.06), b = w3(ev.points[s + 1], 0.06);
        pos.push(a.x, a.y, a.z, b.x, b.y, b.z);
        col.push(cc.r, cc.g, cc.b, cc.r, cc.g, cc.b);
      }
    }
    line.geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    line.geometry.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  }, [version, session, env, mode, weights, color, line]);
  return <primitive object={line} />;
}

function BestRoute({ ev, color, y, label }: { ev: PathEval; color: string; y: number; label: string }) {
  const pts = ev.points.map((p) => w3(p, y));
  return (
    <group>
      <Line points={pts} color={ev.feasible ? color : '#ff6b6b'} lineWidth={4} dashed={!ev.feasible} dashSize={0.3} gapSize={0.2} />
      {pts.slice(1, -1).map((p, i) => (
        <mesh key={i} position={p}><sphereGeometry args={[0.1, 12, 8]} /><meshStandardMaterial color={color} emissive={color} emissiveIntensity={0.8} /></mesh>
      ))}
      <Html zIndexRange={[10, 0]} position={pts[Math.floor(pts.length / 2)]} className="axis-label"><span style={{ color: ev.feasible ? color : '#ff6b6b' }}>{label}{ev.feasible ? '' : ' (INFEASIBLE)'}</span></Html>
    </group>
  );
}

function polyAt(pts: THREE.Vector3[], s: number) {
  let acc = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const L = pts[i].distanceTo(pts[i + 1]);
    if (acc + L >= s) {
      const t = L > 0 ? (s - acc) / L : 0;
      return { p: pts[i].clone().lerp(pts[i + 1], t), dir: pts[i + 1].clone().sub(pts[i]).normalize(), done: false };
    }
    acc += L;
  }
  const n = pts.length;
  return { p: pts[n - 1].clone(), dir: pts[n - 1].clone().sub(pts[n - 2]).normalize(), done: true };
}

function RouteTravellers({ aha, dbo, play }: { aha: PathEval | null; dbo: PathEval | null; play: number }) {
  const bird = useMemo(() => new Hummingbird('hero'), []);
  const beetle = useMemo(() => new DungBeetle('hero'), []);
  const ball = useMemo(() => new DungBall(0.2, 'hero'), []);
  const s = useRef({ a: 0, d: 0 });
  useEffect(() => { s.current = { a: 0, d: 0 }; }, [play, aha, dbo]);
  useFrame((_, rdt) => {
    const dt = Math.min(rdt, 0.05);
    bird.root.visible = !!aha?.feasible && play > 0;
    beetle.root.visible = ball.root.visible = !!dbo?.feasible && play > 0;
    if (aha?.feasible && play > 0) {
      const pts = aha.points.map((p) => w3(p, 0.75));
      s.current.a += dt * 2.2;
      const r = polyAt(pts, s.current.a);
      bird.root.position.copy(r.p);
      const yaw = Math.atan2(r.dir.x, r.dir.z);
      let dy = yaw - bird.root.rotation.y; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      bird.root.rotation.y += dy * (1 - Math.exp(-dt * 8));
      bird.state.forward = r.done ? 0 : 1;
      bird.state.bank = THREE.MathUtils.clamp(-dy * 3, -0.6, 0.6);
      bird.update(dt);
    }
    if (dbo?.feasible && play > 0) {
      const pts = dbo.points.map((p) => w3(p, 0));
      const v = 0.9;
      s.current.d += dt * v;
      const r = polyAt(pts, s.current.d);
      beetle.root.position.copy(r.p);
      beetle.root.rotation.y = Math.atan2(-r.dir.x, -r.dir.z);
      ball.root.position.copy(r.p).addScaledVector(r.dir, (0.2 + 0.42) * 0.48);
      if (!r.done) ball.roll(v * dt, r.dir.x, r.dir.z);
      beetle.pose = r.done ? 'dance' : 'roll';
      if (r.done) { beetle.root.position.copy(ball.root.position).add(new THREE.Vector3(0, 0.36, 0)); beetle.root.rotation.y += 0; }
      beetle.speed = r.done ? 0 : -v / 0.48;
      beetle.update(dt);
    }
  });
  return (
    <>
      <primitive object={bird.root} scale={0.55} />
      <primitive object={beetle.root} scale={0.48} />
      <primitive object={ball.root} />
    </>
  );
}

function Driver({ sessions, target, onTick, timing }: { sessions: { aha: RunSession; dbo: RunSession } | null; target: number; onTick: () => void; timing: React.MutableRefObject<{ aha: number; dbo: number }> }) {
  const frame = useRef(0);
  useFrame(() => {
    if (!sessions || sessions.aha.done) return;
    const k = Math.min(target, sessions.aha.records.length - 1 + 2);
    let t0 = performance.now();
    sessions.aha.ensure(k);
    timing.current.aha += performance.now() - t0;
    t0 = performance.now();
    sessions.dbo.ensure(k);
    timing.current.dbo += performance.now() - t0;
    if (++frame.current % 3 === 0 || sessions.aha.done) onTick();
  });
  return null;
}

/* ------------------------------------------------------------ page */

export default function PathLab() {
  const [mapId, setMapId] = useState('forest');
  const [env, setEnv] = useState<PathEnv>(() => makeEnv('forest'));
  const [tool, setTool] = useState<Tool>('view');
  const [legendOpen, setLegendOpen] = useState(() => window.innerWidth >= 1280);
  const [mode, setMode] = useState<PathMode>('shortest');
  const [weights, setWeights] = useState<PathWeights>({ wL: 1, wS: 0.4, wC: 0.5 });
  const [K, setK] = useState(6);
  const [N, setN] = useState(30);
  const [iters, setIters] = useState(250);
  const [seed, setSeed] = useState(11);
  const [sessions, setSessions] = useState<{ aha: RunSession; dbo: RunSession } | null>(null);
  const [version, setVersion] = useState(0);
  const [play, setPlay] = useState(0);
  const timing = useRef({ aha: 0, dbo: 0 });

  const baseline = useMemo(() => aStar(env, 0.25), [env]);
  useEffect(() => { setEnv(makeEnv(mapId)); setSessions(null); }, [mapId]);

  const run = () => {
    const problem = makePathProblem(env, K, mode, weights);
    timing.current = { aha: 0, dbo: 0 };
    setSessions(makePairedSessions(problem, N, seed, iters));
    setPlay(0);
  };
  const editEnv = (e: PathEnv) => { setEnv(e); setSessions(null); setPlay(0); };
  const onPlace = (x: number, z: number) => {
    if (tool === 'start') editEnv({ ...env, start: [x, z] });
    if (tool === 'goal') editEnv({ ...env, goal: [x, z] });
    if (tool === 'rock') editEnv({ ...env, obstacles: [...env.obstacles, { type: 'circle', x, z, r: 0.8, kind: 'rock' }] });
  };

  const bestA = sessions ? evaluatePath(sessions.aha.last.best, env, mode, weights) : null;
  const bestD = sessions ? evaluatePath(sessions.dbo.last.best, env, mode, weights) : null;
  const done = sessions?.aha.done && sessions?.dbo.done;
  const isOpen = env.obstacles.length === 0;
  const refLen = isOpen ? Math.hypot(env.goal[0] - env.start[0], env.goal[1] - env.start[1]) : baseline?.length;
  const gap = (ev: PathEval | null) => (ev?.feasible && mode === 'shortest' && refLen ? `${(((ev.length - refLen) / refLen) * 100).toFixed(1)}%` : '—');
  useEffect(() => { if (done) setPlay((p) => (p === 0 ? 1 : p)); }, [done]);

  const row = (name: string, ev: PathEval | null, ms: number, evals: number, cls: string) => (
    <tr>
      <td className={cls}>{name}</td>
      <td>{ev ? (ev.feasible ? <span style={{ color: 'var(--good)' }}>✓ feasible</span> : <span style={{ color: 'var(--bad)' }}>✕ no feasible path</span>) : '—'}</td>
      <td>{ev?.feasible ? ev.length.toFixed(3) : '—'}</td>
      <td>{ev ? ev.collisions : '—'}</td>
      <td>{ev?.feasible ? ((ev.turn * 180) / Math.PI).toFixed(1) + '°' : '—'}</td>
      <td>{ev?.feasible && Number.isFinite(ev.minClear) ? ev.minClear.toFixed(2) : '—'}</td>
      <td>{ev ? ev.cost.toFixed(4) : '—'}</td>
      <td>{gap(ev)}</td>
      <td>{evals || '—'}</td>
      <td>{ms ? ms.toFixed(0) + ' ms' : '—'}</td>
    </tr>
  );

  const conv = sessions ? [
    { name: 'AHA', color: SERIES.AHA, points: sessions.aha.records.map((r) => [r.evals, r.bestFit] as [number, number]) },
    { name: 'DBO', color: SERIES.DBO, points: sessions.dbo.records.map((r) => [r.evals, r.bestFit] as [number, number]) },
  ] : [];

  return (
    <main className="page">
      <div className="lab-top" style={{ position: 'sticky', top: 54, zIndex: 5 }}>
        <span className="crumb"><span className="hide-md">Lab 02 / </span><b>Intelligent path planning</b></span>
        <span className="tag real hide-md"><span className="dot" />real paired optimisation</span>
        <select value={mapId} onChange={(e) => setMapId(e.target.value)} aria-label="Map">{MAPS.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select>
        <div className="seg" role="group" aria-label="Objective">
          <button className={mode === 'shortest' ? 'on' : ''} onClick={() => { setMode('shortest'); setSessions(null); }}>Shortest feasible</button>
          <button className={mode === 'weighted' ? 'on' : ''} onClick={() => { setMode('weighted'); setSessions(null); }}>Weighted optimal</button>
        </div>
        <div className="seg" role="group" aria-label="Edit tool">
          {(['view', 'start', 'goal', 'rock', 'erase'] as Tool[]).map((t) => (
            <button key={t} className={tool === t ? 'on' : ''} onClick={() => setTool(t)}>{t === 'view' ? '✋ orbit' : t === 'rock' ? '+ rock' : t === 'erase' ? '⌫ erase' : `set ${t}`}</button>
          ))}
        </div>
        <label className="crumb">K <select value={K} onChange={(e) => setK(+e.target.value)}>{[3, 4, 6, 8, 10].map((v) => <option key={v}>{v}</option>)}</select></label>
        <label className="crumb">N <select value={N} onChange={(e) => setN(+e.target.value)}>{[20, 30, 50].map((v) => <option key={v}>{v}</option>)}</select></label>
        <label className="crumb">iters <select value={iters} onChange={(e) => setIters(+e.target.value)}>{[100, 250, 500].map((v) => <option key={v}>{v}</option>)}</select></label>
        <label className="crumb">margin <input type="number" step={0.05} min={0} max={1.5} value={env.margin} onChange={(e) => editEnv({ ...env, margin: Math.max(0, +e.target.value) })} style={{ width: 64 }} /></label>
        <label className="crumb">seed <input type="number" value={seed} onChange={(e) => setSeed(Math.max(0, Math.floor(+e.target.value || 0)))} style={{ width: 70 }} /></label>
        <button className="btn sm primary" onClick={run}>▶ Optimise both</button>
        {done && <button className="btn sm" onClick={() => setPlay(play + 1)}>↻ Replay routes</button>}
      </div>

      <div className="path-vp" style={{ position: 'relative', height: 'calc(100svh - 150px)', minHeight: 460, maxHeight: 900 }}>
        <Canvas shadows="percentage" dpr={[1, 1.6]} camera={{ position: [0, 17, 17], fov: 42 }}>
          <Suspense fallback={null}>
            <color attach="background" args={['#070d10']} />
            <fog attach="fog" args={['#070d10', 30, 60]} />
            <ambientLight intensity={0.35} />
            <hemisphereLight args={['#bfe8ff', '#2b2414', 0.5]} />
            <directionalLight position={[8, 16, 6]} intensity={2.4} castShadow shadow-mapSize={[2048, 2048]} shadow-camera-left={-12} shadow-camera-right={12} shadow-camera-top={12} shadow-camera-bottom={-12} shadow-bias={-0.0005} />
            <StudioEnv />
            <Ground env={env} tool={tool} onPlace={onPlace} />
            {env.obstacles.map((o, i) => (
              <ObstacleMesh key={`${mapId}-${i}-${o.x.toFixed(2)}`} o={o} idx={i} margin={env.margin} tool={tool} onErase={(j) => editEnv({ ...env, obstacles: env.obstacles.filter((_, q) => q !== j) })} />
            ))}
            <FitBoard />
            <StartGoal env={env} />
            {baseline && <Line points={baseline.points.map((p) => w3(p, 0.04))} color="#ece6d6" lineWidth={1.5} dashed dashSize={0.2} gapSize={0.15} />}
            {sessions && <PopulationPaths session={sessions.aha} env={env} mode={mode} weights={weights} color="#37d3c3" version={version} />}
            {sessions && <PopulationPaths session={sessions.dbo} env={env} mode={mode} weights={weights} color="#f2a93b" version={version} />}
            {bestA && <BestRoute ev={bestA} color="#37d3c3" y={0.12} label="AHA best" />}
            {bestD && <BestRoute ev={bestD} color="#f2a93b" y={0.16} label="DBO best" />}
            <RouteTravellers aha={done ? bestA : null} dbo={done ? bestD : null} play={play} />
            <Driver sessions={sessions} target={iters} onTick={() => setVersion((v) => v + 1)} timing={timing} />
            <OrbitControls makeDefault enableDamping maxPolarAngle={Math.PI * 0.47} target={[0, 0, 0.9]} enableRotate={tool === 'view' || tool === 'erase'} />
            <Post bloom={0.45} threshold={0.8} vignette={0.5} />
          </Suspense>
        </Canvas>
        <div className={`vp-legend panel ${legendOpen ? '' : 'closed'}`}>
          <button className="vp-legend-toggle" onClick={() => setLegendOpen(!legendOpen)} aria-expanded={legendOpen}>
            <span>Legend</span><span aria-hidden>{legendOpen ? '−' : '+'}</span>
          </button>
          {legendOpen && <>
            <div className="legend-row"><span className="swatch" style={{ background: 'var(--aha)' }} /><span><b>AHA</b> · candidates (thin), best route (thick)</span></div>
            <div className="legend-row"><span className="swatch" style={{ background: 'var(--dbo)' }} /><span><b>DBO</b> · candidates (thin), best route (thick)</span></div>
            <div className="legend-row"><span className="swatch" style={{ background: '#ece6d6' }} /><span><b>A*</b> · grid baseline, 0.25 cells (dashed)</span></div>
            <div className="legend-row"><span className="swatch" style={{ background: '#ff6b6b' }} /><span><b>Red ring</b> · safety margin · dark red = infeasible</span></div>
            <div className="dim" style={{ fontSize: 11, lineHeight: 1.4 }}>The animals replay each algorithm's best feasible route under the same 2D constraints.</div>
          </>}
        </div>
        {sessions && (
          <div className="vp-stats panel">
            <div><span className="k">iteration</span> <b className="mono">{sessions.aha.records.length - 1}</b> / {iters} {done ? '✓' : '…'}</div>
            <div className="dim">{K} waypoints → {2 * K}-D vector per candidate</div>
          </div>
        )}
      </div>

      <div className="wrap" style={{ paddingTop: 24 }}>
        <div className="panel" style={{ padding: 16, overflowX: 'auto' }}>
          <table className="table">
            <thead><tr><th>Method</th><th>Status</th><th>Length</th><th>Collisions</th><th>Turning</th><th>Min clearance</th><th>Cost</th><th>Gap vs ref.</th><th>Evals</th><th>Engine time</th></tr></thead>
            <tbody>
              {row('AHA', bestA, timing.current.aha, sessions?.aha.last.evals ?? 0, 'aha')}
              {row('DBO', bestD, timing.current.dbo, sessions?.dbo.last.evals ?? 0, 'dbo')}
              <tr>
                <td>{isOpen ? 'Straight line (analytical)' : 'A* grid baseline'}</td>
                <td>{isOpen ? '✓ optimal' : baseline ? <span style={{ color: 'var(--good)' }}>✓ path found</span> : <span style={{ color: 'var(--bad)' }}>✕ no path exists</span>}</td>
                <td>{refLen ? refLen.toFixed(3) : '—'}</td><td>0</td><td>—</td><td>—</td><td>—</td><td>ref.</td><td>—</td><td>—</td>
              </tr>
            </tbody>
          </table>
          <p className="dim" style={{ fontSize: 12, marginTop: 10 }}>
            The gap is shown only in shortest mode when both routes are feasible. A* is optimal only on its 0.25-unit 8-connected grid, so a continuous route can legitimately beat it (negative gap).
            Engine time excludes rendering. Feasibility comes first: any colliding route costs L<sub>max</sub> + 1000·(1 + overlap length), which is always worse than any feasible route.
          </p>
        </div>
        <div className="grid2">
          <div className="panel chart-card">
            <h3>Best cost vs objective evaluations</h3>
            {sessions ? <LineChart series={conv} height={200} yLabel="best cost" /> : <p className="dim">Press <b>Optimise both</b> to run AHA and DBO from the same seed and initial routes.</p>}
          </div>
          <div className="panel chart-card">
            <h3>Objective</h3>
            <Tex block>{'P = [s, w_1, \\dots, w_K, g],\\quad L(P) = \\sum_j \\lVert p_{j+1} - p_j \\rVert_2'}</Tex>
            {mode === 'shortest'
              ? <Tex block>{'\\min L(P)\\ \\text{s.t. every segment clears obstacles} \\oplus \\text{margin}'}</Tex>
              : <Tex block>{'\\min\\ w_L\\frac{L}{L_{ref}} + w_S\\frac{\\sum|\\Delta\\phi|}{\\pi} + w_C\\sum_{seg,obs}(1-\\min(d,1))^2'}</Tex>}
            {mode === 'weighted' && (
              <div className="controls-row">
                {(['wL', 'wS', 'wC'] as const).map((key) => (
                  <label key={key} className="field">{key} = {weights[key].toFixed(2)}
                    <input type="range" min={0} max={2} step={0.05} value={weights[key]} onChange={(e) => { setWeights({ ...weights, [key]: +e.target.value }); setSessions(null); }} />
                  </label>
                ))}
              </div>
            )}
            <p className="dim" style={{ fontSize: 12 }}>L<sub>ref</sub> = straight-line distance from start to goal (fixed per environment). The clearance buffer is 1.0 unit beyond the margin. The energy proxy is not shown separately: it equals length plus weighted turning, which the two terms above already cover.</p>
          </div>
        </div>
      </div>
    </main>
  );
}
