import * as THREE from 'three';
import { leafMap, noise3 } from './textures';

/* ---------------- trumpet flower (hummingbird-pollinated) ---------------- */

let flowerAssets: {
  corolla: THREE.BufferGeometry; corollaMat: THREE.Material; stamen: THREE.BufferGeometry; anther: THREE.BufferGeometry;
  stamenMat: THREE.Material; antherMat: THREE.Material; sepal: THREE.BufferGeometry; green: THREE.Material;
  leaf: THREE.BufferGeometry; leafMat: THREE.Material;
} | null = null;

function getFlowerAssets() {
  if (flowerAssets) return flowerAssets;
  const prof = [[0.018, 0], [0.03, 0.04], [0.036, 0.15], [0.045, 0.26], [0.07, 0.33], [0.12, 0.37], [0.17, 0.385], [0.2, 0.38]]
    .map(([r, y]) => new THREE.Vector2(r, y));
  const pts = new THREE.SplineCurve(prof).getPoints(30);
  const corolla = new THREE.LatheGeometry(pts, 60);
  const pos = corolla.attributes.position as THREE.BufferAttribute;
  const col = new Float32Array(pos.count * 3);
  const base = new THREE.Color('#ff5a1f'), mid = new THREE.Color('#e8124f'), lip = new THREE.Color('#b0127a');
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const th = Math.atan2(z, x);
    const t = y / 0.385;
    // five lobes at the flare
    const lobe = 1 + 0.22 * Math.max(0, t - 0.75) * 4 * Math.cos(5 * th);
    const droop = Math.max(0, t - 0.8) * 0.12 * (1 - Math.cos(5 * th)) * 0.5;
    pos.setXYZ(i, x * lobe, y - droop, z * lobe);
    c.copy(base).lerp(mid, Math.min(1, t * 1.4)).lerp(lip, Math.max(0, t - 0.75) * 4);
    col.set([c.r, c.g, c.b], i * 3);
  }
  corolla.setAttribute('color', new THREE.BufferAttribute(col, 3));
  corolla.computeVertexNormals();

  const leafShape = new THREE.Shape();
  leafShape.moveTo(0, 0);
  leafShape.bezierCurveTo(0.12, 0.1, 0.13, 0.35, 0, 0.55);
  leafShape.bezierCurveTo(-0.13, 0.35, -0.12, 0.1, 0, 0);
  const leaf = new THREE.ShapeGeometry(leafShape, 10);
  const lp = leaf.attributes.position as THREE.BufferAttribute;
  const luv = leaf.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < lp.count; i++) {
    const x = lp.getX(i), y = lp.getY(i);
    luv.setXY(i, x / 0.26 + 0.5, y / 0.55);
    lp.setZ(i, -0.25 * y * y + 0.3 * x * x); // curl
  }
  leaf.computeVertexNormals();

  flowerAssets = {
    corolla,
    corollaMat: new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.55, sheen: 1, sheenColor: new THREE.Color('#ff9ab8'), sheenRoughness: 0.4, side: THREE.DoubleSide, emissive: '#3a0010', emissiveIntensity: 0.4 }),
    stamen: new THREE.CylinderGeometry(0.004, 0.005, 1, 5).translate(0, 0.5, 0),
    anther: new THREE.SphereGeometry(0.014, 8, 6),
    stamenMat: new THREE.MeshStandardMaterial({ color: '#ffd1dc', roughness: 0.6 }),
    antherMat: new THREE.MeshStandardMaterial({ color: '#ffd23a', roughness: 0.4, emissive: '#ffb000', emissiveIntensity: 0.6 }),
    sepal: new THREE.ConeGeometry(0.045, 0.09, 5, 1, true),
    green: new THREE.MeshStandardMaterial({ color: '#2f6b2a', roughness: 0.7, side: THREE.DoubleSide }),
    leaf,
    leafMat: new THREE.MeshPhysicalMaterial({ map: leafMap(), roughness: 0.55, side: THREE.DoubleSide, sheen: 0.3, sheenColor: new THREE.Color('#b8ff9a') }),
  };
  return flowerAssets;
}

/** A single trumpet flower opening along +Y in local space. */
export function makeBloom(scale = 1) {
  const A = getFlowerAssets();
  const g = new THREE.Group();
  const cor = new THREE.Mesh(A.corolla, A.corollaMat);
  cor.castShadow = true;
  g.add(cor);
  const sep = new THREE.Mesh(A.sepal, A.green);
  sep.rotation.x = Math.PI;
  sep.position.y = 0.03;
  g.add(sep);
  for (let k = 0; k < 5; k++) {
    const a = (k / 5) * Math.PI * 2;
    const st = new THREE.Mesh(A.stamen, A.stamenMat);
    st.scale.y = 0.46 + (k % 2) * 0.05;
    st.position.set(Math.cos(a) * 0.008, 0.02, Math.sin(a) * 0.008);
    st.rotation.set(Math.sin(a) * 0.08, 0, -Math.cos(a) * 0.08);
    g.add(st);
    const an = new THREE.Mesh(A.anther, A.antherMat);
    an.position.set(Math.cos(a) * 0.045, 0.02 + st.scale.y, Math.sin(a) * 0.045);
    an.scale.set(1, 0.6, 1);
    g.add(an);
  }
  g.scale.setScalar(scale);
  return g;
}

/** A flowering plant: curved stem, leaves and several drooping blooms. Returns bloom mouth anchors. */
export function makeFlowerPlant(seed = 1, height = 1.6) {
  const A = getFlowerAssets();
  const g = new THREE.Group();
  let s = seed * 9301 + 49297;
  const r = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
  const stemCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0), new THREE.Vector3(0.05, height * 0.35, 0.02), new THREE.Vector3(-0.04, height * 0.7, 0.05), new THREE.Vector3(0.08, height, 0),
  ]);
  const stem = new THREE.Mesh(new THREE.TubeGeometry(stemCurve, 30, 0.018, 6), A.green);
  stem.castShadow = true;
  g.add(stem);
  for (let k = 0; k < 7; k++) {
    const t = 0.15 + k * 0.11;
    const p = stemCurve.getPoint(t);
    const leaf = new THREE.Mesh(A.leaf, A.leafMat);
    leaf.position.copy(p);
    leaf.rotation.set(0.9 + r() * 0.3, k * 2.4, 0.2);
    leaf.scale.setScalar(0.6 + r() * 0.5);
    g.add(leaf);
  }
  const mouths: THREE.Object3D[] = [];
  const nB = 3;
  for (let k = 0; k < nB; k++) {
    const p = stemCurve.getPoint(0.78 + k * 0.1);
    const ped = new THREE.Group();
    ped.position.copy(p);
    ped.rotation.y = k * 2.1 + r();
    g.add(ped);
    const bloom = makeBloom(0.9 + r() * 0.3);
    // droop: open toward the side and slightly downward (classic hummingbird flower)
    bloom.rotation.z = -(1.9 + r() * 0.3);
    bloom.position.x = 0.04;
    ped.add(bloom);
    const mouth = new THREE.Object3D();
    mouth.position.set(0, 0.36, 0);
    bloom.add(mouth);
    mouths.push(mouth);
  }
  return { group: g, mouths };
}

/* ---------------- instanced swaying grass ---------------- */

export function makeGrass(count: number, area: (i: number) => [number, number, number] | null, color = '#3f7a32', height = 0.45) {
  const blade = new THREE.PlaneGeometry(0.035, 1, 1, 5);
  blade.translate(0, 0.5, 0);
  const p = blade.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    p.setX(i, p.getX(i) * (1 - y * 0.9));
    p.setZ(i, y * y * 0.18);
  }
  blade.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.75, side: THREE.DoubleSide });
  const uniforms = { uTime: { value: 0 } };
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = uniforms.uTime;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;\nvarying float vH;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vH = position.y;
        vec4 ip = instanceMatrix * vec4(0.0,0.0,0.0,1.0);
        float w = sin(uTime*1.6 + ip.x*0.7 + ip.z*0.5) + 0.4*sin(uTime*3.1 + ip.x*2.0);
        transformed.x += w * 0.09 * position.y * position.y;
        transformed.z += w * 0.04 * position.y * position.y;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vH;')
      .replace('#include <color_fragment>', '#include <color_fragment>\n diffuseColor.rgb *= mix(0.35, 1.15, vH);');
  };
  const mesh = new THREE.InstancedMesh(blade, mat, count);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), e = new THREE.Euler();
  let n = 0;
  for (let i = 0; i < count; i++) {
    const at = area(i);
    if (!at) continue;
    e.set((Math.random() - 0.5) * 0.3, Math.random() * Math.PI * 2, (Math.random() - 0.5) * 0.3);
    q.setFromEuler(e);
    const h = height * (0.5 + Math.random() * 0.8);
    sc.set(1 + Math.random(), h, 1);
    m.compose(new THREE.Vector3(...at), q, sc);
    mesh.setMatrixAt(n++, m);
  }
  mesh.count = n;
  mesh.receiveShadow = true;
  return { mesh, uniforms };
}

/* ---------------- trees and rocks (path world) ---------------- */

const treeMats = {
  bark: new THREE.MeshStandardMaterial({ color: '#4a3526', roughness: 0.95 }),
  leaves: [
    new THREE.MeshStandardMaterial({ color: '#2d5e2a', roughness: 0.85, flatShading: true }),
    new THREE.MeshStandardMaterial({ color: '#3b7334', roughness: 0.85, flatShading: true }),
    new THREE.MeshStandardMaterial({ color: '#24502a', roughness: 0.85, flatShading: true }),
  ],
  rock: new THREE.MeshStandardMaterial({ color: '#77736c', roughness: 0.9, flatShading: true }),
};

function blob(detail: number, amp: number, seed: number) {
  const g = new THREE.IcosahedronGeometry(1, detail);
  const p = g.attributes.position as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    v.multiplyScalar(1 + (noise3(v.x * 2 + seed, v.y * 2, v.z * 2) - 0.5) * amp);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g;
}

export function makeTree(radius: number, seed: number) {
  const g = new THREE.Group();
  const h = 1.2 + radius * 1.4;
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.18, radius * 0.3, h, 8), treeMats.bark);
  trunk.position.y = h / 2;
  trunk.castShadow = true;
  g.add(trunk);
  const n = 4;
  for (let k = 0; k < n; k++) {
    const m = new THREE.Mesh(blob(1, 0.5, seed + k), treeMats.leaves[(seed + k) % 3]);
    const a = (k / n) * Math.PI * 2 + seed;
    m.position.set(Math.cos(a) * radius * 0.35, h + (k % 2) * radius * 0.4, Math.sin(a) * radius * 0.35);
    m.scale.setScalar(radius * (0.75 + (k % 3) * 0.12));
    m.castShadow = true;
    g.add(m);
  }
  const top = new THREE.Mesh(blob(1, 0.45, seed + 9), treeMats.leaves[seed % 3]);
  top.position.y = h + radius * 0.8;
  top.scale.setScalar(radius * 0.7);
  top.castShadow = true;
  g.add(top);
  return g;
}

export function makeRock(radius: number, seed: number) {
  const m = new THREE.Mesh(blob(2, 0.6, seed), treeMats.rock);
  m.scale.set(radius, radius * 0.65, radius);
  m.position.y = radius * 0.3;
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}
