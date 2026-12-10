/**
 * Objective landscape mesh sampled from the *same* benchmark function the optimizers evaluate.
 * World X = x1, world Z = x2, world Y = displayed height (optionally log-transformed, labelled).
 */
import * as THREE from 'three';
import type { BenchmarkDef } from '../core/benchmarks';

export interface LandscapeMap {
  size: number;
  H: number;
  domain: [number, number];
  log: boolean;
  tMin: number;
  tMax: number;
  f: (x: number[]) => number;
}

export function makeMap(b: BenchmarkDef, size = 20, H = 5, logOverride?: boolean): LandscapeMap {
  const log = logOverride ?? b.logHeight;
  const [lo, hi] = b.domain;
  let tMin = Infinity, tMax = -Infinity;
  const N = 120;
  for (let i = 0; i <= N; i++)
    for (let j = 0; j <= N; j++) {
      const v = transform(b.f([lo + ((hi - lo) * i) / N, lo + ((hi - lo) * j) / N]), log);
      if (v < tMin) tMin = v;
      if (v > tMax) tMax = v;
    }
  tMin = Math.min(tMin, transform(0, log));
  return { size, H, domain: b.domain, log, tMin, tMax, f: b.f };
}

export const transform = (f: number, log: boolean) => (log ? Math.log10(1 + Math.max(0, f)) : f);

export function toWorldXZ(m: LandscapeMap, x1: number, x2: number): [number, number] {
  const [lo, hi] = m.domain;
  return [((x1 - lo) / (hi - lo) - 0.5) * m.size, ((x2 - lo) / (hi - lo) - 0.5) * m.size];
}
export function fromWorldXZ(m: LandscapeMap, wx: number, wz: number): [number, number] {
  const [lo, hi] = m.domain;
  return [lo + (wx / m.size + 0.5) * (hi - lo), lo + (wz / m.size + 0.5) * (hi - lo)];
}
export function heightOf(m: LandscapeMap, fval: number) {
  const t = (transform(fval, m.log) - m.tMin) / (m.tMax - m.tMin || 1);
  return Math.min(1.05, Math.max(0, t)) * m.H;
}
export function worldPoint(m: LandscapeMap, x: number[], lift = 0): THREE.Vector3 {
  const [wx, wz] = toWorldXZ(m, x[0], x[1]);
  return new THREE.Vector3(wx, heightOf(m, m.f([x[0], x[1]])) + lift, wz);
}
/** Surface height at world (wx,wz) — for animation along the ground only. */
export function surfaceY(m: LandscapeMap, wx: number, wz: number) {
  const [a, b] = fromWorldXZ(m, wx, wz);
  return heightOf(m, m.f([a, b]));
}
export function surfaceNormal(m: LandscapeMap, wx: number, wz: number, out = new THREE.Vector3()) {
  const e = m.size / 300;
  const hx = surfaceY(m, wx + e, wz) - surfaceY(m, wx - e, wz);
  const hz = surfaceY(m, wx, wz + e) - surfaceY(m, wx, wz - e);
  return out.set(-hx, 2 * e, -hz).normalize();
}

const vert = /* glsl */ `
  attribute float aH;
  varying float vH;
  varying vec3 vN;
  varying vec3 vW;
  varying vec2 vLocal;
  void main() {
    vH = aH;
    vLocal = position.xz;
    vN = normalize(mat3(modelMatrix) * normal);
    vec4 w = modelMatrix * vec4(position, 1.0);
    vW = w.xyz;
    gl_Position = projectionMatrix * viewMatrix * w;
  }`;

const frag = /* glsl */ `
  uniform float uSize;
  uniform float uContours;
  uniform float uOpacity;
  uniform vec3 uLight;
  uniform float uTime;
  uniform float uDim;
  uniform vec2 uFade;
  uniform float uGrid;
  varying vec2 vLocal;
  varying float vH;
  varying vec3 vN;
  varying vec3 vW;
  vec3 ramp(float t) {
    vec3 c0 = vec3(0.02, 0.10, 0.20);
    vec3 c1 = vec3(0.04, 0.36, 0.42);
    vec3 c2 = vec3(0.22, 0.62, 0.55);
    vec3 c3 = vec3(0.86, 0.66, 0.36);
    vec3 c4 = vec3(0.95, 0.42, 0.30);
    if (t < 0.25) return mix(c0, c1, t / 0.25);
    if (t < 0.5) return mix(c1, c2, (t - 0.25) / 0.25);
    if (t < 0.78) return mix(c2, c3, (t - 0.5) / 0.28);
    return mix(c3, c4, clamp((t - 0.78) / 0.22, 0.0, 1.0));
  }
  void main() {
    vec3 n = normalize(vN);
    if (!gl_FrontFacing) n = -n;
    vec3 v = normalize(cameraPosition - vW);
    vec3 L = normalize(uLight);
    float diff = max(dot(n, L), 0.0);
    // hemisphere ambient: cool sky from above, warm bounce from below
    vec3 amb = mix(vec3(0.10, 0.09, 0.07), vec3(0.20, 0.30, 0.34), n.y * 0.5 + 0.5);
    // soft specular sheen
    vec3 hv = normalize(L + v);
    float spec = pow(max(dot(n, hv), 0.0), 64.0) * 0.16;
    float rim = pow(1.0 - max(dot(n, v), 0.0), 3.0);
    // cavity: steep flanks slightly darker, reads as depth
    float cav = mix(0.72, 1.0, smoothstep(0.35, 0.95, n.y));
    vec3 base = ramp(vH);
    vec3 col = base * (amb + 0.92 * diff) * cav + spec * vec3(1.0, 0.95, 0.85) + rim * vec3(0.15, 0.55, 0.6) * 0.35;
    // contour lines (iso-height of displayed objective), every 5th one stronger
    float c = vH * uContours;
    float fw = fwidth(c);
    float line = smoothstep(fw * 1.2, 0.0, min(fract(c), 1.0 - fract(c)));
    float c5 = c / 5.0;
    float fw5 = fwidth(c5);
    float major = smoothstep(fw5 * 1.4, 0.0, min(fract(c5), 1.0 - fract(c5)));
    col = mix(col, vec3(0.80, 1.0, 0.96), line * 0.22 + major * 0.28);
    // world grid
    vec2 g = vW.xz / (uSize / 10.0);
    vec2 gw = fwidth(g);
    vec2 gl = smoothstep(gw * 1.2, vec2(0.0), min(fract(g), 1.0 - fract(g)));
    float grid = max(gl.x, gl.y);
    col = mix(col, vec3(0.5, 0.9, 1.0), grid * uGrid);
    // emissive glow in the deepest basins
    col += vec3(0.05, 0.4, 0.45) * smoothstep(0.08, 0.0, vH) * (0.6 + 0.4 * sin(uTime * 2.0));
    float a = uOpacity;
    if (uFade.y > 0.0) a *= 1.0 - smoothstep(uFade.x, uFade.y, length(vLocal));
    if (a < 0.003) discard;
    gl_FragColor = vec4(col * uDim, a);
    #include <colorspace_fragment>
  }`;

export function makeLandscapeMesh(m: LandscapeMap, res = 180, contours = 18) {
  const geo = new THREE.PlaneGeometry(m.size, m.size, res, res);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const aH = new Float32Array(pos.count);
  for (let i = 0; i < pos.count; i++) {
    const y = surfaceY(m, pos.getX(i), pos.getZ(i));
    pos.setY(i, y);
    aH[i] = y / m.H;
  }
  geo.setAttribute('aH', new THREE.BufferAttribute(aH, 1));
  geo.computeVertexNormals();
  const mat = new THREE.ShaderMaterial({
    vertexShader: vert, fragmentShader: frag,
    uniforms: {
      uSize: { value: m.size }, uContours: { value: contours }, uOpacity: { value: 1 },
      uLight: { value: new THREE.Vector3(0.4, 1, 0.3) }, uTime: { value: 0 }, uDim: { value: 1 }, uFade: { value: new THREE.Vector2(0, 0) }, uGrid: { value: 0.18 },
    },
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geo, mat);
  return mesh;
}
