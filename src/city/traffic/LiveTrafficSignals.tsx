import React, { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { ELEV } from '../CityConfig';
import { JUNCTION_COORDS } from '../../sim/traffic/LaneGraph';
import { JunctionId, SignalColor } from '../../sim/traffic/TrafficTypes';
import { useTrafficStore } from '../../store/trafficStore';
import { getSharedMaterials } from '../materials';

interface SignalPoleProps {
  junctionId: JunctionId;
  x: number;
  z: number;
}

const OFF_COLOR = new THREE.Color('#1c2028');
const RED_ON = new THREE.Color('#ef4444');
const YEL_ON = new THREE.Color('#facc15');
const GRN_ON = new THREE.Color('#22c55e');

function createCountdownCanvas(): { canvas: HTMLCanvasElement; tex: THREE.CanvasTexture } {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return { canvas, tex };
}

function drawCountdown(canvas: HTMLCanvasElement, tex: THREE.CanvasTexture, val: number, color: SignalColor) {
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#07111F';
  ctx.fillRect(0, 0, 128, 128);
  ctx.strokeStyle = color === 'green' ? '#22c55e' : color === 'yellow' ? '#facc15' : '#ef4444';
  ctx.lineWidth = 8;
  ctx.strokeRect(6, 6, 116, 116);
  ctx.fillStyle = ctx.strokeStyle;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '700 68px JetBrains Mono, monospace';
  ctx.fillText(String(Math.max(0, val)), 64, 68);
  tex.needsUpdate = true;
}

/**
 * Live Controlled Traffic Signal Assemblies at J1, J2, J3, J4
 * - Emissive Red/Yellow/Green lamp heads per approach
 * - Pedestrian Walk / Don't Walk indicator lights
 * - Real simulation countdown display updated dynamically from AdaptiveSignalController!
 */
const JunctionSignalRig: React.FC<SignalPoleProps> = ({ junctionId, x, z }) => {
  const shared = useMemo(() => getSharedMaterials(), []);
  const nsMats = useMemo(
    () => ({
      r: new THREE.MeshStandardMaterial({ color: '#ef4444', emissive: '#ef4444', emissiveIntensity: 0, toneMapped: false }),
      y: new THREE.MeshStandardMaterial({ color: '#facc15', emissive: '#facc15', emissiveIntensity: 0, toneMapped: false }),
      g: new THREE.MeshStandardMaterial({ color: '#22c55e', emissive: '#22c55e', emissiveIntensity: 0, toneMapped: false }),
      ped: new THREE.MeshStandardMaterial({ color: '#22c55e', emissive: '#22c55e', emissiveIntensity: 1.8, toneMapped: false }),
    }),
    []
  );
  const ewMats = useMemo(
    () => ({
      r: new THREE.MeshStandardMaterial({ color: '#ef4444', emissive: '#ef4444', emissiveIntensity: 0, toneMapped: false }),
      y: new THREE.MeshStandardMaterial({ color: '#facc15', emissive: '#facc15', emissiveIntensity: 0, toneMapped: false }),
      g: new THREE.MeshStandardMaterial({ color: '#22c55e', emissive: '#22c55e', emissiveIntensity: 0, toneMapped: false }),
      ped: new THREE.MeshStandardMaterial({ color: '#22c55e', emissive: '#22c55e', emissiveIntensity: 1.8, toneMapped: false }),
    }),
    []
  );

  const cdNS = useMemo(() => createCountdownCanvas(), []);
  const cdEW = useMemo(() => createCountdownCanvas(), []);
  const lastDrawRef = useRef('');

  useFrame(() => {
    const j = useTrafficStore.getState().junctions[junctionId];
    if (!j) return;

    const apply = (mats: typeof nsMats, color: SignalColor, walk: boolean) => {
      mats.r.color.copy(color === 'red' ? RED_ON : OFF_COLOR);
      mats.r.emissiveIntensity = color === 'red' ? 3.2 : 0;
      mats.y.color.copy(color === 'yellow' ? YEL_ON : OFF_COLOR);
      mats.y.emissiveIntensity = color === 'yellow' ? 3.2 : 0;
      mats.g.color.copy(color === 'green' ? GRN_ON : OFF_COLOR);
      mats.g.emissiveIntensity = color === 'green' ? 3.2 : 0;
      mats.ped.color.copy(walk ? GRN_ON : RED_ON);
      mats.ped.emissive.copy(walk ? GRN_ON : RED_ON);
      mats.ped.emissiveIntensity = walk ? 2.4 : 2.0;
    };

    apply(nsMats, j.nsState, j.pedWalkNS);
    apply(ewMats, j.ewState, j.pedWalkEW);

    const drawKey = `${j.countdown}-${j.nsState}-${j.ewState}`;
    if (drawKey !== lastDrawRef.current) {
      lastDrawRef.current = drawKey;
      drawCountdown(cdNS.canvas, cdNS.tex, j.countdown, j.nsState);
      drawCountdown(cdEW.canvas, cdEW.tex, j.countdown, j.ewState);
    }
  });

  // Place tall cantilever signal masts at 2 diagonal corners covering all 4 approaches cleanly
  return (
    <group position={[x, ELEV.sidewalk, z]} name={`live-signal-${junctionId}`}>
      {/* Corner 1 (NE) – Controls Southbound NS & Westbound EW */}
      <group position={[8.6, 0, -8.6]}>
        <mesh position={[0, 3.6, 0]} material={shared.steelDark}>
          <cylinderGeometry args={[0.16, 0.22, 7.2, 8]} />
        </mesh>
        {/* Cantilever Arm reaching over NS lane */}
        <mesh position={[-3.4, 6.7, 0]} material={shared.steelDark}>
          <boxGeometry args={[6.8, 0.2, 0.2]} />
        </mesh>
        {/* NS Lamp Housing */}
        <group position={[-4.5, 6.5, 0.2]}>
          <mesh material={shared.concreteDark}>
            <boxGeometry args={[0.68, 1.85, 0.45]} />
          </mesh>
          <mesh position={[0, 0.56, 0.25]} material={nsMats.r}><sphereGeometry args={[0.21, 10, 10]} /></mesh>
          <mesh position={[0, 0, 0.25]} material={nsMats.y}><sphereGeometry args={[0.21, 10, 10]} /></mesh>
          <mesh position={[0, -0.56, 0.25]} material={nsMats.g}><sphereGeometry args={[0.21, 10, 10]} /></mesh>
          {/* Countdown display */}
          <mesh position={[0.92, 0, 0.25]}>
            <planeGeometry args={[0.95, 0.95]} />
            <meshBasicMaterial map={cdNS.tex} />
          </mesh>
        </group>
        {/* Pedestrian walk head */}
        <mesh position={[-0.25, 3.0, 0.2]} material={nsMats.ped}>
          <boxGeometry args={[0.42, 0.42, 0.16]} />
        </mesh>
      </group>

      {/* Corner 2 (SW) – Controls Northbound NS & Eastbound EW */}
      <group position={[-8.6, 0, 8.6]}>
        <mesh position={[0, 3.6, 0]} material={shared.steelDark}>
          <cylinderGeometry args={[0.16, 0.22, 7.2, 8]} />
        </mesh>
        {/* Cantilever Arm reaching over EW lane */}
        <mesh position={[0, 6.7, -3.4]} material={shared.steelDark}>
          <boxGeometry args={[0.2, 0.2, 6.8]} />
        </mesh>
        {/* EW Lamp Housing */}
        <group position={[0.2, 6.5, -4.5]} rotation={[0, Math.PI / 2, 0]}>
          <mesh material={shared.concreteDark}>
            <boxGeometry args={[0.68, 1.85, 0.45]} />
          </mesh>
          <mesh position={[0, 0.56, 0.25]} material={ewMats.r}><sphereGeometry args={[0.21, 10, 10]} /></mesh>
          <mesh position={[0, 0, 0.25]} material={ewMats.y}><sphereGeometry args={[0.21, 10, 10]} /></mesh>
          <mesh position={[0, -0.56, 0.25]} material={ewMats.g}><sphereGeometry args={[0.21, 10, 10]} /></mesh>
          <mesh position={[0.92, 0, 0.25]}>
            <planeGeometry args={[0.95, 0.95]} />
            <meshBasicMaterial map={cdEW.tex} />
          </mesh>
        </group>
        <mesh position={[0.25, 3.0, -0.2]} material={ewMats.ped}>
          <boxGeometry args={[0.42, 0.42, 0.16]} />
        </mesh>
      </group>
    </group>
  );
};

export const LiveTrafficSignals: React.FC = () => {
  return (
    <group name="live-traffic-signals">
      {(Object.keys(JUNCTION_COORDS) as JunctionId[]).map((id) => (
        <JunctionSignalRig key={id} junctionId={id} x={JUNCTION_COORDS[id].x} z={JUNCTION_COORDS[id].z} />
      ))}
    </group>
  );
};
