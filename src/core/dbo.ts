/**
 * Dung Beetle Optimizer (DBO)
 * Xue & Shen (2023; online 2022), J. Supercomputing 79:7305–7336.
 * Port of the authors' MATLAB listing (DBO.m). Reference hard-codes index ranges for
 * N=30 (rollers 1–6, breeders 7–12, foragers 13–19, thieves 20–30). For arbitrary N we use
 * rollers = round(0.2N), breeders up to round(0.4N), foragers up to round(19N/30) — identical
 * to the reference at N=30, every index covered exactly once.
 */
import { RNG, deriveSeed } from './rng';
import { Evaluator, type Optimizer, type Problem, type Vec } from './types';

export type DboRole = 'roller' | 'breeder' | 'forager' | 'thief';
export type DboBranch = 'rolling' | 'dancing' | 'breeding' | 'foraging' | 'stealing';

export interface DboEvent {
  algo: 'DBO';
  iteration: number;
  agent: number;
  role: DboRole;
  branch: DboBranch;
  /** Coefficients actually drawn for this proposal. */
  draws: Record<string, number | number[]>;
  /** Reference points used (worst, previous, local/global best, bounds). */
  refs: Record<string, Vec>;
  old: Vec;
  raw: Vec;
  bounded: Vec;
  oldFit: number;
  newFit: number;
  accepted: boolean;
  evals: number;
}

export const DBO_K = 0.1;
export const DBO_B = 0.3;
export const DBO_S = 0.5;

/* ---------- pure equations ---------- */

/** Rolling: x = pX + b|pX − worst| + α·k·X(t−1) */
export function rollingProposal(px: Vec, xPrev: Vec, worst: Vec, alpha: number, k = DBO_K, b = DBO_B): Vec {
  return px.map((v, j) => v + b * Math.abs(v - worst[j]) + alpha * k * xPrev[j]);
}
/** Dancing: x = pX + tan(θ)|pX − X(t−1)| */
export function dancingProposal(px: Vec, xPrev: Vec, thetaDeg: number): Vec {
  const t = Math.tan((thetaDeg * Math.PI) / 180);
  return px.map((v, j) => v + t * Math.abs(v - xPrev[j]));
}
/** MATLAB Bounds(): lower clamp first, then upper clamp (reversed bounds → upper wins). */
export function clampRef(x: Vec, lo: Vec, hi: Vec): Vec {
  return x.map((v, j) => {
    let t = v;
    if (t < lo[j]) t = lo[j];
    if (t > hi[j]) t = hi[j];
    return t;
  });
}

export function dboGroups(n: number) {
  const pNum = Math.round(0.2 * n);
  const bEnd = Math.max(pNum, Math.round(0.4 * n));
  const fEnd = Math.max(bEnd, Math.round((19 / 30) * n));
  return { pNum, bEnd, fEnd };
}
export function dboRole(i: number, n: number): DboRole {
  const { pNum, bEnd, fEnd } = dboGroups(n);
  return i < pNum ? 'roller' : i < bEnd ? 'breeder' : i < fEnd ? 'forager' : 'thief';
}

export class DBO implements Optimizer<DboEvent> {
  readonly name = 'DBO' as const;
  readonly n: number;
  readonly dim: number;
  iteration = 0;
  evaluator: Evaluator;
  private rng: RNG;
  /** current trial positions x and their fitness */
  private x: Vec[];
  private fit: number[];
  /** personal-best memory pX, pFit (the stored state) */
  private pX: Vec[];
  private pFit: number[];
  /** XX — pX of the previous iteration, X(t−1) */
  private XX: Vec[];
  private bestX: Vec;
  private fMin: number;
  /** Lower/upper bounds of the last breeding and foraging regions (for display). */
  lastRegions: { L1: Vec; U1: Vec; L2: Vec; U2: Vec; R: number } | null = null;

  constructor(public problem: Problem, init: Vec[], seed: number, public maxIter: number) {
    this.n = init.length;
    this.dim = problem.dim;
    this.rng = new RNG(deriveSeed(seed, 'dbo-internal'));
    this.evaluator = new Evaluator(problem);
    this.x = init.map((v) => [...v]);
    this.fit = this.x.map((v) => this.evaluator.eval(v));
    this.pFit = [...this.fit];
    this.pX = this.x.map((v) => [...v]);
    this.XX = this.pX.map((v) => [...v]);
    let bi = 0;
    for (let i = 1; i < this.n; i++) if (this.fit[i] < this.fit[bi]) bi = i;
    this.fMin = this.fit[bi];
    this.bestX = [...this.x[bi]];
  }

  positions() { return this.pX.map((v) => [...v]); }
  fitness() { return [...this.pFit]; }
  best() { return { x: [...this.bestX], f: this.fMin }; }
  role(i: number) { return dboRole(i, this.n); }

  step(): DboEvent[] {
    this.iteration++;
    const t = this.iteration;
    const { lb, ub } = this.problem;
    const n = this.n;
    const dim = this.dim;
    const { pNum, bEnd, fEnd } = dboGroups(n);
    const events: DboEvent[] = [];
    const rnd = () => this.rng.rand();
    const mk = (i: number, role: DboRole, branch: DboBranch, draws: DboEvent['draws'], refs: DboEvent['refs'],
      raw: Vec, bounded: Vec, newFit: number) => {
      events.push({ algo: 'DBO', iteration: t, agent: i, role, branch, draws, refs, old: [...this.pX[i]], raw, bounded,
        oldFit: this.pFit[i], newFit, accepted: newFit < this.pFit[i], evals: this.evaluator.count });
    };

    // worst of the current trial population
    let B = 0;
    for (let i = 1; i < n; i++) if (this.fit[i] > this.fit[B]) B = i;
    const worse = [...this.x[B]];
    const r2 = rnd();

    // ---- Ball-rolling dung beetles (rollers) ----
    for (let i = 0; i < pNum; i++) {
      let raw: Vec;
      let branch: DboBranch;
      let draws: DboEvent['draws'];
      if (r2 < 0.9) {
        const a = rnd() > 0.1 ? 1 : -1;
        raw = rollingProposal(this.pX[i], this.XX[i], worse, a);
        branch = 'rolling';
        draws = { r2, alpha: a, k: DBO_K, b: DBO_B };
      } else {
        const aaa = this.rng.randi(180); // randperm(180,1) ∈ {1..180}
        // Reference: the 0/90/180 guard is overwritten by the next line, so θ=90° yields
        // tan(π/2) ≈ 1.6e16 which is then clamped to the bounds. Reproduced as-is.
        raw = dancingProposal(this.pX[i], this.XX[i], aaa);
        branch = 'dancing';
        draws = { r2, thetaDeg: aaa, tanTheta: Math.tan((aaa * Math.PI) / 180) };
      }
      const bounded = clampRef(raw, lb, ub);
      this.x[i] = bounded;
      this.fit[i] = this.evaluator.eval(bounded);
      mk(i, 'roller', branch, draws, { worst: worse, prev: [...this.XX[i]] }, raw, bounded, this.fit[i]);
    }

    // local best X* of the current trial population
    let bi = 0;
    for (let i = 1; i < n; i++) if (this.fit[i] < this.fit[bi]) bi = i;
    const bestXX = [...this.x[bi]];
    const R = 1 - t / this.maxIter;
    const L1 = clampRef(bestXX.map((v) => v * (1 - R)), lb, ub);
    const U1 = clampRef(bestXX.map((v) => v * (1 + R)), lb, ub);
    const L2 = clampRef(this.bestX.map((v) => v * (1 - R)), lb, ub);
    const U2 = clampRef(this.bestX.map((v) => v * (1 + R)), lb, ub);
    this.lastRegions = { L1, U1, L2, U2, R };

    // ---- Brood balls (breeders) ----
    for (let i = pNum; i < bEnd; i++) {
      const b1 = Array.from({ length: dim }, rnd);
      const b2 = Array.from({ length: dim }, rnd);
      const p = this.pX[i];
      const raw = bestXX.map((v, j) => v + b1[j] * (p[j] - L1[j]) + b2[j] * (p[j] - U1[j]));
      const bounded = clampRef(raw, L1, U1);
      this.x[i] = bounded;
      this.fit[i] = this.evaluator.eval(bounded);
      mk(i, 'breeder', 'breeding', { R, b1, b2 }, { localBest: bestXX, L: L1, U: U1 }, raw, bounded, this.fit[i]);
    }

    // ---- Small dung beetles (foragers) ----
    for (let i = bEnd; i < fEnd; i++) {
      const C1 = this.rng.randn();
      const C2 = Array.from({ length: dim }, rnd);
      const p = this.pX[i];
      const raw = p.map((v, j) => v + C1 * (v - L2[j]) + C2[j] * (v - U2[j]));
      const bounded = clampRef(raw, lb, ub);
      this.x[i] = bounded;
      this.fit[i] = this.evaluator.eval(bounded);
      mk(i, 'forager', 'foraging', { R, C1, C2 }, { globalBest: [...this.bestX], L: L2, U: U2 }, raw, bounded, this.fit[i]);
    }

    // ---- Thieves ----
    for (let i = fEnd; i < n; i++) {
      const g = Array.from({ length: dim }, () => this.rng.randn());
      const p = this.pX[i];
      const raw = this.bestX.map((v, j) => v + g[j] * DBO_S * (Math.abs(p[j] - bestXX[j]) + Math.abs(p[j] - this.bestX[j])));
      const bounded = clampRef(raw, lb, ub);
      this.x[i] = bounded;
      this.fit[i] = this.evaluator.eval(bounded);
      mk(i, 'thief', 'stealing', { S: DBO_S, g }, { globalBest: [...this.bestX], localBest: bestXX }, raw, bounded, this.fit[i]);
    }

    // ---- memory update (greedy per individual), then global best ----
    this.XX = this.pX.map((v) => [...v]);
    for (let i = 0; i < n; i++) {
      if (this.fit[i] < this.pFit[i]) {
        this.pFit[i] = this.fit[i];
        this.pX[i] = [...this.x[i]];
      }
      if (this.pFit[i] < this.fMin) {
        this.fMin = this.pFit[i];
        this.bestX = [...this.pX[i]];
      }
    }
    return events;
  }
}
