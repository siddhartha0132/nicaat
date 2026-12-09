import { AHA, type AhaEvent } from './aha';
import { DBO, type DboEvent } from './dbo';
import { initialPopulation } from './rng';
import type { IterationRecord, Problem, Vec } from './types';

export type AnyEvent = AhaEvent | DboEvent;

/**
 * Records every iteration of a run so it can be replayed / scrubbed.
 * Visualisation only *reads* records — it can never change the computation.
 */
export class RunSession {
  readonly records: IterationRecord[] = [];
  readonly events: AnyEvent[][] = [];
  readonly visits: number[][][] = [];
  readonly opt: AHA | DBO;

  constructor(public algo: 'AHA' | 'DBO', public problem: Problem, init: Vec[], public seed: number, public maxIter: number) {
    this.opt = algo === 'AHA' ? new AHA(problem, init, seed) : new DBO(problem, init, seed, maxIter);
    this.capture([]);
  }

  private capture(ev: AnyEvent[]) {
    const b = this.opt.best();
    this.records.push({
      iteration: this.opt.iteration,
      evals: this.opt.evaluator.count,
      positions: this.opt.positions(),
      fitness: this.opt.fitness(),
      best: b.x,
      bestFit: b.f,
    });
    this.events.push(ev);
    if (this.opt instanceof AHA) this.visits.push(this.opt.visitTable());
  }

  get done() { return this.opt.iteration >= this.maxIter; }
  get last() { return this.records[this.records.length - 1]; }

  /** Ensure iteration k has been computed. */
  ensure(k: number) {
    while (this.records.length - 1 < k && !this.done) this.capture(this.opt.step());
  }
}

export function makePairedSessions(problem: Problem, n: number, seed: number, maxIter: number) {
  const init = initialPopulation(seed, n, problem.lb, problem.ub);
  return {
    aha: new RunSession('AHA', problem, init, seed, maxIter),
    dbo: new RunSession('DBO', problem, init, seed, maxIter),
  };
}

/** Headless run to a fixed evaluation budget; returns best-so-far sampled per iteration. */
export function runToBudget(algo: 'AHA' | 'DBO', problem: Problem, init: Vec[], seed: number, budget: number) {
  const n = init.length;
  const maxIter = Math.max(1, Math.floor((budget - n) / n));
  const opt = algo === 'AHA' ? new AHA(problem, init, seed) : new DBO(problem, init, seed, maxIter);
  const curve: [number, number][] = [[opt.evaluator.count, opt.best().f]];
  const t0 = performance.now();
  while (opt.evaluator.count + n <= budget + 1 && opt.iteration < maxIter + 1) {
    opt.step();
    curve.push([opt.evaluator.count, opt.best().f]);
    if (opt.evaluator.count >= budget) break;
  }
  return { best: opt.best(), curve, evals: opt.evaluator.count, ms: performance.now() - t0, iterations: opt.iteration };
}
