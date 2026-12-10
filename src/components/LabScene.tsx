/**
 * Mathematical-mode 3D scene. Every agent position is read from a recorded optimizer trace.
 * Animation only interpolates between authoritative states; it never feeds back into the search.
 */
import { Html, Line, OrbitControls } from '@react-three/drei';
import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import type { AhaEvent } from '../core/aha';
import { dboRole, type DboEvent } from '../core/dbo';
import type { AnyEvent, RunSession } from '../core/session';
import { DungBall, DungBeetle } from '../three/beetle';
import { Hummingbird } from '../three/hummingbird';
import { makeLandscapeMesh, surfaceNormal, surfaceY, worldPoint, type LandscapeMap } from '../three/landscape';
import { smoothstep } from './SceneKit';

export interface Player { k: number; p: number; playing: boolean; speed: number }
export interface Sel { algo: 'AHA' | 'DBO'; agent: number }

const BIRD_LIFT = 0.95;
const BIRD_SCALE = 0.78;
const BEETLE_SCALE = 0.72;
const BALL_R = 0.4;

export function eventsFor(session: RunSession, k: number, agent: number): AnyEvent[] {
  return (session.events[k] ?? []).filter((e) => e.agent === agent);
}

/* --------------------------------------------------------------- landscape */

export function Landscape({ map }: { map: LandscapeMap }) {
  const mesh = useMemo(() => {
    const m = makeLandscapeMesh(map, 200, 20);
    (m.material as THREE.ShaderMaterial).uniforms.uDim.value = 0.72;
    return m;
  }, [map]);
  useEffect(() => () => { mesh.geometry.dispose(); (mesh.material as THREE.Material).dispose(); }, [mesh]);
  useFrame((s) => { (mesh.material as THREE.ShaderMaterial).uniforms.uTime.value = s.clock.elapsedTime; });
  const S = map.size / 2;
  const lo = map.domain[0], hi = map.domain[1];
  return (
    <group>
      <primitive object={mesh} />
      <Line points={[[-S, 0, S + 0.4], [S, 0, S + 0.4]]} color="#a9b4b8" lineWidth={1} />
      <Line points={[[-S - 0.4, 0, S], [-S - 0.4, 0, -S]]} color="#a9b4b8" lineWidth={1} />
      <Line points={[[-S - 0.4, 0, -S - 0.4], [-S - 0.4, map.H, -S - 0.4]]} color="#a9b4b8" lineWidth={1} />
      <Html zIndexRange={[10, 0]} position={[0, 0, S + 1.1]} center className="axis-label"><span>x₁ ∈ [{lo}, {hi}] → world X</span></Html>
      <Html zIndexRange={[10, 0]} position={[-S - 1.2, 0, 0]} center className="axis-label"><span>x₂ ∈ [{lo}, {hi}] → world Z</span></Html>
      <Html zIndexRange={[10, 0]} position={[-S - 0.4, map.H + 0.6, -S - 0.4]} center className="axis-label"><span>{map.log ? 'log₁₀(1+f)' : 'f(x₁,x₂)'} → height</span></Html>
    </group>
  );
}

/* --------------------------------------------------------------- shared helpers */

function useMarkers(n: number, color: string) {
  return useMemo(() => {
    const ring = new THREE.InstancedMesh(
      new THREE.RingGeometry(0.22, 0.3, 24).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide }),
      n,
    );
    ring.frustumCulled = false;
    const stems = new THREE.LineSegments(
      new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 6), 3)),
      new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.35 }),
    );
    stems.frustumCulled = false;
    const ghosts = new THREE.InstancedMesh(
      new THREE.IcosahedronGeometry(0.14, 1),
      new THREE.MeshBasicMaterial({ color: '#ff8b8b', transparent: true, opacity: 0.55, depthWrite: false, wireframe: true }),
      n,
    );
    ghosts.frustumCulled = false;
    const ghostLines = new THREE.LineSegments(
      new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 6), 3)),
      new THREE.LineDashedMaterial({ color: '#ff8b8b', transparent: true, opacity: 0.5, dashSize: 0.15, gapSize: 0.1 }),
    );
    ghostLines.frustumCulled = false;
    const pick = new THREE.InstancedMesh(
      new THREE.SphereGeometry(0.6, 8, 6),
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }),
      n,
    );
    pick.frustumCulled = false;
    return { ring, stems, ghosts, ghostLines, pick };
  }, [n, color]);
}

const M4 = new THREE.Matrix4();
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
const UP = new THREE.Vector3(0, 1, 0);

/* --------------------------------------------------------------- hummingbird swarm (AHA) */

export function BirdSwarm({ session, map, player, selected, onSelect, showGhosts, selPos }: {
  session: RunSession; map: LandscapeMap; player: React.MutableRefObject<Player>;
  selected: Sel | null; onSelect: (s: Sel) => void; showGhosts: boolean; selPos: React.MutableRefObject<THREE.Vector3 | null>;
}) {
  const N = session.opt.n;
  const birds = useMemo(() => Array.from({ length: N }, () => new Hummingbird('lod')), [N, session]);
  const mk = useMarkers(N, '#37d3c3');
  const yaw = useRef<number[]>(Array(N).fill(0));
  const evCache = useRef<{ k: number; map: Map<number, AhaEvent> }>({ k: -1, map: new Map() });

  useFrame((_, rdt) => {
    const dt = Math.min(rdt, 0.05);
    const { k, p } = player.current;
    const recs = session.records;
    const r1 = recs[Math.min(k, recs.length - 1)];
    const r0 = recs[Math.max(0, Math.min(k, recs.length - 1) - 1)];
    if (evCache.current.k !== k) {
      const m = new Map<number, AhaEvent>();
      for (const e of (session.events[k] ?? []) as AhaEvent[]) if (e.foraging !== 'migration') m.set(e.agent, e);
      evCache.current = { k, map: m };
    }
    const e = smoothstep(0, 1, p);
    const stemArr = (mk.stems.geometry.attributes.position as THREE.BufferAttribute).array as Float32Array;
    const gArr = (mk.ghostLines.geometry.attributes.position as THREE.BufferAttribute).array as Float32Array;
    for (let i = 0; i < N; i++) {
      const b = birds[i];
      const A = worldPoint(map, r0.positions[i], BIRD_LIFT);
      const B = worldPoint(map, r1.positions[i], BIRD_LIFT);
      const dist = A.distanceTo(B);
      const P = A.clone().lerp(B, e);
      P.y += Math.sin(Math.PI * e) * Math.min(2.6, 0.25 + dist * 0.28);
      b.root.position.copy(P);
      const ev = evCache.current.map.get(i);
      let targetYaw = yaw.current[i];
      if (dist > 1e-3 && p < 1) targetYaw = Math.atan2(B.x - A.x, B.z - A.z);
      else if (ev?.targetPos) { const T = worldPoint(map, ev.targetPos, 0); targetYaw = Math.atan2(T.x - P.x, T.z - P.z); }
      let dy = targetYaw - b.root.rotation.y;
      dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      b.root.rotation.y += dy * (1 - Math.exp(-dt * 6));
      yaw.current[i] = targetYaw;
      const moving = dist > 0.05 && p < 1;
      b.state.forward = moving ? Math.min(1, Math.sin(Math.PI * e) * 1.6) : 0;
      b.state.bank = THREE.MathUtils.clamp(-dy * 2, -0.6, 0.6) * b.state.forward;
      b.state.freq = 12;
      b.update(dt);

      const gy = surfaceY(map, P.x, P.z) + 0.03;
      M4.makeTranslation(P.x, gy, P.z);
      mk.ring.setMatrixAt(i, M4);
      stemArr.set([P.x, gy, P.z, P.x, P.y - 0.05, P.z], i * 6);
      M4.makeTranslation(P.x, P.y, P.z);
      mk.pick.setMatrixAt(i, M4);

      if (showGhosts && ev && !ev.accepted) {
        const G = worldPoint(map, ev.bounded, BIRD_LIFT);
        M4.makeTranslation(G.x, G.y, G.z);
        mk.ghosts.setMatrixAt(i, M4);
        gArr.set([P.x, P.y, P.z, G.x, G.y, G.z], i * 6);
      } else {
        mk.ghosts.setMatrixAt(i, ZERO);
        gArr.fill(0, i * 6, i * 6 + 6);
      }
      if (selected?.algo === 'AHA' && selected.agent === i) selPos.current = P.clone();
    }
    mk.ring.instanceMatrix.needsUpdate = true;
    mk.pick.instanceMatrix.needsUpdate = true;
    mk.pick.computeBoundingSphere();
    mk.ghosts.instanceMatrix.needsUpdate = true;
    mk.stems.geometry.attributes.position.needsUpdate = true;
    mk.ghostLines.geometry.attributes.position.needsUpdate = true;
    mk.ghostLines.computeLineDistances();
  });

  return (
    <group>
      {birds.map((b, i) => <primitive key={i} object={b.root} scale={BIRD_SCALE} />)}
      <primitive object={mk.ring} />
      <primitive object={mk.stems} />
      <primitive object={mk.ghosts} />
      <primitive object={mk.ghostLines} />
      <primitive object={mk.pick} onClick={(ev: any) => { ev.stopPropagation(); if (ev.instanceId !== undefined) onSelect({ algo: 'AHA', agent: ev.instanceId }); }}
        onPointerOver={() => (document.body.style.cursor = 'pointer')} onPointerOut={() => (document.body.style.cursor = '')} />
    </group>
  );
}

/* --------------------------------------------------------------- dung beetle swarm (DBO) */

export function BeetleSwarm({ session, map, player, selected, onSelect, showGhosts, selPos }: {
  session: RunSession; map: LandscapeMap; player: React.MutableRefObject<Player>;
  selected: Sel | null; onSelect: (s: Sel) => void; showGhosts: boolean; selPos: React.MutableRefObject<THREE.Vector3 | null>;
}) {
  const N = session.opt.n;
  const roles = useMemo(() => Array.from({ length: N }, (_, i) => dboRole(i, N)), [N]);
  const beetles = useMemo(() => Array.from({ length: N }, () => new DungBeetle('lod')), [N, session]);
  const balls = useMemo(() => roles.map((r) => (r === 'roller' ? new DungBall(BALL_R * BEETLE_SCALE, 'lod') : r === 'breeder' ? new DungBall(BALL_R * BEETLE_SCALE * 0.6, 'lod') : null)), [roles, session]);
  const mk = useMarkers(N, '#f2a93b');
  const st = useRef(Array.from({ length: N }, () => ({ dir: new THREE.Vector3(1, 0, 0), prev: new THREE.Vector3(), spin: 0 })));
  const evCache = useRef<{ k: number; map: Map<number, DboEvent> }>({ k: -1, map: new Map() });

  useFrame((_, rdt) => {
    const dt = Math.min(rdt, 0.05);
    const { k, p } = player.current;
    const recs = session.records;
    const kk = Math.min(k, recs.length - 1);
    const r1 = recs[kk], r0 = recs[Math.max(0, kk - 1)];
    if (evCache.current.k !== k) {
      const m = new Map<number, DboEvent>();
      for (const e of (session.events[k] ?? []) as DboEvent[]) m.set(e.agent, e);
      evCache.current = { k, map: m };
    }
    const stemArr = (mk.stems.geometry.attributes.position as THREE.BufferAttribute).array as Float32Array;
    const gArr = (mk.ghostLines.geometry.attributes.position as THREE.BufferAttribute).array as Float32Array;
    const nrm = new THREE.Vector3();
    for (let i = 0; i < N; i++) {
      const b = beetles[i], s = st.current[i], ball = balls[i], role = roles[i];
      const ev = evCache.current.map.get(i);
      const A = worldPoint(map, r0.positions[i], 0);
      const B = worldPoint(map, r1.positions[i], 0);
      const dancing = ev?.branch === 'dancing';
      const tMove = dancing ? smoothstep(0.45, 1, p) : smoothstep(0, 1, p);
      const P = A.clone().lerp(B, tMove);
      P.y = surfaceY(map, P.x, P.z);
      const d = B.clone().sub(A).setY(0);
      if (d.lengthSq() > 1e-6) s.dir.copy(d.normalize());
      const moving = A.distanceTo(B) > 0.02 && tMove > 0 && tMove < 1;
      const vel = P.distanceTo(s.prev) / Math.max(dt, 1e-4) / BEETLE_SCALE;
      s.prev.copy(P);

      // orientation: align to surface normal, then yaw
      surfaceNormal(map, P.x, P.z, nrm);
      const qAlign = new THREE.Quaternion().setFromUnitVectors(UP, nrm);
      let yawAng = Math.atan2(s.dir.x, s.dir.z);
      if (role === 'roller') yawAng += Math.PI; // walks backwards, ball leads
      const onBall = dancing && p < 0.45 && ball;
      if (onBall) { s.spin += dt * 2.2; yawAng += s.spin; }
      const qYaw = new THREE.Quaternion().setFromAxisAngle(UP, yawAng);
      b.root.quaternion.copy(qAlign).multiply(qYaw);

      if (ball) {
        const off = role === 'roller' ? (0.2 + BALL_R) * BEETLE_SCALE : 0.42 * BEETLE_SCALE;
        const side = role === 'roller' ? s.dir : new THREE.Vector3(-s.dir.z, 0, s.dir.x);
        const C = P.clone().addScaledVector(side, off);
        C.y = surfaceY(map, C.x, C.z);
        ball.root.position.copy(C);
        if (role === 'roller' && moving) ball.roll(vel * BEETLE_SCALE * dt, s.dir.x, s.dir.z);
        if (onBall) b.root.position.copy(C).add(new THREE.Vector3(0, 2 * ball.radius - 0.05, 0));
        else b.root.position.copy(P);
      } else b.root.position.copy(P);

      b.pose = onBall ? 'dance'
        : role === 'roller' ? (moving ? 'roll' : 'idle')
        : role === 'breeder' ? (moving ? 'walk' : 'dig')
        : role === 'forager' ? 'forage'
        : moving ? 'steal' : 'idle';
      b.speed = moving ? (role === 'roller' ? -vel : vel) : 0;
      b.update(dt);

      const gy = P.y + 0.03;
      M4.makeTranslation(P.x, gy, P.z);
      mk.ring.setMatrixAt(i, M4);
      stemArr.fill(0, i * 6, i * 6 + 6);
      M4.makeTranslation(P.x, P.y + 0.15, P.z);
      mk.pick.setMatrixAt(i, M4);
      if (showGhosts && ev && !ev.accepted) {
        const G = worldPoint(map, ev.bounded, 0.15);
        M4.makeTranslation(G.x, G.y, G.z);
        mk.ghosts.setMatrixAt(i, M4);
        gArr.set([P.x, P.y + 0.15, P.z, G.x, G.y, G.z], i * 6);
      } else {
        mk.ghosts.setMatrixAt(i, ZERO);
        gArr.fill(0, i * 6, i * 6 + 6);
      }
      if (selected?.algo === 'DBO' && selected.agent === i) selPos.current = P.clone();
    }
    mk.ring.instanceMatrix.needsUpdate = true;
    mk.pick.instanceMatrix.needsUpdate = true;
    mk.pick.computeBoundingSphere();
    mk.ghosts.instanceMatrix.needsUpdate = true;
    mk.stems.geometry.attributes.position.needsUpdate = true;
    mk.ghostLines.geometry.attributes.position.needsUpdate = true;
    mk.ghostLines.computeLineDistances();
  });

  return (
    <group>
      {beetles.map((b, i) => <primitive key={i} object={b.root} scale={BEETLE_SCALE} />)}
      {balls.map((b, i) => b && <primitive key={'b' + i} object={b.root} />)}
      <primitive object={mk.ring} />
      <primitive object={mk.ghosts} />
      <primitive object={mk.ghostLines} />
      <primitive object={mk.pick} onClick={(ev: any) => { ev.stopPropagation(); if (ev.instanceId !== undefined) onSelect({ algo: 'DBO', agent: ev.instanceId }); }}
        onPointerOver={() => (document.body.style.cursor = 'pointer')} onPointerOut={() => (document.body.style.cursor = '')} />
    </group>
  );
}

/* --------------------------------------------------------------- overlays */

export function BestBeacon({ map, x, color }: { map: LandscapeMap; x: number[]; color: string }) {
  const ref = useRef<THREE.Group>(null!);
  const P = worldPoint(map, x, 0);
  useFrame((s) => { if (ref.current) ref.current.children[1].scale.setScalar(1 + 0.25 * Math.sin(s.clock.elapsedTime * 3)); });
  return (
    <group ref={ref} position={P}>
      <mesh position={[0, 2.2, 0]}>
        <cylinderGeometry args={[0.03, 0.09, 4.4, 8, 1, true]} />
        <meshBasicMaterial color={color} transparent opacity={0.45} blending={THREE.AdditiveBlending} depthWrite={false} />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} position={[0, 0.05, 0]}>
        <ringGeometry args={[0.3, 0.42, 32]} />
        <meshBasicMaterial color={color} transparent opacity={0.9} side={THREE.DoubleSide} depthWrite={false} />
      </mesh>
    </group>
  );
}

export function OptimumMarker({ map, x }: { map: LandscapeMap; x: number[] }) {
  const P = worldPoint(map, x, 0.04);
  return (
    <group position={P}>
      <mesh rotation-x={-Math.PI / 2}>
        <ringGeometry args={[0.5, 0.56, 48]} />
        <meshBasicMaterial color="#ffffff" transparent opacity={0.7} side={THREE.DoubleSide} depthWrite={false} />
      </mesh>
      <Html zIndexRange={[10, 0]} center position={[0, 0.5, 0]} className="axis-label"><span>known minimum</span></Html>
    </group>
  );
}

/** Rectangle in decision space draped over the surface (DBO dynamic bounds). */
export function DrapedRect({ map, L, U, color, label }: { map: LandscapeMap; L: number[]; U: number[]; color: string; label: string }) {
  const pts = useMemo(() => {
    const lo = [Math.min(L[0], U[0]), Math.min(L[1], U[1])];
    const hi = [Math.max(L[0], U[0]), Math.max(L[1], U[1])];
    const corners = [[lo[0], lo[1]], [hi[0], lo[1]], [hi[0], hi[1]], [lo[0], hi[1]], [lo[0], lo[1]]];
    const out: THREE.Vector3[] = [];
    for (let c = 0; c < 4; c++) {
      for (let s = 0; s <= 24; s++) {
        const t = s / 24;
        const x = [corners[c][0] + (corners[c + 1][0] - corners[c][0]) * t, corners[c][1] + (corners[c + 1][1] - corners[c][1]) * t];
        out.push(worldPoint(map, x, 0.08));
      }
    }
    return out;
  }, [map, L, U]);
  return (
    <group>
      <Line points={pts} color={color} lineWidth={2} dashed dashSize={0.25} gapSize={0.12} />
      <Html zIndexRange={[10, 0]} position={pts[0]} className="axis-label"><span style={{ color }}>{label}</span></Html>
    </group>
  );
}

export function SelectedOverlay({ map, session, k, sel }: { map: LandscapeMap; session: RunSession; k: number; sel: Sel }) {
  const rec = session.records[Math.min(k, session.records.length - 1)];
  const evs = eventsFor(session, k, sel.agent);
  const ev = evs[0];
  const pos = rec.positions[sel.agent];
  const color = sel.algo === 'AHA' ? '#37d3c3' : '#f2a93b';
  const lift = sel.algo === 'AHA' ? BIRD_LIFT : 0.1;
  const P = worldPoint(map, pos, lift);
  const lines: { pts: THREE.Vector3[]; color: string; label: string }[] = [];
  if (ev) {
    const O = worldPoint(map, ev.old, lift);
    if (ev.algo === 'AHA' && ev.targetPos) lines.push({ pts: [O, worldPoint(map, ev.targetPos, BIRD_LIFT)], color: '#9ff3e8', label: `target flower #${ev.target}` });
    if (ev.algo === 'DBO') {
      const r = ev.refs;
      if (r.worst) lines.push({ pts: [O, worldPoint(map, r.worst, 0.1)], color: '#ff8b8b', label: 'worst beetle x_w' });
      if (r.localBest) lines.push({ pts: [O, worldPoint(map, r.localBest, 0.1)], color: '#ffd38a', label: 'local best X*' });
      if (r.globalBest) lines.push({ pts: [O, worldPoint(map, r.globalBest, 0.1)], color: '#ffffff', label: 'global best X_b' });
    }
    const R = worldPoint(map, ev.bounded, lift);
    lines.push({ pts: [O, R], color: ev.accepted ? '#7be0a0' : '#ff8b8b', label: ev.accepted ? 'accepted move' : 'rejected proposal' });
  }
  return (
    <group>
      <mesh position={[P.x, surfaceY(map, P.x, P.z) + 0.06, P.z]} rotation-x={-Math.PI / 2}>
        <ringGeometry args={[0.42, 0.52, 40]} />
        <meshBasicMaterial color={color} side={THREE.DoubleSide} transparent opacity={0.95} depthWrite={false} />
      </mesh>
      {lines.map((l, i) => (
        <group key={i}>
          <Line points={l.pts} color={l.color} lineWidth={1.6} dashed dashSize={0.18} gapSize={0.1} />
          <Html zIndexRange={[10, 0]} position={l.pts[1]} className="axis-label"><span style={{ color: l.color }}>{l.label}</span></Html>
        </group>
      ))}
      <Html zIndexRange={[10, 0]} position={[P.x, P.y + 0.7, P.z]} center className="sel-label">
        <span style={{ borderColor: color }}>{sel.algo} #{sel.agent}{ev && 'role' in ev ? ` · ${ev.role}` : ''}</span>
      </Html>
    </group>
  );
}

/* --------------------------------------------------------------- driver & camera */

export function PlayerDriver({ player, sessions, onIter }: {
  player: React.MutableRefObject<Player>; sessions: RunSession[]; onIter: (k: number, playing: boolean) => void;
}) {
  useFrame((_, dt) => {
    const pl = player.current;
    if (pl.p < 1) { pl.p = Math.min(1, pl.p + Math.min(dt, 0.1) * pl.speed); return; }
    if (!pl.playing) return;
    const maxK = sessions[0].maxIter;
    if (pl.k >= maxK) { pl.playing = false; onIter(pl.k, false); return; }
    for (const s of sessions) s.ensure(pl.k + 1);
    pl.k += 1;
    pl.p = 0;
    onIter(pl.k, true);
  });
  return null;
}

export function CameraRig({ mode, selPos, size }: { mode: 'orbit' | 'top' | 'follow'; selPos: React.MutableRefObject<THREE.Vector3 | null>; size: number }) {
  const ref = useRef<any>(null);
  const { camera } = useThree();
  const anim = useRef<{ pos: THREE.Vector3; tgt: THREE.Vector3; t: number } | null>(null);
  useEffect(() => {
    if (mode === 'orbit') anim.current = { pos: new THREE.Vector3(size * 0.55, size * 0.5, size * 0.68), tgt: new THREE.Vector3(0, 1, 0), t: 0 };
    if (mode === 'top') anim.current = { pos: new THREE.Vector3(0, size * 1.45, 0.01), tgt: new THREE.Vector3(0, 0, 0), t: 0 };
    if (mode === 'follow') anim.current = null;
  }, [mode, size]);
  useFrame((_, dt) => {
    const c = ref.current;
    if (!c) return;
    if (anim.current) {
      const a = anim.current;
      a.t += dt;
      const k = 1 - Math.exp(-dt * 4);
      camera.position.lerp(a.pos, k);
      c.target.lerp(a.tgt, k);
      if (a.t > 1.5) anim.current = null;
      c.update();
    } else if (mode === 'follow' && selPos.current) {
      const tgt = selPos.current;
      const delta = tgt.clone().sub(c.target).multiplyScalar(1 - Math.exp(-dt * 3));
      c.target.add(delta);
      camera.position.add(delta);
      const off = camera.position.clone().sub(c.target);
      if (off.length() > 7) camera.position.copy(c.target).add(off.setLength(THREE.MathUtils.lerp(off.length(), 6, 0.05)));
      c.update();
    }
  });
  return <OrbitControls ref={ref} makeDefault enableDamping dampingFactor={0.08} maxPolarAngle={Math.PI * 0.49} minDistance={2} maxDistance={60} />;
}
