/**
 * Presentation pieces that turn the objective surface into a physical "diorama":
 * cut-away side walls that show the height profile, a base slab, and a soft studio floor.
 * Purely visual; the surface heights come from the same LandscapeMap the agents use.
 */
import * as THREE from 'three';
import { surfaceY, type LandscapeMap } from './landscape';

const RAMP: [number, THREE.Color][] = [
  [0, new THREE.Color(0.02, 0.10, 0.20)],
  [0.25, new THREE.Color(0.04, 0.36, 0.42)],
  [0.5, new THREE.Color(0.22, 0.62, 0.55)],
  [0.78, new THREE.Color(0.86, 0.66, 0.36)],
  [1, new THREE.Color(0.95, 0.42, 0.30)],
];
function ramp(t: number, out = new THREE.Color()) {
  t = Math.min(1, Math.max(0, t));
  for (let i = 1; i < RAMP.length; i++) {
    if (t <= RAMP[i][0]) {
      const [t0, c0] = RAMP[i - 1], [t1, c1] = RAMP[i];
      return out.copy(c0).lerp(c1, (t - t0) / (t1 - t0));
    }
  }
  return out.copy(RAMP[RAMP.length - 1][1]);
}

/** Four side walls from the surface edge down to `baseY`, coloured by height and fading to dark. */
export function makeSkirt(m: LandscapeMap, baseY: number, res = 160) {
  const S = m.size / 2;
  const edges: [number, number, number, number][] = [
    [-S, S, S, S], [S, S, S, -S], [S, -S, -S, -S], [-S, -S, -S, S],
  ];
  const pos: number[] = [], col: number[] = [], idx: number[] = [];
  const top: number[] = [];
  const c = new THREE.Color(), dark = new THREE.Color('#060c12');
  let v = 0;
  for (const [x0, z0, x1, z1] of edges) {
    for (let i = 0; i <= res; i++) {
      const t = i / res;
      const x = x0 + (x1 - x0) * t, z = z0 + (z1 - z0) * t;
      const y = surfaceY(m, x, z);
      ramp(y / m.H, c).multiplyScalar(0.62);
      pos.push(x, y, z, x, baseY, z);
      col.push(c.r, c.g, c.b, dark.r, dark.g, dark.b);
      top.push(x, y + 0.004, z);
      if (i < res) idx.push(v, v + 1, v + 2, v + 1, v + 3, v + 2);
      v += 2;
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const walls = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, metalness: 0.05, side: THREE.DoubleSide }));

  const lineGeo = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(top, 3));
  const profile = new THREE.Line(lineGeo, new THREE.LineBasicMaterial({ color: '#bff5ec', transparent: true, opacity: 0.55 }));
  return { walls, profile };
}

/** Large floor disc: radial teal/amber glow under the diorama plus a fine grid that fades out. */
export function makeFloor(radius = 46) {
  const geo = new THREE.CircleGeometry(radius, 96).rotateX(-Math.PI / 2);
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { uR: { value: radius } },
    vertexShader: /* glsl */ `
      varying vec2 vP;
      void main() { vP = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform float uR;
      varying vec2 vP;
      void main() {
        float r = length(vP);
        vec3 col = vec3(0.020, 0.040, 0.058);
        col += vec3(0.02, 0.16, 0.16) * exp(-pow(length(vP - vec2(-7.0, -4.0)) / 14.0, 2.0));
        col += vec3(0.16, 0.09, 0.02) * exp(-pow(length(vP - vec2(8.0, -4.0)) / 14.0, 2.0));
        vec2 g = vP / 2.0;
        vec2 gw = fwidth(g);
        vec2 gl = smoothstep(gw * 1.1, vec2(0.0), min(fract(g), 1.0 - fract(g)));
        float grid = max(gl.x, gl.y) * (1.0 - smoothstep(10.0, 34.0, r));
        col += vec3(0.25, 0.55, 0.6) * grid * 0.10;
        float a = 1.0 - smoothstep(uR * 0.55, uR, r);
        gl_FragColor = vec4(col, a);
        #include <colorspace_fragment>
      }`,
  });
  return new THREE.Mesh(geo, mat);
}
