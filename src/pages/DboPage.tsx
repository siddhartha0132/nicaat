import { Sparkles } from '@react-three/drei';
import { Canvas, useFrame } from '@react-three/fiber';
import { Suspense, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import * as THREE from 'three';
import { AnatomyLabels, FollowControls, ShiftView } from '../components/Exhibit';
import { Post, StudioEnv } from '../components/SceneKit';
import Tex, { n, nr } from '../components/Tex';
import { clampRef, dancingProposal, dboRole, rollingProposal, type DboRole } from '../core/dbo';
import { DungBall, DungBeetle } from '../three/beetle';
import { rollingChoreo } from '../three/choreo';
import { makeGrass } from '../three/flora';
import { radialAlpha, soilMap, soilNormal } from '../three/textures';

type Behaviour = 'roll' | 'dance' | 'walk' | 'breed' | 'forage' | 'steal';

const BEHAVIOURS: { id: Behaviour; label: string; note: string }[] = [
  { id: 'roll', label: 'Ball rolling', note: 'Roller: head down, walking backwards with the hind legs on the ball. In DBO the roll is steered away from the worst beetle, b·|x − x_worst|, and carries momentum from the previous position, αk·x(t−1).' },
  { id: 'dance', label: 'Orientation dance', note: 'Dance: when obstacles block the way, a real beetle climbs onto its ball and turns to re-orient. In DBO, with probability 0.1, rollers take a tangent step, x + tan(θ)|x − x(t−1)|.' },
  { id: 'breed', label: 'Breeding (brood ball)', note: 'Breeder: lays brood balls in a safe spawning area. That area is a box around the local best which shrinks as R = 1 − t/T falls. The amber square is the dynamic bound [L*, U*].' },
  { id: 'forage', label: 'Foraging', note: 'Small beetle: forages inside an optimal foraging area around the global best, which also shrinks with R. It uses a normal draw C₁ and a uniform vector C₂.' },
  { id: 'steal', label: 'Stealing', note: 'Thief: steals dung balls from others. In DBO, thieves jump close to the global best: x_best + S·g⊙(|x − x*| + |x − x_best|), with S = 0.5.' },
  { id: 'walk', label: 'Walk (gait)', note: 'Tripod gait: legs L1, R2 and L3 alternate with R1, L2 and R3. This is a presentation animation only, and gait never decides optimization coordinates.' },
];

function SoilStage() {
  const map = useMemo(() => { const t = soilMap().clone(); t.repeat.set(4, 4); t.needsUpdate = true; return t; }, []);
  const grass = useMemo(() => makeGrass(900, () => {
    const a = Math.random() * Math.PI * 2, r = 3.2 + Math.random() * 1.6;
    return [Math.cos(a) * r, 0, Math.sin(a) * r];
  }, '#5d7a34', 0.5), []);
  useFrame((s) => { grass.uniforms.uTime.value = s.clock.elapsedTime; });
  const pebbles = useMemo(() => Array.from({ length: 40 }, () => {
    const a = Math.random() * Math.PI * 2, r = 1 + Math.random() * 3.5;
    return { p: [Math.cos(a) * r, 0.01, Math.sin(a) * r] as [number, number, number], s: 0.03 + Math.random() * 0.09, r: Math.random() * 6 };
  }), []);
  return (
    <group>
      <mesh rotation-x={-Math.PI / 2} receiveShadow>
        <circleGeometry args={[5.5, 96]} />
        <meshStandardMaterial map={map} normalMap={soilNormal()} roughness={0.95} alphaMap={radialAlpha()} transparent />
      </mesh>
      <primitive object={grass.mesh} />
      {pebbles.map((pb, i) => (
        <mesh key={i} position={pb.p} rotation={[pb.r, pb.r * 2, 0]} scale={[pb.s, pb.s * 0.6, pb.s * 0.8]} castShadow receiveShadow>
          <dodecahedronGeometry args={[1, 1]} />
          <meshStandardMaterial color="#73665a" roughness={0.9} />
        </mesh>
      ))}
    </group>
  );
}

/** Translucent amber square for DBO's dynamic bounds (shrinks with R = 1 - t/T). */
function BoundsSquare({ center, size, color = '#f2a93b' }: { center: [number, number]; size: React.MutableRefObject<number>; color?: string }) {
  const ref = useRef<THREE.Group>(null!);
  useFrame(() => { if (ref.current) ref.current.scale.set(size.current, 1, size.current); });
  return (
    <group ref={ref} position={[center[0], 0.015, center[1]]}>
      <mesh rotation-x={-Math.PI / 2}>
        <planeGeometry args={[1, 1]} />
        <meshBasicMaterial color={color} transparent opacity={0.1} depthWrite={false} />
      </mesh>
      <lineSegments rotation-x={-Math.PI / 2}>
        <edgesGeometry args={[new THREE.PlaneGeometry(1, 1)]} />
        <lineBasicMaterial color={color} transparent opacity={0.9} />
      </lineSegments>
    </group>
  );
}

function BeetleStage({ behaviour, slow, labels, followRef, rRef }: {
  behaviour: Behaviour; slow: boolean; labels: boolean;
  followRef: React.MutableRefObject<THREE.Vector3 | null>; rRef: React.MutableRefObject<number>;
}) {
  const hero = useMemo(() => new DungBeetle('hero'), []);
  const ball = useMemo(() => new DungBall(0.42, 'hero'), []);
  const rival = useMemo(() => new DungBeetle('hero'), []);
  const brood = useMemo(() => new DungBall(0.22, 'hero'), []);
  const roll = useMemo(() => rollingChoreo(1.5, 0.4, 1e9, 0), []);
  const st = useRef({ t: 0, a: 0, yaw: 0 });
  const sizeRef = useRef(2.5);
  const forageSize = useRef(3);
  const last = useRef<Behaviour>(behaviour);

  useFrame((_, rdt) => {
    const dt = Math.min(rdt, 0.05) * (slow ? 0.15 : 1);
    const s = st.current;
    if (last.current !== behaviour) { last.current = behaviour; s.t = 0; hero.root.rotation.set(0, 0, 0); }
    s.t += dt;
    const t = s.t;
    rival.root.visible = behaviour === 'steal';
    brood.root.visible = behaviour === 'breed';
    ball.root.visible = behaviour !== 'forage' && behaviour !== 'breed' && behaviour !== 'walk' ? true : behaviour === 'walk';
    const T = 12; // pseudo max-iterations for the R schedule demo
    const R = Math.max(0.05, 1 - ((t % T) / T));
    rRef.current = R;
    switch (behaviour) {
      case 'roll':
        roll(hero, ball, t, dt);
        break;
      case 'dance': {
        ball.root.position.set(0, 0, 0);
        hero.root.position.set(0, 2 * ball.radius - 0.12, 0);
        hero.root.rotation.y += dt * 1.4;
        hero.pose = 'dance';
        hero.speed = 0;
        break;
      }
      case 'walk': {
        s.a += dt * 0.35 / 1.4;
        const P = new THREE.Vector3(Math.cos(s.a) * 1.4, 0, Math.sin(s.a) * 1.4);
        hero.root.position.copy(P);
        hero.root.rotation.y = Math.atan2(-Math.sin(s.a), Math.cos(s.a));
        hero.pose = 'walk';
        hero.speed = 0.35;
        ball.root.position.set(0, 0, 0);
        break;
      }
      case 'breed': {
        sizeRef.current = 0.6 + 2.4 * R;
        brood.root.position.set(0.15, -0.08 * (1 - R), 0.5);
        hero.root.position.set(-0.25, -0.03, 0.2);
        hero.root.rotation.y = 2.2;
        hero.pose = 'dig';
        hero.speed = 0;
        break;
      }
      case 'forage': {
        forageSize.current = 0.8 + 2.6 * R;
        s.a += dt * 0.5;
        const rad = forageSize.current * 0.32;
        const P = new THREE.Vector3(Math.cos(s.a) * rad + Math.sin(s.a * 2.3) * 0.15, 0, Math.sin(s.a) * rad);
        const prev = hero.root.position.clone();
        hero.root.position.copy(P);
        const v = P.clone().sub(prev);
        if (v.lengthSq() > 1e-10) hero.root.rotation.y = Math.atan2(v.x, v.z);
        hero.pose = 'forage';
        hero.speed = v.length() / Math.max(dt, 1e-4);
        break;
      }
      case 'steal': {
        const c = t % 9;
        // rival rolls the ball slowly; thief sprints in and takes over
        const v = 0.28;
        const ang = 0.35 + t * v / 1.8;
        const P = new THREE.Vector3(Math.cos(ang) * 1.8, 0, Math.sin(ang) * 1.8);
        const Tg = new THREE.Vector3(-Math.sin(ang), 0, Math.cos(ang));
        ball.root.position.copy(P).addScaledVector(Tg, 0.2 + ball.radius);
        ball.roll(v * dt, Tg.x, Tg.z);
        const rollYaw = Math.atan2(-Tg.x, -Tg.z);
        const thiefStart = P.clone().add(new THREE.Vector3(-2.6, 0, -1.8));
        if (c < 4) {
          rival.root.position.copy(P); rival.root.rotation.y = rollYaw; rival.pose = 'roll'; rival.speed = -v;
          const k = c / 4;
          const tp = thiefStart.clone().lerp(P.clone().addScaledVector(Tg, -0.35), k);
          const d = P.clone().sub(tp);
          hero.root.position.copy(tp); hero.root.rotation.y = Math.atan2(d.x, d.z); hero.pose = 'steal'; hero.speed = 1.0;
        } else {
          hero.root.position.copy(P); hero.root.rotation.y = rollYaw; hero.pose = 'roll'; hero.speed = -v;
          const k = Math.min(1, (c - 4) / 3);
          const away = P.clone().add(new THREE.Vector3(1.8 * k, 0, -1.2 * k));
          rival.root.position.copy(away); rival.root.rotation.y = Math.atan2(1.8, -1.2); rival.pose = k < 1 ? 'walk' : 'idle'; rival.speed = k < 1 ? 0.5 : 0;
        }
        rival.update(dt);
        break;
      }
    }
    hero.update(dt);
    followRef.current = hero.root.position.clone().add(new THREE.Vector3(0, 0.2, 0));
  });

  return (
    <>
      <primitive object={hero.root} />
      <primitive object={ball.root} />
      <primitive object={rival.root} />
      <primitive object={brood.root} />
      <AnatomyLabels anchors={{ ...hero.anchors, ...(behaviour !== 'forage' && behaviour !== 'breed' ? {} : {}) }} show={labels} safeLeftFrac={0.42} />
      {behaviour === 'breed' && <BoundsSquare center={[0.15, 0.5]} size={sizeRef} />}
      {behaviour === 'forage' && <BoundsSquare center={[0, 0]} size={forageSize} color="#ffd38a" />}
    </>
  );
}

export function WorkedDbo() {
  const [alpha, setAlpha] = useState(1);
  const [theta, setTheta] = useState(30);
  const sphere = (x: number[]) => x.reduce((s, v) => s + v * v, 0);
  const r = rollingProposal([2, 1], [1, 1], [4, 3], alpha);
  const d = clampRef(dancingProposal([2, 1], [1, 1], theta), [-5.12, -5.12], [5.12, 5.12]);
  return (
    <div className="worked">
      <p className="muted">On Sphere, with x = (2,1), x(t−1) = (1,1), x<sub>worst</sub> = (4,3), k = 0.1 and b = 0.3.</p>
      <div className="seg" style={{ width: 'fit-content' }}>
        <button className={alpha === 1 ? 'on dbo-on' : ''} onClick={() => setAlpha(1)}>α = +1 (p = 0.9)</button>
        <button className={alpha === -1 ? 'on dbo-on' : ''} onClick={() => setAlpha(-1)}>α = −1 (p = 0.1)</button>
      </div>
      <Tex block>{`\\mathbf{x}^{t+1} = (2,1) + ${alpha}\\cdot0.1\\cdot(1,1) + 0.3\\,|(2,1)-(4,3)| = ${nr(r, 2)}`}</Tex>
      <div className="row"><span>Old f(2,1)</span><b className="mono">5</b></div>
      <div className="row"><span>Proposal f</span><b className="mono">{n(sphere(r), 4)}</b></div>
      <div className="row"><span>Memory pX updated?</span><b className={sphere(r) < 5 ? 'aha' : 'dbo'}>{sphere(r) < 5 ? 'yes (better)' : 'no: proposal is worse, pX keeps (2,1)'}</b></div>
      <label className="field" style={{ marginTop: 10 }}>Dance angle θ (degrees, randperm(180,1)): {theta}°<input type="range" min={1} max={180} step={1} value={theta} onChange={(e) => setTheta(+e.target.value)} /></label>
      <Tex block>{`\\mathbf{x}^{t+1} = (2,1) + \\tan(${theta}^\\circ)\\,|(2,1)-(1,1)| \\to ${nr(d, 3)}`}</Tex>
      {theta === 90 && <p className="dim" style={{ fontSize: 12.5 }}>θ = 90°: tan ≈ 1.6×10¹⁶. The reference code still applies it, then clamps the result to the bounds. NATURA reproduces this exactly.</p>}
    </div>
  );
}

const ROLES: { id: DboRole; name: string; color: string; share: string; idx: string; text: string }[] = [
  { id: 'roller', name: 'Rollers', color: '#f2a93b', share: '20%', idx: '1–6', text: 'Explore: roll away from the worst beetle, with momentum from the previous position.' },
  { id: 'breeder', name: 'Breeders', color: '#e2733a', share: '20%', idx: '7–12', text: 'Exploit: lay brood balls inside a shrinking box around the local best.' },
  { id: 'forager', name: 'Foragers', color: '#ffd38a', share: '23%', idx: '13–19', text: 'Search a shrinking foraging area around the global best.' },
  { id: 'thief', name: 'Thieves', color: '#c98b6b', share: '37%', idx: '20–30', text: 'Jump close to the global best and sample around it.' },
];
const roleColor = (r: DboRole) => ROLES.find((x) => x.id === r)!.color;

const STEPS: { title: string; text: string; tex: string }[] = [
  { title: 'Rolling (rollers, r₂ < 0.9)', text: 'Steer away from the worst beetle; α = ±1 adds or removes momentum. k = 0.1, b = 0.3.',
    tex: '\\mathbf{x}_i(t{+}1) = \\mathbf{x}_i + \\alpha k\\,\\mathbf{x}_i(t{-}1) + b\\,|\\mathbf{x}_i - \\mathbf{x}^w|' },
  { title: 'Dancing (rollers, r₂ ≥ 0.9)', text: 'A tangent step re-orients a lost roller; θ is drawn from 1°…180°.',
    tex: '\\mathbf{x}_i(t{+}1) = \\mathbf{x}_i + \\tan\\theta\\,|\\mathbf{x}_i - \\mathbf{x}_i(t{-}1)|' },
  { title: 'Shrinking spawning area', text: 'A box around the local best X* that tightens as R falls from 1 to 0.',
    tex: '\\begin{gathered} R = 1-\\tfrac{t}{T} \\\\ L^* = \\max(X^*(1{-}R), LB),\\quad U^* = \\min(X^*(1{+}R), UB) \\end{gathered}' },
  { title: 'Breeding (breeders)', text: 'Brood balls are placed inside [L*, U*] and clamped to it.',
    tex: '\\mathbf{B}_i = X^* + \\mathbf{b}_1\\odot(\\mathbf{B}_i - L^*) + \\mathbf{b}_2\\odot(\\mathbf{B}_i - U^*)' },
  { title: 'Foraging (small beetles)', text: 'Same idea around the global best X^b, with C₁ ~ N(0,1) and C₂ ~ U(0,1)^d.',
    tex: '\\mathbf{x}_i = \\mathbf{x}_i + C_1(\\mathbf{x}_i - L^b) + \\mathbf{C}_2\\odot(\\mathbf{x}_i - U^b)' },
  { title: 'Stealing (thieves)', text: 'Sample near the global best, scaled by the distance to both bests. S = 0.5.',
    tex: '\\mathbf{x}_i = X^b + S\\,\\mathbf{g}\\odot\\big(|\\mathbf{x}_i - X^*| + |\\mathbf{x}_i - X^b|\\big)' },
];

export default function DboPage() {
  const [behaviour, setBehaviour] = useState<Behaviour>('roll');
  const [slow, setSlow] = useState(false);
  const [labels, setLabels] = useState(true);
  const followRef = useRef<THREE.Vector3 | null>(null);
  const rRef = useRef(1);
  const note = BEHAVIOURS.find((b) => b.id === behaviour)!.note;
  return (
    <main className="page exhibit-page ex-dbo">
      <section className="ex-hero">
        <Canvas shadows="percentage" dpr={[1, 2]} camera={{ position: [1.9, 1.45, 2.9], fov: 38 }}>
          <Suspense fallback={null}>
            <color attach="background" args={['#0a0806']} />
            <fog attach="fog" args={['#0a0806', 6, 15]} />
            <ambientLight intensity={0.25} />
            <hemisphereLight args={['#ffe6c4', '#2a1a0c', 0.4]} />
            <directionalLight position={[3, 5, 3]} intensity={2.6} color="#fff0d8" castShadow shadow-mapSize={[2048, 2048]} shadow-bias={-0.0004} />
            <spotLight position={[-3, 2.5, -3]} intensity={30} angle={0.7} penumbra={1} color="#ffb257" />
            <spotLight position={[3, 2, -2]} intensity={20} angle={0.7} penumbra={1} color="#37d3c3" />
            <StudioEnv warm={1.4} cool={0.6} />
            <SoilStage />
            <BeetleStage behaviour={behaviour} slow={slow} labels={labels} followRef={followRef} rRef={rRef} />
            <Sparkles count={30} scale={[6, 2, 5]} position={[0, 1, 0]} size={1.6} speed={0.2} color="#ffd59a" opacity={0.5} />
            <FollowControls follow={followRef} minDistance={0.8} />
            <ShiftView frac={0.17} />
            <Post bloom={0.5} threshold={0.75} />
          </Suspense>
        </Canvas>
        <div className="ex-scrim" />

        <div className="ex-intro">
          <span className="tag illustrative"><span className="dot" />Biology mode · illustrative animation</span>
          <span className="eyebrow dbo">Exhibit B · Xue &amp; Shen · 2022/23</span>
          <h1>Dung{' '}<br />Beetle{' '}<br /><em>Optimizer</em></h1>
          <p>
            Dung beetles roll, dance, breed, forage and steal. DBO hands each behaviour to a fixed share of the population, so
            <b> different individuals follow different rules</b>, and the search areas shrink as the run goes on.
          </p>
          <div className="ex-facts">
            <span><b>4</b> population roles</span>
            <span><b>2</b> shrinking areas</span>
            <span><b>N</b> evals / iteration</span>
          </div>
          <div className="ex-cta">
            <a className="btn amber" href="#dbo-maths">Read the maths ↓</a>
            <Link to="/lab" className="btn ghost">Watch it search →</Link>
          </div>
        </div>

        <div className="ex-tools seg glass-seg">
          <button className={slow ? 'on' : ''} onClick={() => setSlow(!slow)} aria-pressed={slow}>Slow-mo</button>
          <button className={labels ? 'on' : ''} onClick={() => setLabels(!labels)} aria-pressed={labels}>Anatomy</button>
        </div>

        <div className="ex-note glass" key={behaviour}>{note}</div>
        <div className="ex-dock glass" role="group" aria-label="Behaviour">
          {BEHAVIOURS.map((b) => (
            <button key={b.id} className={behaviour === b.id ? 'on' : ''} onClick={() => setBehaviour(b.id)}>{b.label}</button>
          ))}
        </div>
      </section>

      <div className="ex-content" id="dbo-maths">
        <section className="ex-block">
          <header><span className="eyebrow dbo">01 · Division of labour</span><h2>Four roles, one population</h2></header>
          <div className="pop-strip" aria-label="Population of 30 beetles coloured by role">
            {Array.from({ length: 30 }, (_, i) => <i key={i} style={{ background: roleColor(dboRole(i, 30)) }} title={`beetle ${i + 1}: ${dboRole(i, 30)}`} />)}
          </div>
          <div className="role-grid">
            {ROLES.map((r) => (
              <div key={r.id} className="role-card" style={{ ['--rc' as string]: r.color }}>
                <div className="role-top"><b>{r.name}</b><span className="mono">{r.share}</span></div>
                <span className="role-idx">beetles {r.idx} of 30</span>
                <p>{r.text}</p>
              </div>
            ))}
          </div>
          <p className="ex-fine">The reference code hard-codes 6, 12 and 19 for N = 30. For other N, NATURA uses round(0.2N), round(0.4N) and round(19N/30), which matches the reference at N = 30 and covers every index exactly once (unit-tested).</p>
        </section>

        <section className="ex-block">
          <header><span className="eyebrow dbo">02 · One iteration, as implemented</span><h2>The update rules, role by role</h2></header>
          <ol className="steps">
            {STEPS.map((st, i) => (
              <li key={st.title} className="step">
                <span className="step-n">{String(i + 1).padStart(2, '0')}</span>
                <div className="step-body">
                  <h3>{st.title}</h3>
                  <p>{st.text}</p>
                  <Tex block>{st.tex}</Tex>
                </div>
              </li>
            ))}
          </ol>
        </section>

        <section className="ex-block ex-split">
          <div className="ex-card">
            <span className="eyebrow dbo">03 · Try it</span>
            <h3>Worked example <span className="dim">(illustrative, not a result)</span></h3>
            <WorkedDbo />
          </div>
          <div className="ex-card">
            <span className="eyebrow dbo">04 · Implementation notes</span>
            <h3>Faithful to the reference code</h3>
            <ul className="notes">
              <li><b>Memory:</b> each beetle keeps its personal best pX; a proposal replaces it only if better, and x(t−1) is the previous pX.</li>
              <li>Bounds are applied lower-then-upper, so if X* &lt; 0 flips the box, the upper bound wins (as published).</li>
              <li>At θ = 90°, tan θ is applied as is and then clamped.</li>
              <li>Cost: O(Nd) updates, N evaluations and two O(N) scans per iteration. No pairwise memory, unlike AHA’s O(N²) visit table.</li>
            </ul>
          </div>
        </section>

        <section className="ex-band">
          <div>
            <h2>See DBO search a real landscape</h2>
            <p>In the Simulation Lab every beetle is a real personal best pX. Click one to see its role, draws and the shrinking bounds.</p>
          </div>
          <div className="ex-cta">
            <Link to="/lab" className="btn amber">Open the Simulation Lab →</Link>
            <Link to="/compare" className="btn ghost">Compare AHA vs DBO</Link>
          </div>
        </section>
      </div>
    </main>
  );
}
