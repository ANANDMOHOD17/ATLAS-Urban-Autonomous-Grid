import React, { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { ELEV } from '../CityConfig';
import { JUNCTION_COORDS } from '../../sim/traffic/LaneGraph';
import { CongestionLevel, JunctionId } from '../../sim/traffic/TrafficTypes';
import { useTrafficStore } from '../../store/trafficStore';

const COL_LOW = new THREE.Color('#22c55e');
const COL_MOD = new THREE.Color('#f59e0b');
const COL_HVY = new THREE.Color('#ef4444');

function levelColor(level: CongestionLevel): THREE.Color {
  if (level === 'heavy') return COL_HVY;
  if (level === 'moderate') return COL_MOD;
  return COL_LOW;
}

/**
 * Subtle Toggleable Road Traffic Congestion Overlay
 * Green = Low, Amber = Moderate, Red = Heavy
 * Hugs road geometry strictly without obscuring buildings or lane markings.
 */
export const TrafficVisualization: React.FC = () => {
  const show = useTrafficStore((s) => s.showTrafficOverlay);
  const nsMats = useRef<(THREE.MeshBasicMaterial | null)[]>([]);
  const ewMats = useRef<(THREE.MeshBasicMaterial | null)[]>([]);

  const ids = Object.keys(JUNCTION_COORDS) as JunctionId[];

  useFrame(() => {
    if (!show) return;
    const { junctions } = useTrafficStore.getState();
    ids.forEach((id, i) => {
      const j = junctions[id];
      if (!j) return;
      const cNS: CongestionLevel = j.queueNS >= 4 ? 'heavy' : j.queueNS >= 2 ? 'moderate' : 'low';
      const cEW: CongestionLevel = j.queueEW >= 4 ? 'heavy' : j.queueEW >= 2 ? 'moderate' : 'low';
      if (nsMats.current[i]) nsMats.current[i]!.color.lerp(levelColor(cNS), 0.1);
      if (ewMats.current[i]) ewMats.current[i]!.color.lerp(levelColor(cEW), 0.1);
    });
  });

  if (!show) return null;

  return (
    <group name="traffic-congestion-overlay">
      {ids.map((id, i) => {
        const { x, z } = JUNCTION_COORDS[id];
        return (
          <group key={`ov-${id}`} position={[x, ELEV.lightPool + 0.015, z]}>
            {/* NS Approach Bars */}
            <mesh position={[0, 0, -25]} rotation={[-Math.PI / 2, 0, 0]}>
              <planeGeometry args={[10.5, 28]} />
              <meshBasicMaterial
                ref={(el) => { nsMats.current[i] = el; }}
                color="#22c55e"
                transparent
                opacity={0.18}
                depthWrite={false}
              />
            </mesh>
            {/* EW Approach Bars */}
            <mesh position={[25, 0, 0]} rotation={[-Math.PI / 2, 0, 0]}>
              <planeGeometry args={[28, 10.5]} />
              <meshBasicMaterial
                ref={(el) => { ewMats.current[i] = el; }}
                color="#22c55e"
                transparent
                opacity={0.18}
                depthWrite={false}
              />
            </mesh>
          </group>
        );
      })}
    </group>
  );
};
