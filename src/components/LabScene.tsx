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
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js';
import { DungBall, DungBeetle } from '../three/beetle';
import { makeFloor, makeSkirt } from '../three/diorama';
import { Hummingbird } from '../three/hummingbird';
import { makeLandscapeMesh, surfaceNormal, surfaceY, worldPoint, type LandscapeMap } from '../three/landscape';
import type { IterationRecord } from '../core/types';
import { smoothstep } from './SceneKit';

export interface Player { k: number; p: number; playing: boolean; speed: number }
export interface Sel { algo: 'AHA' | 'DBO'; agent: number }

const BIRD_LIFT = 1.0;
const BIRD_SCALE = 1.0;
const BEETLE_SCALE = 0.9;
const BALL_R = 0.4;
/** Depth of the diorama base below the lowest surface point. */
export const BASE_Y = -0.9;

export function eventsFor(session: RunSession, k: number, agent: number): AnyEvent[] {
  return (session.events[k] ?? []).filter((e) => e.agent === agent);
}

/* --------------------------------------------------------------- landscape */

export function Landscape({ map }: { map: LandscapeMap }) {
  const mesh = useMemo(() => {
    const m = makeLandscapeMesh(map, 220, 20);
    const u = (m.material as THREE.ShaderMaterial).uniforms;
    u.uDim.value = 0.82;
    u.uGrid.value = 0.06;
    return m;
  }, [map]);
  const skirt = useMemo(() => makeSkirt(map, BASE_Y), [map]);
  const floor = useMemo(() => makeFloor(), []);
  useEffect(() => () => {
    mesh.geometry.dispose(); (mesh.material as THREE.Material).dispose();
    skirt.walls.geometry.dispose(); (skirt.walls.material as THREE.Material).dispose();
    skirt.profile.geometry.dispose(); (skirt.profile.material as THREE.Material).dispose();
  }, [mesh, skirt]);
  useFrame((s) => { (mesh.material as THREE.ShaderMaterial).uniforms.uTime.value = s.clock.elapsedTime; });
  const S = map.size / 2;
  const lo = map.domain[0], hi = map.domain[1];
  return (
    <group>
      <primitive object={mesh} />
      <primitive object={skirt.walls} />
      <primitive object={skirt.profile} />
      <mesh position={[0, BASE_Y - 0.17, 0]} receiveShadow>
        <boxGeometry args={[map.size + 0.6, 0.34, map.size + 0.6]} />
        <meshStandardMaterial color="#0d1a22" roughness={0.45} metalness={0.5} />
      </mesh>
      <primitive object={floor} position-y={BASE_Y - 0.345} />
      <Html zIndexRange={[10, 0]} position={[0, BASE_Y - 0.2, S + 1.3]} center className="axis-label"><span>x₁ ∈ [{lo}, {hi}]</span></Html>
      <Html zIndexRange={[10, 0]} position={[-S - 1.5, BASE_Y - 0.2, 0]} center className="axis-label"><span>x₂ ∈ [{lo}, {hi}]</span></Html>
      <Html zIndexRange={[10, 0]} position={[-S, map.H + 0.7, -S]} center className="axis-label"><span>height = {map.log ? 'log₁₀(1+f)' : 'f(x₁,x₂)'}</span></Html>
    </group>
  );
}

/* --------------------------------------------------------------- trails & pulses */

const TRAIL_LEN = 7; // iterations of history per agent
const TRAIL_SUB = 6; // sub-samples per iteration (follows the actual flight / ground path)
const TRAIL_PTS = TRAIL_LEN * TRAIL_SUB + 1;
type PathFn = (A: THREE.Vector3, B: THREE.Vector3, t: number, out: THREE.Vector3) => THREE.Vector3;

/** Bird path between two hover points: straight in plan, with the same lift arc the bird flies. */
const birdPath: PathFn = (A, B, t, out) => {
  out.copy(A).lerp(B, t);
  out.y += Math.sin(Math.PI * t) * Math.min(2.6, 0.25 + A.distanceTo(B) * 0.28);
  return out;
};

/**
 * Fading per-agent trails (screen-space fat lines, additive). History segments are rebuilt when the
 * iteration changes; the head segment follows the agent every frame.
 */
class Trails {
  readonly obj: LineSegments2;
  private pos: Float32Array;
  private col: Float32Array;
  private hist: Float32Array; // per agent: TRAIL_PTS × (x,y,z,time)
  private histN: Int32Array;
  private color: THREE.Color;
  private tmp = new THREE.Vector3();
  private tA = new THREE.Vector3();
  private tB = new THREE.Vector3();
  k = -1;
  constructor(private n: number, color: string, width: number, private path: PathFn, private surface: (P: THREE.Vector3) => void, gain = 1) {
    const segs = (TRAIL_PTS - 1) * n;
    this.pos = new Float32Array(segs * 6);
    this.col = new Float32Array(segs * 6);
    this.hist = new Float32Array(n * TRAIL_PTS * 4);
    this.histN = new Int32Array(n);
    this.color = new THREE.Color(color).multiplyScalar(gain);
    const geo = new LineSegmentsGeometry();
    geo.setPositions(this.pos);
    geo.setColors(this.col);
    const mat = new LineMaterial({ linewidth: width, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
    this.obj = new LineSegments2(geo, mat);
    this.obj.frustumCulled = false;
    this.obj.renderOrder = 2;
  }
  /** Recompute cached history points for iteration k (movements that ended at k-1, k-2, ...). */
  rebuild(k: number, recs: IterationRecord[], map: LandscapeMap, lift: number) {
    this.k = k;
    const j0 = Math.max(1, k - TRAIL_LEN + 1);
    for (let i = 0; i < this.n; i++) {
      let c = 0;
      const base = i * TRAIL_PTS * 4;
      for (let j = j0; j <= k - 1; j++) {
        const A = worldPoint(map, recs[j - 1].positions[i], lift), B = worldPoint(map, recs[j].positions[i], lift);
        for (let s = 0; s < TRAIL_SUB; s++) {
          const t = s / TRAIL_SUB;
          this.path(A, B, t, this.tmp);
          this.surface(this.tmp);
          this.hist.set([this.tmp.x, this.tmp.y, this.tmp.z, j - 1 + t], base + c * 4);
          c++;
        }
      }
      this.histN[i] = c;
    }
  }
  /** Write agent i: cached history + the live head from A toward B at eased progress e. */
  write(i: number, A: THREE.Vector3, B: THREE.Vector3, e: number, k: number) {
    const headT = Math.max(0, k - 1) + e;
    const base = i * TRAIL_PTS * 4;
    const segBase = i * (TRAIL_PTS - 1) * 6;
    const nh = this.histN[i];
    const pts = this.hist; // reuse tail of the agent slot for head points
    let c = nh;
    for (let s = 0; s <= TRAIL_SUB && c < TRAIL_PTS; s++) {
      const t = (e * s) / TRAIL_SUB;
      this.path(this.tA.copy(A), this.tB.copy(B), t, this.tmp);
      this.surface(this.tmp);
      pts[base + c * 4] = this.tmp.x; pts[base + c * 4 + 1] = this.tmp.y; pts[base + c * 4 + 2] = this.tmp.z; pts[base + c * 4 + 3] = Math.max(0, k - 1) + t;
      c++;
    }
    const r = this.color.r, g = this.color.g, b = this.color.b;
    for (let q = 0; q < TRAIL_PTS - 1; q++) {
      const o = segBase + q * 6;
      if (q + 1 < c) {
        const p0 = base + q * 4, p1 = base + (q + 1) * 4;
        this.pos[o] = pts[p0]; this.pos[o + 1] = pts[p0 + 1]; this.pos[o + 2] = pts[p0 + 2];
        this.pos[o + 3] = pts[p1]; this.pos[o + 4] = pts[p1 + 1]; this.pos[o + 5] = pts[p1 + 2];
        const f0 = Math.pow(Math.max(0, 1 - (headT - pts[p0 + 3]) / TRAIL_LEN), 1.6) * 0.95;
        const f1 = Math.pow(Math.max(0, 1 - (headT - pts[p1 + 3]) / TRAIL_LEN), 1.6) * 0.95;
        this.col[o] = r * f0; this.col[o + 1] = g * f0; this.col[o + 2] = b * f0;
        this.col[o + 3] = r * f1; this.col[o + 4] = g * f1; this.col[o + 5] = b * f1;
      } else {
        this.pos.fill(0, o, o + 6);
        this.col.fill(0, o, o + 6);
      }
    }
  }
  commit(visible: boolean) {
    this.obj.visible = visible;
    const geo = this.obj.geometry as LineSegmentsGeometry;
    ((geo.attributes.instanceStart as THREE.InterleavedBufferAttribute).data).needsUpdate = true;
    ((geo.attributes.instanceColorStart as THREE.InterleavedBufferAttribute).data).needsUpdate = true;
  }
  dispose() { this.obj.geometry.dispose(); (this.obj.material as THREE.Material).dispose(); }
}

/** Expanding ground ripple when an agent's stored fitness improves this iteration. */
class Pulses {
  readonly mesh: THREE.InstancedMesh;
  private c = new THREE.Color();
  private base: THREE.Color;
  private m = new THREE.Matrix4();
  constructor(n: number, color: string) {
    this.base = new THREE.Color(color);
    this.mesh = new THREE.InstancedMesh(
      new THREE.RingGeometry(0.34, 0.46, 40).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }),
      n,
    );
    for (let i = 0; i < n; i++) { this.mesh.setColorAt(i, this.c.setRGB(0, 0, 0)); this.mesh.setMatrixAt(i, ZERO); }
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 3;
  }
  set(i: number, x: number, y: number, z: number, improved: boolean, p: number) {
    const s = (p - 0.4) / 0.6;
    if (!improved || s <= 0 || s >= 1) { this.mesh.setMatrixAt(i, ZERO); return; }
    const sc = 0.6 + 2.2 * s;
    this.m.makeScale(sc, 1, sc).setPosition(x, y, z);
    this.mesh.setMatrixAt(i, this.m);
    this.mesh.setColorAt(i, this.c.copy(this.base).multiplyScalar(Math.pow(1 - s, 1.4) * 1.4));
  }
  commit() {
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
  dispose() { this.mesh.geometry.dispose(); (this.mesh.material as THREE.Material).dispose(); }
}

/* --------------------------------------------------------------- shared helpers */

function useMarkers(n: number, color: string) {
  return useMemo(() => {
    const ring = new THREE.InstancedMesh(
      new THREE.RingGeometry(0.18, 0.25, 24).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.7, depthWrite: false, side: THREE.DoubleSide }),
      n,
    );
    ring.frustumCulled = false;
    const stems = new THREE.LineSegments(
      new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 6), 3)),
      new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.22 }),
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

export function BirdSwarm({ session, map, player, selected, onSelect, showGhosts, showTrails = true, selPos }: {
  session: RunSession; map: LandscapeMap; player: React.MutableRefObject<Player>;
  selected: Sel | null; onSelect: (s: Sel) => void; showGhosts: boolean; showTrails?: boolean; selPos: React.MutableRefObject<THREE.Vector3 | null>;
}) {
  const N = session.opt.n;
  const birds = useMemo(() => Array.from({ length: N }, () => new Hummingbird('lod')), [N, session]);
  const mk = useMarkers(N, '#37d3c3');
  const fx = useMemo(() => ({
    trails: new Trails(N, '#37d3c3', 2, birdPath, () => {}, 0.7),
    pulses: new Pulses(N, '#5ff0df'),
  }), [N, session]);
  useEffect(() => () => { fx.trails.dispose(); fx.pulses.dispose(); }, [fx]);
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
    const kk = Math.min(k, recs.length - 1);
    if (fx.trails.k !== kk) fx.trails.rebuild(kk, recs, map, BIRD_LIFT);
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
      if (showTrails) fx.trails.write(i, A, B, e, kk);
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
      fx.pulses.set(i, B.x, B.y - BIRD_LIFT + 0.05, B.z, kk > 0 && r1.fitness[i] < r0.fitness[i], p);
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
    fx.trails.commit(showTrails);
    fx.pulses.commit();
  });

  return (
    <group>
      <primitive object={fx.trails.obj} />
      <primitive object={fx.pulses.mesh} />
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

export function BeetleSwarm({ session, map, player, selected, onSelect, showGhosts, showTrails = true, selPos }: {
  session: RunSession; map: LandscapeMap; player: React.MutableRefObject<Player>;
  selected: Sel | null; onSelect: (s: Sel) => void; showGhosts: boolean; showTrails?: boolean; selPos: React.MutableRefObject<THREE.Vector3 | null>;
}) {
  const N = session.opt.n;
  const roles = useMemo(() => Array.from({ length: N }, (_, i) => dboRole(i, N)), [N]);
  const beetles = useMemo(() => Array.from({ length: N }, () => new DungBeetle('lod')), [N, session]);
  const balls = useMemo(() => roles.map((r) => (r === 'roller' ? new DungBall(BALL_R * BEETLE_SCALE, 'lod') : r === 'breeder' ? new DungBall(BALL_R * BEETLE_SCALE * 0.6, 'lod') : null)), [roles, session]);
  const mk = useMarkers(N, '#f2a93b');
  const fx = useMemo(() => ({
    trails: new Trails(N, '#f2a93b', 2.6, (A, B, t, out) => out.copy(A).lerp(B, t), (P) => { P.y = surfaceY(map, P.x, P.z) + 0.07; }, 1.15),
    pulses: new Pulses(N, '#ffc46b'),
  }), [N, session, map]);
  useEffect(() => () => { fx.trails.dispose(); fx.pulses.dispose(); }, [fx]);
  const st = useRef(Array.from({ length: N }, () => ({ dir: new THREE.Vector3(1, 0, 0), prev: new THREE.Vector3(), spin: 0 })));
  const evCache = useRef<{ k: number; map: Map<number, DboEvent> }>({ k: -1, map: new Map() });

  useFrame((_, rdt) => {
    const dt = Math.min(rdt, 0.05);
    const { k, p } = player.current;
    const recs = session.records;
    const kk = Math.min(k, recs.length - 1);
    const r1 = recs[kk], r0 = recs[Math.max(0, kk - 1)];
    if (fx.trails.k !== kk) fx.trails.rebuild(kk, recs, map, 0);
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
      if (showTrails) fx.trails.write(i, A, B, tMove, kk);
      fx.pulses.set(i, B.x, B.y + 0.05, B.z, kk > 0 && r1.fitness[i] < r0.fitness[i], p);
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
    fx.trails.commit(showTrails);
    fx.pulses.commit();
  });

  return (
    <group>
      <primitive object={fx.trails.obj} />
      <primitive object={fx.pulses.mesh} />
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

/** Best-so-far beacon: glides to the new best and flashes when the best improves. */
export function BestBeacon({ map, x, color, flashKey = 0 }: { map: LandscapeMap; x: number[]; color: string; flashKey?: number }) {
  const ref = useRef<THREE.Group>(null!);
  const halo = useRef<THREE.Mesh>(null!);
  const burst = useRef<THREE.Mesh>(null!);
  const beam = useRef<THREE.MeshBasicMaterial>(null!);
  const target = worldPoint(map, x, 0);
  const flashAt = useRef(-10);
  const clock = useThree((s) => s.clock);
  useEffect(() => { if (flashKey > 0) flashAt.current = clock.elapsedTime; }, [flashKey, clock]);
  useFrame((s, dt) => {
    const g = ref.current;
    if (!g) return;
    if (g.position.lengthSq() === 0) g.position.copy(target);
    g.position.lerp(target, 1 - Math.exp(-dt * 5));
    g.position.y = surfaceY(map, g.position.x, g.position.z);
    halo.current.scale.setScalar(1 + 0.18 * Math.sin(s.clock.elapsedTime * 3));
    const ft = (s.clock.elapsedTime - flashAt.current) / 1.1;
    const on = ft >= 0 && ft < 1;
    burst.current.visible = on;
    if (on) {
      burst.current.scale.setScalar(1 + ft * 7);
      (burst.current.material as THREE.MeshBasicMaterial).opacity = Math.pow(1 - ft, 1.5);
    }
    beam.current.opacity = 0.4 + (on ? 0.5 * (1 - ft) : 0);
  });
  return (
    <group ref={ref}>
      <mesh position={[0, 2.6, 0]}>
        <cylinderGeometry args={[0.035, 0.11, 5.2, 10, 1, true]} />
        <meshBasicMaterial ref={beam} color={color} transparent opacity={0.4} blending={THREE.AdditiveBlending} depthWrite={false} toneMapped={false} />
      </mesh>
      <mesh ref={halo} rotation-x={-Math.PI / 2} position={[0, 0.06, 0]}>
        <ringGeometry args={[0.3, 0.42, 40]} />
        <meshBasicMaterial color={color} transparent opacity={0.95} side={THREE.DoubleSide} depthWrite={false} toneMapped={false} />
      </mesh>
      <mesh ref={burst} rotation-x={-Math.PI / 2} position={[0, 0.08, 0]} visible={false}>
        <ringGeometry args={[0.32, 0.4, 48]} />
        <meshBasicMaterial color={color} transparent opacity={0} side={THREE.DoubleSide} depthWrite={false} blending={THREE.AdditiveBlending} toneMapped={false} />
      </mesh>
    </group>
  );
}

/** Path of the best-so-far solution: one node per improvement, joined by a line draped over the surface. */
export function BestPath({ session, k, map, color }: { session: RunSession; k: number; map: LandscapeMap; color: string }) {
  const nodes: number[][] = [];
  let last = Infinity;
  const recs = session.records;
  for (let j = 0; j <= Math.min(k, recs.length - 1); j++) {
    if (recs[j].bestFit < last) { nodes.push(recs[j].best); last = recs[j].bestFit; }
  }
  const count = nodes.length;
  const pts = useMemo(() => {
    const out: THREE.Vector3[] = [];
    for (let i = 0; i < nodes.length; i++) {
      if (i === 0) { out.push(worldPoint(map, nodes[0], 0.1)); continue; }
      const a = nodes[i - 1], b = nodes[i];
      for (let s = 1; s <= 16; s++) {
        const t = s / 16;
        out.push(worldPoint(map, [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], 0.1));
      }
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [count, session, map]);
  const dots = useMemo(() => nodes.map((x) => worldPoint(map, x, 0.1)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [count, session, map]);
  if (pts.length < 2) return null;
  return (
    <group>
      <Line points={pts} color={color} lineWidth={2.4} transparent opacity={0.85} toneMapped={false} />
      {dots.map((d, i) => (
        <mesh key={i} position={d}>
          <sphereGeometry args={[i === dots.length - 1 ? 0.13 : 0.08, 12, 8]} />
          <meshBasicMaterial color={color} toneMapped={false} />
        </mesh>
      ))}
    </group>
  );
}

export function OptimumMarker({ map, x }: { map: LandscapeMap; x: number[] }) {
  const P = worldPoint(map, x, 0.04);
  return (
    <group position={P}>
      <mesh rotation-x={-Math.PI / 2}>
        <ringGeometry args={[0.55, 0.6, 48]} />
        <meshBasicMaterial color="#ffffff" transparent opacity={0.75} side={THREE.DoubleSide} depthWrite={false} />
      </mesh>
      <mesh rotation-x={-Math.PI / 2}>
        <ringGeometry args={[0.72, 0.74, 48]} />
        <meshBasicMaterial color="#ffffff" transparent opacity={0.35} side={THREE.DoubleSide} depthWrite={false} />
      </mesh>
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

export type CamMode = 'auto' | 'orbit' | 'top' | 'follow';
export interface Focus { center: THREE.Vector3; radius: number }
export function CameraRig({ mode, selPos, size, focus }: {
  mode: CamMode; selPos: React.MutableRefObject<THREE.Vector3 | null>; size: number;
  /** Cinematic mode drifts toward the population and tightens as it converges. */
  focus?: React.MutableRefObject<Focus | null>;
}) {
  const ref = useRef<any>(null);
  const { camera } = useThree();
  const view = useThree((s) => s.size);
  const anim = useRef<{ pos: THREE.Vector3; tgt: THREE.Vector3; t: number } | null>(null);
  const fitDist = useRef(30);
  useEffect(() => {
    // frame the whole diorama (surface, walls and base) for the current viewport aspect
    const cam = camera as THREE.PerspectiveCamera;
    const aspect = view.width / Math.max(1, view.height);
    const halfV = THREE.MathUtils.degToRad(cam.fov / 2);
    const halfH = Math.atan(Math.tan(halfV) * aspect);
    const fit = Math.max((size * 0.5) / Math.tan(halfV), (size * 0.66) / Math.tan(halfH));
    fitDist.current = fit;
    if (mode === 'orbit' || mode === 'auto') anim.current = { pos: new THREE.Vector3(0.55, 0.52, 0.66).normalize().multiplyScalar(fit), tgt: new THREE.Vector3(0, 0.2, 0), t: 0 };
    if (mode === 'top') anim.current = { pos: new THREE.Vector3(0, fit * 1.15, fit * 0.03), tgt: new THREE.Vector3(0, 0, 0), t: 0 };
    if (mode === 'follow') anim.current = null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, size, view.width > view.height * 1.6, Math.round(view.width / 200)]);
  useFrame((_, dt) => {
    const c = ref.current;
    if (!c) return;
    if (anim.current) {
      const a = anim.current;
      a.t += dt;
      const k = 1 - Math.exp(-dt * 4);
      camera.position.lerp(a.pos, k);
      c.target.lerp(a.tgt, k);
      if (a.t > 1.5) { camera.position.copy(a.pos); c.target.copy(a.tgt); anim.current = null; }
      c.update();
    } else if (mode === 'auto' && focus?.current) {
      const f = focus.current;
      const k = 1 - Math.exp(-dt * 0.6);
      // keep the target between the population and the diorama centre so context stays in view
      const tgt = f.center.clone().multiplyScalar(0.85);
      c.target.lerp(tgt, k);
      const want = THREE.MathUtils.clamp(f.radius * 3 + 11, 13, fitDist.current);
      const off = camera.position.clone().sub(c.target);
      const len = THREE.MathUtils.lerp(off.length(), want, k);
      // keep a high, readable viewing angle (≥ 36° above the horizon)
      const flat = Math.hypot(off.x, off.z) || 1;
      const elev = Math.max(Math.atan2(off.y, flat), THREE.MathUtils.degToRad(36));
      off.set((off.x / flat) * Math.cos(elev), Math.sin(elev), (off.z / flat) * Math.cos(elev)).multiplyScalar(len);
      camera.position.copy(c.target).add(off);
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
  return <OrbitControls ref={ref} makeDefault enableDamping dampingFactor={0.08} maxPolarAngle={Math.PI * 0.47} minDistance={2} maxDistance={60}
    autoRotate={mode === 'auto'} autoRotateSpeed={0.45} />;
}
