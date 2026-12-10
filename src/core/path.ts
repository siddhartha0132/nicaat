/**
 * Path planning problem shared by both optimizers.
 * Candidate x = [w1x, w1z, …, wKx, wKz]; path P = [start, w1…wK, goal] on the ground plane.
 * Collision is evaluated for every full segment against obstacles inflated by (agent radius + margin).
 * Infeasible paths get cost = Lmax + 1000·(1 + violation) which strictly dominates every feasible cost.
 */
import { RNG } from './rng';
import type { Problem, Vec } from './types';

export const WORLD = 20;

export type Obstacle =
  | { type: 'circle'; x: number; z: number; r: number; kind: 'tree' | 'rock' }
  | { type: 'rect'; x: number; z: number; hw: number; hd: number; h: number; kind: 'building' | 'wall' };

export interface PathEnv {
  id: string;
  name: string;
  start: [number, number];
  goal: [number, number];
  obstacles: Obstacle[];
  margin: number;
}

export interface PathWeights { wL: number; wS: number; wC: number }
export type PathMode = 'shortest' | 'weighted';

export interface PathEval {
  cost: number;
  length: number;
  violation: number;
  collisions: number;
  feasible: boolean;
  turn: number;
  minClear: number;
  clearCost: number;
  points: [number, number][];
}

/* -------------------- geometry -------------------- */

function circleInside(px: number, pz: number, qx: number, qz: number, cx: number, cz: number, r: number) {
  const dx = qx - px, dz = qz - pz;
  const fx = px - cx, fz = pz - cz;
  const a = dx * dx + dz * dz;
  const segLen = Math.sqrt(a);
  if (a < 1e-12) return fx * fx + fz * fz < r * r ? 1e-6 : 0;
  const b = 2 * (fx * dx + fz * dz);
  const c = fx * fx + fz * fz - r * r;
  const disc = b * b - 4 * a * c;
  if (disc <= 0) return 0;
  const s = Math.sqrt(disc);
  const t1 = Math.max(0, (-b - s) / (2 * a));
  const t2 = Math.min(1, (-b + s) / (2 * a));
  return t2 > t1 ? (t2 - t1) * segLen : 0;
}

function rectInside(px: number, pz: number, qx: number, qz: number, x0: number, x1: number, z0: number, z1: number) {
  // Liang–Barsky clipping
  const dx = qx - px, dz = qz - pz;
  let t0 = 0, t1 = 1;
  const p = [-dx, dx, -dz, dz];
  const q = [px - x0, x1 - px, pz - z0, z1 - pz];
  for (let i = 0; i < 4; i++) {
    if (Math.abs(p[i]) < 1e-12) {
      if (q[i] < 0) return 0;
    } else {
      const t = q[i] / p[i];
      if (p[i] < 0) t0 = Math.max(t0, t);
      else t1 = Math.min(t1, t);
      if (t0 > t1) return 0;
    }
  }
  return (t1 - t0) * Math.hypot(dx, dz);
}

function segPointDist(px: number, pz: number, qx: number, qz: number, cx: number, cz: number) {
  const dx = qx - px, dz = qz - pz;
  const a = dx * dx + dz * dz;
  let t = a > 1e-12 ? ((cx - px) * dx + (cz - pz) * dz) / a : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px + t * dx - cx, pz + t * dz - cz);
}

/** Distance from segment to obstacle boundary (un-inflated); 0 if intersecting. */
function segObstacleDist(px: number, pz: number, qx: number, qz: number, o: Obstacle): number {
  if (o.type === 'circle') return Math.max(0, segPointDist(px, pz, qx, qz, o.x, o.z) - o.r);
  if (rectInside(px, pz, qx, qz, o.x - o.hw, o.x + o.hw, o.z - o.hd, o.z + o.hd) > 0) return 0;
  // sample along segment (rect distance); adequate for clearance cost
  let m = Infinity;
  const steps = 12;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const x = px + (qx - px) * t, z = pz + (qz - pz) * t;
    const ddx = Math.max(Math.abs(x - o.x) - o.hw, 0), ddz = Math.max(Math.abs(z - o.z) - o.hd, 0);
    m = Math.min(m, Math.hypot(ddx, ddz));
  }
  return m;
}

export function segmentViolation(px: number, pz: number, qx: number, qz: number, env: PathEnv) {
  let v = 0, hits = 0;
  const m = env.margin;
  for (const o of env.obstacles) {
    const l = o.type === 'circle'
      ? circleInside(px, pz, qx, qz, o.x, o.z, o.r + m)
      : rectInside(px, pz, qx, qz, o.x - o.hw - m, o.x + o.hw + m, o.z - o.hd - m, o.z + o.hd + m);
    if (l > 0) { v += l; hits++; }
  }
  return { v, hits };
}

export function pointBlocked(x: number, z: number, env: PathEnv, extra = 0) {
  const m = env.margin + extra;
  for (const o of env.obstacles) {
    if (o.type === 'circle') { if (Math.hypot(x - o.x, z - o.z) < o.r + m) return true; }
    else if (Math.abs(x - o.x) < o.hw + m && Math.abs(z - o.z) < o.hd + m) return true;
  }
  return false;
}

/* -------------------- objective -------------------- */

export const L_MAX_FACTOR = Math.SQRT2 * WORLD;

export function decodePath(x: Vec, env: PathEnv): [number, number][] {
  const pts: [number, number][] = [env.start];
  for (let k = 0; k < x.length; k += 2) pts.push([x[k], x[k + 1]]);
  pts.push(env.goal);
  return pts;
}

export function evaluatePath(x: Vec, env: PathEnv, mode: PathMode, w: PathWeights): PathEval {
  const pts = decodePath(x, env);
  let length = 0, violation = 0, collisions = 0, turn = 0, minClear = Infinity, clearCost = 0;
  const buffer = 1.0; // preferred safety buffer beyond the margin
  for (let s = 0; s < pts.length - 1; s++) {
    const [px, pz] = pts[s], [qx, qz] = pts[s + 1];
    length += Math.hypot(qx - px, qz - pz);
    const { v, hits } = segmentViolation(px, pz, qx, qz, env);
    violation += v;
    collisions += hits;
    if (mode === 'weighted') {
      for (const o of env.obstacles) {
        const d = segObstacleDist(px, pz, qx, qz, o) - env.margin;
        minClear = Math.min(minClear, d);
        if (d < buffer) clearCost += (buffer - Math.max(0, d)) ** 2;
      }
    }
    if (s > 0) {
      const [ax, az] = pts[s - 1];
      const ux = px - ax, uz = pz - az, vx = qx - px, vz = qz - pz;
      const nu = Math.hypot(ux, uz), nv = Math.hypot(vx, vz);
      // zero-length segments contribute no turning
      if (nu > 1e-9 && nv > 1e-9) turn += Math.acos(Math.max(-1, Math.min(1, (ux * vx + uz * vz) / (nu * nv))));
    }
  }
  if (mode !== 'weighted') {
    for (let s = 0; s < pts.length - 1; s++)
      for (const o of env.obstacles) minClear = Math.min(minClear, segObstacleDist(pts[s][0], pts[s][1], pts[s + 1][0], pts[s + 1][1], o) - env.margin);
  }
  const k = pts.length - 1;
  const Lmax = k * L_MAX_FACTOR;
  const feasible = violation === 0;
  const Lref = Math.max(1e-6, Math.hypot(env.goal[0] - env.start[0], env.goal[1] - env.start[1]));
  let cost: number;
  if (!feasible) cost = (mode === 'weighted' ? Lmax / Lref + 10 : Lmax) + 1000 * (1 + violation);
  else if (mode === 'shortest') cost = length;
  else cost = (w.wL * length) / Lref + (w.wS * turn) / Math.PI + w.wC * clearCost;
  return { cost, length, violation, collisions, feasible, turn, minClear, clearCost, points: pts };
}

export function makePathProblem(env: PathEnv, K: number, mode: PathMode, w: PathWeights): Problem {
  return {
    id: 'path',
    name: 'Path planning',
    dim: 2 * K,
    lb: Array(2 * K).fill(0),
    ub: Array(2 * K).fill(WORLD),
    evaluate: (x) => evaluatePath(x, env, mode, w).cost,
  };
}

/* -------------------- A* baseline on a grid -------------------- */

export function aStar(env: PathEnv, res = 0.25) {
  const N = Math.round(WORLD / res) + 1;
  const blocked = new Uint8Array(N * N);
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) blocked[i * N + j] = pointBlocked(i * res, j * res, env) ? 1 : 0;
  const toCell = (p: [number, number]) => [Math.round(p[0] / res), Math.round(p[1] / res)];
  const [si, sj] = toCell(env.start), [gi, gj] = toCell(env.goal);
  if (blocked[si * N + sj] || blocked[gi * N + gj]) return null;
  const g = new Float64Array(N * N).fill(Infinity);
  const came = new Int32Array(N * N).fill(-1);
  const closed = new Uint8Array(N * N);
  const h = (i: number, j: number) => Math.hypot(i - gi, j - gj);
  // binary heap
  const heap: [number, number][] = [];
  const push = (f: number, id: number) => {
    heap.push([f, id]);
    let c = heap.length - 1;
    while (c > 0) { const p = (c - 1) >> 1; if (heap[p][0] <= heap[c][0]) break; [heap[p], heap[c]] = [heap[c], heap[p]]; c = p; }
  };
  const pop = () => {
    const top = heap[0], last = heap.pop()!;
    if (heap.length) {
      heap[0] = last;
      let c = 0;
      for (;;) {
        const l = 2 * c + 1, r = l + 1;
        let m = c;
        if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
        if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
        if (m === c) break;
        [heap[m], heap[c]] = [heap[c], heap[m]];
        c = m;
      }
    }
    return top;
  };
  const s = si * N + sj, goal = gi * N + gj;
  g[s] = 0;
  push(h(si, sj), s);
  const nb = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
  while (heap.length) {
    const [, id] = pop();
    if (closed[id]) continue;
    closed[id] = 1;
    if (id === goal) break;
    const i = Math.floor(id / N), j = id % N;
    for (const [di, dj] of nb) {
      const ni = i + di, nj = j + dj;
      if (ni < 0 || nj < 0 || ni >= N || nj >= N) continue;
      const nid = ni * N + nj;
      if (blocked[nid] || closed[nid]) continue;
      if (di && dj && (blocked[(i + di) * N + j] || blocked[i * N + j + dj])) continue; // no corner cutting
      const ng = g[id] + (di && dj ? Math.SQRT2 : 1);
      if (ng < g[nid]) { g[nid] = ng; came[nid] = id; push(ng + h(ni, nj), nid); }
    }
  }
  if (!Number.isFinite(g[goal])) return null;
  const pts: [number, number][] = [];
  for (let c = goal; c !== -1; c = came[c]) pts.push([Math.floor(c / N) * res, (c % N) * res]);
  pts.reverse();
  pts[0] = env.start;
  pts[pts.length - 1] = env.goal;
  let len = 0;
  for (let k = 1; k < pts.length; k++) len += Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]);
  return { points: pts, length: len, res };
}

/* -------------------- maps -------------------- */

export function makeEnv(id: string, seed = 7): PathEnv {
  const start: [number, number] = [1.5, 1.5];
  const goal: [number, number] = [18.5, 18.5];
  const base = { start, goal, margin: 0.35 };
  const rng = new RNG(seed);
  switch (id) {
    case 'open':
      return { id, name: 'Open field', ...base, obstacles: [] };
    case 'forest': {
      const obs: Obstacle[] = [];
      let guard = 0;
      while (obs.length < 24 && guard++ < 2000) {
        const x = 2 + rng.rand() * 16, z = 2 + rng.rand() * 16;
        const r = 0.45 + rng.rand() * 0.75;
        if (Math.hypot(x - start[0], z - start[1]) < 2.5 || Math.hypot(x - goal[0], z - goal[1]) < 2.5) continue;
        if (obs.some((o) => o.type === 'circle' && Math.hypot(o.x - x, o.z - z) < o.r + r + 0.6)) continue;
        obs.push({ type: 'circle', x, z, r, kind: rng.rand() < 0.72 ? 'tree' : 'rock' });
      }
      return { id, name: 'Forest', ...base, obstacles: obs };
    }
    case 'maze':
      return {
        id, name: 'Maze', ...base,
        obstacles: [
          // three staggered walls force an S-shaped route; they overlap by 2 units so no straight shortcut exists
          { type: 'rect', x: 6, z: 5.5, hw: 0.35, hd: 5.5, h: 1.6, kind: 'wall' },
          { type: 'rect', x: 10, z: 14.5, hw: 0.35, hd: 5.5, h: 1.6, kind: 'wall' },
          { type: 'rect', x: 14, z: 5.5, hw: 0.35, hd: 5.5, h: 1.6, kind: 'wall' },
          { type: 'circle', x: 3, z: 15, r: 0.8, kind: 'rock' },
          { type: 'circle', x: 17.5, z: 14.5, r: 0.7, kind: 'tree' },
        ],
      };
    case 'warehouse': {
      const obs: Obstacle[] = [];
      for (let i = 0; i < 4; i++)
        for (let j = 0; j < 3; j++) {
          if (rng.rand() < 0.15) continue;
          obs.push({ type: 'rect', x: 4 + i * 4, z: 4.5 + j * 5.5, hw: 1.1, hd: 1.7, h: 1.2 + rng.rand() * 1.8, kind: 'building' });
        }
      return { id, name: 'Warehouse', ...base, obstacles: obs };
    }
    case 'blocked':
      return {
        id, name: 'No-path (walled goal)', ...base,
        obstacles: [
          { type: 'rect', x: 16.5, z: 10, hw: 0.3, hd: 10, h: 1.6, kind: 'wall' },
          { type: 'circle', x: 8, z: 8, r: 1.2, kind: 'rock' },
        ],
      };
    default:
      return makeEnv('forest', seed);
  }
}

export const MAPS = [
  { id: 'open', name: 'Open field' },
  { id: 'forest', name: 'Forest' },
  { id: 'maze', name: 'Maze' },
  { id: 'warehouse', name: 'Warehouse' },
  { id: 'blocked', name: 'No-path test' },
];
