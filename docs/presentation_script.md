# NATURA presentation script: three presenters

Dec 10, 2026 · Siddhartha, Sampath, Saket

## Running order

The talk runs about 16 minutes in three parts. Each presenter drives the website for their own part, then hands over with one line.

| Part | Presenter | What they cover | Website pages | Time |
| --- | --- | --- | --- | --- |
| 1 | Siddhartha | The problem, why AHA and DBO are compared, how AHA works | Home, Hummingbird · AHA | 5 min |
| 2 | Sampath | How DBO works, live head-to-head simulation | Dung Beetle · DBO, Simulation Lab | 6 min |
| 3 | Saket | Path planning, the fair comparison and its statistics, limitations, conclusion | Path Planning, Benchmarks, Research | 5 min |

Before the talk, run `npm run dev` and open http://127.0.0.1:5173 so every page is ready. Keep the Simulation Lab on seed 2026, N = 30, 100 iterations, Rastrigin, Head-to-head.

## Part 1: Siddhartha (problem, why compare, AHA)

Siddhartha sets up the question the whole project answers: two optimizers solve the same problem in different ways, so which strategy works better, and where?

1. **Opening (Home page).** "Good morning. Our project is NATURA, a 3D teaching lab that compares two nature-inspired optimization algorithms: the Artificial Hummingbird Algorithm, AHA, and the Dung Beetle Optimizer, DBO."
2. **The shared problem.** "Both algorithms solve continuous black-box minimization. We give them a function f(x), the lower and upper bound of each variable, a population size and a budget of function evaluations. They never see a formula or a gradient. They only evaluate f and decide where to look next."
3. **Why these two.** "Both were published in 2022, both are population-based, and both papers claim to beat older methods. But they balance exploration and exploitation in opposite ways: AHA uses memory, DBO uses division of labour. That makes them a meaningful pair to compare."
4. **No Free Lunch.** "Averaged over all possible problems, no optimizer beats any other. So we do not ask which one is better in general. We ask which one wins on specific landscapes, and we test that fairly. Saket will explain how."
5. **AHA idea (open Hummingbird · AHA).** "Real hummingbirds remember which flowers they drained and when. In AHA, each bird owns one food source, which is a candidate solution x. A visit table, of size N by N, records how long it has been since each bird visited each source."
6. **Show the behaviours.** Click Hover, then Axial flight, then Diagonal flight, then Omnidirectional. "A random draw r picks the flight pattern: diagonal if r < 1/3, axial if r is between 1/3 and 2/3, omnidirectional above 2/3. This decides which coordinates are allowed to move."
7. **The two foraging moves (scroll to the step cards).** "With probability one half, guided foraging flies toward the source with the largest visit age, the most neglected flower. Otherwise, territorial foraging makes a local move around the bird's own source."

```latex
\mathbf{v}_i = \mathbf{x}_{tar} + a\,\mathbf{D}\odot(\mathbf{x}_i - \mathbf{x}_{tar}), \qquad \mathbf{v}_i = \mathbf{x}_i + b\,\mathbf{D}\odot\mathbf{x}_i
```

8. **Greedy selection and memory update.** "The bird keeps the new point only if it is better. Then every visit age goes up by one, the visited target resets to zero, and an improved source becomes the most neglected one. Out-of-range coordinates are re-sampled at random, not clipped, exactly as in the authors' code."
9. **Migration (click Migration).** "Every 2N iterations, the worst source is replaced by a random point. This costs one extra evaluation."
10. **Worked example (scroll to Try it).** Set the guided draw a to 0.50. "On Sphere, from (3, 2) with target (1, 1) and axial D = (1, 0), the bird proposes (2, 1). Its fitness drops from 13 to 5, so the move is accepted." Then set b to −0.25: "Territorial gives (1.5, 0.75) with f = 2.8125."
11. **Handover.** "AHA relies on one shared memory. Sampath will now show DBO, which does the opposite: it splits the population into roles."

## Part 2: Sampath (DBO and the live simulation)

Sampath explains DBO's four roles, then runs both algorithms side by side so the audience sees memory and division of labour behave differently on the same landscape.

1. **DBO idea (open Dung Beetle · DBO).** "Dung beetles roll, dance, breed, forage and steal. DBO gives each behaviour to a fixed share of the population, so different beetles follow different rules."
2. **The four roles (scroll to the population strip).** "For N = 30: beetles 1 to 6 are rollers, 7 to 12 are breeders, 13 to 19 are foragers and 20 to 30 are thieves. For other N we use round(0.2N), round(0.4N) and round(19N/30)."
3. **Rollers (click Ball rolling, then Orientation dance).** "Rollers explore. They move away from the worst beetle and carry momentum from their previous position, with k = 0.1 and b = 0.3. With probability 0.1 a roller dances instead: it takes a tangent step to re-orient."

```latex
\mathbf{x}_i(t{+}1) = \mathbf{x}_i + \alpha k\,\mathbf{x}_i(t{-}1) + b\,|\mathbf{x}_i - \mathbf{x}^w|
```

4. **Shrinking areas (click Breeding).** "Breeders lay brood balls inside a box around the local best. The box shrinks as R = 1 − t/T falls from 1 to 0, so the search tightens over the run. Foragers use the same idea around the global best."
5. **Thieves (click Stealing).** "Thieves jump close to the global best and sample around it, scaled by S = 0.5."
6. **Memory.** "Each beetle keeps its personal best. A new point replaces it only if it is better. Unlike AHA, there is no N by N table, so DBO costs only O(N·d) per iteration."
7. **Open the Simulation Lab.** Check: Rastrigin, Head-to-head, N 30, iters 100, seed 2026. "Rastrigin is an egg-crate landscape with many local minima. The true minimum is f = 0 at the centre, marked with a white ring."
8. **Iteration 0.** Point at the scoreboard. "Both start at 11.0886 because both algorithms receive exactly the same initial population. That is part of keeping the comparison fair."
9. **Press Play.** "Every bird and beetle is a real candidate vector from the recorded trace. The trails show their last 7 moves, a ripple means an agent improved, and the bright line traces the best-so-far solution."
10. **Read the scoreboard at about iteration 5 to 12.** "Here AHA has 0.2377 and DBO 1.2635 at iteration 5, but by iteration 12 DBO leads with 0.0008. The lead changes during the run."
11. **Spread meter (set speed to 4×).** "Watch the spread bars. AHA's population collapses to under 1 percent of the domain. DBO stays around 13 percent, because its rollers keep exploring. In Cinematic mode the camera closes in as the swarm converges."
12. **Inspector (switch to Orbit, click one beetle, step with the right arrow).** "The drawer at the bottom shows this beetle's exact update: its role, the equation, the substituted numbers, the random draws and whether the move was accepted. Nothing on screen is faked."
13. **Handover.** "One run is only one example. Saket will show how we test the two algorithms properly, and a real application."

## Part 3: Saket (path planning, fair comparison, conclusion)

Saket turns the demo into evidence: a real application, a statistically fair test, and an honest list of what the project does not claim.

1. **Path planning (open Path Planning, map Forest).** "Here both algorithms solve a real task: plan a route for a robot through a forest. A route is the start, K waypoints and the goal. With K = 6 that is a 12-dimensional vector, so the same AHA and DBO code optimizes it unchanged."
2. **The cost.** "The goal is the shortest route that never hits an obstacle, with a safety margin shown as red rings. Feasibility comes first: any colliding route costs the maximum length plus 1000 times one plus the overlap, so it always loses to any safe route."
3. **Press Optimise both.** "Both start from the same seed and the same initial routes. The dashed line is A\*, a classic grid search on a 0.25-unit grid, used as a reference. The table compares length, collisions, turning, clearance, evaluations and time. A continuous route can even beat A\*, because A\* is only optimal on its own grid."
4. **The fair comparison (open Benchmarks).** "One run proves nothing, so this page runs many. The default is 5 functions, 10 dimensions, 30 paired seeds and 2 algorithms: 300 runs, in a Web Worker inside the browser."
5. **What makes it fair.** "For each seed, both algorithms get the same initial population and the same budget, counted in function evaluations, not iterations, because one iteration costs a different number of evaluations in each algorithm."
6. **The statistics (press Run and show the table).** "We report median and IQR convergence curves. For significance we use the paired Wilcoxon signed-rank test, because results are paired by seed and not normally distributed. Holm correction controls false positives across the 5 functions. We also give a bootstrap 95% confidence interval and the rank-biserial effect size."
7. **Origin bias (toggle Shifted).** "We found that both update rules pull toward x = 0, which is exactly where four of these benchmarks put the optimum. The Shifted option moves the optimum away from the centre, so we can see how much of a result depends on that bias."
8. **Limitations (open Research).** "The 3D lab shows 2 dimensions, while the statistics use 10. Wing and leg motion is illustrative; only positions come from the algorithms. And these are our ports of the authors' reference code, checked by 24 unit tests, including the papers' worked examples."
9. **Conclusion.** "AHA and DBO solve the same problem with opposite strategies: shared memory versus division of labour. NATURA lets you watch every step, check every equation, and compare them fairly with statistics. Thank you. We are happy to take questions."

## Viva questions and who answers

Each question goes to the person whose part covers it, so nobody talks over each other.

| Question | Answers | Short answer |
| --- | --- | --- |
| Why compare AHA and DBO at all? | Siddhartha | Both solve continuous black-box minimization with the same inputs, both are from 2022, and they use opposite strategies: memory versus roles. |
| Does this prove one algorithm is better? | Siddhartha | No. By the No Free Lunch theorem no optimizer wins on all problems. We compare on specific landscapes. |
| What is the visit table and what does it cost? | Siddhartha | An N×N table of how long since bird i visited source j. It needs O(N²) memory and up to O(N³) time per iteration in our direct implementation. |
| What happens when AHA leaves the bounds? | Siddhartha | The coordinate is re-sampled uniformly inside the bounds, as in the authors' SpaceBound(), not clipped. |
| How are DBO roles split when N is not 30? | Sampath | round(0.2N) rollers, then up to round(0.4N) breeders, up to round(19N/30) foragers, the rest thieves. It matches 6, 12, 19 at N = 30. |
| What does R do in DBO? | Sampath | R = 1 − t/T shrinks the breeding and foraging boxes, moving the search from exploration to exploitation. |
| Are the animations real? | Sampath | Positions in the Lab come from the recorded algorithm trace. Wing beats, legs and ball rolling are illustrative only. |
| Why do both start with the same value? | Sampath | Both get the same seeded initial population, so any difference comes from the algorithm, not from luck. |
| How do you make the comparison fair? | Saket | Same initial population and the same evaluation budget per seed, 30 paired seeds, and tests on 5 functions. |
| Why Wilcoxon and not a t-test? | Saket | Results are paired by seed and not normally distributed. Wilcoxon signed-rank needs neither assumption. |
| Why Holm correction? | Saket | Testing 5 functions at once raises the chance of a false positive. Holm controls that. |
| What is origin bias? | Saket | Both update rules are pulled toward x = 0, where most benchmarks put the optimum. The Shifted option moves the optimum to test this. |
| Why include A\*? | Saket | It is a well-known exact grid planner, so it gives a reference length for the path-planning results. |
