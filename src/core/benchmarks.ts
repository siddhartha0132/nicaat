import type { Problem, Vec } from './types';

export interface BenchmarkDef {
  id: string;
  name: string;
  domain: [number, number];
  optimum: string;
  latex: string;
  landscape: string;
  lesson: string;
  /** Height transform for display only (never used by the optimizers). */
  logHeight: boolean;
  f: (x: Vec) => number;
}

export const BENCHMARKS: BenchmarkDef[] = [
  {
    id: 'sphere',
    name: 'Sphere',
    domain: [-5.12, 5.12],
    optimum: 'f = 0 at x = 0',
    latex: 'f(\\mathbf{x}) = \\sum_{i=1}^{d} x_i^2',
    landscape: 'Unimodal · convex bowl',
    lesson: 'A single smooth basin. Measures raw convergence speed — every direction downhill leads to the optimum.',
    logHeight: false,
    f: (x) => {
      let s = 0;
      for (const v of x) s += v * v;
      return s;
    },
  },
  {
    id: 'rastrigin',
    name: 'Rastrigin',
    domain: [-5.12, 5.12],
    optimum: 'f = 0 at x = 0',
    latex: 'f(\\mathbf{x}) = 10d + \\sum_{i=1}^{d}\\left[x_i^2 - 10\\cos(2\\pi x_i)\\right]',
    landscape: 'Highly multimodal · regular egg-crate',
    lesson: 'A grid of local minima on top of a bowl. Tests whether the search can escape local traps.',
    logHeight: false,
    f: (x) => {
      let s = 10 * x.length;
      for (const v of x) s += v * v - 10 * Math.cos(2 * Math.PI * v);
      return s;
    },
  },
  {
    id: 'rosenbrock',
    name: 'Rosenbrock',
    domain: [-5, 10],
    optimum: 'f = 0 at x = (1,…,1)',
    latex: 'f(\\mathbf{x}) = \\sum_{i=1}^{d-1}\\left[100(x_{i+1}-x_i^2)^2 + (1-x_i)^2\\right]',
    landscape: 'Narrow curved valley',
    lesson: 'Finding the valley is easy; following its curved, nearly flat floor to (1,1) is hard.',
    logHeight: true,
    f: (x) => {
      let s = 0;
      for (let i = 0; i < x.length - 1; i++) {
        const a = x[i + 1] - x[i] * x[i];
        const b = 1 - x[i];
        s += 100 * a * a + b * b;
      }
      return s;
    },
  },
  {
    id: 'ackley',
    name: 'Ackley',
    domain: [-32.768, 32.768],
    optimum: 'f = 0 at x = 0',
    latex:
      'f(\\mathbf{x}) = -20e^{-0.2\\sqrt{\\frac{1}{d}\\sum x_i^2}} - e^{\\frac{1}{d}\\sum\\cos(2\\pi x_i)} + 20 + e',
    landscape: 'Flat outer plateau · deep central funnel',
    lesson: 'A nearly flat, rippled outer region gives little guidance; the global basin is narrow.',
    logHeight: false,
    f: (x) => {
      const d = x.length;
      let s1 = 0;
      let s2 = 0;
      for (const v of x) {
        s1 += v * v;
        s2 += Math.cos(2 * Math.PI * v);
      }
      return -20 * Math.exp(-0.2 * Math.sqrt(s1 / d)) - Math.exp(s2 / d) + 20 + Math.E;
    },
  },
  {
    id: 'griewank',
    name: 'Griewank',
    domain: [-600, 600],
    optimum: 'f = 0 at x = 0',
    latex: 'f(\\mathbf{x}) = 1 + \\frac{1}{4000}\\sum_{i=1}^{d} x_i^2 - \\prod_{i=1}^{d}\\cos\\!\\left(\\frac{x_i}{\\sqrt{i}}\\right)',
    landscape: 'Many interacting minima (fine ripples on a wide bowl)',
    lesson: 'At this domain scale it looks like a bowl; zoom in and thousands of interacting local minima appear.',
    logHeight: true,
    f: (x) => {
      let s = 0;
      let p = 1;
      for (let i = 0; i < x.length; i++) {
        s += x[i] * x[i];
        p *= Math.cos(x[i] / Math.sqrt(i + 1));
      }
      return 1 + s / 4000 - p;
    },
  },
];

export const benchmarkById = (id: string) => BENCHMARKS.find((b) => b.id === id) ?? BENCHMARKS[0];

/** Deterministic shift vector (within ±40% of the half-domain) used to remove origin bias. */
export function shiftVector(id: string, dim: number): number[] {
  const b = benchmarkById(id);
  const half = (b.domain[1] - b.domain[0]) / 2;
  return Array.from({ length: dim }, (_, j) => 0.4 * half * Math.sin(1.7 * (j + 1) + 0.5));
}

export function makeBenchmarkProblem(id: string, dim: number, shifted = false): Problem {
  const b = benchmarkById(id);
  const o = shifted ? shiftVector(id, dim) : null;
  return {
    id: b.id + (shifted ? '-shifted' : ''),
    name: b.name + (shifted ? ' (shifted)' : ''),
    dim,
    lb: Array(dim).fill(b.domain[0]),
    ub: Array(dim).fill(b.domain[1]),
    evaluate: o ? (x) => b.f(x.map((v, j) => v - o[j])) : b.f,
  };
}
