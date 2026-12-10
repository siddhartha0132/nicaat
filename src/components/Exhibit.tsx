import { OrbitControls } from '@react-three/drei';
import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { radialAlpha } from '../three/textures';

const SVG_NS = 'http://www.w3.org/2000/svg';

interface LabelItem { name: string; pin: HTMLDivElement; tag: HTMLDivElement; line: SVGPolylineElement; w: number; sx: number; sy: number; side: 0 | 1 }

/**
 * Callout labels for anatomy anchors. Labels sit in two columns beside the subject, are spaced so they never
 * overlap, and connect to their anchor with a leader line. DOM is managed imperatively (one layer, no per-label roots).
 */
export function AnatomyLabels({ anchors, show, safeTop = 64, safeBottom = 190, safeLeftFrac = 0 }: {
  anchors: Record<string, THREE.Object3D>; show: boolean; safeTop?: number; safeBottom?: number;
  /** Keep labels right of this share of the width (leaves room for overlaid page text); ignored below 900px. */
  safeLeftFrac?: number;
}) {
  const gl = useThree((s) => s.gl);
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  const latest = useRef(anchors);
  latest.current = anchors;
  const names = Object.keys(anchors).join('|');
  const layer = useRef<{ root: HTMLDivElement; items: LabelItem[] } | null>(null);

  useEffect(() => {
    if (!show) return;
    const host = gl.domElement.parentElement;
    if (!host) return;
    const root = document.createElement('div');
    root.className = 'anat-layer';
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('class', 'anat-lines');
    root.appendChild(svg);
    const items: LabelItem[] = names.split('|').filter(Boolean).map((name) => {
      const line = document.createElementNS(SVG_NS, 'polyline');
      svg.appendChild(line);
      const pin = document.createElement('div'); pin.className = 'anat-pin';
      const tag = document.createElement('div'); tag.className = 'anat-tag'; tag.textContent = name;
      root.append(pin, tag);
      return { name, pin, tag, line, w: 0, sx: NaN, sy: NaN, side: 0 };
    });
    host.appendChild(root);
    layer.current = { root, items };
    return () => { root.remove(); layer.current = null; };
  }, [show, names, gl]);

  const v = useRef(new THREE.Vector3());
  useFrame(() => {
    const L = layer.current;
    if (!L) return;
    const W = size.width, Hh = size.height;
    const minLeft = W >= 900 ? W * safeLeftFrac : 0;
    const top = safeTop, bottom = Math.max(top + 60, Hh - safeBottom);
    const pts = L.items.map((it) => {
      const o = latest.current[it.name];
      if (!o) return null;
      o.getWorldPosition(v.current).project(camera);
      const ok = v.current.z < 1 && Math.abs(v.current.x) < 1.2 && Math.abs(v.current.y) < 1.2;
      return ok ? { it, x: ((v.current.x + 1) / 2) * W, y: ((1 - v.current.y) / 2) * Hh } : null;
    });
    const vis = pts.filter(Boolean) as { it: LabelItem; x: number; y: number }[];
    // smoothed anchor positions drive ordering and targets, so fast-moving parts (flapping wings) don't make labels swap
    for (const p of vis) {
      const it = p.it;
      if (Number.isNaN(it.sx)) { it.sx = p.x; it.sy = p.y; } else { it.sx += (p.x - it.sx) * 0.06; it.sy += (p.y - it.sy) * 0.06; }
    }
    for (const it of L.items) if (!vis.some((p) => p.it === it)) { it.pin.style.opacity = it.tag.style.opacity = '0'; it.line.style.opacity = '0'; }
    if (!vis.length) return;

    // split into left / right columns around the subject's centre, balanced
    const byX = [...vis].sort((a, b) => a.it.sx - b.it.sx);
    const half = Math.ceil(byX.length / 2);
    byX.forEach((p, i) => { p.it.side = i < half ? 0 : 1; });
    const minX = byX[0].it.sx, maxX = byX[byX.length - 1].it.sx;
    const gap = 30;

    for (const side of [0, 1] as const) {
      const col = vis.filter((p) => p.it.side === side).sort((a, b) => a.it.sy - b.it.sy);
      if (!col.length) continue;
      const ys = col.map((p) => THREE.MathUtils.clamp(p.it.sy, top, bottom));
      for (let i = 1; i < ys.length; i++) ys[i] = Math.max(ys[i], ys[i - 1] + gap);
      if (ys[ys.length - 1] > bottom) ys[ys.length - 1] = bottom;
      for (let i = ys.length - 2; i >= 0; i--) ys[i] = Math.min(ys[i], ys[i + 1] - gap);
      if (ys[0] < top) { const d = top - ys[0]; for (let i = 0; i < ys.length; i++) ys[i] += d; }
      col.forEach((p, i) => {
        const it = p.it;
        if (!it.w) it.w = it.tag.offsetWidth;
        const y = ys[i];
        const edge = side === 0
          ? THREE.MathUtils.clamp(minX - 56, Math.max(12, minLeft) + it.w, W - 12)
          : THREE.MathUtils.clamp(maxX + 56, 12, W - 12 - it.w);
        const tx = side === 0 ? edge - it.w : edge;
        it.tag.style.transform = `translate(${tx.toFixed(1)}px, ${(y - 12).toFixed(1)}px)`;
        it.pin.style.transform = `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px)`;
        const elbow = side === 0 ? edge + 14 : edge - 14;
        it.line.setAttribute('points', `${p.x.toFixed(1)},${p.y.toFixed(1)} ${elbow.toFixed(1)},${y.toFixed(1)} ${edge.toFixed(1)},${y.toFixed(1)}`);
        it.pin.style.opacity = it.tag.style.opacity = '1';
        it.line.style.opacity = '1';
      });
    }
  });
  return null;
}

export function StageFloor({ color = '#0d1820', radius = 6 }: { color?: string; radius?: number }) {
  return (
    <mesh rotation-x={-Math.PI / 2} receiveShadow>
      <circleGeometry args={[radius, 64]} />
      <meshStandardMaterial color={color} roughness={0.85} metalness={0.1} alphaMap={radialAlpha()} transparent />
    </mesh>
  );
}

/** Orbit controls whose target eases toward a followed object. */
export function FollowControls({ follow, offsetY = 0, minDistance = 1.2, maxDistance = 12 }: {
  follow?: React.MutableRefObject<THREE.Vector3 | null>; offsetY?: number; minDistance?: number; maxDistance?: number;
}) {
  const ref = useRef<any>(null);
  const { camera } = useThree();
  useFrame((_, dt) => {
    const c = ref.current;
    if (!c || !follow?.current) return;
    const tgt = follow.current.clone();
    tgt.y += offsetY;
    const delta = tgt.clone().sub(c.target).multiplyScalar(1 - Math.exp(-dt * 3));
    c.target.add(delta);
    camera.position.add(delta);
    c.update();
  });
  return <OrbitControls ref={ref} makeDefault enableDamping dampingFactor={0.08} minDistance={minDistance} maxDistance={maxDistance} maxPolarAngle={Math.PI * 0.495} />;
}

/** Shift the rendered subject to the right by a share of the width (frees the left side for overlaid text). */
export function ShiftView({ frac = 0.18, minWidth = 900 }: { frac?: number; minWidth?: number }) {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  const size = useThree((s) => s.size);
  useEffect(() => {
    const { width: w, height: h } = size;
    if (w >= minWidth) camera.setViewOffset(w, h, -w * frac, 0, w, h);
    else camera.clearViewOffset();
    camera.updateProjectionMatrix();
    return () => { camera.clearViewOffset(); camera.updateProjectionMatrix(); };
  }, [camera, size, frac, minWidth]);
  return null;
}
