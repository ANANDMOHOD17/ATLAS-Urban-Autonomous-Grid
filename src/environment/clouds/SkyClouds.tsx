import React, { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useEnvironmentStore } from '../../store/environmentStore';
import { computeDayNightState } from '../dayNight/dayNightCycle';
import { createSeededRandom } from '../../utils/seededRandom';

interface CloudCluster {
  x: number;
  y: number;
  z: number;
  scale: number;
  speed: number;
  puffs: [number, number, number, number][];
}

/**
 * Drifting Soft Atmospheric Cloud Layer (shared material for uniform tint & high FPS)
 */
export const SkyClouds: React.FC = () => {
  const resolvedQuality = useEnvironmentStore((s) => s.resolvedQuality);
  const groupRef = useRef<THREE.Group>(null);

  const cloudCount = resolvedQuality === 'high' ? 18 : resolvedQuality === 'medium' ? 12 : 7;

  const sharedMat = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        color: '#2a3d5a',
        transparent: true,
        opacity: 0.28,
        depthWrite: false,
      }),
    []
  );

  const clouds = useMemo<CloudCluster[]>(() => {
    const rng = createSeededRandom(3137);
    return Array.from({ length: cloudCount }).map(() => {
      const puffs: [number, number, number, number][] = [];
      const pCount = 3 + Math.floor(rng() * 3);
      for (let j = 0; j < pCount; j++) {
        puffs.push([(j - 1.5) * 14 + (rng() - 0.5) * 6, (rng() - 0.5) * 3, (rng() - 0.5) * 10, 11 + rng() * 8]);
      }
      return {
        x: (rng() - 0.5) * 560,
        y: 138 + rng() * 44,
        z: (rng() - 0.5) * 480,
        scale: 0.85 + rng() * 0.75,
        speed: 3.0 + rng() * 3.8,
        puffs,
      };
    });
  }, [cloudCount]);

  useFrame((_, rawDelta) => {
    const { isPlaying, simulationSpeed, cityTimeHours, weatherMode } = useEnvironmentStore.getState();
    const delta = Math.min(rawDelta, 0.05);
    const dn = computeDayNightState(cityTimeHours);

    const targetColor =
      weatherMode === 'thunderstorm'
        ? new THREE.Color('#273242')
        : weatherMode === 'rain'
          ? dn.cloudColor.clone().lerp(new THREE.Color('#5c6c82'), 0.55)
          : weatherMode === 'cloudy'
            ? dn.cloudColor.clone().lerp(new THREE.Color('#8ea2b8'), 0.5)
            : weatherMode === 'fog'
              ? dn.cloudColor.clone().lerp(new THREE.Color('#95abbf'), 0.45)
              : dn.cloudColor;

    const targetOpacity =
      weatherMode === 'thunderstorm'
        ? 0.68
        : weatherMode === 'cloudy'
          ? 0.58
          : weatherMode === 'rain'
            ? 0.52
            : weatherMode === 'fog'
              ? 0.44
              : dn.cloudOpacity;

    sharedMat.color.lerp(targetColor, delta * 2.5);
    sharedMat.opacity = THREE.MathUtils.lerp(sharedMat.opacity, targetOpacity, delta * 2.5);

    if (groupRef.current && isPlaying) {
      const speedMult = (weatherMode === 'thunderstorm' ? 2.1 : 1.0) * simulationSpeed;
      groupRef.current.children.forEach((child, i) => {
        const c = clouds[i];
        if (!c) return;
        child.position.x += c.speed * delta * speedMult;
        if (child.position.x > 310) child.position.x = -310;
      });
    }
  });

  return (
    <group ref={groupRef} name="sky-clouds">
      {clouds.map((c, ci) => (
        <group key={`cl-${ci}`} position={[c.x, c.y, c.z]} scale={[c.scale * 1.45, c.scale * 0.48, c.scale]}>
          {c.puffs.map(([px, py, pz, r], pi) => (
            <mesh key={`pf-${pi}`} position={[px, py, pz]} material={sharedMat}>
              <sphereGeometry args={[r, 10, 8]} />
            </mesh>
          ))}
        </group>
      ))}
    </group>
  );
};
