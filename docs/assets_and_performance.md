# 3D assets

All animal, plant and terrain assets are **generated procedurally in code** (`src/three/`). No third-party
models, textures or images are used, so there are no licensing or provenance issues and no files to download.

| Asset | Construction | Rig / clips |
|---|---|---|
| Hummingbird (`hummingbird.ts`) | Spline-lathe body with raised head, vertex-coloured plumage (emerald back, ruby gorget, pale belly), thin-film iridescence, procedural feather-scale normal map, decurved tapered bill, glossy eyes, post-ocular spot, tucked feet, 9 primaries + 6 secondaries + coverts per wing, 8-rectrix tail | shoulder sweep/elevation/pitch (figure-8 hover stroke), motion-blur ghost wings, tail spread/bob, bill pitch; blended hover ↔ forward flight, bank, feeding |
| Dung beetle (`beetle.ts`) | Striated elytra halves with suture, pronotum with concave margin, toothed extruded clypeus, compound eyes, lamellate antennae, 6 legs (coxa, femur, flattened tibia with digging teeth, tarsus chain), clear-coat iridescent chitin with pitted normal map | tripod gait synced to ground speed, headstand ball-rolling, orientation dance on ball, digging, foraging, stealing run |
| Dung ball | Noise-displaced icosphere, fibrous procedural texture and normal map | rolls without slipping |
| Flora / world | Lathe trumpet flowers, curled leaves, instanced wind-swayed grass (vertex shader), trees, rocks, warehouses | grass sway |
| Landscape | Plane sampled from the *same* benchmark function used by the optimizer; custom shader with height ramp, contour lines and grid | |

Detail levels: `hero` (exhibits, routes; ghost wings, normal maps, teeth, shadows) and `lod` (lab swarms; fewer segments and parts, no shadows).

# Performance profile (measured)

Machine: MacBook Air, Apple M5, 16 GB, Chrome (headless, Metal), production build, viewport 1440×900.

| Scene | Agents animated | Frame rate |
|---|---|---|
| Lab head-to-head, N = 30 per algorithm | 60 | 60 FPS (vsync-capped) |
| Lab head-to-head, N = 50 per algorithm | 100 | 60 FPS (vsync-capped) |

Batch experiments: 300 runs (5 functions × d=10 × 30 seeds × 2 algorithms, 15 030 evaluations each) finished in 4.6 s in a Web Worker.

Measures used: device-pixel-ratio cap (1.6–2), LOD agents, instanced markers/grass, shadows only on hero assets, lazy-loaded routes.
