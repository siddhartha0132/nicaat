/**
 * Procedural, rigged dung beetle (Scarabaeinae) + dung ball.
 * Anatomy: toothed shovel clypeus, compound eyes, lamellate antennae, convex pronotum with
 * concave anterior margin, striated elytra with suture, abdomen, six legs (coxa → femur → tibia →
 * 3-segment tarsus); fore-tibiae flattened with four digging teeth. Glossy textured chitin.
 * Rig: tripod gait (distance-synced), headstand ball-rolling pose, orientation dance on the ball,
 * digging (breeding), foraging antenna sweep, fast stealing run. Gait is presentation only.
 */
import * as THREE from 'three';
import { chitinNormal, dungMap, dungNormal, noise3 } from './textures';

type Detail = 'hero' | 'lod';
export type BeetlePose = 'idle' | 'walk' | 'roll' | 'dance' | 'dig' | 'forage' | 'steal';

/* ------------------------------------------------------------ geometry */

function elytronGeometry(side: 1 | -1, detail: Detail) {
  const ws = detail === 'hero' ? 56 : 16, hs = detail === 'hero' ? 36 : 10;
  const g = new THREE.SphereGeometry(1, ws, hs, side > 0 ? Math.PI / 2 : -Math.PI / 2, Math.PI, 0, Math.PI / 2 + 0.28);
  const pos = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    // striae: longitudinal grooves across the lateral angle
    const lat = Math.atan2(Math.abs(x), Math.max(y, -0.5));
    const groove = detail === 'hero' ? 1 - 0.018 * Math.pow(Math.abs(Math.cos(lat * 9)), 6) : 1;
    x *= groove; y *= groove; z *= groove;
    // taper toward the rear (z<0), broad shoulders at the front
    const taper = z < 0 ? 1 - 0.18 * z * z : 1 - 0.06 * z * z;
    x *= taper; y *= taper * (z < 0 ? 1 - 0.1 * z * z : 1);
    pos.setXYZ(i, x * 0.29 + side * 0.004, y * 0.24, z * 0.33);
  }
  g.computeVertexNormals();
  return g;
}

function pronotumGeometry(detail: Detail) {
  const g = new THREE.SphereGeometry(1, detail === 'hero' ? 48 : 14, detail === 'hero' ? 28 : 10);
  const pos = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    if (z < 0) x *= 1 + 0.08 * -z;
    if (z > 0) z *= 1 - 0.42 * (1 - Math.min(1, x * x * 1.2)) * z; // concave front margin for the head
    if (y < 0) y *= 0.45;
    pos.setXYZ(i, x * 0.3, y * 0.17, z * 0.19);
  }
  g.computeVertexNormals();
  return g;
}

function clypeusGeometry(detail: Detail) {
  const s = new THREE.Shape();
  const R = 0.165;
  s.moveTo(-R, -0.02);
  const n = 6;
  const steps = detail === 'hero' ? n * 4 : n * 2;
  for (let k = 0; k <= steps; k++) {
    const a = Math.PI - (k / steps) * Math.PI;
    const toothed = k % 4 === 2 && a > 0.35 && a < Math.PI - 0.35;
    const rr = R * (toothed ? 1.16 : 1) * (1 + 0.15 * Math.sin(a));
    s.lineTo(Math.cos(a) * rr, Math.sin(a) * rr * 0.9);
  }
  s.lineTo(R, -0.02);
  s.lineTo(-R, -0.02);
  const g = new THREE.ExtrudeGeometry(s, {
    depth: 0.022, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.01, bevelSegments: detail === 'hero' ? 3 : 1, curveSegments: 4,
  });
  g.rotateX(Math.PI / 2); // lie flat, front arc toward +Z, extrude downward
  // dome the top surface slightly
  const pos = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    pos.setY(i, pos.getY(i) + 0.04 * Math.max(0, 1 - (x * x + z * z) / (R * R)));
  }
  g.computeVertexNormals();
  return g;
}

/* ------------------------------------------------------------ materials */

interface Assets {
  elyL: THREE.BufferGeometry; elyR: THREE.BufferGeometry; pron: THREE.BufferGeometry; clyp: THREE.BufferGeometry;
  sphere: THREE.BufferGeometry; capsule: THREE.BufferGeometry; tibia: THREE.BufferGeometry; tooth: THREE.BufferGeometry;
  seg: THREE.BufferGeometry; lamella: THREE.BufferGeometry;
  chitin: THREE.Material; head: THREE.Material; leg: THREE.Material; under: THREE.Material; eye: THREE.Material; ant: THREE.Material;
}
const cacheA: Partial<Record<Detail, Assets>> = {};

function assets(detail: Detail): Assets {
  if (cacheA[detail]) return cacheA[detail]!;
  const hero = detail === 'hero';
  const nrm = hero ? chitinNormal() : null;
  const tibia = new THREE.CylinderGeometry(0.026, 0.042, 1, hero ? 10 : 5, 1);
  tibia.translate(0, 0.5, 0);
  tibia.rotateZ(-Math.PI / 2); // along +X
  tibia.scale(1, 0.6, 1.4); // flattened blade
  const capsule = new THREE.CapsuleGeometry(0.5, 1, hero ? 4 : 2, hero ? 10 : 5);
  capsule.rotateZ(-Math.PI / 2);
  const a: Assets = {
    elyL: elytronGeometry(-1, detail), elyR: elytronGeometry(1, detail), pron: pronotumGeometry(detail), clyp: clypeusGeometry(detail),
    sphere: new THREE.SphereGeometry(1, hero ? 24 : 10, hero ? 16 : 7),
    capsule, tibia,
    tooth: new THREE.ConeGeometry(0.012, 0.05, 5),
    seg: new THREE.CylinderGeometry(0.012, 0.015, 1, hero ? 6 : 4).rotateZ(-Math.PI / 2).translate(0.5, 0, 0),
    lamella: new THREE.SphereGeometry(1, 10, 6),
    chitin: new THREE.MeshPhysicalMaterial({
      color: '#0c0c0f', roughness: 0.3, metalness: 0.2, clearcoat: 1, clearcoatRoughness: 0.12,
      iridescence: 0.35, iridescenceIOR: 1.4, iridescenceThicknessMinimum: 280, iridescenceThicknessMaximum: 520,
      normalMap: nrm, normalScale: new THREE.Vector2(0.35, 0.35),
    }),
    head: new THREE.MeshPhysicalMaterial({ color: '#0e0c0b', roughness: 0.42, metalness: 0.1, clearcoat: 0.7, clearcoatRoughness: 0.3, normalMap: nrm, normalScale: new THREE.Vector2(0.6, 0.6) }),
    leg: new THREE.MeshPhysicalMaterial({ color: '#141110', roughness: 0.42, metalness: 0.15, clearcoat: 0.6, clearcoatRoughness: 0.3 }),
    under: new THREE.MeshStandardMaterial({ color: '#1d130d', roughness: 0.6 }),
    eye: new THREE.MeshPhysicalMaterial({ color: '#2a1608', roughness: 0.2, clearcoat: 1 }),
    ant: new THREE.MeshStandardMaterial({ color: '#5a2c12', roughness: 0.55 }),
  };
  cacheA[detail] = a;
  return a;
}

/* ------------------------------------------------------------ leg rig */

interface Leg {
  root: THREE.Group; coxa: THREE.Group; knee: THREE.Group; ankle: THREE.Group;
  pair: 0 | 1 | 2; side: 1 | -1; group: 0 | 1;
  base: { yaw: number; elev: number; knee: number; ankle: number };
}

const LEG_SPEC = [
  { z: 0.16, x: 0.11, yaw: -0.75, elev: 0.3, knee: -1.25, ankle: 0.7, lf: 0.17, lt: 0.2 },
  { z: 0.0, x: 0.14, yaw: 0.3, elev: 0.35, knee: -1.35, ankle: 0.75, lf: 0.2, lt: 0.24 },
  { z: -0.11, x: 0.13, yaw: 0.85, elev: 0.32, knee: -1.4, ankle: 0.75, lf: 0.23, lt: 0.29 },
] as const;

export class DungBeetle {
  readonly root = new THREE.Group();
  /** body pivot (pitch/roll/bob) */
  readonly body = new THREE.Group();
  readonly head = new THREE.Group();
  private legs: Leg[] = [];
  private antennae: THREE.Group[] = [];
  readonly anchors: Record<string, THREE.Object3D> = {};
  pose: BeetlePose = 'idle';
  private gait = Math.random() * 6;
  private t = Math.random() * 10;
  private blend = { roll: 0, dance: 0, dig: 0 };
  /** signed ground speed (units/s) along the facing direction; negative = walking backwards. */
  speed = 0;

  constructor(public detail: Detail = 'hero') {
    const A = assets(detail);
    const hero = detail === 'hero';
    this.root.add(this.body);
    this.body.position.y = 0.2;

    const add = (geo: THREE.BufferGeometry, mat: THREE.Material, p: [number, number, number], s?: [number, number, number], parent: THREE.Object3D = this.body) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(...p);
      if (s) m.scale.set(...s);
      m.castShadow = hero;
      parent.add(m);
      return m;
    };

    // abdomen (underside) + elytra + pronotum
    add(A.sphere, A.under, [0, 0.0, -0.14], [0.25, 0.09, 0.3]);
    add(A.elyL, A.chitin, [0, 0.05, -0.15]);
    add(A.elyR, A.chitin, [0, 0.05, -0.15]);
    if (hero) add(A.sphere, A.under, [0, 0.0, 0.1], [0.22, 0.08, 0.14]); // thorax underside
    add(A.pron, A.chitin, [0, 0.085, 0.12]);
    // scutellum / suture ridge
    if (hero) add(A.sphere, A.chitin, [0, 0.235, 0.17], [0.03, 0.015, 0.04]);

    // head
    this.head.position.set(0, 0.06, 0.27);
    this.body.add(this.head);
    const cl = add(A.clyp, A.head, [0, 0.02, 0.0], undefined, this.head);
    cl.rotation.x = 0.12;
    add(A.sphere, A.head, [0, 0.03, -0.03], [0.12, 0.06, 0.09], this.head);
    for (const s of [-1, 1] as const) {
      if (hero) add(A.sphere, A.eye, [s * 0.12, 0.0, -0.035], [0.035, 0.03, 0.04], this.head);
      // antenna: scape + funicle + 3 lamellae club
      const ant = new THREE.Group();
      ant.position.set(s * 0.1, -0.01, 0.04);
      ant.rotation.set(0.2, s * 0.9, 0);
      this.head.add(ant);
      const scape = new THREE.Mesh(A.seg, A.ant);
      scape.scale.set(0.08, 0.9, 0.9);
      ant.add(scape);
      const club = new THREE.Group();
      club.position.x = 0.08;
      ant.add(club);
      for (let k = 0; k < (hero ? 3 : 1); k++) {
        const lm = new THREE.Mesh(A.lamella, A.ant);
        lm.scale.set(0.012, 0.03, 0.022);
        lm.position.set(0.01 + k * 0.012, 0, 0);
        lm.rotation.z = (k - 1) * 0.25;
        club.add(lm);
      }
      // mirror for left side
      if (s < 0) ant.scale.x = -1;
      this.antennae.push(ant);
    }

    // legs
    LEG_SPEC.forEach((spec, pair) => {
      for (const side of [1, -1] as const) {
        const root = new THREE.Group();
        root.position.set(side * spec.x, -0.02, spec.z);
        root.scale.x = side;
        this.body.add(root);
        const coxa = new THREE.Group();
        coxa.rotation.order = 'YZX';
        root.add(coxa);
        if (hero) add(A.sphere, A.leg, [0, 0, 0], [0.04, 0.035, 0.045], coxa);
        const femur = add(A.capsule, A.leg, [spec.lf / 2, 0, 0], [spec.lf * 0.9, 0.05, 0.07], coxa);
        femur.scale.set(spec.lf * 0.5, 0.075, 0.095);
        const knee = new THREE.Group();
        knee.position.x = spec.lf;
        coxa.add(knee);
        const tib = add(A.tibia, A.leg, [0, 0, 0], [spec.lt, pair === 0 ? 1.5 : 1, pair === 0 ? 1.6 : 1], knee);
        tib.rotation.x = pair === 0 ? 0.4 : 0;
        if (hero) {
          // tibial teeth (4 on fore-tibia for digging, spurs on others)
          const nT = pair === 0 ? 4 : 2;
          for (let k = 0; k < nT; k++) {
            const tooth = new THREE.Mesh(A.tooth, A.leg);
            tooth.position.set(spec.lt * (0.45 + k * 0.17), 0, pair === 0 ? 0.035 : 0.02);
            tooth.rotation.x = Math.PI / 2;
            tooth.scale.setScalar(pair === 0 ? 1 : 0.7);
            knee.add(tooth);
          }
        }
        const ankle = new THREE.Group();
        ankle.position.x = spec.lt;
        knee.add(ankle);
        // tarsus chain
        let parent: THREE.Object3D = ankle;
        const nSeg = pair === 0 ? (hero ? 2 : 1) : hero ? 3 : 1;
        for (let k = 0; k < nSeg; k++) {
          const seg = new THREE.Mesh(A.seg, A.leg);
          seg.scale.set(0.045, 1, 1);
          parent.add(seg);
          const next = new THREE.Group();
          next.position.x = 0.045;
          next.rotation.z = -0.12;
          parent.add(next);
          parent = next;
        }
        this.legs.push({
          root, coxa, knee, ankle, pair: pair as 0 | 1 | 2, side,
          group: ((pair + (side > 0 ? 0 : 1)) % 2) as 0 | 1,
          base: { yaw: spec.yaw, elev: spec.elev, knee: spec.knee, ankle: spec.ankle },
        });
      }
    });

    const anchor = (name: string, parent: THREE.Object3D, p: [number, number, number]) => {
      const o = new THREE.Object3D(); o.position.set(...p); parent.add(o); this.anchors[name] = o;
    };
    anchor('Toothed clypeus (shovel head)', this.head, [0, 0.03, 0.17]);
    anchor('Lamellate antenna', this.antennae[1], [0.1, 0, 0]);
    anchor('Pronotum', this.body, [0.12, 0.2, 0.14]);
    anchor('Elytra (hardened wing covers)', this.body, [0.16, 0.22, -0.2]);
    anchor('Toothed fore-tibia', this.legs[0].knee, [0.15, 0, 0]);
    anchor('Hind leg (grips ball)', this.legs[4].knee, [0.2, 0, 0]);
  }

  /** dt seconds. */
  update(dt: number) {
    this.t += dt;
    const target = { roll: this.pose === 'roll' ? 1 : 0, dance: this.pose === 'dance' ? 1 : 0, dig: this.pose === 'dig' ? 1 : 0 };
    const k = 1 - Math.exp(-dt * 6);
    this.blend.roll += (target.roll - this.blend.roll) * k;
    this.blend.dance += (target.dance - this.blend.dance) * k;
    this.blend.dig += (target.dig - this.blend.dig) * k;
    const { roll, dance, dig } = this.blend;

    // gait phase synced to ground speed (stride ~0.2 units)
    let gaitRate = this.speed / 0.22;
    if (this.pose === 'dance') gaitRate = 1.2;
    if (this.pose === 'dig') gaitRate = 2.5;
    if (this.pose === 'idle') gaitRate = 0;
    this.gait += dt * gaitRate * Math.PI * 2;
    const moving = Math.min(1, Math.abs(gaitRate) / 1.5);

    // body posture
    const bob = Math.sin(this.gait * 2) * 0.008 * moving;
    this.body.position.y = 0.2 + bob + roll * 0.06 - dig * 0.07;
    this.body.rotation.x = roll * 0.95 + dig * 0.42; // headstand when rolling, nose-down when digging
    this.body.rotation.z = Math.sin(this.gait) * 0.03 * moving;
    this.head.rotation.x = Math.sin(this.t * 1.7) * 0.05 + dig * 0.25;
    this.head.rotation.y = this.pose === 'forage' ? Math.sin(this.t * 2.3) * 0.25 : 0;

    for (const a of this.antennae) {
      a.rotation.z = Math.sin(this.t * 3 + a.position.x * 40) * 0.25 + (this.pose === 'forage' ? Math.sin(this.t * 6) * 0.3 : 0);
    }

    for (const L of this.legs) {
      const ph = this.gait + (L.group ? Math.PI : 0);
      const s = Math.sin(ph), c = Math.cos(ph);
      const lift = Math.max(0, c) * 0.35 * moving;
      let yaw = L.base.yaw + s * 0.32 * moving * Math.sign(gaitRate || 1);
      let elev = L.base.elev + lift;
      let knee = L.base.knee - lift * 0.6;
      let ankle = L.base.ankle;

      // headstand rolling: hind + mid legs reach up/back onto the ball, fore legs walk
      if (roll > 0.01) {
        if (L.pair === 2) { yaw = THREE.MathUtils.lerp(yaw, 1.25 + s * 0.15, roll); elev = THREE.MathUtils.lerp(elev, 1.25 + lift * 0.3, roll); knee = THREE.MathUtils.lerp(knee, -0.6, roll); }
        if (L.pair === 1) { yaw = THREE.MathUtils.lerp(yaw, 0.9 + s * 0.2, roll); elev = THREE.MathUtils.lerp(elev, 0.85 + lift * 0.4, roll); knee = THREE.MathUtils.lerp(knee, -0.9, roll); }
        if (L.pair === 0) { elev = THREE.MathUtils.lerp(elev, -0.25 + lift, roll); knee = THREE.MathUtils.lerp(knee, -1.0 - lift * 0.5, roll); }
      }
      // dance on top of the ball: forelegs raised and waving
      if (dance > 0.01 && L.pair === 0) {
        elev = THREE.MathUtils.lerp(elev, 0.9 + Math.sin(this.t * 4 + L.side) * 0.3, dance);
        knee = THREE.MathUtils.lerp(knee, -0.6, dance);
        yaw = THREE.MathUtils.lerp(yaw, -1.1, dance);
      }
      // digging: fore-tibiae rake rapidly
      if (dig > 0.01 && L.pair === 0) {
        yaw = THREE.MathUtils.lerp(yaw, -0.9 + Math.sin(this.t * 14 + L.side) * 0.5, dig);
        elev = THREE.MathUtils.lerp(elev, -0.1 + Math.max(0, Math.cos(this.t * 14 + L.side)) * 0.4, dig);
      }
      L.coxa.rotation.set(0, yaw, elev);
      L.knee.rotation.z = knee;
      L.ankle.rotation.z = ankle;
    }
  }
}

/* ------------------------------------------------------------ dung ball */

const ballCache: Partial<Record<Detail, { geo: THREE.BufferGeometry; mat: THREE.Material }>> = {};

export class DungBall {
  readonly root = new THREE.Group();
  readonly mesh: THREE.Mesh;
  private q = new THREE.Quaternion();
  constructor(public radius = 0.32, detail: Detail = 'hero') {
    if (!ballCache[detail]) {
      const geo = new THREE.IcosahedronGeometry(1, detail === 'hero' ? 6 : 3);
      const pos = geo.attributes.position as THREE.BufferAttribute;
      const v = new THREE.Vector3();
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i);
        const n = noise3(v.x * 3, v.y * 3, v.z * 3) * 0.09 + noise3(v.x * 9, v.y * 9, v.z * 9) * 0.035;
        v.multiplyScalar(0.95 + n);
        pos.setXYZ(i, v.x, v.y, v.z);
      }
      geo.computeVertexNormals();
      // spherical UV
      const uv = new Float32Array(pos.count * 2);
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).normalize();
        uv[i * 2] = 0.5 + Math.atan2(v.z, v.x) / (2 * Math.PI);
        uv[i * 2 + 1] = 0.5 + Math.asin(v.y) / Math.PI;
      }
      geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      const mat = new THREE.MeshStandardMaterial({
        map: dungMap(), normalMap: detail === 'hero' ? dungNormal() : null, normalScale: new THREE.Vector2(1.2, 1.2),
        roughness: 0.95, metalness: 0, color: '#c9b39a',
      });
      ballCache[detail] = { geo, mat };
    }
    const { geo, mat } = ballCache[detail]!;
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.scale.setScalar(radius);
    this.mesh.castShadow = detail === 'hero';
    this.mesh.position.y = radius;
    this.root.add(this.mesh);
  }
  /** Roll by distance d along world-horizontal direction (dx,dz normalised). */
  roll(d: number, dx: number, dz: number) {
    const axis = new THREE.Vector3(dz, 0, -dx).normalize();
    if (axis.lengthSq() < 1e-9) return;
    this.q.setFromAxisAngle(axis, d / this.radius);
    this.mesh.quaternion.premultiply(this.q);
  }
}
