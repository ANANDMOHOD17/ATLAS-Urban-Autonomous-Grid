import React, { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useEnvironmentStore } from '../../store/environmentStore';
import { computeDayNightState } from '../../environment/dayNight/dayNightCycle';
import { JUNCTION_COORDS } from '../../sim/traffic/LaneGraph';

function smoothstep(e0: number, e1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

interface NightFixture {
  id: string;
  position: [number, number, number];
  color: string;
  maxIntensity: number;
  distance: number;
}

/**
 * Lightweight Strategic Nighttime Illumination Rig
 * Uses only 7 non-shadow-casting PointLights (zero frame-rate impact) placed at
 * major intersections, crosswalks, the Flyover Y-junction, and Railway forecourt.
 * Smoothly stays strictly OFF (0.0) in daytime and fades gently across sunrise/sunset.
 */
export const CityNightLights: React.FC = () => {
  const lightRefs = useRef<(THREE.PointLight | null)[]>([]);

  const fixtures = useMemo<NightFixture[]>(
    () => [
      { id: 'nl-j1', position: [JUNCTION_COORDS.J1.x, 11.5, JUNCTION_COORDS.J1.z], color: '#ffe0ad', maxIntensity: 68, distance: 62 },
      { id: 'nl-j2', position: [JUNCTION_COORDS.J2.x, 11.5, JUNCTION_COORDS.J2.z], color: '#ffe0ad', maxIntensity: 64, distance: 58 },
      { id: 'nl-j3', position: [JUNCTION_COORDS.J3.x, 11.5, JUNCTION_COORDS.J3.z], color: '#ffe0ad', maxIntensity: 64, distance: 58 },
      { id: 'nl-j4', position: [JUNCTION_COORDS.J4.x, 11.5, JUNCTION_COORDS.J4.z], color: '#ffe0ad', maxIntensity: 68, distance: 62 },
      { id: 'nl-flyover-y', position: [0, 21.5, 4], color: '#e6f1ff', maxIntensity: 95, distance: 80 },
      { id: 'nl-rail-plaza', position: [0, 12.0, 134], color: '#ffe4b8', maxIntensity: 72, distance: 68 },
      { id: 'nl-loop-s-rail', position: [148, 13.5, 144], color: '#e6f1ff', maxIntensity: 48, distance: 52 },
    ],
    []
  );

  useFrame((_, rawDelta) => {
    const delta = Math.min(rawDelta, 0.05);
    const { cityTimeHours, weatherMode } = useEnvironmentStore.getState();
    const dn = computeDayNightState(cityTimeHours);
    const stormBoost = weatherMode === 'thunderstorm' ? 0.35 : weatherMode === 'rain' ? 0.18 : 0.0;
    const nightWeight = smoothstep(0.14, 0.72, Math.max(dn.nightFactor, stormBoost));

    for (let i = 0; i < fixtures.length; i++) {
      const l = lightRefs.current[i];
      if (!l) continue;
      const target = fixtures[i].maxIntensity * nightWeight;
      l.intensity = THREE.MathUtils.lerp(l.intensity, target, delta * 3.0);
      l.visible = l.intensity > 0.05;
    }
  });

  return (
    <group name="city-night-lights">
      {fixtures.map((f, i) => (
        <pointLight
          key={f.id}
          ref={(el) => {
            lightRefs.current[i] = el;
          }}
          position={f.position}
          color={f.color}
          intensity={0}
          distance={f.distance}
          decay={2}
          visible={false}
        />
      ))}
    </group>
  );
};
