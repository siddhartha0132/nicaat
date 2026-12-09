import { Sparkles } from '@react-three/drei';
import { Canvas, useFrame } from '@react-three/fiber';
import { Suspense, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import * as THREE from 'three';
import { AnatomyLabels, FollowControls } from '../components/Exhibit';
import { Post, StudioEnv } from '../components/SceneKit';
import Tex, { n, nr } from '../components/Tex';
import { clampRef, dancingProposal, rollingProposal } from '../core/dbo';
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
      <AnatomyLabels anchors={{ ...hero.anchors, ...(behaviour !== 'forage' && behaviour !== 'breed' ? {} : {}) }} show={labels} />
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

export default function DboPage() {
  const [behaviour, setBehaviour] = useState<Behaviour>('roll');
  const [slow, setSlow] = useState(false);
  const [labels, setLabels] = useState(true);
  const followRef = useRef<THREE.Vector3 | null>(null);
  const rRef = useRef(1);
  const note = BEHAVIOURS.find((b) => b.id === behaviour)!.note;
  return (
    <main className="page">
      <div className="exhibit">
        <div className="exhibit-stage">
          <Canvas shadows="percentage" dpr={[1, 2]} camera={{ position: [1.6, 1.3, 2.4], fov: 38 }}>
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
              <Post bloom={0.5} threshold={0.75} />
            </Suspense>
          </Canvas>
          <div className="stage-ui">
            <span className="tag illustrative"><span className="dot" />Biology mode · illustrative animation</span>
            <div style={{ display: 'flex', gap: 8 }}>
              <button className={`btn sm ${slow ? 'on-dbo' : ''}`} onClick={() => setSlow(!slow)} aria-pressed={slow}>🐢 Slow-mo</button>
              <button className={`btn sm ${labels ? 'on-dbo' : ''}`} onClick={() => setLabels(!labels)} aria-pressed={labels}>Anatomy labels</button>
            </div>
          </div>
          <div className="behaviour-note panel">{note}</div>
          <div className="stage-bottom">
            <div className="seg" role="group" aria-label="Behaviour">
              {BEHAVIOURS.map((b) => (
                <button key={b.id} className={behaviour === b.id ? 'on dbo-on' : ''} onClick={() => setBehaviour(b.id)}>{b.label}</button>
              ))}
            </div>
          </div>
        </div>

        <div className="exhibit-text">
          <section>
            <span className="eyebrow dbo">Exhibit B · Xue &amp; Shen (2022/2023)</span>
            <h2>The Dung Beetle Optimizer</h2>
            <p className="muted">
              Dung beetles roll balls of dung away from the crowd, using the sun, moon and polarized light to keep a straight line. When lost, they climb onto the ball
              and dance to re-orient. They bury brood balls to raise their young, small beetles forage nearby, and some steal balls from others. DBO gives each of these
              behaviours to a fixed share of the population, so different individuals follow different rules.
            </p>
          </section>

          <section>
            <h3>Population roles (N = 30, reference split)</h3>
            <table className="map-table">
              <thead><tr><th>Role</th><th>Indices</th><th>Search character</th></tr></thead>
              <tbody>
                <tr><td className="dbo">Rollers</td><td>1–6 (20%)</td><td>Exploration, away from the worst beetle</td></tr>
                <tr><td className="dbo">Breeders</td><td>7–12</td><td>Exploitation inside a shrinking box around the local best</td></tr>
                <tr><td className="dbo">Foragers</td><td>13–19</td><td>Search inside a shrinking box around the global best</td></tr>
                <tr><td className="dbo">Thieves</td><td>20–30</td><td>Sampling around the global best</td></tr>
              </tbody>
            </table>
            <p className="dim" style={{ fontSize: 12.5 }}>
              The reference code hard-codes 6, 12 and 19 for N = 30. For other N, NATURA uses round(0.2N), round(0.4N) and round(19N/30). This matches the reference at N = 30 and covers every index exactly once (unit-tested).
            </p>
          </section>

          <section>
            <h3>The equations, as implemented</h3>
            <p className="muted">Rolling (r₂ &lt; 0.9 for the whole roller group in that iteration); α = +1 with p = 0.9, otherwise −1; k = 0.1, b = 0.3:</p>
            <Tex block>{'\\mathbf{x}_i(t+1) = \\mathbf{x}_i(t) + \\alpha k\\,\\mathbf{x}_i(t-1) + b\\,|\\mathbf{x}_i(t) - \\mathbf{x}^w|'}</Tex>
            <p className="muted">Dancing (r₂ ≥ 0.9); θ ∈ {'{'}1°,…,180°{'}'}:</p>
            <Tex block>{'\\mathbf{x}_i(t+1) = \\mathbf{x}_i(t) + \\tan\\theta\\,|\\mathbf{x}_i(t) - \\mathbf{x}_i(t-1)|'}</Tex>
            <p className="muted">Spawning area around the local best X*, shrinking with R:</p>
            <Tex block>{'R = 1 - \\tfrac{t}{T_{max}},\\quad L^* = \\max(X^*(1-R), LB),\\quad U^* = \\min(X^*(1+R), UB)'}</Tex>
            <Tex block>{'\\mathbf{B}_i(t+1) = X^* + \\mathbf{b}_1\\odot(\\mathbf{B}_i - L^*) + \\mathbf{b}_2\\odot(\\mathbf{B}_i - U^*),\\quad \\text{clamped to }[L^*,U^*]'}</Tex>
            <p className="muted">Foraging area around the global best X<sup>b</sup> (C₁ ~ N(0,1) scalar, C₂ ~ U(0,1)<sup>d</sup>):</p>
            <Tex block>{'\\mathbf{x}_i(t+1) = \\mathbf{x}_i + C_1(\\mathbf{x}_i - L^b) + \\mathbf{C}_2\\odot(\\mathbf{x}_i - U^b)'}</Tex>
            <p className="muted">Stealing (g ~ N(0,1)<sup>d</sup>, S = 0.5):</p>
            <Tex block>{'\\mathbf{x}_i(t+1) = X^b + S\\,\\mathbf{g}\\odot\\big(|\\mathbf{x}_i - X^*| + |\\mathbf{x}_i - X^b|\\big)'}</Tex>
            <p className="muted">Memory: each beetle keeps its personal best pX. A proposal replaces pX only if it is better, and x(t−1) is the previous pX.</p>
            <p className="dim" style={{ fontSize: 12.5 }}>
              Reference mode, reproduced as published: bounds are applied lower-then-upper, so if X* &lt; 0 makes X*(1−R) &gt; X*(1+R), the upper bound wins.
              At θ = 90°, tan(θ) is applied as is and then clamped. Both cases are unit-tested.
            </p>
          </section>

          <section>
            <h3>Worked example (illustrative, not a result)</h3>
            <WorkedDbo />
          </section>

          <section>
            <h3>Cost per iteration</h3>
            <p className="muted">O(Nd) coordinate updates, N objective evaluations, and two O(N) scans for the worst and local best. There is no pairwise memory, unlike AHA's O(N²) visit table.</p>
          </section>

          <section>
            <Link to="/lab" className="btn amber">See DBO search a real landscape →</Link>
          </section>
        </div>
      </div>
    </main>
  );
}
