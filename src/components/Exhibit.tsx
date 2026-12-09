import { Html, OrbitControls } from '@react-three/drei';
import { createPortal, useFrame, useThree } from '@react-three/fiber';
import { useRef } from 'react';
import * as THREE from 'three';
import { radialAlpha } from '../three/textures';

export function AnatomyLabels({ anchors, show }: { anchors: Record<string, THREE.Object3D>; show: boolean }) {
  if (!show) return null;
  return (
    <>
      {Object.entries(anchors).map(([name, obj]) =>
        <group key={name}>
          {createPortal(
            <Html zIndexRange={[20, 0]} style={{ pointerEvents: 'none' }}>
              <div className="label3d"><i className="pin" /><span>{name}</span></div>
            </Html>,
            obj,
          )}
        </group>,
      )}
    </>
  );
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
