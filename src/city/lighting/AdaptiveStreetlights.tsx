import React, { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { JUNCTION_COORDS } from '../../sim/traffic/LaneGraph';
import { cctvBridge } from '../cctv/cctvBridge';

/**
 * Shared scalar published by AdaptiveStreetlights and consumed by EnvironmentController
 * so there is ONE single centralized writer for lamp emissive intensities (zero fighting/flicker!).
 */
export const adaptiveLightingBridge = {
  trafficBoost: 1.0, // 0.85 quiet night .. 1.25 busy night
};

/**
 * Adaptive Smart Streetlight Traffic Demand Sensor
 * Samples live vehicle presence near J1–J4 and publishes a smooth boost multiplier
 * consumed by EnvironmentController's centralized Day/Night/Sunrise/Sunset loop.
 */
export const AdaptiveStreetlights: React.FC = () => {
  const lastCheckRef = useRef(0);

  useFrame(({ clock }) => {
    const now = clock.getElapsedTime();
    if (now - lastCheckRef.current < 0.8) return;
    lastCheckRef.current = now;

    let busyCorridors = 0;
    const vehs = cctvBridge.vehicles;
    Object.values(JUNCTION_COORDS).forEach((jc) => {
      const nearby = vehs.filter((o) => Math.hypot(o.position.x - jc.x, o.position.z - jc.z) < 48).length;
      if (nearby >= 2) busyCorridors += 1;
    });
    adaptiveLightingBridge.trafficBoost = 0.86 + (busyCorridors / 4) * 0.36;
  });

  return null;
};
