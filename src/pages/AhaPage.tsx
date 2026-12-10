import { Line, Sparkles } from '@react-three/drei';
import { Canvas, useFrame } from '@react-three/fiber';
import { Suspense, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import * as THREE from 'three';
import { AnatomyLabels, FollowControls, ShiftView, StageFloor } from '../components/Exhibit';
import { Post, smoothstep, StudioEnv } from '../components/SceneKit';
import Tex, { n, nr } from '../components/Tex';
import { guidedProposal, territorialProposal } from '../core/aha';
import { makeFlowerPlant } from '../three/flora';
import { Hummingbird } from '../three/hummingbird';

type Behaviour = 'hover' | 'forward' | 'bank' | 'axial' | 'diagonal' | 'omni' | 'feed' | 'migrate';

const BEHAVIOURS: { id: Behaviour; label: string; note: string }[] = [
  { id: 'hover', label: 'Hover', note: 'Hovering: the body is inclined about 38° and the wings sweep a near-horizontal figure-8, producing lift on both the forward and the back stroke. Turn on slow motion to follow the stroke.' },
  { id: 'feed', label: 'Feed', note: 'Feeding: the bird hovers at a tubular flower and probes it with its long bill. In AHA each bird is tied to one food source, a candidate solution, and nectar quality stands for fitness.' },
  { id: 'axial', label: 'Axial flight', note: 'Axial flight: D has a single 1, so the move changes one coordinate only. Here D = (1,0,0) and the bird slides along one axis.' },
  { id: 'diagonal', label: 'Diagonal flight', note: 'Diagonal flight: D has a random subset of 1s (2 to d−1 axes when d ≥ 3, both axes when d = 2). Here D = (1,1,0).' },
  { id: 'omni', label: 'Omnidirectional', note: 'Omnidirectional flight: D = (1,1,…,1), so every coordinate moves at once. Here D = (1,1,1).' },
  { id: 'forward', label: 'Forward flight', note: 'Forward flight: the body levels out, the stroke plane tilts toward vertical and the tail closes. This animation is illustrative, not aerodynamics.' },
  { id: 'bank', label: 'Bank & turn', note: 'Banked turn: the bird rolls into the turn. In the lab, banking only smooths the path between two real candidate positions.' },
  { id: 'migrate', label: 'Migration', note: 'Migration: every 2N iterations the bird at the worst food source abandons it and flies to a new random location x = LB + u(UB − LB).' },
];

function BirdStage({ behaviour, slow, labels, followRef }: {
  behaviour: Behaviour; slow: boolean; labels: boolean; followRef: React.MutableRefObject<THREE.Vector3 | null>;
}) {
  const bird = useMemo(() => new Hummingbird('hero'), []);
  const plant = useMemo(() => makeFlowerPlant(5, 1.7), []);
  const plantGroup = useRef<THREE.Group>(null!);
  const st = useRef({ t: 0, pos: new THREE.Vector3(0, 1.1, 0), prev: new THREE.Vector3(), mig: new THREE.Vector3(1.5, 1.2, -0.5), migT: 0, mouth: null as THREE.Vector3 | null });
  const pathRef = useRef<THREE.Vector3[]>([]);
  const [axisLine, setAxisLine] = useState<[THREE.Vector3, THREE.Vector3] | null>(null);
  const lastB = useRef<Behaviour | null>(null);

  useFrame((_, rdt) => {
    const dt = Math.min(rdt, 0.05) * (slow ? 0.12 : 1);
    const s = st.current;
    s.t += dt;
    const t = s.t;
    if (!s.mouth && plantGroup.current) {
      plantGroup.current.updateMatrixWorld(true);
      let best = -Infinity;
      for (const m of plant.mouths) {
        const w = m.getWorldPosition(new THREE.Vector3());
        if (w.x > best) { best = w.x; s.mouth = w; }
      }
    }
    const home = new THREE.Vector3(0, 1.15, 0);
    let target = home.clone();
    let forward = 0, bank = 0, feed = 0;
    let face: THREE.Vector3 | null = new THREE.Vector3(0, 0, 1);
    let axis: [THREE.Vector3, THREE.Vector3] | null = null;
    const osc = (k: number) => Math.sin(t * k);
    switch (behaviour) {
      case 'hover':
        target = home.clone().add(new THREE.Vector3(osc(0.7) * 0.05, osc(1.1) * 0.04, 0));
        face = new THREE.Vector3(1, 0, 0.6);
        break;
      case 'feed': {
        const M = s.mouth ?? new THREE.Vector3(-1, 1.5, 0);
        const out = new THREE.Vector3(1, 0, 0.35).normalize();
        target = M.clone().addScaledVector(out, 0.7 + Math.max(0, Math.sin(t * 4)) * 0.05).add(new THREE.Vector3(0, -0.22, 0));
        face = out.clone().negate();
        feed = 1;
        break;
      }
      case 'axial':
      case 'diagonal':
      case 'omni': {
        const D = behaviour === 'axial' ? new THREE.Vector3(1, 0, 0) : behaviour === 'diagonal' ? new THREE.Vector3(1, 0, 1) : new THREE.Vector3(1, 0.6, 1);
        D.normalize();
        const a = Math.sin(t * 0.7) * 1.1;
        target = home.clone().addScaledVector(D, a);
        axis = [home.clone().addScaledVector(D, -1.4), home.clone().addScaledVector(D, 1.4)];
        face = new THREE.Vector3(0.3, 0, 1);
        forward = 0.15;
        break;
      }
      case 'forward': {
        const a = t * 0.55;
        target = new THREE.Vector3(Math.cos(a) * 2.6, 1.3 + Math.sin(a * 2) * 0.15, Math.sin(a) * 1.6);
        face = null;
        forward = 1;
        break;
      }
      case 'bank': {
        const a = t * 1.1;
        target = new THREE.Vector3(Math.cos(a) * 1.2, 1.3, Math.sin(a) * 1.2);
        face = null;
        forward = 0.8;
        bank = 0.75;
        break;
      }
      case 'migrate': {
        const cyc = 6;
        const c = t % cyc;
        if (c < dt * 1.5 || s.migT === 0) {
          s.migT = 1;
          s.mig.set((Math.random() - 0.5) * 4, 0.8 + Math.random() * 1.2, (Math.random() - 0.5) * 3);
        }
        const k = smoothstep(0.5, 3.5, c);
        const from = s.prev.clone();
        target = c < 0.5 ? from : s.mig.clone().add(new THREE.Vector3(0, Math.sin(k * Math.PI) * 1.2, 0));
        face = c > 3.6 ? new THREE.Vector3(1, 0, 0.5) : null;
        forward = c > 0.5 && c < 3.6 ? 1 : 0;
        break;
      }
    }
    if (lastB.current !== behaviour) { lastB.current = behaviour; setAxisLine(axis); }
    s.prev.copy(s.pos);
    s.pos.lerp(target, 1 - Math.exp(-dt * (behaviour === 'migrate' ? 2.2 : 4)));
    bird.root.position.copy(s.pos);
    const vel = s.pos.clone().sub(s.prev);
    const dir = face ?? (vel.lengthSq() > 1e-8 ? vel : new THREE.Vector3(0, 0, 1));
    const yaw = Math.atan2(dir.x, dir.z);
    let dy = yaw - bird.root.rotation.y;
    dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    bird.root.rotation.y += dy * (1 - Math.exp(-dt * 6));
    bird.state.forward = forward;
    bird.state.bank = behaviour === 'bank' ? bank : THREE.MathUtils.clamp(-dy * 3, -0.6, 0.6) * forward;
    bird.state.feed = feed;
    bird.state.spread = forward > 0.5 ? 0.2 : 1;
    bird.state.freq = 13;
    bird.update(dt);
    followRef.current = s.pos;
    // trail
    const p = pathRef.current;
    p.push(s.pos.clone());
    if (p.length > 90) p.shift();
  });

  return (
    <>
      <primitive object={bird.root} />
      <group ref={plantGroup} position={[-1.6, 0, -0.3]}>
        <primitive object={plant.group} />
      </group>
      <AnatomyLabels anchors={bird.anchors} show={labels} safeLeftFrac={0.42} />
      {axisLine && <Line points={axisLine} color="#37d3c3" lineWidth={2} dashed dashSize={0.1} gapSize={0.06} transparent opacity={0.8} />}
      <Trail pathRef={pathRef} />
    </>
  );
}

function Trail({ pathRef }: { pathRef: React.MutableRefObject<THREE.Vector3[]> }) {
  const line = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(90 * 3), 3));
    return new THREE.Line(g, new THREE.LineBasicMaterial({ color: '#37d3c3', transparent: true, opacity: 0.35 }));
  }, []);
  useFrame(() => {
    const p = pathRef.current;
    const arr = (line.geometry.attributes.position as THREE.BufferAttribute).array as Float32Array;
    p.forEach((v, i) => arr.set([v.x, v.y, v.z], i * 3));
    line.geometry.setDrawRange(0, p.length);
    line.geometry.attributes.position.needsUpdate = true;
  });
  return <primitive object={line} />;
}

export function WorkedAha() {
  const [a, setA] = useState(0.5);
  const [b, setB] = useState(-0.25);
  const sphere = (x: number[]) => x.reduce((s, v) => s + v * v, 0);
  const g = guidedProposal([3, 2], [1, 1], [1, 0], a);
  const t = territorialProposal([2, 1], [1, 1], b);
  return (
    <div className="worked">
      <p className="muted">On Sphere f(x,y) = x² + y². Drag the normal draws; each value is computed by the same function the engine uses, which is unit-tested.</p>
      <label className="field">Guided draw a ~ N(0,1): {a.toFixed(2)}<input type="range" min={-2} max={2} step={0.05} value={a} onChange={(e) => setA(+e.target.value)} /></label>
      <Tex block>{`\\mathbf{v} = \\underbrace{(1,1)}_{x_{tar}} + ${n(a, 2)}\\,\\underbrace{(1,0)}_{D}\\odot\\big((3,2)-(1,1)\\big) = ${nr(g, 3)}`}</Tex>
      <div className="row"><span>Old fitness f(3,2)</span><b className="mono">13</b></div>
      <div className="row"><span>Proposal fitness f(v)</span><b className="mono">{n(sphere(g), 4)}</b></div>
      <div className="row"><span>Decision (minimization)</span><b className={sphere(g) < 13 ? 'aha' : 'dbo'}>{sphere(g) < 13 ? 'accept → move to v' : 'reject → stay'}</b></div>
      <label className="field" style={{ marginTop: 10 }}>Territorial draw b ~ N(0,1): {b.toFixed(2)}<input type="range" min={-2} max={2} step={0.05} value={b} onChange={(e) => setB(+e.target.value)} /></label>
      <Tex block>{`\\mathbf{v} = (2,1) + (${n(b, 2)})\\,(1,1)\\odot(2,1) = ${nr(t, 4)},\\quad f = ${n(sphere(t), 4)}`}</Tex>
    </div>
  );
}

const METAPHOR: [string, string, string][] = [
  ['Flower', 'Candidate solution', 'x_i ∈ [LB, UB]^d, one per bird'],
  ['Nectar', 'Fitness', 'f(x_i), lower is better'],
  ['Memory of visits', 'Visit table', 'N×N: iterations since bird i visited source j'],
  ['Flight skills', 'Direction vector D', 'axial, diagonal or omnidirectional'],
  ['Guided foraging', 'Exploration', 'fly toward the most neglected source'],
  ['Territorial foraging', 'Exploitation', 'local search around its own source'],
  ['Migration', 'Restart', 'every 2N iterations the worst source is re-seeded'],
];

const STEPS: { title: string; text: string; tex: string }[] = [
  { title: 'Choose a flight pattern', text: 'A uniform draw r picks which coordinates may move: some (diagonal), one (axial) or all (omnidirectional).',
    tex: '\\mathbf{D} = \\begin{cases} \\text{diagonal} & r<\\tfrac13\\\\ \\text{axial} & \\tfrac13\\le r\\le\\tfrac23\\\\ \\text{omni} & r>\\tfrac23 \\end{cases}' },
  { title: 'Guided foraging (p = ½)', text: 'The target is the source with the largest visit age; ties go to the better fitness.',
    tex: '\\mathbf{v}_i = \\mathbf{x}_{tar} + a\\,\\mathbf{D}\\odot(\\mathbf{x}_i - \\mathbf{x}_{tar}),\\ a\\sim N(0,1)' },
  { title: 'Territorial foraging (p = ½)', text: 'A local move scaled by the bird’s own coordinates.',
    tex: '\\mathbf{v}_i = \\mathbf{x}_i + b\\,\\mathbf{D}\\odot\\mathbf{x}_i,\\ b\\sim N(0,1)' },
  { title: 'Greedy selection', text: 'Keep the proposal only if it is better. Out-of-range coordinates are re-sampled, not clipped.',
    tex: '\\mathbf{x}_i \\leftarrow \\begin{cases}\\mathbf{v}_i & f(\\mathbf{v}_i) < f(\\mathbf{x}_i)\\\\ \\mathbf{x}_i & \\text{otherwise}\\end{cases}' },
  { title: 'Update the visit table', text: 'Everyone ages by one, the visited target resets to zero, and an improved source becomes the most neglected.',
    tex: 'VT_{i,:} \\mathrel{+}= 1,\\ VT_{i,tar}=0,\\ VT_{:,i} = \\max_j VT_{:,j}+1' },
  { title: 'Migrate every 2N iterations', text: 'The worst source is replaced by a uniform random point (one extra evaluation).',
    tex: '\\mathbf{x}_{worst} = LB + \\mathbf{u}\\odot(UB-LB)' },
];

export default function AhaPage() {
  const [behaviour, setBehaviour] = useState<Behaviour>('hover');
  const [slow, setSlow] = useState(false);
  const [labels, setLabels] = useState(true);
  const followRef = useRef<THREE.Vector3 | null>(null);
  const note = BEHAVIOURS.find((b) => b.id === behaviour)!.note;
  return (
    <main className="page exhibit-page ex-aha">
      <section className="ex-hero">
        <Canvas shadows="percentage" dpr={[1, 2]} camera={{ position: [1.2, 1.5, 3.2], fov: 38 }}>
          <Suspense fallback={null}>
            <color attach="background" args={['#060b11']} />
            <fog attach="fog" args={['#060b11', 6, 16]} />
            <ambientLight intensity={0.25} />
            <directionalLight position={[3, 5, 4]} intensity={2.4} castShadow shadow-mapSize={[2048, 2048]} shadow-bias={-0.0004} />
            <spotLight position={[-3, 3, -3]} intensity={40} angle={0.6} penumbra={1} color="#37d3c3" />
            <spotLight position={[3, 2, -3]} intensity={25} angle={0.6} penumbra={1} color="#ffb257" />
            <StudioEnv />
            <StageFloor />
            <BirdStage behaviour={behaviour} slow={slow} labels={labels} followRef={followRef} />
            <Sparkles count={50} scale={[6, 3, 5]} position={[0, 1.5, 0]} size={1.8} speed={0.25} color="#cffff7" opacity={0.5} />
            <FollowControls follow={followRef} />
            <ShiftView frac={0.2} />
            <Post bloom={0.6} threshold={0.7} />
          </Suspense>
        </Canvas>
        <div className="ex-scrim" />

        <div className="ex-intro">
          <span className="tag illustrative"><span className="dot" />Biology mode · illustrative animation</span>
          <span className="eyebrow">Exhibit A · Zhao, Wang &amp; Mirjalili · 2022</span>
          <h1>Artificial{' '}<br />Hummingbird{' '}<br /><em>Algorithm</em></h1>
          <p>
            Hummingbirds remember which flowers they drained and when. AHA turns that memory into an optimizer: every bird owns a candidate
            solution, and a <b>visit table</b> steers it toward the flowers it has neglected longest.
          </p>
          <div className="ex-facts">
            <span><b>N×N</b> visit table</span>
            <span><b>3</b> flight patterns</span>
            <span><b>N</b> evals / iteration</span>
          </div>
          <div className="ex-cta">
            <a className="btn primary" href="#aha-maths">Read the maths ↓</a>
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

      <div className="ex-content" id="aha-maths">
        <section className="ex-block">
          <header><span className="eyebrow">01 · Metaphor → mathematics</span><h2>What each part of the bird means</h2></header>
          <div className="meta-grid">
            {METAPHOR.map(([bio, role, math]) => (
              <div key={bio} className="meta-card">
                <span className="meta-bio">{bio}</span>
                <span className="meta-arrow" aria-hidden>→</span>
                <b>{role}</b>
                <span className="meta-math">{math}</span>
              </div>
            ))}
          </div>
        </section>

        <section className="ex-block">
          <header><span className="eyebrow">02 · One iteration, as implemented</span><h2>The update rule, step by step</h2></header>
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
            <span className="eyebrow">03 · Try it</span>
            <h3>Worked example <span className="dim">(illustrative, not a result)</span></h3>
            <WorkedAha />
          </div>
          <div className="ex-card">
            <span className="eyebrow">04 · Implementation notes</span>
            <h3>Faithful to the reference code</h3>
            <ul className="notes">
              <li>Out-of-bounds coordinates are <b>re-sampled uniformly</b>, as in SpaceBound(), not clipped.</li>
              <li>Edge case d = 1: diagonal flight reduces to axial.</li>
              <li>Memory: population O(Nd) plus the visit table O(N²).</li>
              <li>Time: each improved source rescans the table, so up to O(N³) per iteration in this direct implementation.</li>
              <li>Evaluations: N per iteration, plus 1 at each migration.</li>
            </ul>
          </div>
        </section>

        <section className="ex-band">
          <div>
            <h2>See AHA search a real landscape</h2>
            <p>Every bird in the Simulation Lab is a real candidate vector. Click one to see its exact equation and visit-table row.</p>
          </div>
          <div className="ex-cta">
            <Link to="/lab" className="btn primary">Open the Simulation Lab →</Link>
            <Link to="/dbo" className="btn ghost">Next: Dung Beetle Optimizer</Link>
          </div>
        </section>
      </div>
    </main>
  );
}
