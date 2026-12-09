import { RNG } from './rng';

export function quantile(xs: number[], q: number) {
  const a = [...xs].sort((p, r) => p - r);
  if (!a.length) return NaN;
  const pos = (a.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return a[lo] + (a[hi] - a[lo]) * (pos - lo);
}
export const median = (xs: number[]) => quantile(xs, 0.5);
export const mean = (xs: number[]) => xs.reduce((s, v) => s + v, 0) / xs.length;
export const std = (xs: number[]) => {
  const m = mean(xs);
  return Math.sqrt(xs.reduce((s, v) => s + (v - m) ** 2, 0) / Math.max(1, xs.length - 1));
};

function normCdf(z: number) {
  // Abramowitz–Stegun 7.1.26
  const t = 1 / (1 + 0.3275911 * Math.abs(z) / Math.SQRT2);
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-(z * z) / 2);
  return z >= 0 ? (1 + y) / 2 : (1 - y) / 2;
}

/**
 * Paired Wilcoxon signed-rank test (two-sided, normal approximation with tie correction).
 * Zero differences are dropped (Wilcoxon's method); if all are zero → p = 1 ("tie").
 */
export function wilcoxon(a: number[], b: number[]) {
  const d = a.map((v, i) => v - b[i]).filter((v) => v !== 0);
  const n = d.length;
  if (n === 0) return { W: 0, z: 0, p: 1, n: 0 };
  const abs = d.map((v, i) => ({ v: Math.abs(v), s: Math.sign(v), i })).sort((p, q) => p.v - q.v);
  const ranks = new Array(n);
  let tieTerm = 0;
  for (let i = 0; i < n; ) {
    let j = i;
    while (j + 1 < n && abs[j + 1].v === abs[i].v) j++;
    const r = (i + j + 2) / 2;
    for (let k = i; k <= j; k++) ranks[k] = r;
    const t = j - i + 1;
    tieTerm += t * t * t - t;
    i = j + 1;
  }
  let wPlus = 0;
  for (let k = 0; k < n; k++) if (abs[k].s > 0) wPlus += ranks[k];
  const mu = (n * (n + 1)) / 4;
  const sigma = Math.sqrt((n * (n + 1) * (2 * n + 1)) / 24 - tieTerm / 48);
  const z = sigma > 0 ? (wPlus - mu - 0.5 * Math.sign(wPlus - mu)) / sigma : 0;
  return { W: wPlus, z, p: Math.min(1, 2 * (1 - normCdf(Math.abs(z)))), n };
}

/** Holm–Bonferroni adjusted p-values. */
export function holm(ps: number[]) {
  const idx = ps.map((p, i) => ({ p, i })).sort((x, y) => x.p - y.p);
  const out = new Array(ps.length);
  let running = 0;
  idx.forEach(({ p, i }, k) => {
    running = Math.max(running, Math.min(1, (ps.length - k) * p));
    out[i] = running;
  });
  return out as number[];
}

/** Seeded bootstrap CI of the median paired difference. */
export function bootstrapMedianCI(diff: number[], seed = 12345, B = 2000) {
  const rng = new RNG(seed);
  const meds: number[] = [];
  for (let b = 0; b < B; b++) {
    const s = diff.map(() => diff[Math.floor(rng.rand() * diff.length)]);
    meds.push(median(s));
  }
  return [quantile(meds, 0.025), quantile(meds, 0.975)] as [number, number];
}
