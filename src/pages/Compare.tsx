import { useMemo, useRef, useState } from 'react';
import { LineChart, SERIES } from '../components/Charts';
import { BENCHMARKS, benchmarkById } from '../core/benchmarks';
import { bootstrapMedianCI, holm, mean, median, quantile, std, wilcoxon } from '../core/stats';
import type { BatchConfig, RunResult } from '../workers/batch.worker';

function download(name: string, text: string, type: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
}
const e3 = (v: number) => (Number.isFinite(v) ? v.toExponential(2) : '—');

function Strip({ a, d }: { a: number[]; d: number[] }) {
  const all = [...a, ...d].filter((v) => v > 0 && Number.isFinite(v));
  const W = 560, H = 70, pad = 50;
  if (!all.length) return <div className="dim" style={{ fontSize: 12 }}>All final errors are exactly 0.</div>;
  let lo = Math.floor(Math.log10(Math.min(...all))), hi = Math.ceil(Math.log10(Math.max(...all)));
  if (hi === lo) hi = lo + 1;
  const sx = (v: number) => pad + ((Math.log10(Math.max(v, 10 ** lo)) - lo) / (hi - lo)) * (W - pad - 12);
  const span = hi - lo;
  const stepT = Math.max(1, Math.ceil(span / 6));
  const ticks = Array.from({ length: span + 1 }, (_, i) => lo + i).filter((t) => (t - lo) % stepT === 0);
  const jitter = (i: number) => ((i * 7919) % 13) / 13 - 0.5;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" height={H} role="img" aria-label="Final error per seed (log scale), AHA top row, DBO bottom row">
      {ticks.map((t) => (
        <g key={t}>
          <line x1={sx(10 ** t)} x2={sx(10 ** t)} y1={4} y2={H - 16} stroke="rgba(160,200,210,0.09)" />
          <text x={sx(10 ** t)} y={H - 4} fill="#6f7f87" fontSize="9.5" textAnchor="middle">1e{t}</text>
        </g>
      ))}
      <text x={4} y={20} fill="#ece6d6" fontSize="10">AHA</text>
      <text x={4} y={44} fill="#ece6d6" fontSize="10">DBO</text>
      {a.map((v, i) => <circle key={'a' + i} cx={sx(v || 10 ** lo)} cy={17 + jitter(i) * 10} r={4} fill={SERIES.AHA} fillOpacity={0.8} stroke="#0b1520" strokeWidth={1.5}><title>AHA seed {i}: {v.toExponential(3)}</title></circle>)}
      {d.map((v, i) => <circle key={'d' + i} cx={sx(v || 10 ** lo)} cy={41 + jitter(i) * 10} r={4} fill={SERIES.DBO} fillOpacity={0.8} stroke="#0b1520" strokeWidth={1.5}><title>DBO seed {i}: {v.toExponential(3)}</title></circle>)}
    </svg>
  );
}

export default function Compare() {
  const [cfg, setCfg] = useState<BatchConfig>({ fns: BENCHMARKS.map((b) => b.id), dim: 10, n: 30, budget: 15030, seeds: 30, baseSeed: 1000, target: 1e-4, shifted: false });
  const [prog, setProg] = useState<{ done: number; total: number } | null>(null);
  const [res, setRes] = useState<{ results: RunResult[]; checkpoints: number[]; cfg: BatchConfig; ms: number } | null>(null);
  const worker = useRef<Worker | null>(null);

  const start = () => {
    worker.current?.terminate();
    const w = new Worker(new URL('../workers/batch.worker.ts', import.meta.url), { type: 'module' });
    worker.current = w;
    const t0 = performance.now();
    const c = { ...cfg };
    setRes(null);
    setProg({ done: 0, total: c.fns.length * c.seeds * 2 });
    w.onmessage = (e) => {
      if (e.data.type === 'progress') setProg({ done: e.data.done, total: e.data.total });
      if (e.data.type === 'done') { setRes({ results: e.data.results, checkpoints: e.data.checkpoints, cfg: c, ms: performance.now() - t0 }); setProg(null); w.terminate(); }
    };
    w.postMessage(c);
  };
  const cancel = () => { worker.current?.terminate(); setProg(null); };

  const summary = useMemo(() => {
    if (!res) return null;
    const rows = res.cfg.fns.map((fn) => {
      const A = res.results.filter((r) => r.fn === fn && r.algo === 'AHA').sort((x, y) => x.seed - y.seed);
      const D = res.results.filter((r) => r.fn === fn && r.algo === 'DBO').sort((x, y) => x.seed - y.seed);
      const a = A.map((r) => r.best), d = D.map((r) => r.best);
      const w = wilcoxon(a, d);
      const diff = a.map((v, i) => v - d[i]);
      const tot = (w.n * (w.n + 1)) / 2;
      const rbc = w.n ? (2 * w.W - tot) / tot : 0; // rank-biserial: >0 means AHA errors larger
      const band = (runs: RunResult[]) => res.checkpoints.map((cp, j) => {
        const col = runs.map((r) => r.curve[j]).filter(Number.isFinite);
        return [cp, quantile(col, 0.25), quantile(col, 0.75)] as [number, number, number];
      });
      const med = (runs: RunResult[]) => res.checkpoints.map((cp, j) => [cp, median(runs.map((r) => r.curve[j]))] as [number, number]);
      const hits = (runs: RunResult[]) => runs.filter((r) => r.evalsToTarget !== null);
      return {
        fn, a, d, A, D, w, rbc, ci: bootstrapMedianCI(diff, 777), diffMed: median(diff),
        sA: { med: median(a), q1: quantile(a, 0.25), q3: quantile(a, 0.75), mean: mean(a), std: std(a), hit: hits(A).length, ett: median(hits(A).map((r) => r.evalsToTarget!)), ms: median(A.map((r) => r.ms)), fail: A.filter((r) => !Number.isFinite(r.best)).length },
        sD: { med: median(d), q1: quantile(d, 0.25), q3: quantile(d, 0.75), mean: mean(d), std: std(d), hit: hits(D).length, ett: median(hits(D).map((r) => r.evalsToTarget!)), ms: median(D.map((r) => r.ms)), fail: D.filter((r) => !Number.isFinite(r.best)).length },
        curves: [
          { name: 'AHA', color: SERIES.AHA, points: med(A), band: band(A) },
          { name: 'DBO', color: SERIES.DBO, points: med(D), band: band(D) },
        ],
      };
    });
    const ph = holm(rows.map((r) => r.w.p));
    return rows.map((r, i) => {
      const p = ph[i];
      const verdict = r.w.n === 0 ? 'tie (identical results)' : p < 0.05 ? (r.rbc < 0 ? 'AHA lower error' : 'DBO lower error') : 'inconclusive';
      return { ...r, pHolm: p, verdict };
    });
  }, [res]);

  const exportCSV = () => {
    if (!res) return;
    const head = 'function,shifted,dimension,population,budget,algorithm,seed,final_best,evaluations,iterations,engine_ms,evals_to_target';
    const lines = res.results.map((r) => [r.fn, res.cfg.shifted, res.cfg.dim, res.cfg.n, res.cfg.budget, r.algo, r.seed, r.best, r.evals, r.iterations, r.ms.toFixed(3), r.evalsToTarget ?? ''].join(','));
    download(`natura_batch_d${res.cfg.dim}${res.cfg.shifted ? '_shifted' : ''}.csv`, [head, ...lines].join('\n'), 'text/csv');
  };
  const exportJSON = () => {
    if (!res) return;
    download(`natura_batch_d${res.cfg.dim}.json`, JSON.stringify({ schema_version: 1, config: res.cfg, checkpoints: res.checkpoints, results: res.results, summary: summary?.map((s) => ({ fn: s.fn, AHA: s.sA, DBO: s.sD, wilcoxon: s.w, p_holm: s.pHolm, rank_biserial: s.rbc, median_diff: s.diffMed, bootstrap_ci95: s.ci, verdict: s.verdict })) }, null, 1), 'application/json');
  };

  return (
    <main className="page">
      <div className="wrap">
        <div className="section-head" style={{ marginBottom: 0 }}>
          <span className="eyebrow">Evidence · repeated seeded experiments</span>
          <h2>Fair comparison, measured rather than claimed</h2>
          <p className="muted">
            Each seed gives both algorithms the <b>same initial population</b> and the <b>same evaluation budget</b>, while each keeps its own internal RNG stream.
            Results are best-so-far vs objective evaluations (median and IQR band), a paired Wilcoxon signed-rank test with Holm correction across functions,
            a seeded bootstrap 95% CI of the median paired difference, and the rank-biserial effect size. Everything runs in a Web Worker in your browser.
          </p>
        </div>

        <div className="panel" style={{ padding: 18, display: 'grid', gap: 14 }}>
          <div className="controls-row">
            <label className="field">Functions
              <div className="seg">
                {BENCHMARKS.map((b) => (
                  <button key={b.id} className={cfg.fns.includes(b.id) ? 'on' : ''} onClick={() => setCfg({ ...cfg, fns: cfg.fns.includes(b.id) ? cfg.fns.filter((f) => f !== b.id) : [...cfg.fns, b.id] })}>{b.name}</button>
                ))}
              </div>
            </label>
            <label className="field">Dimension d<select value={cfg.dim} onChange={(e) => setCfg({ ...cfg, dim: +e.target.value })}>{[2, 10, 30, 50].map((v) => <option key={v}>{v}</option>)}</select></label>
            <label className="field">Population N<select value={cfg.n} onChange={(e) => { const n = +e.target.value; setCfg({ ...cfg, n, budget: n + n * Math.round((cfg.budget - cfg.n) / cfg.n) }); }}>{[30, 50, 100].map((v) => <option key={v}>{v}</option>)}</select></label>
            <label className="field">Budget (nominal iterations)
              <select value={Math.round((cfg.budget - cfg.n) / cfg.n)} onChange={(e) => setCfg({ ...cfg, budget: cfg.n + cfg.n * +e.target.value })}>{[100, 500, 1000].map((v) => <option key={v} value={v}>{v} → {cfg.n + cfg.n * v} evals</option>)}</select>
            </label>
            <label className="field">Paired seeds<select value={cfg.seeds} onChange={(e) => setCfg({ ...cfg, seeds: +e.target.value })}>{[5, 10, 30].map((v) => <option key={v}>{v}</option>)}</select></label>
            <label className="field">Target f ≤<select value={cfg.target} onChange={(e) => setCfg({ ...cfg, target: +e.target.value })}>{[1e-2, 1e-4, 1e-8].map((v) => <option key={v} value={v}>{v}</option>)}</select></label>
            <label className="field">Optimum location
              <div className="seg">
                <button className={!cfg.shifted ? 'on' : ''} onClick={() => setCfg({ ...cfg, shifted: false })}>Conventional</button>
                <button className={cfg.shifted ? 'on' : ''} onClick={() => setCfg({ ...cfg, shifted: true })}>Shifted</button>
              </div>
            </label>
            {!prog ? <button className="btn primary" onClick={start} disabled={!cfg.fns.length}>▶ Run {cfg.fns.length * cfg.seeds * 2} runs</button> : <button className="btn" onClick={cancel}>✕ Cancel</button>}
          </div>
          {prog && (
            <div style={{ display: 'grid', gap: 6 }}>
              <div className="progress"><div style={{ width: `${(100 * prog.done) / prog.total}%` }} /></div>
              <span className="dim" style={{ fontSize: 12 }}>{prog.done} / {prog.total} runs…</span>
            </div>
          )}
          <p className="dim" style={{ fontSize: 12 }}>
            Budget = N initial evaluations + N × iterations. AHA spends one extra evaluation per migration, so its final iteration may overshoot by at most one evaluation. Everything is recorded in the export.
            The run matrix is (functions × seeds × 2 algorithms); seeds are {cfg.baseSeed}…{cfg.baseSeed + cfg.seeds - 1}.
          </p>
          <p className="dim" style={{ fontSize: 12 }}>
            <b>Origin bias check.</b> AHA's territorial step x + b·D⊙x and DBO's spawning box X*(1 ∓ R) are both multiplicative, so both are pulled toward x = 0, which is exactly where four of these benchmarks put their optimum.
            "Shifted" evaluates f(x − o) with a fixed, deterministic offset o (up to 40% of the half-domain), so you can see how much of a result depends on the optimum sitting at the centre.
          </p>
        </div>

        {res && summary && (
          <>
            <div className="panel" style={{ padding: 16, overflowX: 'auto' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8, gap: 12, flexWrap: 'wrap' }}>
                <h3>Final best f (error to known optimum 0){res.cfg.shifted ? ' · SHIFTED optimum' : ''} · d = {res.cfg.dim}, N = {res.cfg.n}, {res.cfg.budget} evals, {res.cfg.seeds} paired seeds</h3>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button className="btn sm" onClick={exportCSV}>⤓ CSV (raw runs)</button>
                  <button className="btn sm" onClick={exportJSON}>⤓ JSON (config + curves + stats)</button>
                </div>
              </div>
              <table className="table">
                <thead>
                  <tr><th>Function</th><th>AHA median [IQR]</th><th>DBO median [IQR]</th><th>AHA mean ± sd</th><th>DBO mean ± sd</th><th>Hit f≤{res.cfg.target} (A/D)</th><th>Median Δ (A−D) [95% CI]</th><th>p (Holm)</th><th>Effect r</th><th>Verdict</th></tr>
                </thead>
                <tbody>
                  {summary.map((s) => (
                    <tr key={s.fn}>
                      <td>{benchmarkById(s.fn).name}</td>
                      <td className="mono">{e3(s.sA.med)} [{e3(s.sA.q1)}, {e3(s.sA.q3)}]</td>
                      <td className="mono">{e3(s.sD.med)} [{e3(s.sD.q1)}, {e3(s.sD.q3)}]</td>
                      <td className="mono">{e3(s.sA.mean)} ± {e3(s.sA.std)}</td>
                      <td className="mono">{e3(s.sD.mean)} ± {e3(s.sD.std)}</td>
                      <td className="mono">{s.sA.hit}/{res.cfg.seeds} · {s.sD.hit}/{res.cfg.seeds}</td>
                      <td className="mono">{e3(s.diffMed)} [{e3(s.ci[0])}, {e3(s.ci[1])}]</td>
                      <td className="mono">{s.w.n === 0 ? '—' : s.pHolm < 1e-4 ? s.pHolm.toExponential(1) : s.pHolm.toFixed(4)}</td>
                      <td className="mono">{s.rbc.toFixed(2)}</td>
                      <td style={{ color: s.verdict.startsWith('AHA') ? 'var(--aha)' : s.verdict.startsWith('DBO') ? 'var(--dbo)' : 'var(--ink2)' }}>{s.verdict}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="dim" style={{ fontSize: 12, marginTop: 10 }}>
                Each verdict applies only to this function, dimension, budget and number of seeds. It is not a universal ranking.
                Wilcoxon uses a normal approximation with tie correction, and zero differences are dropped. Effect r is rank-biserial: −1 means AHA always lower, +1 means DBO always lower.
                Median engine time per run: {summary.map((s) => `${benchmarkById(s.fn).name} A ${s.sA.ms.toFixed(0)} ms / D ${s.sD.ms.toFixed(0)} ms`).join(' · ')}.
                Failed runs: {summary.reduce((t, s) => t + s.sA.fail + s.sD.fail, 0)}. Total wall time {(res.ms / 1000).toFixed(1)} s.
              </p>
            </div>
            <div className="grid2">
              {summary.map((s) => (
                <div key={s.fn} className="panel chart-card">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                    <h3>{benchmarkById(s.fn).name}</h3>
                    <span className="dim" style={{ fontSize: 12 }}>{benchmarkById(s.fn).landscape}</span>
                  </div>
                  <LineChart series={s.curves} height={190} yLabel="best-so-far f" />
                  <div className="dim" style={{ fontSize: 11.5 }}>Lines show the median across seeds; the shaded band is the interquartile range. Below: final error for each seed.</div>
                  <Strip a={s.a} d={s.d} />
                </div>
              ))}
            </div>
          </>
        )}
        {!res && !prog && (
          <div className="panel" style={{ padding: 22 }}>
            <p className="muted">Pick a configuration and press <b>Run</b>. The default scientific subset is 5 functions × d = 10 × 30 seeds × 2 algorithms = 300 runs.</p>
          </div>
        )}
      </div>
    </main>
  );
}
