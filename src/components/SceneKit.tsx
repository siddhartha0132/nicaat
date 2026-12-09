import { Environment, Lightformer } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import { Bloom, EffectComposer, Vignette } from '@react-three/postprocessing';
import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { DungBall, DungBeetle } from '../three/beetle';
import { Hummingbird } from '../three/hummingbird';

/** Local, offline studio environment for reflections on feathers & chitin. */
export function StudioEnv({ warm = 1, cool = 1 }: { warm?: number; cool?: number }) {
  return (
    <Environment resolution={256} frames={1}>
      <color attach="background" args={['#05080c']} />
      <Lightformer form="rect" intensity={2.2} position={[0, 5, -2]} scale={[10, 2, 1]} rotation-x={Math.PI / 2} />
      <Lightformer form="rect" intensity={2.5 * cool} color="#5ff5e6" position={[-6, 1, 1]} scale={[3, 6, 1]} rotation-y={Math.PI / 2} />
      <Lightformer form="rect" intensity={2.5 * warm} color="#ffb257" position={[6, 1, 1]} scale={[3, 6, 1]} rotation-y={-Math.PI / 2} />
      <Lightformer form="ring" intensity={1.5} color="#ffffff" position={[0, 2, 6]} scale={3} />
    </Environment>
  );
}

export function Post({ bloom = 0.75, threshold = 0.62, vignette = 0.75 }: { bloom?: number; threshold?: number; vignette?: number }) {
  return (
    <EffectComposer multisampling={4}>
      <Bloom mipmapBlur intensity={bloom} luminanceThreshold={threshold} luminanceSmoothing={0.2} />
      <Vignette eskil={false} offset={0.22} darkness={vignette} />
    </EffectComposer>
  );
}

export function useReducedMotion() {
  return useMemo(() => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches, []);
}

/** Imperative bird, driven by a per-frame callback. */
export function BirdActor({ detail = 'hero', onFrame, scale = 1, timeScale = 1 }: {
  detail?: 'hero' | 'lod'; scale?: number; timeScale?: number;
  onFrame?: (b: Hummingbird, t: number, dt: number) => void;
}) {
  const bird = useMemo(() => new Hummingbird(detail), [detail]);
  const t = useRef(0);
  useFrame((_, dt) => {
    const d = Math.min(dt, 0.05) * timeScale;
    t.current += d;
    onFrame?.(bird, t.current, d);
    bird.update(d);
  });
  return <primitive object={bird.root} scale={scale} />;
}

export function BeetleActor({ onFrame, scale = 1, ballRadius = 0.36, timeScale = 1 }: {
  scale?: number; ballRadius?: number; timeScale?: number;
  onFrame?: (b: DungBeetle, ball: DungBall, t: number, dt: number) => void;
}) {
  const beetle = useMemo(() => new DungBeetle('hero'), []);
  const ball = useMemo(() => new DungBall(ballRadius, 'hero'), [ballRadius]);
  const t = useRef(0);
  useFrame((_, dt) => {
    const d = Math.min(dt, 0.05) * timeScale;
    t.current += d;
    onFrame?.(beetle, ball, t.current, d);
    beetle.update(d);
  });
  return (
    <group scale={scale}>
      <primitive object={beetle.root} />
      <primitive object={ball.root} />
    </group>
  );
}

export const tmpV = new THREE.Vector3();
export const smoothstep = (a: number, b: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
