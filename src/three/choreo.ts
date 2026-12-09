import * as THREE from 'three';
import type { DungBall, DungBeetle } from './beetle';

/** Ball rolling on a circle with periodic orientation dances on top of the ball. */
export function rollingChoreo(R = 1.6, v = 0.42, period = 13, danceLen = 3.6) {
  const st = { s: 0, yaw: 0, climb: 0 };
  return (b: DungBeetle, ball: DungBall, t: number, dt: number) => {
    const r = ball.radius;
    const c = t % period;
    const dancing = c > period - danceLen;
    const climbTarget = dancing ? 1 : 0;
    st.climb += (climbTarget - st.climb) * (1 - Math.exp(-dt * 5));
    if (!dancing) st.s += v * dt;
    const a = st.s / R;
    const P = new THREE.Vector3(R * Math.cos(a), 0, R * Math.sin(a));
    const T = new THREE.Vector3(-Math.sin(a), 0, Math.cos(a));
    const ballC = P.clone().addScaledVector(T, 0.2 + r);
    ball.root.position.copy(ballC);
    if (!dancing) ball.roll(v * dt, T.x, T.z);
    const rollYaw = Math.atan2(-T.x, -T.z);
    if (dancing) st.yaw += dt * 1.6; else st.yaw = rollYaw;
    const onTop = ballC.clone().add(new THREE.Vector3(0, 2 * r - 0.12, 0));
    b.root.position.copy(P).lerp(onTop, st.climb);
    b.root.rotation.y = dancing ? st.yaw : rollYaw;
    b.pose = st.climb > 0.5 ? 'dance' : 'roll';
    b.speed = dancing ? 0 : -v;
  };
}

