import React, { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useEnvironmentStore } from '../store/environmentStore';
import { computeDayNightState } from '../environment/dayNight/dayNightCycle';

/**
 * Dynamic Day/Night & Weather Lighting Rig
 * Smoothly blends sun/moon key position, color, shadow intensity,
 * ambient fill and hemisphere bounce across the full 24-hour cycle.
 */
export const CityLighting: React.FC = () => {
  const resolvedQuality = useEnvironmentStore((s) => s.resolvedQuality);
  const ambientRef = useRef<THREE.AmbientLight>(null);
  const hemiRef = useRef<THREE.HemisphereLight>(null);
  const keyRef = useRef<THREE.DirectionalLight>(null);
  const rimRef = useRef<THREE.DirectionalLight>(null);

  const shadowMapSize = resolvedQuality === 'high' ? 2048 : 1024;
  const tmpSunPos = useRef(new THREE.Vector3());

  useFrame((_, rawDelta) => {
    const delta = Math.min(rawDelta, 0.05);
    const { cityTimeHours, weatherMode } = useEnvironmentStore.getState();
    const dn = computeDayNightState(cityTimeHours);

    const weatherDim =
      weatherMode === 'thunderstorm' ? 0.45 : weatherMode === 'rain' ? 0.72 : weatherMode === 'fog' ? 0.82 : 1.0;

    const k = delta * 3.0;
    if (ambientRef.current) {
      ambientRef.current.color.lerp(dn.ambientColor, k);
      ambientRef.current.intensity = THREE.MathUtils.lerp(
        ambientRef.current.intensity,
        dn.ambientIntensity * (weatherMode === 'thunderstorm' ? 0.65 : 1.0),
        k
      );
    }
    if (hemiRef.current) {
      hemiRef.current.color.lerp(dn.hemiSky, k);
      hemiRef.current.groundColor.lerp(dn.hemiGround, k);
      hemiRef.current.intensity = THREE.MathUtils.lerp(
        hemiRef.current.intensity,
        dn.hemiIntensity * (weatherMode === 'thunderstorm' ? 0.55 : 1.0),
        k
      );
    }
    if (keyRef.current) {
      tmpSunPos.current.set(dn.sunPosition[0], dn.sunPosition[1], dn.sunPosition[2]);
      keyRef.current.position.lerp(tmpSunPos.current, k * 0.75);
      keyRef.current.color.lerp(dn.sunColor, k);
      keyRef.current.intensity = THREE.MathUtils.lerp(
        keyRef.current.intensity,
        dn.keyIntensity * weatherDim,
        k
      );
    }
    if (rimRef.current) {
      rimRef.current.intensity = THREE.MathUtils.lerp(rimRef.current.intensity, dn.rimIntensity, k);
    }
  });

  return (
    <group name="city-lighting">
      <ambientLight ref={ambientRef} intensity={0.62} color="#dce8f5" />
      <hemisphereLight ref={hemiRef} args={['#cfe4ff', '#7a8a9c', 1.15]} />
      <directionalLight
        ref={keyRef}
        position={[135, 165, -155]}
        intensity={1.75}
        color="#fff9f0"
        castShadow={resolvedQuality !== 'low'}
        shadow-mapSize={[shadowMapSize, shadowMapSize]}
        shadow-camera-near={20}
        shadow-camera-far={540}
        shadow-camera-left={-195}
        shadow-camera-right={195}
        shadow-camera-top={210}
        shadow-camera-bottom={-195}
        shadow-bias={-0.00025}
        shadow-normalBias={0.14}
        shadow-radius={3}
      />
      <directionalLight ref={rimRef} position={[-140, 88, 160]} intensity={0.72} color="#b8d4f2" />
    </group>
  );
};
