/// <reference lib="webworker" />
import { makeBenchmarkProblem } from '../core/benchmarks';
import { initialPopulation } from '../core/rng';
import { runToBudget } from '../core/session';

export interface BatchConfig { fns: string[]; dim: number; n: number; budget: number; seeds: number; baseSeed: number; target: number; shifted: boolean }
export interface RunResult {
  fn: string; algo: 'AHA' | 'DBO'; seed: number; best: number; evals: number; ms: number; iterations: number;
  evalsToTarget: number | null; curve: number[];
}

self.onmessage = (e: MessageEvent<BatchConfig>) => {
  const c = e.data;
  const checkpoints = Array.from({ length: 60 }, (_, i) => Math.round(c.n + ((c.budget - c.n) * (i + 1)) / 60));
  const total = c.fns.length * c.seeds * 2;
  let done = 0;
  const results: RunResult[] = [];
  for (const fn of c.fns) {
    const p = makeBenchmarkProblem(fn, c.dim, c.shifted);
    for (let s = 0; s < c.seeds; s++) {
      const seed = c.baseSeed + s;
      const init = initialPopulation(seed, c.n, p.lb, p.ub); // paired across algorithms
      for (const algo of ['AHA', 'DBO'] as const) {
        try {
          const r = runToBudget(algo, p, init, seed, c.budget);
          const curve = checkpoints.map((cp) => {
            let v = r.curve[0][1];
            for (const [ev, f] of r.curve) { if (ev <= cp) v = f; else break; }
            return v;
          });
          const hit = r.curve.find(([, f]) => f <= c.target);
          results.push({ fn, algo, seed, best: r.best.f, evals: r.evals, ms: r.ms, iterations: r.iterations, evalsToTarget: hit ? hit[0] : null, curve });
        } catch (err) {
          results.push({ fn, algo, seed, best: NaN, evals: 0, ms: 0, iterations: 0, evalsToTarget: null, curve: [] });
        }
        done++;
        if (done % 4 === 0 || done === total) self.postMessage({ type: 'progress', done, total });
      }
    }
  }
  self.postMessage({ type: 'done', results, checkpoints });
};
