import React, { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { ELEV, getBlock } from '../../city/CityConfig';
import { useEnvironmentStore } from '../../store/environmentStore';
import { createSeededRandom } from '../../utils/seededRandom';

/**
 * Animated Sparkling Fountain Water Droplet Particles
 * Enhances the existing Greenview Central Park fountain without altering its position.
 */
export const FountainParticles: React.FC = () => {
  const park = useMemo(() => getBlock(1, 1), []);
  const pointsRef = useRef<THREE.Points>(null);
  const count = 90;

  const data = useMemo(() => {
    const rng = createSeededRandom(6123);
    const positions = new Float32Array(count * 3);
    const angles = new Float32Array(count);
    const speeds = new Float32Array(count);
    const phases = new Float32Array(count);

    for (let i = 0; i < count; i++) {
      angles[i] = rng() * Math.PI * 2;
      speeds[i] = 0.8 + rng() * 0.65;
      phases[i] = rng();
      positions[i * 3] = 0;
      positions[i * 3 + 1] = 2.6;
      positions[i * 3 + 2] = 0;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    return { geo, angles, speeds, phases };
  }, []);

  const dropletTexture = useMemo(() => {
    if (typeof document === 'undefined') return null;
    const canvas = document.createElement('canvas');
    canvas.width = 64;
    canvas.height = 64;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
    grad.addColorStop(0, 'rgba(224, 242, 254, 1)');
    grad.addColorStop(0.45, 'rgba(186, 230, 253, 0.75)');
    grad.addColorStop(1, 'rgba(186, 230, 253, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 64, 64);
    const tex = new THREE.CanvasTexture(canvas);
    tex.needsUpdate = true;
    return tex;
  }, []);

  useFrame((_, rawDelta) => {
    const { isPlaying, simulationSpeed } = useEnvironmentStore.getState();
    const pts = pointsRef.current;
    if (!pts || !isPlaying) return;
    const delta = Math.min(rawDelta, 0.05) * simulationSpeed;
    const attr = pts.geometry.getAttribute('position') as THREE.BufferAttribute;
    const arr = attr.array as Float32Array;

    for (let i = 0; i < count; i++) {
      data.phases[i] = (data.phases[i] + delta * data.speeds[i] * 0.75) % 1;
      const p = data.phases[i];
      const ang = data.angles[i];
      const radius = p * 3.8;
      // Parabolic water arc
      const y = 2.65 + 3.4 * p * (1 - p) * 2.2 - p * 1.65;
      arr[i * 3] = Math.cos(ang) * radius;
      arr[i * 3 + 1] = y;
      arr[i * 3 + 2] = Math.sin(ang) * radius;
    }
    attr.needsUpdate = true;
  });

  return (
    <points
      ref={pointsRef}
      position={[park.centerX, ELEV.parkPath + 0.06, park.centerZ]}
      geometry={data.geo}
      name="fountain-water-particles"
    >
      <pointsMaterial
        color="#bae6fd"
        map={dropletTexture}
        alphaTest={0.05}
        size={0.38}
        transparent
        opacity={0.85}
        depthWrite={false}
        blending={THREE.AdditiveBlending}
      />
    </points>
  );
};
