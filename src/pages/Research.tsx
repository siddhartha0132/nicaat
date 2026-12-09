import { Link } from 'react-router-dom';

const QA: [string, string][] = [
  ['What is optimization?', 'Searching for the candidate that minimizes (or maximizes) a defined objective f(x), here inside bounds [LB, UB]^d. NATURA always minimizes.'],
  ['Why compare AHA and DBO?', 'They use different mechanisms. AHA uses memory: a visit table steers each bird toward neglected food sources. DBO uses division of labour: four roles follow different update rules and share no pairwise memory.'],
  ['Why are random draws needed?', 'They vary the search so it can explore beyond the current best. They do not guarantee the global optimum. Every draw is shown in the inspector and fixed by the seed.'],
  ['Why does AHA keep a visit table?', 'It records, for each bird, how long since it visited every other source. Guided foraging targets the longest-unvisited source (ties go to better fitness), which spreads attention across the population.'],
  ['Why does DBO use the worst position?', 'In rolling, the step b·|x − x_worst| grows with the distance from the worst beetle, which pushes rollers to explore. It acts like a light-or-dark cue.'],
  ['What is R in DBO?', 'R = 1 − t/T_max is a schedule. The breeding area X*(1 ∓ R) and foraging area X_b(1 ∓ R) shrink as iterations pass, moving the search from exploration to exploitation.'],
  ['What is migration in AHA?', 'Every 2N iterations, the bird at the worst food source moves to a fresh uniform random position, which re-injects diversity.'],
  ['What is a feasible path?', 'A route in which every segment, not just every waypoint, stays clear of obstacles inflated by the safety margin, and stays inside the world bounds.'],
  ['Why compare by evaluations and not iterations?', 'Iterations can cost different numbers of evaluations. AHA spends one extra evaluation at each migration. Plotting against evaluations is the fair x-axis.'],
  ['Why 30 seeds?', 'A metaheuristic is a random process. Thirty paired runs let us estimate variability and test paired differences with Wilcoxon signed-rank instead of trusting one lucky run.'],
  ['So which algorithm is better?', 'Only the evidence under a declared objective, dimension, budget and seed count can say, and only for that setting. NATURA labels results as "inconclusive" when the test does not support a difference.'],
  ['Are the animals real?', 'No. The models are procedural presentation assets. Wing strokes and gait are illustrative animations. In the lab, every animal sits exactly at a recorded candidate vector, and the animation only interpolates between computed states.'],
  ['Can the animation change the results?', 'No. Optimizers run in a separate pure-TypeScript engine with its own seeded RNG. Rendering only reads recorded traces, so playback speed, camera and pausing cannot affect any value (unit-tested determinism).'],
];

export default function Research() {
  return (
    <main className="page">
      <div className="wrap" style={{ maxWidth: 980 }}>
        <div className="section-head" style={{ marginBottom: 0 }}>
          <span className="eyebrow">Research · reproducibility · viva</span>
          <h2>How NATURA was built, and what it does not claim</h2>
        </div>

        <section className="panel" style={{ padding: 22, display: 'grid', gap: 10 }}>
          <h3>Primary references</h3>
          <div className="ref">[1] Zhao, W., Wang, L., &amp; Mirjalili, S. (2022). Artificial hummingbird algorithm: A new bio-inspired optimizer with its engineering applications. <i>Computer Methods in Applied Mechanics and Engineering</i>, 388, 114194. <a href="https://doi.org/10.1016/j.cma.2021.114194" target="_blank" rel="noreferrer">doi:10.1016/j.cma.2021.114194</a></div>
          <div className="ref">[2] AHA reference implementation (MATLAB, authors' code, MathWorks File Exchange). Ported from the published listing: AHA.m and SpaceBound.</div>
          <div className="ref">[3] Xue, J., &amp; Shen, B. (2023; online 27 Nov 2022). Dung beetle optimizer: a new meta-heuristic algorithm for global optimization. <i>The Journal of Supercomputing</i>, 79, 7305–7336. <a href="https://doi.org/10.1007/s11227-022-04959-6" target="_blank" rel="noreferrer">doi:10.1007/s11227-022-04959-6</a></div>
          <div className="ref">[4] DBO reference implementation (MATLAB, authors' listing, MathWorks File Exchange). Ported from DBO.m and Bounds.</div>
        </section>

        <section className="panel" style={{ padding: 22, display: 'grid', gap: 10 }}>
          <h3>Reference → code mapping</h3>
          <table className="map-table">
            <thead><tr><th>Reference element</th><th>NATURA code</th><th>Notes</th></tr></thead>
            <tbody>
              <tr><td>AHA direction vector (r &lt; 1/3 diagonal, &gt; 2/3 omni, else axial)</td><td className="mono">core/aha.ts · direction()</td><td>RandNum rule incl. d ≤ 2 and d = 1 edge cases</td></tr>
              <tr><td>Guided foraging + max-visit target, tie → min fitness</td><td className="mono">aha.ts · guidedProposal / step()</td><td>First index among ties with strictly lower fitness</td></tr>
              <tr><td>Territorial foraging</td><td className="mono">aha.ts · territorialProposal</td><td>b ~ N(0,1), one scalar per proposal</td></tr>
              <tr><td>Visit table update (row +1, target 0, column = row max + 1, NaN diagonal)</td><td className="mono">aha.ts · bumpColumn()</td><td>MATLAB max ignores NaN, reproduced by nanMax</td></tr>
              <tr><td>SpaceBound: out-of-range coordinates re-sampled uniformly</td><td className="mono">aha.ts · spaceBound()</td><td>Not clipping</td></tr>
              <tr><td>Migration when mod(It, 2N) = 0</td><td className="mono">aha.ts · step()</td><td>+1 evaluation each time</td></tr>
              <tr><td>DBO groups 1–6 / 7–12 / 13–19 / 20–30</td><td className="mono">core/dbo.ts · dboGroups()</td><td>round(0.2N), round(0.4N), round(19N/30) for other N</td></tr>
              <tr><td>Rolling / dancing (r₂ drawn once per iteration)</td><td className="mono">dbo.ts · rollingProposal / dancingProposal</td><td>θ = randperm(180,1); 90° reproduced (tan then clamp)</td></tr>
              <tr><td>R, Xnew1/2 (local best), Xnew11/22 (global best)</td><td className="mono">dbo.ts · step()</td><td>Bounds lower-then-upper (reversal for negative X*)</td></tr>
              <tr><td>Breeding, foraging (randn scalar + rand vector), stealing (randn vector, /2)</td><td className="mono">dbo.ts · step()</td><td>Exact scalar/vector shapes as in the listing</td></tr>
              <tr><td>pX / pFit memory, XX = previous pX, global best from pX</td><td className="mono">dbo.ts · step()</td><td>Displayed beetle = pX (stored state)</td></tr>
            </tbody>
          </table>
          <p className="dim" style={{ fontSize: 12.5 }}>
            Verification status: equations were checked against hand calculations (the spec's worked examples are unit tests), plus determinism, budget accounting, bound and group-coverage tests.
            We did <b>not</b> run the original MATLAB code side by side, so bit-exact parity with MATLAB's RNG is not claimed. Only the update logic and order are matched.
          </p>
        </section>

        <section className="panel" style={{ padding: 22, display: 'grid', gap: 10 }}>
          <h3>Reproducibility</h3>
          <ul className="muted" style={{ margin: 0, paddingLeft: 18, display: 'grid', gap: 6 }}>
            <li>Seeded xoshiro128** RNG, independent of Math.random. The initial population comes from its own stream, shared (paired) by both algorithms.</li>
            <li>Each algorithm has its own internal stream, derived from the same seed and labelled "aha-internal" or "dbo-internal".</li>
            <li>Every iteration records positions, fitness, best-so-far and evaluation count. Every proposal records old, raw and bounded vectors, the draws, the references and the decision.</li>
            <li>Export the full trace JSON from the lab, or raw CSV/JSON from the batch page. Re-entering the same seed reproduces identical numbers.</li>
            <li><span className="mono">npm test</span> runs the engine test suite (Vitest).</li>
          </ul>
        </section>

        <section className="panel" style={{ padding: 22, display: 'grid', gap: 10 }}>
          <h3>Limitations</h3>
          <ul className="muted" style={{ margin: 0, paddingLeft: 18, display: 'grid', gap: 6 }}>
            <li>The 3D landscape lab shows d = 2 only. Higher-dimensional behaviour is studied numerically on the Benchmarks page.</li>
            <li>Animal models are procedural and stylized-realistic, built in code rather than sculpted in Blender. Their animations are presentation only.</li>
            <li>Path planning uses a 2D ground-plane model. Rectangles are inflated as axis-aligned boxes, which is conservative at corners. A* is optimal only on its grid.</li>
            <li>The Wilcoxon test uses a normal approximation, which is less exact than an exact test for small n.</li>
            <li><b>Origin bias:</b> AHA's territorial step (x + b·D⊙x) and DBO's spawning bounds X*(1 ∓ R) are multiplicative, so both are attracted to x = 0. Four of the five classic benchmarks have their optimum there. Use the "Shifted" option on the Benchmarks page before drawing conclusions.</li>
            <li>Results depend on the budget, dimension and benchmark set (no-free-lunch). No result here is a universal ranking.</li>
            <li>Not implemented in this edition: Python backend, sensor-placement and ML-hyperparameter labs. Everything runs client-side.</li>
          </ul>
        </section>

        <section className="panel" style={{ padding: 22 }}>
          <h3 style={{ marginBottom: 6 }}>Viva questions this website answers</h3>
          {QA.map(([q, a]) => (
            <div className="qa" key={q}><b>{q}</b><span className="muted">{a}</span></div>
          ))}
        </section>

        <div style={{ display: 'flex', gap: 10 }}>
          <Link className="btn primary" to="/lab">Open the lab</Link>
          <Link className="btn" to="/compare">Run the evidence</Link>
        </div>
      </div>
    </main>
  );
}
