/**
 * Artificial Hummingbird Algorithm (AHA)
 * Zhao, Wang & Mirjalili (2022), CMAME 388:114194.
 * Faithful port of the authors' MATLAB reference (AHA.m): update order, visit-table
 * rules, tie-breaking, SpaceBound re-initialisation and migration cadence (every 2N its).
 */
import { RNG, deriveSeed } from './rng';
import { Evaluator, type Optimizer, type Problem, type Vec } from './types';

export type Flight = 'axial' | 'diagonal' | 'omnidirectional';
export type Foraging = 'guided' | 'territorial' | 'migration';

export interface AhaEvent {
  algo: 'AHA';
  iteration: number;
  agent: number;
  foraging: Foraging;
  flight: Flight | null;
  D: number[];
  target: number | null;
  targetPos: Vec | null;
  /** The N(0,1) draw (a for guided, b for territorial). */
  r: number;
  old: Vec;
  raw: Vec;
  bounded: Vec;
  reinit: boolean[];
  oldFit: number;
  newFit: number;
  accepted: boolean;
  evals: number;
  visitRowBefore: number[];
  visitRowAfter: number[];
}

/* ---------- pure equations (unit-tested against hand calculations) ---------- */

/** Guided foraging: V_i = X_target + a·D⊙(X_i − X_target) */
export function guidedProposal(xi: Vec, xt: Vec, D: number[], a: number): Vec {
  return xi.map((_, j) => xt[j] + a * D[j] * (xi[j] - xt[j]));
}
/** Territorial foraging: V_i = X_i + b·D⊙X_i */
export function territorialProposal(xi: Vec, D: number[], b: number): Vec {
  return xi.map((v, j) => v + b * D[j] * v);
}

/** MATLAB max() ignoring NaN. Returns -Infinity for an all-NaN row. */
function nanMax(row: Float64Array | number[]): number {
  let m = -Infinity;
  for (let k = 0; k < row.length; k++) if (row[k] === row[k] && row[k] > m) m = row[k];
  return m;
}

export class AHA implements Optimizer<AhaEvent> {
  readonly name = 'AHA' as const;
  readonly n: number;
  readonly dim: number;
  iteration = 0;
  evaluator: Evaluator;
  private rng: RNG;
  private pos: Vec[];
  private fit: number[];
  private bestX: Vec;
  private bestF: number;
  /** visit[i][k] — time since bird i last visited food source k. Diagonal is NaN. */
  visit: Float64Array[];

  constructor(public problem: Problem, init: Vec[], seed: number) {
    this.n = init.length;
    this.dim = problem.dim;
    this.rng = new RNG(deriveSeed(seed, 'aha-internal'));
    this.evaluator = new Evaluator(problem);
    this.pos = init.map((x) => [...x]);
    this.fit = this.pos.map((x) => this.evaluator.eval(x));
    this.bestF = Infinity;
    this.bestX = [...this.pos[0]];
    for (let i = 0; i < this.n; i++) {
      if (this.fit[i] <= this.bestF) {
        this.bestF = this.fit[i];
        this.bestX = [...this.pos[i]];
      }
    }
    this.visit = Array.from({ length: this.n }, (_, i) => {
      const r = new Float64Array(this.n);
      r[i] = NaN;
      return r;
    });
  }

  positions() { return this.pos.map((x) => [...x]); }
  fitness() { return [...this.fit]; }
  best() { return { x: [...this.bestX], f: this.bestF }; }
  visitTable(): number[][] { return this.visit.map((r) => Array.from(r)); }
  /** Iterations until next migration (cadence 2N). */
  migrationIn() { const c = 2 * this.n; return c - (this.iteration % c); }

  private spaceBound(x: Vec): { x: Vec; reinit: boolean[] } {
    const { lb, ub } = this.problem;
    const reinit = x.map((v, j) => v > ub[j] || v < lb[j]);
    const draws = x.map(() => this.rng.rand());
    return { x: x.map((v, j) => (reinit[j] ? draws[j] * (ub[j] - lb[j]) + lb[j] : v)), reinit };
  }

  /** VisitTable(:,i) = max(VisitTable,[],2)+1; VisitTable(i,i)=NaN */
  private bumpColumn(i: number) {
    const rowMax = this.visit.map((row) => nanMax(row));
    for (let k = 0; k < this.n; k++) this.visit[k][i] = rowMax[k] + 1;
    this.visit[i][i] = NaN;
  }

  private direction(): { D: number[]; flight: Flight } {
    const dim = this.dim;
    const D = new Array(dim).fill(0);
    const r = this.rng.rand();
    if (r < 1 / 3) {
      const randDim = this.rng.perm(dim);
      // d=1 edge case: ceil(rand*0+1) = 1 → diagonal degenerates to axial.
      const randNum = dim >= 3
        ? Math.ceil(this.rng.rand() * (dim - 2) + 1)
        : Math.ceil(this.rng.rand() * (dim - 1) + 1);
      for (let k = 0; k < Math.min(randNum, dim); k++) D[randDim[k]] = 1;
      return { D, flight: 'diagonal' };
    }
    if (r > 2 / 3) {
      D.fill(1);
      return { D, flight: 'omnidirectional' };
    }
    const k = Math.min(dim, Math.max(1, Math.ceil(this.rng.rand() * dim)));
    D[k - 1] = 1;
    return { D, flight: 'axial' };
  }

  step(): AhaEvent[] {
    this.iteration++;
    const It = this.iteration;
    const events: AhaEvent[] = [];
    for (let i = 0; i < this.n; i++) {
      const { D, flight } = this.direction();
      const before = Array.from(this.visit[i]);
      const old = [...this.pos[i]];
      const oldFit = this.fit[i];
      if (this.rng.rand() < 0.5) {
        // Guided foraging — target = source with max unvisited time; ties → best fitness.
        const row = this.visit[i];
        const mut = nanMax(row);
        let target = -1;
        let tf = Infinity;
        for (let k = 0; k < this.n; k++) {
          if (row[k] === mut && this.fit[k] < tf) { tf = this.fit[k]; target = k; }
        }
        if (target < 0) target = (i + 1) % this.n;
        const a = this.rng.randn();
        const xt = [...this.pos[target]];
        const raw = guidedProposal(old, xt, D, a);
        const { x: bounded, reinit } = this.spaceBound(raw);
        const newFit = this.evaluator.eval(bounded);
        const accepted = newFit < oldFit;
        for (let k = 0; k < this.n; k++) this.visit[i][k] += 1;
        this.visit[i][target] = 0;
        if (accepted) {
          this.fit[i] = newFit;
          this.pos[i] = bounded;
          this.bumpColumn(i);
        }
        events.push({ algo: 'AHA', iteration: It, agent: i, foraging: 'guided', flight, D, target, targetPos: xt, r: a,
          old, raw, bounded, reinit, oldFit, newFit, accepted, evals: this.evaluator.count,
          visitRowBefore: before, visitRowAfter: Array.from(this.visit[i]) });
      } else {
        // Territorial foraging
        const b = this.rng.randn();
        const raw = territorialProposal(old, D, b);
        const { x: bounded, reinit } = this.spaceBound(raw);
        const newFit = this.evaluator.eval(bounded);
        const accepted = newFit < oldFit;
        for (let k = 0; k < this.n; k++) this.visit[i][k] += 1;
        if (accepted) {
          this.fit[i] = newFit;
          this.pos[i] = bounded;
          this.bumpColumn(i);
        }
        events.push({ algo: 'AHA', iteration: It, agent: i, foraging: 'territorial', flight, D, target: null, targetPos: null, r: b,
          old, raw, bounded, reinit, oldFit, newFit, accepted, evals: this.evaluator.count,
          visitRowBefore: before, visitRowAfter: Array.from(this.visit[i]) });
      }
    }
    // Migration foraging every 2N iterations: worst source replaced at random.
    if (It % (2 * this.n) === 0) {
      let m = 0;
      for (let k = 1; k < this.n; k++) if (this.fit[k] > this.fit[m]) m = k;
      const before = Array.from(this.visit[m]);
      const old = [...this.pos[m]];
      const oldFit = this.fit[m];
      const { lb, ub } = this.problem;
      const nx = lb.map((l, j) => this.rng.rand() * (ub[j] - l) + l);
      this.pos[m] = nx;
      this.fit[m] = this.evaluator.eval(nx);
      for (let k = 0; k < this.n; k++) this.visit[m][k] += 1;
      this.bumpColumn(m);
      events.push({ algo: 'AHA', iteration: It, agent: m, foraging: 'migration', flight: null, D: new Array(this.dim).fill(1),
        target: null, targetPos: null, r: 0, old, raw: [...nx], bounded: [...nx], reinit: nx.map(() => false),
        oldFit, newFit: this.fit[m], accepted: true, evals: this.evaluator.count, visitRowBefore: before,
        visitRowAfter: Array.from(this.visit[m]) });
    }
    for (let i = 0; i < this.n; i++) {
      if (this.fit[i] < this.bestF) { this.bestF = this.fit[i]; this.bestX = [...this.pos[i]]; }
    }
    return events;
  }
}
