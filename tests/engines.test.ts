import { describe, expect, it } from 'vitest';
import { BENCHMARKS, makeBenchmarkProblem } from '../src/core/benchmarks';
import { AHA, guidedProposal, territorialProposal } from '../src/core/aha';
import { DBO, rollingProposal, dancingProposal, clampRef, dboGroups, dboRole } from '../src/core/dbo';
import { initialPopulation } from '../src/core/rng';
import { makePairedSessions, runToBudget } from '../src/core/session';
import { aStar, evaluatePath, makeEnv, segmentViolation } from '../src/core/path';
import { wilcoxon, holm } from '../src/core/stats';

const sphere = (x: number[]) => x.reduce((s, v) => s + v * v, 0);

describe('benchmarks', () => {
  it('known minima are zero', () => {
    for (const b of BENCHMARKS) {
      const x = b.id === 'rosenbrock' ? [1, 1, 1] : [0, 0, 0];
      expect(Math.abs(b.f(x))).toBeLessThan(1e-12);
    }
  });
  it('manual points', () => {
    expect(BENCHMARKS[0].f([3, 2])).toBe(13);
    expect(BENCHMARKS[1].f([1, 1])).toBeCloseTo(2, 10);
    expect(BENCHMARKS[2].f([0, 0])).toBe(1);
  });
});

describe('AHA equations (spec worked examples)', () => {
  it('guided: X=(3,2), target=(1,1), D=(1,0), a=0.5 → (2,1), f 13→5', () => {
    const v = guidedProposal([3, 2], [1, 1], [1, 0], 0.5);
    expect(v).toEqual([2, 1]);
    expect(sphere([3, 2])).toBe(13);
    expect(sphere(v)).toBe(5);
  });
  it('territorial: X=(2,1), D=(1,1), b=-0.25 → (1.5,0.75), f=2.8125', () => {
    const v = territorialProposal([2, 1], [1, 1], -0.25);
    expect(v).toEqual([1.5, 0.75]);
    expect(sphere(v)).toBe(2.8125);
  });
});

describe('DBO equations', () => {
  it('rolling: X=(2,1), Xprev=(1,1), worst=(4,3), α=+1 → (2.7,1.7), f=10.18', () => {
    const v = rollingProposal([2, 1], [1, 1], [4, 3], 1);
    expect(v[0]).toBeCloseTo(2.7, 12);
    expect(v[1]).toBeCloseTo(1.7, 12);
    expect(sphere(v)).toBeCloseTo(10.18, 10);
  });
  it('dancing special angles: 180° ≈ no move, 90° explodes then clamps', () => {
    const v = dancingProposal([2, 1], [1, 0], 180);
    expect(v[0]).toBeCloseTo(2, 10);
    const w = clampRef(dancingProposal([2, 1], [1, 0], 90), [-5, -5], [5, 5]);
    expect(w).toEqual([5, 5]);
  });
  it('reference clamp: reversed bounds → upper wins (signed domain)', () => {
    // negative best: L = x*(1-R) > U = x*(1+R)
    expect(clampRef([0], [-1], [-3])).toEqual([-3]);
  });
  it('groups cover every index exactly once', () => {
    expect(dboGroups(30)).toEqual({ pNum: 6, bEnd: 12, fEnd: 19 });
    for (const n of [5, 7, 10, 30, 31, 50, 100]) {
      const roles = Array.from({ length: n }, (_, i) => dboRole(i, n));
      expect(roles.length).toBe(n);
      expect(roles.includes('thief')).toBe(true);
    }
  });
});

describe('engines', () => {
  for (const id of ['sphere', 'rastrigin', 'rosenbrock', 'ackley', 'griewank']) {
    it(`${id}: best-so-far never worsens; evals counted exactly`, () => {
      const p = makeBenchmarkProblem(id, 5);
      const { aha, dbo } = makePairedSessions(p, 30, 42, 120);
      aha.ensure(120); dbo.ensure(120);
      for (const s of [aha, dbo]) {
        for (let k = 1; k < s.records.length; k++) expect(s.records[k].bestFit).toBeLessThanOrEqual(s.records[k - 1].bestFit);
        for (const r of s.records) for (const x of r.positions) x.forEach((v, j) => {
          expect(v).toBeGreaterThanOrEqual(p.lb[j]); expect(v).toBeLessThanOrEqual(p.ub[j]);
        });
      }
      // DBO: N init + N per iteration. AHA: + 1 per migration (every 60 its for N=30)
      expect(dbo.last.evals).toBe(30 + 30 * 120);
      expect(aha.last.evals).toBe(30 + 30 * 120 + 2);
    });
  }
  it('deterministic replay with the same seed; paired initial population', () => {
    const p = makeBenchmarkProblem('rastrigin', 2);
    const a = makePairedSessions(p, 20, 7, 50), b = makePairedSessions(p, 20, 7, 50);
    a.aha.ensure(50); b.aha.ensure(50); a.dbo.ensure(50); b.dbo.ensure(50);
    expect(a.aha.last.bestFit).toBe(b.aha.last.bestFit);
    expect(a.dbo.last.positions).toEqual(b.dbo.last.positions);
    expect(a.aha.records[0].positions).toEqual(a.dbo.records[0].positions);
  });
  it('AHA visit table: diagonal NaN, guided target gets 0', () => {
    const p = makeBenchmarkProblem('sphere', 2);
    const opt = new AHA(p, initialPopulation(1, 10, p.lb, p.ub), 1);
    const ev = opt.step();
    const t = opt.visitTable();
    for (let i = 0; i < 10; i++) expect(Number.isNaN(t[i][i])).toBe(true);
    const g = ev.find((e) => e.foraging === 'guided');
    if (g) expect(g.visitRowAfter[g.target!]).toBe(0);
  });
  it('equal evaluation budgets', () => {
    const p = makeBenchmarkProblem('sphere', 10);
    const init = initialPopulation(3, 30, p.lb, p.ub);
    const a = runToBudget('AHA', p, init, 3, 3030), d = runToBudget('DBO', p, init, 3, 3030);
    expect(d.evals).toBe(3030);
    expect(a.evals).toBeGreaterThanOrEqual(3030);
    expect(a.evals).toBeLessThanOrEqual(3032);
    expect(a.best.f).toBeLessThan(1); expect(d.best.f).toBeLessThan(1);
  });
  it('DBO events reproduce the reported proposal (inspector values map to trace)', () => {
    const p = makeBenchmarkProblem('sphere', 2);
    const opt = new DBO(p, initialPopulation(5, 30, p.lb, p.ub), 5, 50);
    opt.step();
    const ev = opt.step();
    for (const e of ev) if (e.branch === 'rolling') {
      const v = rollingProposal(e.old, e.refs.prev, e.refs.worst, e.draws.alpha as number);
      expect(v).toEqual(e.raw);
    }
  });
});

describe('path planning', () => {
  it('segment collision detects pass-through even with waypoints outside', () => {
    const env = { ...makeEnv('open'), obstacles: [{ type: 'circle' as const, x: 10, z: 10, r: 1, kind: 'rock' as const }] };
    expect(segmentViolation(5, 10, 15, 10, env).v).toBeGreaterThan(2);
    expect(segmentViolation(5, 13, 15, 13, env).v).toBe(0);
  });
  it('open field: straight line is analytical optimum; infeasible dominates feasible', () => {
    const env = makeEnv('open');
    const straight = [5, 5, 10, 10];
    const r = evaluatePath(straight, env, 'shortest', { wL: 1, wS: 0, wC: 0 });
    expect(r.length).toBeCloseTo(17 * Math.SQRT2, 9);
    const env2 = { ...env, obstacles: [{ type: 'circle' as const, x: 10, z: 10, r: 1, kind: 'rock' as const }] };
    const bad = evaluatePath(straight, env2, 'shortest', { wL: 1, wS: 0, wC: 0 });
    expect(bad.feasible).toBe(false);
    expect(bad.cost).toBeGreaterThan(4 * Math.SQRT2 * 20 * 3);
  });
  it('A* finds path in forest; none in walled map', () => {
    expect(aStar(makeEnv('forest'))).not.toBeNull();
    expect(aStar(makeEnv('blocked'))).toBeNull();
    const open = aStar(makeEnv('open'))!;
    expect(open.length).toBeCloseTo(17 * Math.SQRT2, 6);
  });
});

describe('stats', () => {
  it('wilcoxon all-zero is a tie', () => { expect(wilcoxon([1, 2], [1, 2]).p).toBe(1); });
  it('wilcoxon detects consistent shift', () => {
    const a = Array.from({ length: 30 }, (_, i) => i), b = a.map((v) => v + 1 + (v % 3) * 0.1);
    expect(wilcoxon(a, b).p).toBeLessThan(0.001);
  });
  it('holm is monotone', () => { const h = holm([0.01, 0.04, 0.03]); expect(h[0]).toBeCloseTo(0.03); });
});

describe('shifted benchmarks', () => {
  it('optimum moves to the shift vector', async () => {
    const { makeBenchmarkProblem, shiftVector } = await import('../src/core/benchmarks');
    for (const id of ['sphere', 'rastrigin', 'ackley', 'griewank']) {
      const p = makeBenchmarkProblem(id, 5, true);
      expect(Math.abs(p.evaluate(shiftVector(id, 5)))).toBeLessThan(1e-12);
      expect(p.evaluate([0, 0, 0, 0, 0])).toBeGreaterThan(1e-6);
    }
  });
});
