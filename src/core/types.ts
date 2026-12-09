export type Vec = number[];

export interface Problem {
  id: string;
  name: string;
  dim: number;
  lb: Vec;
  ub: Vec;
  evaluate: (x: Vec) => number;
}

/** Counts every objective call exactly once. */
export class Evaluator {
  count = 0;
  constructor(public problem: Problem) {}
  eval(x: Vec): number {
    this.count++;
    const v = this.problem.evaluate(x);
    return Number.isFinite(v) ? v : Number.MAX_VALUE;
  }
}

export interface IterationRecord {
  iteration: number;
  evals: number;
  /** Accepted / stored positions after this iteration (what is drawn). */
  positions: Vec[];
  fitness: number[];
  best: Vec;
  bestFit: number;
}

export interface Optimizer<E> {
  readonly name: 'AHA' | 'DBO';
  readonly n: number;
  iteration: number;
  evaluator: Evaluator;
  positions(): Vec[];
  fitness(): number[];
  best(): { x: Vec; f: number };
  /** Run one full population iteration; returns one event per agent (plus extras). */
  step(): E[];
}

export const fmt = (v: number, p = 4) => {
  if (!Number.isFinite(v)) return String(v);
  const a = Math.abs(v);
  if (a !== 0 && (a < 1e-3 || a >= 1e5)) return v.toExponential(p - 1);
  return v.toFixed(p);
};
export const fmtVec = (x: Vec, p = 3) => `(${x.map((v) => fmt(v, p)).join(', ')})`;
