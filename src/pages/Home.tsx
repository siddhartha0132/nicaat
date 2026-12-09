import { Sparkles, Stars } from '@react-three/drei';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Suspense, useEffect, useMemo, useRef } from 'react';
import { Link } from 'react-router-dom';
import * as THREE from 'three';
import { BeetleActor, BirdActor, Post, smoothstep, StudioEnv, useReducedMotion } from '../components/SceneKit';
import Tex from '../components/Tex';
import { benchmarkById, makeBenchmarkProblem } from '../core/benchmarks';
import { makePairedSessions, type RunSession } from '../core/session';
import { rollingChoreo } from '../three/choreo';
import { makeFlowerPlant, makeGrass } from '../three/flora';
import type { Hummingbird } from '../three/hummingbird';
import { makeLandscapeMesh, makeMap, worldPoint } from '../three/landscape';
import { glowSprite, radialAlpha, soilMap, soilNormal, vnoise } from '../three/textures';

/* ----------------------------------------------------------- hummingbird vignette */

function GardenVignette({ position }: { position: [number, number, number] }) {
  const group = useRef<THREE.Group>(null!);
  const plantA = useMemo(() => makeFlowerPlant(3, 1.55), []);
  const plantB = useMemo(() => makeFlowerPlant(11, 1.15), []);
  const grass = useMemo(() => makeGrass(1200, () => {
    const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * 1.5;
    return [Math.cos(a) * r, 0, Math.sin(a) * r * 0.8];
  }, '#3d7a35', 0.38), []);
  const mouth = useRef(new THREE.Vector3());
  const ready = useRef(false);
  const pos = useRef(new THREE.Vector3());
  const prev = useRef(new THREE.Vector3());

  useFrame((s) => { grass.uniforms.uTime.value = s.clock.elapsedTime; });

  const onFrame = (b: Hummingbird, t: number, dt: number) => {
    if (!ready.current && group.current) {
      group.current.updateMatrixWorld(true);
      // pick the bloom that faces the open side (+x), feed there
      let best = -Infinity;
      for (const m of plantA.mouths) {
        const w = m.getWorldPosition(new THREE.Vector3());
        if (w.x > best) { best = w.x; mouth.current.copy(group.current.worldToLocal(w)); }
      }
      ready.current = true;
      pos.current.copy(mouth.current).add(new THREE.Vector3(1.1, 0.1, 0.35));
    }
    const M = mouth.current;
    const out = new THREE.Vector3(1, 0, 0.32).normalize();
    const hoverP = M.clone().addScaledVector(out, 1.05).add(new THREE.Vector3(0, -0.12, 0));
    const feedP = M.clone().addScaledVector(out, 0.66).add(new THREE.Vector3(0, -0.22, 0));
    const T = 15;
    const c = t % T;
    let target: THREE.Vector3;
    let forward = 0, feed = 0;
    let faceFlower = true;
    if (c < 3.5) {
      target = hoverP.clone().add(new THREE.Vector3(Math.sin(t * 0.9) * 0.05, Math.sin(t * 1.3) * 0.04, 0));
    } else if (c < 5) {
      target = hoverP.clone().lerp(feedP, smoothstep(3.5, 5, c));
    } else if (c < 8) {
      feed = 1;
      target = feedP.clone().addScaledVector(out, Math.max(0, Math.sin((c - 5) * 5)) * 0.05);
    } else if (c < 9) {
      target = feedP.clone().lerp(hoverP, smoothstep(8, 9, c));
    } else {
      const u = (c - 9) / (T - 9);
      const e = smoothstep(0, 1, u);
      target = hoverP.clone().add(new THREE.Vector3(Math.sin(2 * Math.PI * e) * 1.5, Math.sin(Math.PI * e) * 0.7, (1 - Math.cos(2 * Math.PI * e)) * 0.9));
      forward = Math.sin(Math.PI * u) ** 0.6;
      faceFlower = u > 0.92;
    }
    prev.current.copy(pos.current);
    pos.current.lerp(target, 1 - Math.exp(-dt * 6));
    b.root.position.copy(pos.current);
    const vel = pos.current.clone().sub(prev.current).divideScalar(Math.max(dt, 1e-4));
    let yaw: number;
    if (faceFlower || vel.length() < 0.15) {
      const d = M.clone().sub(pos.current);
      yaw = Math.atan2(d.x, d.z);
    } else {
      yaw = Math.atan2(vel.x, vel.z);
    }
    let dy = yaw - b.root.rotation.y;
    dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    b.root.rotation.y += dy * (1 - Math.exp(-dt * 5));
    b.state.forward = forward;
    b.state.bank = THREE.MathUtils.clamp(-dy * 2.5, -0.7, 0.7) * forward;
    b.state.feed = feed;
    b.state.spread = 0.5 + 0.5 * (1 - forward);
    b.state.freq = 13;
  };

  return (
    <group ref={group} position={position}>
      <primitive object={plantA.group} position={[0, 0, 0]} />
      <primitive object={plantB.group} position={[-0.7, 0, -0.5]} rotation-y={1.2} />
      <primitive object={grass.mesh} />
      <mesh rotation-x={-Math.PI / 2} receiveShadow>
        <circleGeometry args={[1.9, 48]} />
        <meshStandardMaterial color="#1b2a17" roughness={1} alphaMap={radialAlpha()} transparent depthWrite={false} />
      </mesh>
      <BirdActor detail="hero" scale={0.76} onFrame={onFrame} />
      <Sparkles count={40} scale={[3, 2.5, 2]} position={[0, 1.6, 0]} size={2.2} speed={0.3} color="#ffe6a8" opacity={0.8} />
    </group>
  );
}

/* ----------------------------------------------------------- beetle vignette */

function SoilMound() {
  const geo = useMemo(() => {
    const g = new THREE.CircleGeometry(2.7, 96, 0, Math.PI * 2);
    g.rotateX(-Math.PI / 2);
    const p = g.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i);
      const r = Math.hypot(x, z);
      const edge = smoothstep(2.7, 1.7, r);
      p.setY(i, 0.13 + (vnoise(x * 1.5 + 9, z * 1.5, 1e6) - 0.5) * 0.12 * edge);
    }
    g.computeVertexNormals();
    return g;
  }, []);
  const map = useMemo(() => { const t = soilMap().clone(); t.repeat.set(3, 3); t.needsUpdate = true; return t; }, []);
  const pebbles = useMemo(() => {
    const out: { p: [number, number, number]; s: number; r: number }[] = [];
    for (let i = 0; i < 26; i++) {
      const a = Math.random() * Math.PI * 2, r = 0.6 + Math.random() * 1.8;
      out.push({ p: [Math.cos(a) * r, 0.02, Math.sin(a) * r], s: 0.04 + Math.random() * 0.1, r: Math.random() * 3 });
    }
    return out;
  }, []);
  return (
    <group>
      <mesh geometry={geo} receiveShadow>
        <meshStandardMaterial map={map} normalMap={soilNormal()} normalScale={new THREE.Vector2(0.8, 0.8)} roughness={0.95} alphaMap={radialAlpha()} transparent depthWrite={false} />
      </mesh>
      {pebbles.map((pb, i) => (
        <mesh key={i} position={pb.p} rotation={[pb.r, pb.r * 2, 0]} scale={[pb.s, pb.s * 0.6, pb.s * 0.8]} castShadow>
          <dodecahedronGeometry args={[1, 1]} />
          <meshStandardMaterial color="#6d6156" roughness={0.9} />
        </mesh>
      ))}
    </group>
  );
}

function BeetleVignette({ position }: { position: [number, number, number] }) {
  const choreo = useMemo(() => rollingChoreo(1.15, 0.38), []);
  return (
    <group position={position}>
      <group scale={0.8}>
        <SoilMound />
        <BeetleActor ballRadius={0.42} onFrame={choreo} />
      </group>
      <Sparkles count={25} scale={[3, 1.2, 2]} position={[0, 0.6, 0]} size={1.6} speed={0.2} color="#ffb257" opacity={0.6} />
    </group>
  );
}

/* ----------------------------------------------------------- live optimisation backdrop */

function LiveLandscape() {
  const b = benchmarkById('rastrigin');
  const map = useMemo(() => makeMap(b, 16, 1.25), [b]);
  const mesh = useMemo(() => {
    const m = makeLandscapeMesh(map, 140, 14);
    const mat = m.material as THREE.ShaderMaterial;
    mat.uniforms.uDim.value = 0.5;
    mat.uniforms.uOpacity.value = 0.9;
    mat.uniforms.uFade.value.set(2.6, 6.4); // soft circular island: no hard ribbon edges
    mat.transparent = true;
    mat.depthWrite = false;
    return m;
  }, [map]);
  const group = useRef<THREE.Group>(null!);
  const sess = useRef<{ aha: RunSession; dbo: RunSession } | null>(null);
  const seed = useRef(1);
  const k = useRef(0);
  const acc = useRef(0);
  const N = 24;
  const mk = (color: string) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
    return new THREE.Points(g, new THREE.PointsMaterial({ map: glowSprite(), color, size: 0.55, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  };
  const ptsA = useMemo(() => mk('#37d3c3'), []);
  const ptsD = useMemo(() => mk('#f2a93b'), []);
  const restart = () => {
    sess.current = makePairedSessions(makeBenchmarkProblem('rastrigin', 2), N, seed.current++, 70);
    k.current = 0;
  };
  useEffect(() => { restart(); }, []);
  useFrame((s, dt) => {
    (mesh.material as THREE.ShaderMaterial).uniforms.uTime.value = s.clock.elapsedTime;
    if (group.current) group.current.rotation.y += dt * 0.04;
    const ss = sess.current;
    if (!ss) return;
    acc.current += dt / 0.45;
    if (acc.current >= 1) {
      acc.current = 0;
      k.current++;
      if (k.current > 70) { restart(); return; }
      ss.aha.ensure(k.current);
      ss.dbo.ensure(k.current);
    }
    const p = smoothstep(0, 1, acc.current);
    for (const [S, P] of [[ss.aha, ptsA], [ss.dbo, ptsD]] as const) {
      const a = S.records[Math.max(0, k.current - 1)], c = S.records[k.current] ?? a;
      const arr = (P.geometry.attributes.position as THREE.BufferAttribute).array as Float32Array;
      for (let i = 0; i < N; i++) {
        const x = [a.positions[i][0] + (c.positions[i][0] - a.positions[i][0]) * p, a.positions[i][1] + (c.positions[i][1] - a.positions[i][1]) * p];
        const w = worldPoint(map, x, 0.12);
        arr.set([w.x, w.y, w.z], i * 3);
      }
      P.geometry.attributes.position.needsUpdate = true;
    }
  });
  return (
    <group ref={group} position={[0, -1.02, -8.5]}>
      <primitive object={mesh} />
      <primitive object={ptsA} />
      <primitive object={ptsD} />
    </group>
  );
}

/** Keeps both vignettes framed on any aspect ratio, with a gentle pointer parallax. */
function CameraRig() {
  const { camera, pointer, size } = useThree();
  const reduced = useReducedMotion();
  useFrame((_, dt) => {
    const aspect = size.width / Math.max(1, size.height);
    const halfFov = THREE.MathUtils.degToRad(20);
    // keep |x| ≤ 4.4 visible on the z≈2.3 plane where the animals live
    const zc = THREE.MathUtils.clamp(2.3 + 4.4 / (Math.tan(halfFov) * aspect), 8.4, 14);
    const k = 1 - Math.exp(-dt * 2);
    const tx = reduced ? 0 : pointer.x * 0.25, ty = 1.3 + (reduced ? 0 : pointer.y * 0.12);
    camera.position.x += (tx - camera.position.x) * k;
    camera.position.y += (ty - camera.position.y) * k;
    camera.position.z += (zc - camera.position.z) * (reduced ? 1 : k);
    camera.lookAt(0, 0.5, 0);
  });
  return null;
}

function HeroScene() {
  return (
    <>
      <color attach="background" args={['#04080d']} />
      <fog attach="fog" args={['#04080d', 11, 30]} />
      <ambientLight intensity={0.18} />
      <mesh rotation-x={-Math.PI / 2} position={[0, -1.08, 0]} receiveShadow>
        <planeGeometry args={[80, 80]} />
        <meshStandardMaterial color="#05090b" roughness={1} />
      </mesh>
      <hemisphereLight args={['#7fd9ff', '#3a2412', 0.45]} />
      <directionalLight position={[3, 6, 5]} intensity={2.1} color="#fff1dc" castShadow shadow-mapSize={[2048, 2048]} shadow-bias={-0.0004}
        shadow-camera-left={-7} shadow-camera-right={7} shadow-camera-top={6} shadow-camera-bottom={-4} />
      <pointLight position={[-5, 3, -2]} intensity={30} color="#37d3c3" distance={14} />
      <pointLight position={[5, 2.5, -2]} intensity={30} color="#f2a93b" distance={14} />
      <StudioEnv />
      <Stars radius={60} depth={30} count={2500} factor={3} fade speed={0.4} />
      <GardenVignette position={[-2.35, -1.0, 1.7]} />
      <BeetleVignette position={[2.4, -1.0, 1.9]} />
      <LiveLandscape />
      <CameraRig />
      <Post bloom={0.85} threshold={0.55} />
    </>
  );
}

export default function Home() {
  return (
    <main>
      <section className="hero">
        <Canvas shadows="percentage" dpr={[1, 1.75]} camera={{ position: [0, 1.3, 9], fov: 40 }} gl={{ antialias: true }}>
          <Suspense fallback={null}>
            <HeroScene />
          </Suspense>
        </Canvas>
        <div className="hero-overlay">
          <div className="hero-title">NATURA</div>
          <div className="hero-sub">Nature-Inspired Computational Intelligence Laboratory</div>
          <p className="hero-tag">Watch two living metaphors, the hummingbird and the dung beetle, search mathematical landscapes in real time.</p>
          <div className="hero-cta">
            <Link className="btn primary" to="/lab">▶ Launch Simulation Lab</Link>
            <Link className="btn" to="/aha">Explore the algorithms</Link>
          </div>
        </div>
        <div className="hero-caption left">
          <span className="aha">◆ AHA</span>
          <b>Artificial Hummingbird</b>
          <span>memory-guided foraging · visit table · migration</span>
        </div>
        <div className="hero-caption right">
          <span className="dbo">◆ DBO</span>
          <b>Dung Beetle Optimizer</b>
          <span>rollers · breeders · foragers · thieves</span>
        </div>
        <div className="hero-vs"><b className="aha">AHA</b><span className="dim">VS</span><b className="dbo">DBO</b></div>
        <div className="scroll-hint">scroll ↓</div>
      </section>

      <section className="section">
        <div className="section-head">
          <span className="eyebrow">01 · The question</span>
          <h2>What does it mean to <em style={{ fontFamily: 'var(--serif)', fontWeight: 400 }}>optimize</em>?</h2>
          <p className="muted">
            Optimization is searching for the input that makes a score as small (or as large) as possible. The background
            landscape above is a real function, the Rastrigin function. Its height is the cost and its lowest valley is the answer. The glowing points
            are real AHA (teal) and DBO (amber) candidates, computed live in your browser.
          </p>
        </div>
        <div className="grid3">
          <div className="card"><span className="num">STEP 1</span><h3>Define a cost</h3><p className="muted">A function f(x) scores every candidate x. It might be a path length, sensor coverage or a benchmark like Sphere.</p><Tex block>{'\\min_{\\mathbf{x}\\in[LB,UB]^d} f(\\mathbf{x})'}</Tex></div>
          <div className="card"><span className="num">STEP 2</span><h3>Scatter a population</h3><p className="muted">Both algorithms start from the same random candidates, so the comparison is fair and reproducible from a seed.</p><Tex block>{'x_i = LB + u\\,(UB-LB),\\; u\\sim U(0,1)'}</Tex></div>
          <div className="card"><span className="num">STEP 3</span><h3>Move, evaluate, keep the better</h3><p className="muted">Each animal-inspired rule proposes a move. It is evaluated, then accepted or rejected, and the best-so-far never gets worse.</p><Tex block>{'f(\\mathbf{v}_i) < f(\\mathbf{x}_i) \\Rightarrow \\mathbf{x}_i \\leftarrow \\mathbf{v}_i'}</Tex></div>
        </div>
      </section>

      <section className="section" style={{ paddingTop: 20 }}>
        <div className="section-head">
          <span className="eyebrow">02 · Two strategies</span>
          <h2>Memory versus division of labour</h2>
        </div>
        <div className="grid2">
          <Link to="/aha" className="card link">
            <span className="eyebrow">Artificial Hummingbird Algorithm · 2022</span>
            <h3>The hummingbird remembers</h3>
            <p className="muted">Each bird owns a food source and keeps a visit table that records how long it has been since it visited each other flower. Guided foraging flies toward the most neglected, highest-quality flower.</p>
            <Tex block>{'\\mathbf{v}_i = \\mathbf{x}_{tar} + a\\,\\mathbf{D}\\odot(\\mathbf{x}_i-\\mathbf{x}_{tar})'}</Tex>
            <span className="more aha">Open the hummingbird exhibit →</span>
          </Link>
          <Link to="/dbo" className="card link">
            <span className="eyebrow dbo">Dung Beetle Optimizer · 2022/23</span>
            <h3>The beetles divide the work</h3>
            <p className="muted">The population splits into four roles: rollers, breeders, foragers and thieves. Each role follows its own rule. Rollers steer away from the worst beetle, and the breeding region shrinks over time.</p>
            <Tex block>{'\\mathbf{x}_i^{t+1} = \\mathbf{x}_i^t + \\alpha k\\,\\mathbf{x}_i^{t-1} + b\\,|\\mathbf{x}_i^t - \\mathbf{x}^w|'}</Tex>
            <span className="more dbo">Open the dung beetle exhibit →</span>
          </Link>
        </div>
      </section>

      <section className="section" style={{ paddingTop: 20 }}>
        <div className="section-head">
          <span className="eyebrow">03 · Three modes, clearly separated</span>
          <h2>Biology explains. Mathematics decides.</h2>
        </div>
        <div className="grid3">
          <div className="card"><div className="mode-pill">🌿</div><h3>Biology <span className="tag illustrative"><span className="dot" />illustrative</span></h3><p className="muted">Wing strokes, ball rolling and dances are presentation animations. They explain the metaphor and make no claim to biomechanical accuracy.</p></div>
          <div className="card"><div className="mode-pill">∑</div><h3>Mathematical <span className="tag real"><span className="dot" />real traces</span></h3><p className="muted">Every bird and beetle in the lab sits at a real candidate vector. Click one to see its exact equation, random draws and accept/reject decision.</p></div>
          <div className="card"><div className="mode-pill">⚔</div><h3>Head-to-head <span className="tag real"><span className="dot" />paired runs</span></h3><p className="muted">Both algorithms run from the same seed and initial population with equal evaluation budgets. Batch statistics use 30 paired seeds.</p></div>
        </div>
      </section>

      <section className="section" style={{ paddingTop: 20 }}>
        <div className="section-head">
          <span className="eyebrow">04 · Laboratories</span>
          <h2>Step inside</h2>
        </div>
        <div className="grid2">
          <Link to="/lab" className="card link"><span className="num">LAB 01</span><h3>3D benchmark landscapes</h3><p className="muted">Sphere, Rastrigin, Rosenbrock, Ackley and Griewank. Hummingbirds fly and beetles roll over the real surface, with play, step and scrub controls and a full equation inspector.</p></Link>
          <Link to="/path" className="card link"><span className="num">LAB 02</span><h3>Intelligent path planning</h3><p className="muted">Editable forest, maze and warehouse worlds. Both optimizers search complete routes against segment collision checks and are compared with an A* grid baseline.</p></Link>
          <Link to="/compare" className="card link"><span className="num">EVIDENCE</span><h3>Repeated seeded experiments</h3><p className="muted">Run 30 paired seeds per function and get median and IQR convergence, a Wilcoxon signed-rank test with Holm correction, and CSV/JSON export.</p></Link>
          <Link to="/research" className="card link"><span className="num">VIVA</span><h3>Research &amp; viva guide</h3><p className="muted">Primary references, how each equation maps to the code, limitations and the questions an examiner will ask.</p></Link>
        </div>
      </section>
      <footer className="footer">NATURA · AHA (Zhao, Wang &amp; Mirjalili 2022) vs DBO (Xue &amp; Shen 2022/23) · Animations illustrate algorithm state, not real animal dynamics.</footer>
    </main>
  );
}
