/**
 * Procedural, rigged hummingbird (Trochilidae) — built from sculpted profiles, not primitives.
 * Anatomy: lathe-sculpted body with raised head, iridescent plumage (thin-film iridescence),
 * ruby gorget, white post-ocular spot, long tapered decurved bill, glossy eyes, tucked feet,
 * individually shaped primaries/secondaries/coverts and a 8-rectrix tail fan.
 * Rig: shoulder pivots with sweep / elevation / pitch (figure-8 hover stroke), tail spread & pitch,
 * body pitch, head yaw. Wing motion is a presentation animation, not aerodynamics.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { featherNormal, featherVane, tailVane } from './textures';

type Detail = 'hero' | 'lod';

/* ------------------------------------------------------------------ geometry */

function bodyGeometry(detail: Detail) {
  const prof = [
    [0.0, -0.5], [0.035, -0.47], [0.078, -0.4], [0.122, -0.28], [0.156, -0.12], [0.166, 0.0],
    [0.156, 0.1], [0.127, 0.19], [0.104, 0.245], [0.111, 0.29], [0.122, 0.35], [0.119, 0.41],
    [0.096, 0.462], [0.056, 0.5], [0.0, 0.516],
  ].map(([r, y]) => new THREE.Vector2(r, y));
  const curve = new THREE.SplineCurve(prof);
  const pts = curve.getPoints(detail === 'hero' ? 60 : 22).map((p) => new THREE.Vector2(Math.max(0, p.x), p.y));
  pts[0].x = 0; pts[pts.length - 1].x = 0;
  const g = new THREE.LatheGeometry(pts, detail === 'hero' ? 48 : 14);
  g.rotateX(Math.PI / 2); // length along +Z (head forward)
  const pos = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i), y = pos.getY(i);
    const z = pos.getZ(i);
    x *= 0.92;
    if (z > 0.18) y += (z - 0.18) * 0.16; // raised head
    if (z < -0.25 && y > 0) y *= 0.85; // flatter rump
    if (y < 0 && z > -0.1 && z < 0.2) y *= 1.06; // fuller breast
    pos.setXYZ(i, x, y, z);
  }
  g.computeVertexNormals();

  // plumage colours as vertex colours
  const nrm = g.attributes.normal as THREE.BufferAttribute;
  const col = new Float32Array(pos.count * 3);
  const back = new THREE.Color('#1c8f55');
  const crown = new THREE.Color('#14704a');
  const belly = new THREE.Color('#d9d5c8');
  const flank = new THREE.Color('#6f8c6a');
  const ruby = new THREE.Color('#c4103e');
  const c = new THREE.Color();
  const ss = (a: number, b: number, v: number) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
  for (let i = 0; i < pos.count; i++) {
    const z = pos.getZ(i), ny = nrm.getY(i), nx = Math.abs(nrm.getX(i));
    const top = ss(-0.35, 0.25, ny);
    c.copy(belly).lerp(flank, ss(0.4, 0.95, nx) * 0.7).lerp(back, top);
    if (z > 0.26) c.lerp(crown, top * ss(0.26, 0.34, z));
    if (z < -0.3) c.lerp(flank, 0.3 * (1 - top));
    const gor = ss(0.17, 0.23, z) * (1 - ss(0.405, 0.45, z)) * (1 - ss(-0.25, 0.18, ny));
    c.lerp(ruby, gor);
    col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

function billGeometry(detail: Detail) {
  const pts = [
    [0.021, 0], [0.017, 0.08], [0.012, 0.25], [0.007, 0.45], [0.0035, 0.55], [0, 0.57],
  ].map(([r, y]) => new THREE.Vector2(r, y));
  const g = new THREE.LatheGeometry(pts, detail === 'hero' ? 14 : 6);
  g.rotateX(Math.PI / 2);
  const pos = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const z = pos.getZ(i);
    pos.setY(i, pos.getY(i) * 0.85 - 0.16 * z * z); // slightly flattened + decurved
  }
  g.computeVertexNormals();
  return g;
}

/** Elongated feather outline in XY, root at origin, tip at (L,0). UVs: u base→tip, v across. */
function featherGeom(L: number, w: number, tipRound = 0.5, curveSegs = 6) {
  const s = new THREE.Shape();
  s.moveTo(0, -w * 0.32);
  s.bezierCurveTo(L * 0.35, -w * 0.55, L * 0.75, -w * 0.55, L, -w * 0.12 * tipRound);
  s.quadraticCurveTo(L * (1 + 0.02 * tipRound), 0, L, w * 0.12 * tipRound);
  s.bezierCurveTo(L * 0.75, w * 0.48, L * 0.35, w * 0.48, 0, w * 0.32);
  s.lineTo(0, -w * 0.32);
  const g = new THREE.ShapeGeometry(s, curveSegs);
  const pos = g.attributes.position as THREE.BufferAttribute;
  const uv = g.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i);
    uv.setXY(i, x / L, y / w + 0.5);
    // camber: slight curve along the length and across
    pos.setZ(i, -0.04 * (x / L) ** 2 * L + 0.15 * w * (1 - (2 * y / w) ** 2) * 0.3);
  }
  g.rotateX(-Math.PI / 2); // into XZ plane, shape +Y → -Z
  g.computeVertexNormals();
  return g;
}

/** Right wing in local frame: span along +X, leading edge toward +Z. */
function wingGeometry(detail: Detail) {
  const parts: THREE.BufferGeometry[] = [];
  const prim = detail === 'hero' ? 9 : 5;
  for (let k = 0; k < prim; k++) {
    const t = k / (prim - 1);
    const L = 0.6 - t * 0.2;
    const g = featherGeom(L, 0.085, 0.6, detail === 'hero' ? 6 : 3);
    g.rotateY(0.04 + t * 0.62);
    g.translate(0.13 + 0.17 * (1 - t), 0.006 * (prim - k) * 0.25, -0.01 - t * 0.05);
    parts.push(g);
  }
  const sec = detail === 'hero' ? 6 : 3;
  for (let k = 0; k < sec; k++) {
    const t = k / Math.max(1, sec - 1);
    const g = featherGeom(0.2 - t * 0.03, 0.07, 1, detail === 'hero' ? 5 : 2);
    g.rotateY(0.85 + t * 0.55);
    g.translate(0.13 - t * 0.11, -0.002, -0.02 - t * 0.01);
    parts.push(g);
  }
  // coverts: blade covering the arm/hand leading edge
  const cov = new THREE.Shape();
  cov.moveTo(0, 0.03);
  cov.bezierCurveTo(0.1, 0.05, 0.25, 0.035, 0.34, 0.0);
  cov.bezierCurveTo(0.28, -0.07, 0.12, -0.1, 0.0, -0.08);
  cov.lineTo(0, 0.03);
  const cg = new THREE.ShapeGeometry(cov, detail === 'hero' ? 8 : 3);
  const cpos = cg.attributes.position as THREE.BufferAttribute;
  const cuv = cg.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < cpos.count; i++) { cuv.setXY(i, cpos.getX(i) * 0.6, 0.5 + cpos.getY(i) * 2); cpos.setZ(i, 0.012); }
  cg.rotateX(-Math.PI / 2);
  cg.scale(1, 1, -1);
  cg.computeVertexNormals();
  parts.push(cg);
  const merged = mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)))!;
  merged.scale(0.7, 1, 0.78);
  return merged;
}

function tailGeometry(detail: Detail) {
  return featherGeom(0.27, 0.085, 1, detail === 'hero' ? 6 : 3);
}

function footGeometry() {
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, -0.05, 0.01), new THREE.Vector3(0, -0.07, 0.05), new THREE.Vector3(0, -0.06, 0.08),
  ]);
  return new THREE.TubeGeometry(curve, 8, 0.009, 5);
}

/* ------------------------------------------------------------------ shared assets */

interface Assets {
  body: THREE.BufferGeometry; bill: THREE.BufferGeometry; wing: THREE.BufferGeometry; tail: THREE.BufferGeometry;
  foot: THREE.BufferGeometry; eye: THREE.BufferGeometry; spot: THREE.BufferGeometry;
  bodyMat: THREE.Material; billMat: THREE.Material; wingMat: THREE.Material; ghostMats: THREE.Material[];
  tailMat: THREE.Material; eyeMat: THREE.Material; spotMat: THREE.Material; footMat: THREE.Material;
}
const assetCache: Partial<Record<Detail, Assets>> = {};

function assets(detail: Detail): Assets {
  if (assetCache[detail]) return assetCache[detail]!;
  const hero = detail === 'hero';
  const bodyMat = new THREE.MeshPhysicalMaterial({
    vertexColors: true, roughness: 0.42, metalness: 0.28,
    iridescence: 1, iridescenceIOR: 1.55, iridescenceThicknessMinimum: 260, iridescenceThicknessMaximum: 620,
    clearcoat: hero ? 0.35 : 0, clearcoatRoughness: 0.45, sheen: 0.5, sheenColor: new THREE.Color('#3cf0a0'), sheenRoughness: 0.5,
    normalMap: hero ? featherNormal() : null, normalScale: new THREE.Vector2(0.55, 0.55),
  });
  const wingMat = new THREE.MeshPhysicalMaterial({
    map: featherVane(), color: '#9a9a92', roughness: 0.55, metalness: 0.05, side: THREE.DoubleSide,
    sheen: 0.6, sheenColor: new THREE.Color('#a0ffd8'), iridescence: 0.35, iridescenceThicknessMinimum: 300, iridescenceThicknessMaximum: 500,
  });
  const ghostMats = [0.32, 0.14].map((o) => new THREE.MeshBasicMaterial({
    map: featherVane(), color: '#7a7a74', transparent: true, opacity: o, depthWrite: false, side: THREE.DoubleSide,
  }));
  const tailMat = new THREE.MeshPhysicalMaterial({
    map: tailVane(), roughness: 0.5, metalness: 0.2, side: THREE.DoubleSide, iridescence: 0.6, iridescenceThicknessMinimum: 300, iridescenceThicknessMaximum: 600,
  });
  const a: Assets = {
    body: bodyGeometry(detail), bill: billGeometry(detail), wing: wingGeometry(detail), tail: tailGeometry(detail),
    foot: footGeometry(), eye: new THREE.SphereGeometry(0.031, hero ? 20 : 8, hero ? 14 : 6),
    spot: new THREE.SphereGeometry(0.018, 10, 8),
    bodyMat, wingMat, ghostMats, tailMat,
    billMat: new THREE.MeshPhysicalMaterial({ color: '#0d0c0c', roughness: 0.25, clearcoat: 0.8, clearcoatRoughness: 0.2 }),
    eyeMat: new THREE.MeshPhysicalMaterial({ color: '#030303', roughness: 0.05, clearcoat: 1, clearcoatRoughness: 0.02 }),
    spotMat: new THREE.MeshStandardMaterial({ color: '#f4f1e8', roughness: 0.8 }),
    footMat: new THREE.MeshStandardMaterial({ color: '#2a2522', roughness: 0.7 }),
  };
  assetCache[detail] = a;
  return a;
}

/* ------------------------------------------------------------------ rig */

export interface FlightState {
  /** 0 = hover (stroke plane horizontal, body inclined), 1 = forward flight */
  forward: number;
  /** bank angle (rad), positive = roll right */
  bank: number;
  /** wingbeat frequency in Hz (display). */
  freq: number;
  /** 0..1 feeding: bill probing motion */
  feed: number;
  /** tail spread 0..1 */
  spread: number;
}

export class Hummingbird {
  readonly root = new THREE.Group();
  readonly body = new THREE.Group();
  readonly head = new THREE.Group();
  readonly tail = new THREE.Group();
  private wings: { pivot: THREE.Group; wing: THREE.Object3D; ghosts: THREE.Object3D[] }[] = [];
  private tailFeathers: THREE.Mesh[] = [];
  private bill!: THREE.Mesh;
  private phase = Math.random() * 10;
  /** anatomy anchor points (in body space) for labels */
  readonly anchors: Record<string, THREE.Object3D> = {};
  state: FlightState = { forward: 0, bank: 0, freq: 12, feed: 0, spread: 0.6 };
  private smooth = { forward: 0, bank: 0, spread: 0.6 };

  constructor(public detail: Detail = 'hero') {
    const A = assets(detail);
    const hero = detail === 'hero';
    this.root.add(this.body);

    const bodyMesh = new THREE.Mesh(A.body, A.bodyMat);
    bodyMesh.castShadow = hero;
    this.body.add(bodyMesh);

    this.head.position.set(0, 0.03, 0.36);
    this.body.add(this.head);
    const bill = new THREE.Mesh(A.bill, A.billMat);
    bill.position.set(0, 0.012, 0.118);
    this.head.add(bill);
    this.bill = bill;
    for (const s of [-1, 1]) {
      const eye = new THREE.Mesh(A.eye, A.eyeMat);
      eye.position.set(s * 0.094, 0.034, 0.045);
      this.head.add(eye);
      if (hero) {
        const spot = new THREE.Mesh(A.spot, A.spotMat);
        spot.scale.set(0.6, 0.8, 1.2);
        spot.position.set(s * 0.104, 0.04, -0.012);
        this.head.add(spot);
        const foot = new THREE.Mesh(A.foot, A.footMat);
        foot.position.set(s * 0.05, -0.13, -0.02);
        this.body.add(foot);
      }
    }

    for (const s of [1, -1]) {
      const mirror = new THREE.Group();
      mirror.scale.x = s;
      mirror.position.set(0, 0.075, 0.1);
      this.body.add(mirror);
      const pivot = new THREE.Group();
      pivot.position.x = 0.085;
      pivot.rotation.order = 'YZX';
      mirror.add(pivot);
      const wing = new THREE.Mesh(A.wing, A.wingMat);
      wing.castShadow = hero;
      pivot.add(wing);
      const ghosts: THREE.Object3D[] = [];
      if (hero) {
        for (const gm of A.ghostMats) {
          const gp = new THREE.Group();
          gp.position.copy(pivot.position);
          gp.rotation.order = 'YZX';
          gp.add(new THREE.Mesh(A.wing, gm));
          mirror.add(gp);
          ghosts.push(gp);
        }
      }
      this.wings.push({ pivot, wing, ghosts });
    }

    this.tail.position.set(0, 0.0, -0.44);
    this.body.add(this.tail);
    const nTail = hero ? 8 : 5;
    for (let k = 0; k < nTail; k++) {
      const m = new THREE.Mesh(A.tail, A.tailMat);
      m.userData.k = (k - (nTail - 1) / 2) / ((nTail - 1) / 2);
      m.position.y = -Math.abs(m.userData.k) * 0.004 + k * 0.0006;
      this.tail.add(m);
      this.tailFeathers.push(m);
    }

    const anchor = (name: string, parent: THREE.Object3D, p: [number, number, number]) => {
      const o = new THREE.Object3D(); o.position.set(...p); parent.add(o); this.anchors[name] = o;
    };
    anchor('Tapered bill', this.bill, [0, -0.023, 0.38]);
    anchor('Eye & post-ocular spot', this.head, [0.1, 0.05, 0.03]);
    anchor('Iridescent gorget', this.body, [0, -0.1, 0.3]);
    anchor('Wing (primaries)', this.wings[0].pivot, [0.36, 0, -0.14]);
    anchor('Tail fan (rectrices)', this.tail, [0, 0, -0.22]);
    if (hero) anchor('Folded feet', this.body, [0.05, -0.2, 0.05]);
  }

  /** dt in seconds (already time-scaled for slow motion). */
  update(dt: number) {
    const s = this.state, sm = this.smooth;
    const k = 1 - Math.exp(-dt * 5);
    sm.forward += (s.forward - sm.forward) * k;
    sm.bank += (s.bank - sm.bank) * k;
    sm.spread += (s.spread - sm.spread) * k;
    this.phase += dt * s.freq * Math.PI * 2;
    const f = sm.forward;

    // body posture: hover inclined ~38°, forward flight near horizontal
    const pitch = THREE.MathUtils.lerp(-0.66, -0.08, f);
    this.body.rotation.set(pitch, 0, -sm.bank, 'YXZ');
    this.body.position.y = Math.sin(this.phase * 2) * 0.006 * (1 - f);

    // stroke plane: horizontal in world during hover → tilted back relative to the body
    const tilt = -pitch * (1 - f) + f * 0.25;
    const pose = (ph: number) => {
      const sweep = THREE.MathUtils.lerp(-0.2 + 1.0 * Math.sin(ph), 0.05 + 0.35 * Math.sin(ph), f);
      const elev = THREE.MathUtils.lerp(0.18 + 0.14 * Math.sin(2 * ph), 0.25 + 0.95 * Math.sin(ph + 0.6), f);
      const pitchW = THREE.MathUtils.lerp(0.95 * Math.cos(ph), 0.45 * Math.cos(ph), f) + tilt;
      return [sweep, elev, pitchW] as const;
    };
    for (const w of this.wings) {
      const [a, b, c] = pose(this.phase);
      w.pivot.rotation.set(c, a, b);
      w.ghosts.forEach((g, i) => {
        const [ga, gb, gc] = pose(this.phase - (i + 1) * 0.55);
        g.rotation.set(gc, ga, gb);
        g.visible = s.freq > 4;
      });
    }

    // tail: fanned & bobbing in hover, closed in forward flight
    const spread = THREE.MathUtils.lerp(0.06, 0.32, sm.spread) * (1 - 0.7 * f);
    for (const m of this.tailFeathers) {
      const kk = m.userData.k as number;
      m.rotation.set(0, Math.PI / 2 + kk * spread * 1.4, 0);
    }
    this.tail.rotation.x = (1 - f) * (0.12 + Math.sin(this.phase * 0.08) * 0.14) + f * 0.04;

    // bill: kept near-horizontal in hover by pivoting at its base (head is part of the body sculpt)
    this.bill.rotation.x = (-pitch) * 0.55 * (1 - f) + 0.12 * s.feed;
  }
}
