import React, { useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { useEnvironmentStore } from '../store/environmentStore';
import { getSharedMaterials } from '../city/materials';
import { computeDayNightState } from './dayNight/dayNightCycle';
import { adaptiveLightingBridge } from '../city/lighting/AdaptiveStreetlights';

function smoothstep(e0: number, e1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

/**
 * Zero-Re-Render Centralized Simulation Driver
 * Runs inside R3F's requestAnimationFrame loop to:
 * 1. Advance the simulated 24-hour city clock in AUTO mode
 * 2. Smoothly update global PBR materials (wet road sheen in rain, streetlight & window glow vs daylight)
 * 3. Adjust renderer tone-mapping exposure across day/night transitions
 * 4. Measure REAL FPS & manage AUTO adaptive quality tier!
 */
// Pre-allocated color constants — ZERO per-frame heap allocations inside useFrame!
const C_ASPHALT_DAY = new THREE.Color('#2F3B4C');
const C_ASPHALT_NIGHT = new THREE.Color('#1f2836');
const C_SIDEWALK_DAY = new THREE.Color('#e3e8ee');
const C_SIDEWALK_NIGHT = new THREE.Color('#4a5568');
const C_GRASS_DAY = new THREE.Color('#d7ecd4');
const C_GRASS_NIGHT = new THREE.Color('#2a4536');
const C_CONC_DAY = new THREE.Color('#c8cdd3');
const C_CONC_NIGHT = new THREE.Color('#3b4658');
const C_CONC_D_DAY = new THREE.Color('#a4aeb8');
const C_CONC_D_NIGHT = new THREE.Color('#263142');
const C_CONC_L_DAY = new THREE.Color('#dce1e7');
const C_CONC_L_NIGHT = new THREE.Color('#6a788b');
const C_STEEL_D_DAY = new THREE.Color('#616d7c');
const C_STEEL_D_NIGHT = new THREE.Color('#253142');
const C_STEEL_L_DAY = new THREE.Color('#b8c2cd');
const C_STEEL_L_NIGHT = new THREE.Color('#788799');
const C_LAMP_W_DAY = new THREE.Color('#cfd6de');
const C_LAMP_W_NIGHT = new THREE.Color('#ffe5ad');
const C_LAMP_C_NIGHT = new THREE.Color('#e0f4ff');
const C_CYAN_DAY = new THREE.Color('#9eaab8');
const C_CYAN_NIGHT = new THREE.Color('#67e8f9');
const C_AMBER_DAY = new THREE.Color('#c8a35a');
const C_AMBER_NIGHT = new THREE.Color('#fde68a');

export const EnvironmentController: React.FC = () => {
  const { gl } = useThree();
  const shared = useMemo(() => getSharedMaterials(), []);

  // Throttled FPS sampling state with cooldown hysteresis (no rapid tier oscillation!)
  const framesRef = useRef(0);
  const accumTimeRef = useRef(0);
  const lowFpsStreakRef = useRef(0);
  const highFpsStreakRef = useRef(0);
  const lastTierChangeRef = useRef(0);
  const timeAccumRef = useRef(0);

  useFrame(({ clock }, rawDelta) => {
    const delta = Math.min(rawDelta, 0.1);
    const state = useEnvironmentStore.getState();

    // 1. Sync AUTO mode to real local wall-clock time (no jarring Day/Night flips!)
    if (state.dayNightMode === 'auto') {
      timeAccumRef.current += delta;
      if (timeAccumRef.current >= 15) {
        const now = new Date();
        state.setCityTimeHours(now.getHours() + now.getMinutes() / 60);
        timeAccumRef.current = 0;
      }
    }

    // 2. Smooth PBR Material adaptation to Day/Night & Weather (zero heap allocations!)
    const dn = computeDayNightState(state.cityTimeHours);
    const isWet = state.weatherMode === 'rain' || state.weatherMode === 'thunderstorm';
    const isStorm = state.weatherMode === 'thunderstorm';
    const k = delta * 3;

    const targetAsphaltRough = isStorm ? 0.22 : isWet ? 0.28 : dn.isDay ? 0.8 : 0.44;
    const targetAsphaltMetal = isStorm ? 0.48 : isWet ? 0.36 : dn.isDay ? 0.08 : 0.26;
    const targetAsphalt = dn.isDay ? C_ASPHALT_DAY : C_ASPHALT_NIGHT;
    shared.asphaltRoad.color.lerp(targetAsphalt, k);
    shared.asphaltRoad.roughness = THREE.MathUtils.lerp(shared.asphaltRoad.roughness, targetAsphaltRough, k);
    shared.asphaltRoad.metalness = THREE.MathUtils.lerp(shared.asphaltRoad.metalness, targetAsphaltMetal, k);
    shared.asphaltDark.color.lerp(targetAsphalt, k);
    shared.asphaltDark.roughness = THREE.MathUtils.lerp(shared.asphaltDark.roughness, targetAsphaltRough, k);
    shared.asphaltDark.metalness = THREE.MathUtils.lerp(shared.asphaltDark.metalness, targetAsphaltMetal, k);

    shared.sidewalk.color.lerp(dn.isDay ? C_SIDEWALK_DAY : C_SIDEWALK_NIGHT, k);
    shared.sidewalk.roughness = THREE.MathUtils.lerp(shared.sidewalk.roughness, isWet ? 0.42 : 0.88, k);
    shared.grass.color.lerp(dn.isDay ? C_GRASS_DAY : C_GRASS_NIGHT, k);
    shared.concrete.color.lerp(dn.isDay ? C_CONC_DAY : C_CONC_NIGHT, k);
    shared.concreteDark.color.lerp(dn.isDay ? C_CONC_D_DAY : C_CONC_D_NIGHT, k);
    shared.concreteLight.color.lerp(dn.isDay ? C_CONC_L_DAY : C_CONC_L_NIGHT, k);
    shared.steelDark.color.lerp(dn.isDay ? C_STEEL_D_DAY : C_STEEL_D_NIGHT, k);
    shared.steelLight.color.lerp(dn.isDay ? C_STEEL_L_DAY : C_STEEL_L_NIGHT, k);
    shared.glassCyan.emissiveIntensity = THREE.MathUtils.lerp(shared.glassCyan.emissiveIntensity, dn.isDay ? 0.0 : 0.28, k);
    shared.water.emissiveIntensity = THREE.MathUtils.lerp(shared.water.emissiveIntensity, dn.isDay ? 0.02 : 0.35, k);
    shared.markingWhite.emissiveIntensity = THREE.MathUtils.lerp(shared.markingWhite.emissiveIntensity, dn.isDay ? 0.0 : 0.14, k);
    shared.markingYellow.emissiveIntensity = THREE.MathUtils.lerp(shared.markingYellow.emissiveIntensity, dn.isDay ? 0.0 : 0.2, k);

    // Centralized smooth Day -> Sunset -> Night -> Sunrise lighting curve (strictly 0.0 in normal daytime!)
    const weatherLightNeed = isStorm ? 0.65 : state.weatherMode === 'fog' ? 0.45 : isWet ? 0.32 : 0.0;
    const smoothNight = smoothstep(0.14, 0.72, Math.max(dn.nightFactor, weatherLightNeed));
    const lampScale = smoothNight * adaptiveLightingBridge.trafficBoost;
    shared.lampWarm.color.lerp(smoothNight < 0.05 ? C_LAMP_W_DAY : C_LAMP_W_NIGHT, k);
    shared.lampWarm.emissiveIntensity = THREE.MathUtils.lerp(shared.lampWarm.emissiveIntensity, 2.35 * lampScale, k);
    shared.lampCool.color.lerp(smoothNight < 0.05 ? C_LAMP_W_DAY : C_LAMP_C_NIGHT, k);
    shared.lampCool.emissiveIntensity = THREE.MathUtils.lerp(shared.lampCool.emissiveIntensity, 2.15 * lampScale, k);

    shared.cyanGlow.color.lerp(smoothNight < 0.05 ? C_CYAN_DAY : C_CYAN_NIGHT, k);
    shared.cyanGlow.emissiveIntensity = THREE.MathUtils.lerp(shared.cyanGlow.emissiveIntensity, 1.45 * smoothNight, k);
    shared.amberGlow.color.lerp(smoothNight < 0.05 ? C_AMBER_DAY : C_AMBER_NIGHT, k);
    shared.amberGlow.emissiveIntensity = THREE.MathUtils.lerp(shared.amberGlow.emissiveIntensity, 1.45 * smoothNight, k);
    shared.redGlow.emissiveIntensity = THREE.MathUtils.lerp(shared.redGlow.emissiveIntensity, 0.12 + 1.75 * smoothNight, k);

    const weatherExposureTrim = isStorm ? 0.86 : state.weatherMode === 'fog' ? 0.96 : 1.0;
    gl.toneMappingExposure = THREE.MathUtils.lerp(gl.toneMappingExposure, dn.exposure * weatherExposureTrim, delta * 2.5);

    // 3. REAL FPS Measurement & AUTO Quality Controller (with 10s cooldown hysteresis!)
    framesRef.current += 1;
    accumTimeRef.current += rawDelta;

    if (accumTimeRef.current >= 0.75) {
      const measuredFps = Math.min(120, Math.max(1, Math.round(framesRef.current / accumTimeRef.current)));
      framesRef.current = 0;
      accumTimeRef.current = 0;
      state.setFps(measuredFps);

      const elapsed = clock.getElapsedTime();
      if (state.qualityMode === 'auto' && elapsed - lastTierChangeRef.current > 10) {
        if (measuredFps < 28) {
          lowFpsStreakRef.current += 1;
          highFpsStreakRef.current = 0;
          if (lowFpsStreakRef.current >= 5 && state.resolvedQuality !== 'low') {
            state.setResolvedQuality(state.resolvedQuality === 'high' ? 'medium' : 'low');
            lowFpsStreakRef.current = 0;
            lastTierChangeRef.current = elapsed;
          }
        } else if (measuredFps > 54) {
          highFpsStreakRef.current += 1;
          lowFpsStreakRef.current = 0;
          if (highFpsStreakRef.current >= 7 && state.resolvedQuality !== 'high') {
            state.setResolvedQuality(state.resolvedQuality === 'low' ? 'medium' : 'high');
            highFpsStreakRef.current = 0;
            lastTierChangeRef.current = elapsed;
          }
        } else {
          lowFpsStreakRef.current = 0;
          highFpsStreakRef.current = 0;
        }
      }
    }
  });

  return null;
};
