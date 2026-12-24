import React, { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useEnvironmentStore } from '../../store/environmentStore';
import { createSeededRandom } from '../../utils/seededRandom';
import { ELEV } from '../../city/CityConfig';

/**
 * Advanced Weather System
 * - RAIN: slanted raindrop streaks scaled cleanly by graphics quality
 * - FOG: subtle low atmospheric mist veil (managed jointly with scene fog)
 * - THUNDERSTORM: heavier slanted rain + occasional realistic lightning flash
 * - Wet puddle ripples on key intersections during rain/thunderstorm
 * Zero camera resets or scene reloads on weather switches!
 */
export const WeatherEffects: React.FC = () => {
  const weatherMode = useEnvironmentStore((s) => s.weatherMode);
  const resolvedQuality = useEnvironmentStore((s) => s.resolvedQuality);
  const isPlaying = useEnvironmentStore((s) => s.isPlaying);
  const simulationSpeed = useEnvironmentStore((s) => s.simulationSpeed);

  const rainRef = useRef<THREE.LineSegments>(null);
  const lightningLightRef = useRef<THREE.DirectionalLight>(null);
  const rippleGroupRef = useRef<THREE.Group>(null);
  const nextStrikeRef = useRef(5.5);
  const flashIntensityRef = useRef(0);

  const maxDrops = resolvedQuality === 'high' ? 2200 : resolvedQuality === 'medium' ? 1300 : 650;

  // Deterministic falling rain streak buffers
  const rainData = useMemo(() => {
    const rng = createSeededRandom(8841);
    const positions = new Float32Array(maxDrops * 6);
    const speeds = new Float32Array(maxDrops);
    const spanX = 280;
    const spanZ = 310;
    const maxY = 128;

    for (let i = 0; i < maxDrops; i++) {
      const x = (rng() - 0.5) * spanX;
      const y = rng() * maxY;
      const z = (rng() - 0.5) * spanZ + 12;
      const len = 3.2 + rng() * 3.0;
      const base = i * 6;
      positions[base] = x;
      positions[base + 1] = y;
      positions[base + 2] = z;
      positions[base + 3] = x + 0.55;
      positions[base + 4] = y - len;
      positions[base + 5] = z + 0.25;
      speeds[i] = 56 + rng() * 34;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    return { geo, speeds };
  }, [maxDrops]);

  // Wet puddle ripple locations placed cleanly on road intersections & skyway plaza
  const puddleCoords = useMemo<[number, number][]>(
    () => [
      [0, 14],
      [-64, -52],
      [64, -52],
      [64, 52],
      [-64, 52],
      [0, 134],
      [-32, -8],
      [32, -8],
    ],
    []
  );

  useFrame(({ clock }, rawDelta) => {
    const delta = Math.min(rawDelta, 0.05);
    const isRaining = weatherMode === 'rain' || weatherMode === 'thunderstorm';
    const isStorm = weatherMode === 'thunderstorm';

    // Update falling rain streaks
    const rain = rainRef.current;
    if (rain) {
      rain.visible = isRaining;
      if (isRaining && isPlaying) {
        const attr = rain.geometry.getAttribute('position') as THREE.BufferAttribute;
        const arr = attr.array as Float32Array;
        const speedMult = (isStorm ? 1.42 : 1.0) * Math.max(0.4, simulationSpeed * 0.75);
        const slantX = isStorm ? 1.15 : 0.45;
        const len = isStorm ? 5.2 : 3.6;

        for (let i = 0; i < maxDrops; i++) {
          const base = i * 6;
          const dy = rainData.speeds[i] * delta * speedMult;
          let y = arr[base + 1] - dy;
          let x = arr[base] - dy * 0.14 * (isStorm ? 1.8 : 0.7);
          if (y < 0.3) {
            y = 122 + (i % 19);
            x = ((i * 37.3) % 280) - 140;
          }
          arr[base] = x;
          arr[base + 1] = y;
          arr[base + 3] = x + slantX;
          arr[base + 4] = y - len;
          arr[base + 5] = arr[base + 2] + 0.25;
        }
        attr.needsUpdate = true;
      }
    }

    // Animate subtle rain ripples on wet asphalt intersections
    const rg = rippleGroupRef.current;
    if (rg) {
      rg.visible = isRaining;
      if (isRaining) {
        const t = clock.getElapsedTime() * (isPlaying ? simulationSpeed : 0.25);
        rg.children.forEach((child, idx) => {
          const phase = (t * 1.15 + idx * 0.37) % 1;
          const s = 0.4 + phase * 3.8;
          child.scale.set(s, s, 1);
          const mat = (child as THREE.Mesh).material as THREE.MeshBasicMaterial;
          mat.opacity = (1 - phase) * (isStorm ? 0.36 : 0.24);
        });
      }
    }

    // Occasional controlled lightning flash in THUNDERSTORM mode (never continuous/blinding)
    const lLight = lightningLightRef.current;
    if (lLight) {
      if (isStorm && isPlaying) {
        nextStrikeRef.current -= delta * Math.max(0.5, simulationSpeed * 0.8);
        if (nextStrikeRef.current <= 0) {
          flashIntensityRef.current = 3.2;
          // Next flash randomly spaced between 4.5s and 10.5s
          nextStrikeRef.current = 4.5 + ((clock.getElapsedTime() * 17.3) % 6.0);
        }
        flashIntensityRef.current = Math.max(0, flashIntensityRef.current - delta * 14.5);
        lLight.intensity = flashIntensityRef.current;
      } else {
        flashIntensityRef.current = 0;
        lLight.intensity = 0;
      }
    }
  });

  const isStorm = weatherMode === 'thunderstorm';

  return (
    <group name="weather-effects">
      {/* Rain Streak Particle System */}
      <lineSegments ref={rainRef} geometry={rainData.geo} frustumCulled={false}>
        <lineBasicMaterial
          color={isStorm ? '#9cc2f0' : '#b7d7f8'}
          transparent
          opacity={isStorm ? 0.42 : 0.28}
          depthWrite={false}
        />
      </lineSegments>

      {/* Subtle Rain Puddle Ripples on Road Intersections */}
      <group ref={rippleGroupRef} visible={false}>
        {puddleCoords.map(([px, pz], i) => (
          <mesh key={`rip-${i}`} position={[px, ELEV.lightPool + 0.02, pz]} rotation={[-Math.PI / 2, 0, 0]}>
            <ringGeometry args={[0.7, 0.92, 20]} />
            <meshBasicMaterial color="#9ad0ff" transparent opacity={0.22} depthWrite={false} />
          </mesh>
        ))}
      </group>

      {/* Controlled Thunderstorm Lightning Fill */}
      <directionalLight
        ref={lightningLightRef}
        position={[-95, 190, 65]}
        intensity={0}
        color="#d7ecff"
      />
    </group>
  );
};
