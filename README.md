# NATURA: Nature-Inspired Computational Intelligence Laboratory

An interactive 3D teaching and research website that compares the **Artificial Hummingbird Algorithm (AHA)**
(Zhao, Wang & Mirjalili, 2022) with the **Dung Beetle Optimizer (DBO)** (Xue & Shen, 2022/2023).

Everything runs locally in the browser: React + TypeScript + Vite, Three.js / React Three Fiber.
It needs no backend, paid API or network access once dependencies are installed.

## Run it

```bash
npm ci          # install pinned dependencies (package-lock.json)
npm run dev     # http://127.0.0.1:5173
npm test        # engine unit tests (Vitest), 24 tests
npm run build   # production build in dist/
npm run preview # serve the production build at http://127.0.0.1:4173
```

Tested with Node 26 and Chrome on macOS (MacBook Air, Apple M5).

## Pages

| Route | What it does |
|---|---|
| `/` | Cinematic hero: a procedural hummingbird feeds at trumpet flowers and a dung beetle rolls its ball and dances on it. Behind them, real AHA and DBO runs search a 3D Rastrigin landscape. |
| `/aha` | Hummingbird exhibit: hover, feed, axial / diagonal / omnidirectional flight, forward flight, banking, migration, slow motion, anatomy labels, equations, and an interactive worked example. |
| `/dbo` | Dung beetle exhibit: ball rolling, orientation dance, breeding with a shrinking spawning box, foraging, stealing, tripod gait, equations, and a worked example. |
| `/lab` | **Simulation Lab**: 5 benchmark functions in 3D. Hummingbirds and beetles sit at the real candidate vectors. Play, pause, step, scrub, seed, N, iterations, camera presets, rejected-proposal ghosts, DBO dynamic bounds, best beacons, live convergence, and trace JSON export. Click any animal to open the **calculation inspector** (symbolic equation, substituted numbers, random draws, bounds, decision, visit table). |
| `/path` | Path planning in editable forest, maze, warehouse, open-field and no-path worlds. Collisions are checked per segment against inflated obstacles. Shortest and weighted objectives, an A* grid baseline, and the bird and beetle replay their best routes. |
| `/compare` | Repeated seeded experiments in a Web Worker: paired initial populations, equal evaluation budgets, median and IQR convergence, Wilcoxon signed-rank with Holm correction, bootstrap CI, effect size, CSV/JSON export, and a shifted-optimum option. |
| `/research` | References, reference-to-code mapping, reproducibility notes, limitations, and viva Q&A. |

Keyboard shortcuts in the lab: `Space` play/pause, `→` step, `←` back, `R` reset.

## Project layout

```
src/core/        algorithm engines (no rendering code)
  aha.ts         AHA, ported from the authors' MATLAB listing (AHA.m, SpaceBound)
  dbo.ts         DBO, ported from the authors' MATLAB listing (DBO.m, Bounds)
  benchmarks.ts  Sphere, Rastrigin, Rosenbrock, Ackley, Griewank (+ shifted variants)
  path.ts        path problem, segment collision, clearance, A* baseline, maps
  session.ts     trace recorder (records + events + visit tables), budget runner
  rng.ts         seeded xoshiro128** RNG, paired initial populations
  stats.ts       median/IQR, Wilcoxon signed-rank, Holm, bootstrap
src/three/       procedural 3D assets (hummingbird, beetle, dung ball, flora, landscape, textures)
src/components/  lab scene, inspector, charts, shared scene kit
src/pages/       routes
src/workers/     batch experiment worker
tests/           Vitest engine tests
docs/            reference mapping, assets, performance
```

## Design rules this build follows

* Rendering only **reads** recorded traces. Animation interpolates between authoritative states and cannot change results.
* Both algorithms share the same initial population for a given seed and keep separate internal RNG streams.
* Rejected proposals are drawn as ghosts. The animal does not move there.
* Biology pages are labelled *illustrative*. Lab pages are labelled *real traces*.
* No result is presented as a universal ranking. Verdicts state the function, dimension, budget and number of seeds, and say "inconclusive" when the test does not support a difference.

See `docs/` for details and the limitations list.
