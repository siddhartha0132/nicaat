/**
 * Procedurally generated textures (no external image files, works fully offline).
 */
import * as THREE from 'three';

/* ---------- noise ---------- */
function hash(x: number, y: number, s = 0) {
  let h = (x * 374761393 + y * 668265263 + s * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function smooth(t: number) { return t * t * (3 - 2 * t); }
/** Tileable value noise with integer period p. */
export function vnoise(x: number, y: number, p: number, s = 0) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const m = (v: number) => ((v % p) + p) % p;
  const a = hash(m(xi), m(yi), s), b = hash(m(xi + 1), m(yi), s);
  const c = hash(m(xi), m(yi + 1), s), d = hash(m(xi + 1), m(yi + 1), s);
  const u = smooth(xf), v = smooth(yf);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
export function fbm(x: number, y: number, p: number, oct = 4, s = 0) {
  let amp = 0.5, f = 1, sum = 0;
  for (let i = 0; i < oct; i++) { sum += amp * vnoise(x * f, y * f, p * f, s + i); amp *= 0.5; f *= 2; }
  return sum;
}
/** 3D-ish noise for vertex displacement (non-tiling). */
export function noise3(x: number, y: number, z: number) {
  return (vnoise(x + z * 1.7, y - z * 0.9, 1e6, 1) + vnoise(y + z * 2.3, x + 0.5 * z, 1e6, 7)) * 0.5;
}

/* ---------- helpers ---------- */
function normalMapFromHeight(size: number, height: (u: number, v: number) => number, strength: number, repeat: [number, number]) {
  const h = new Float32Array(size * size);
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) h[j * size + i] = height(i / size, j / size);
  const data = new Uint8Array(size * size * 4);
  const at = (i: number, j: number) => h[((j + size) % size) * size + ((i + size) % size)];
  for (let j = 0; j < size; j++)
    for (let i = 0; i < size; i++) {
      const dx = (at(i + 1, j) - at(i - 1, j)) * strength;
      const dy = (at(i, j + 1) - at(i, j - 1)) * strength;
      const len = Math.hypot(dx, dy, 1);
      const k = (j * size + i) * 4;
      data[k] = ((-dx / len) * 0.5 + 0.5) * 255;
      data[k + 1] = ((-dy / len) * 0.5 + 0.5) * 255;
      data[k + 2] = ((1 / len) * 0.5 + 0.5) * 255;
      data[k + 3] = 255;
    }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(...repeat);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, srgb = true) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

const cache = new Map<string, THREE.Texture>();
function cached<T extends THREE.Texture>(k: string, make: () => T): T {
  if (!cache.has(k)) cache.set(k, make());
  return cache.get(k) as T;
}

/* ---------- textures ---------- */

/** Overlapping contour-feather scales for the hummingbird body. */
export const featherNormal = () =>
  cached('featherN', () =>
    normalMapFromHeight(256, (u, v) => {
      const rows = 16, cols = 12;
      const y = v * rows;
      const row = Math.floor(y);
      const x = u * cols + (row % 2) * 0.5;
      const fx = x - Math.floor(x) - 0.5;
      const fy = y - row;
      const d = Math.sqrt(fx * fx * 1.6 + fy * fy);
      const scale = Math.max(0, 1 - d) ** 0.6;
      const barbs = 0.08 * Math.sin((fx * 14 + fy * 6) * Math.PI);
      return scale + barbs * scale + 0.1 * fbm(u * 8, v * 8, 8, 2);
    }, 2.2, [10, 6]));

/** Fine pits and micro-scratches for beetle chitin. */
export const chitinNormal = () =>
  cached('chitinN', () =>
    normalMapFromHeight(256, (u, v) => {
      const n = fbm(u * 16, v * 16, 16, 3, 3);
      const cx = u * 22, cy = v * 22;
      const pit = vnoise(cx, cy, 22, 11);
      return n * 0.6 + (pit > 0.78 ? -(pit - 0.78) * 3 : 0);
    }, 1.6, [3, 3]));

/** Feather vane: rachis + barbs, darker toward the tip; u = base→tip. */
export const featherVane = () =>
  cached('vane', () =>
    canvasTex(256, 64, (g) => {
      const grad = g.createLinearGradient(0, 0, 256, 0);
      grad.addColorStop(0, '#5c5a52');
      grad.addColorStop(0.35, '#3d3c38');
      grad.addColorStop(1, '#1d1c1b');
      g.fillStyle = grad;
      g.fillRect(0, 0, 256, 64);
      g.strokeStyle = 'rgba(255,255,255,0.07)';
      g.lineWidth = 1;
      for (let x = -40; x < 300; x += 3) {
        g.beginPath(); g.moveTo(x, 32); g.lineTo(x + 26, 0); g.stroke();
        g.beginPath(); g.moveTo(x, 32); g.lineTo(x + 26, 64); g.stroke();
      }
      g.strokeStyle = 'rgba(220,210,190,0.55)';
      g.lineWidth = 2.2;
      g.beginPath(); g.moveTo(0, 32); g.lineTo(256, 32); g.stroke();
    }));

/** Tail feather vane with pale tips. */
export const tailVane = () =>
  cached('tailvane', () =>
    canvasTex(256, 64, (g) => {
      const grad = g.createLinearGradient(0, 0, 256, 0);
      grad.addColorStop(0, '#2e4a30');
      grad.addColorStop(0.7, '#141b16');
      grad.addColorStop(0.86, '#121212');
      grad.addColorStop(0.9, '#e9e4d8');
      grad.addColorStop(1, '#f4f0e6');
      g.fillStyle = grad;
      g.fillRect(0, 0, 256, 64);
      g.strokeStyle = 'rgba(255,255,255,0.06)';
      for (let x = -40; x < 300; x += 3) {
        g.beginPath(); g.moveTo(x, 32); g.lineTo(x + 22, 0); g.stroke();
        g.beginPath(); g.moveTo(x, 32); g.lineTo(x + 22, 64); g.stroke();
      }
      g.strokeStyle = 'rgba(200,200,190,0.4)';
      g.lineWidth = 2;
      g.beginPath(); g.moveTo(0, 32); g.lineTo(230, 32); g.stroke();
    }));

/** Dung: fibrous, clumpy organic matter. */
export const dungMap = () =>
  cached('dung', () =>
    canvasTex(512, 256, (g) => {
      const img = g.createImageData(512, 256);
      for (let j = 0; j < 256; j++)
        for (let i = 0; i < 512; i++) {
          const n = fbm(i / 32, j / 32, 16, 5, 5);
          const k = (j * 512 + i) * 4;
          const base = 40 + n * 70;
          img.data[k] = base * 1.15; img.data[k + 1] = base * 0.82; img.data[k + 2] = base * 0.5; img.data[k + 3] = 255;
        }
      g.putImageData(img, 0, 0);
      let s = 1;
      const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
      for (let f = 0; f < 900; f++) {
        const x = r() * 512, y = r() * 256, a = r() * Math.PI, l = 4 + r() * 16;
        g.strokeStyle = r() < 0.6 ? `rgba(${150 + r() * 60},${120 + r() * 40},${60 + r() * 30},0.55)` : 'rgba(20,12,6,0.5)';
        g.lineWidth = 0.6 + r() * 1.2;
        g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke();
      }
    }));

export const dungNormal = () =>
  cached('dungN', () => normalMapFromHeight(256, (u, v) => fbm(u * 12, v * 12, 12, 5, 9), 3.5, [2, 1]));

/** Sandy soil with pebbles for the beetle habitat. */
export const soilMap = () =>
  cached('soil', () => {
    const t = canvasTex(512, 512, (g) => {
      const img = g.createImageData(512, 512);
      for (let j = 0; j < 512; j++)
        for (let i = 0; i < 512; i++) {
          const n = fbm(i / 64, j / 64, 8, 5, 21);
          const grain = hash(i, j, 3) * 0.25;
          const k = (j * 512 + i) * 4;
          const b = 0.45 + n * 0.5 + grain - 0.12;
          img.data[k] = 150 * b; img.data[k + 1] = 112 * b; img.data[k + 2] = 76 * b; img.data[k + 3] = 255;
        }
      g.putImageData(img, 0, 0);
    });
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    return t;
  });

export const soilNormal = () =>
  cached('soilN', () => normalMapFromHeight(256, (u, v) => fbm(u * 16, v * 16, 16, 4, 31) + hash(Math.floor(u * 256), Math.floor(v * 256)) * 0.15, 2.5, [6, 6]));

/** Grass ground. */
export const grassMap = () =>
  cached('grass', () => {
    const t = canvasTex(512, 512, (g) => {
      const img = g.createImageData(512, 512);
      for (let j = 0; j < 512; j++)
        for (let i = 0; i < 512; i++) {
          const n = fbm(i / 48, j / 48, 10.666, 5, 41);
          const k = (j * 512 + i) * 4;
          const gr = hash(i, j, 9) * 0.2;
          img.data[k] = (30 + n * 40) * (0.9 + gr); img.data[k + 1] = (62 + n * 70) * (0.9 + gr); img.data[k + 2] = (28 + n * 25); img.data[k + 3] = 255;
        }
      g.putImageData(img, 0, 0);
    });
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    return t;
  });

/** Leaf with veins. */
export const leafMap = () =>
  cached('leaf', () =>
    canvasTex(128, 256, (g) => {
      const grad = g.createLinearGradient(0, 0, 128, 0);
      grad.addColorStop(0, '#1f4a1e'); grad.addColorStop(0.5, '#3b7a2c'); grad.addColorStop(1, '#1f4a1e');
      g.fillStyle = grad; g.fillRect(0, 0, 128, 256);
      g.strokeStyle = 'rgba(190,230,140,0.55)'; g.lineWidth = 2.5;
      g.beginPath(); g.moveTo(64, 256); g.lineTo(64, 0); g.stroke();
      g.lineWidth = 1;
      for (let y = 240; y > 10; y -= 18) {
        g.beginPath(); g.moveTo(64, y); g.quadraticCurveTo(90, y - 14, 124, y - 30); g.stroke();
        g.beginPath(); g.moveTo(64, y); g.quadraticCurveTo(38, y - 14, 4, y - 30); g.stroke();
      }
    }));

/** Window grid for warehouse buildings. */
export const buildingMap = () =>
  cached('building', () => {
    const t = canvasTex(128, 128, (g) => {
      g.fillStyle = '#4b5560'; g.fillRect(0, 0, 128, 128);
      for (let y = 0; y < 128; y += 8) { g.fillStyle = y % 16 ? '#535e69' : '#46505a'; g.fillRect(0, y, 128, 4); }
      g.fillStyle = '#2b3138';
      g.fillRect(40, 70, 48, 58);
      g.strokeStyle = '#6b7783'; g.strokeRect(40, 70, 48, 58);
    });
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    return t;
  });

/** Soft radial glow sprite. */
export const glowSprite = () =>
  cached('glow', () =>
    canvasTex(64, 64, (g) => {
      const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      r.addColorStop(0, 'rgba(255,255,255,1)');
      r.addColorStop(0.3, 'rgba(255,255,255,0.5)');
      r.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = r; g.fillRect(0, 0, 64, 64);
    }));

/** Radial falloff alpha map: opaque centre → transparent edge (soft ground discs). */
export const radialAlpha = () =>
  cached('radialAlpha', () =>
    canvasTex(128, 128, (g) => {
      const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
      r.addColorStop(0, '#fff');
      r.addColorStop(0.6, '#fff');
      r.addColorStop(1, '#000');
      g.fillStyle = r; g.fillRect(0, 0, 128, 128);
    }, false));
