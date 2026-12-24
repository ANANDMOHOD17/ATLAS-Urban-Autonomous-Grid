import React, { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { ELEV, FLYOVER_MAIN_POINTS } from '../city/CityConfig';
import { getSharedMaterials } from '../city/materials';
import { useEnvironmentStore } from '../store/environmentStore';

export type VehicleType = 'car' | 'bus' | 'ambulance' | 'police';

interface VehicleAgent {
  id: string;
  type: VehicleType;
  color: string;
  curve: THREE.CatmullRomCurve3;
  speed: number; // curve progress per second
  offsetT: number;
  laneOffset: number;
}

const LANE = 3.2;

function makeLoopCurve(pts: [number, number, number][]): THREE.CatmullRomCurve3 {
  return new THREE.CatmullRomCurve3(
    pts.map(([x, y, z]) => new THREE.Vector3(x, y, z)),
    true,
    'catmullrom',
    0.18
  );
}

/**
 * Modular Vehicle & Traffic Simulation
 * Vehicles strictly follow connected road lanes & the curved Elevated Flyover Skyway.
 * Includes sedans, city buses, ambulances and police cruisers with flashing lightbars.
 */
export const TrafficSystem: React.FC = () => {
  const shared = useMemo(() => getSharedMaterials(), []);
  const meshRefs = useRef<(THREE.Group | null)[]>([]);
  const beaconRefs = useRef<(THREE.Mesh | null)[]>([]);

  // Connected road loops + elevated skyway route
  const vehicles = useMemo<VehicleAgent[]>(() => {
    const y = ELEV.asphalt + 0.06;

    // 1. Downtown / J1 Perimeter Loop
    const dtLoop = makeLoopCurve([
      [64 + LANE, y, -64],
      [64 + LANE, y, -128 - LANE],
      [128 + LANE, y, -128 - LANE],
      [128 + LANE, y, 0 - LANE],
      [64 + LANE, y, 0 - LANE],
      [0 + LANE, y, 0 - LANE],
      [0 + LANE, y, -64],
    ]);

    // 2. Grand Inner City Ring (passing J1, J2, J3, J4!)
    const grandCW = makeLoopCurve([
      [-64 + LANE, y, -64 - LANE],
      [64 + LANE, y, -64 - LANE],
      [64 + LANE, y, 64 - LANE],
      [-64 + LANE, y, 64 - LANE],
    ]);

    const grandCCW = makeLoopCurve([
      [-64 - LANE, y, -64 + LANE],
      [-64 - LANE, y, 64 + LANE],
      [64 - LANE, y, 64 + LANE],
      [64 - LANE, y, -64 + LANE],
    ]);

    // 3. Outer Metropolitan Beltway
    const outerLoop = makeLoopCurve([
      [-128 - LANE, y, -128 + LANE],
      [-128 - LANE, y, 128 - LANE],
      [128 + LANE, y, 128 - LANE],
      [128 + LANE, y, -128 + LANE],
    ]);

    const outerRev = makeLoopCurve([
      [128 - LANE, y, -128 - LANE],
      [128 - LANE, y, 128 + LANE],
      [-128 + LANE, y, 128 + LANE],
      [-128 + LANE, y, -128 - LANE],
    ]);

    // 4. Hospital Emergency Loop (J4 <-> Hospital <-> Station Blvd)
    const medLoop = makeLoopCurve([
      [-64 - LANE, y, 0 + LANE],
      [-64 - LANE, y, 128 - LANE],
      [-128 + LANE, y, 128 - LANE],
      [-128 + LANE, y, 0 + LANE],
    ]);

    // 5. Elevated Flyover Skyway Eastbound & Westbound
    const skywayEB = new THREE.CatmullRomCurve3(
      FLYOVER_MAIN_POINTS.map(([x, py, z]) => new THREE.Vector3(x, py + 0.08, z + 2.3)),
      false,
      'catmullrom',
      0.4
    );
    const skywayWB = new THREE.CatmullRomCurve3(
      [...FLYOVER_MAIN_POINTS].reverse().map(([x, py, z]) => new THREE.Vector3(x, py + 0.08, z - 2.3)),
      false,
      'catmullrom',
      0.4
    );

    const carPalette = ['#cbd5e1', '#38bdf8', '#ef4444', '#60a5fa', '#e2e8f0', '#94a3b8', '#f59e0b', '#10b981'];

    const list: VehicleAgent[] = [
      // Grand Inner Ring (clockwise)
      { id: 'v-01', type: 'car', color: carPalette[0], curve: grandCW, speed: 0.036, offsetT: 0.02, laneOffset: 0 },
      { id: 'v-02', type: 'bus', color: '#0284c7', curve: grandCW, speed: 0.022, offsetT: 0.18, laneOffset: 0 },
      { id: 'v-03', type: 'police', color: '#0f172a', curve: grandCW, speed: 0.044, offsetT: 0.36, laneOffset: 0 },
      { id: 'v-04', type: 'car', color: carPalette[2], curve: grandCW, speed: 0.034, offsetT: 0.52, laneOffset: 0 },
      { id: 'v-05', type: 'car', color: carPalette[4], curve: grandCW, speed: 0.038, offsetT: 0.74, laneOffset: 0 },
      { id: 'v-06', type: 'ambulance', color: '#f1f5f9', curve: grandCW, speed: 0.046, offsetT: 0.89, laneOffset: 0 },

      // Grand Inner Ring (counter-clockwise)
      { id: 'v-07', type: 'car', color: carPalette[1], curve: grandCCW, speed: 0.034, offsetT: 0.1, laneOffset: 0 },
      { id: 'v-08', type: 'car', color: carPalette[5], curve: grandCCW, speed: 0.039, offsetT: 0.28, laneOffset: 0 },
      { id: 'v-09', type: 'bus', color: '#0d9488', curve: grandCCW, speed: 0.021, offsetT: 0.58, laneOffset: 0 },
      { id: 'v-10', type: 'car', color: carPalette[6], curve: grandCCW, speed: 0.035, offsetT: 0.78, laneOffset: 0 },

      // Downtown Loop
      { id: 'v-11', type: 'car', color: carPalette[4], curve: dtLoop, speed: 0.032, offsetT: 0.12, laneOffset: 0 },
      { id: 'v-12', type: 'car', color: carPalette[3], curve: dtLoop, speed: 0.035, offsetT: 0.45, laneOffset: 0 },
      { id: 'v-13', type: 'police', color: '#0f172a', curve: dtLoop, speed: 0.04, offsetT: 0.72, laneOffset: 0 },

      // Hospital / Medical Loop
      { id: 'v-14', type: 'ambulance', color: '#f8fafc', curve: medLoop, speed: 0.042, offsetT: 0.08, laneOffset: 0 },
      { id: 'v-15', type: 'ambulance', color: '#f8fafc', curve: medLoop, speed: 0.038, offsetT: 0.55, laneOffset: 0 },
      { id: 'v-16', type: 'car', color: carPalette[7], curve: medLoop, speed: 0.031, offsetT: 0.34, laneOffset: 0 },

      // Outer Beltway
      { id: 'v-17', type: 'car', color: carPalette[0], curve: outerLoop, speed: 0.022, offsetT: 0.05, laneOffset: 0 },
      { id: 'v-18', type: 'bus', color: '#1d4ed8', curve: outerLoop, speed: 0.016, offsetT: 0.31, laneOffset: 0 },
      { id: 'v-19', type: 'car', color: carPalette[2], curve: outerLoop, speed: 0.024, offsetT: 0.62, laneOffset: 0 },
      { id: 'v-20', type: 'car', color: carPalette[4], curve: outerLoop, speed: 0.02, offsetT: 0.85, laneOffset: 0 },

      { id: 'v-21', type: 'car', color: carPalette[3], curve: outerRev, speed: 0.021, offsetT: 0.14, laneOffset: 0 },
      { id: 'v-22', type: 'car', color: carPalette[6], curve: outerRev, speed: 0.025, offsetT: 0.44, laneOffset: 0 },
      { id: 'v-23', type: 'bus', color: '#0369a1', curve: outerRev, speed: 0.015, offsetT: 0.72, laneOffset: 0 },

      // Elevated Flyover Skyway Traffic
      { id: 'v-24', type: 'car', color: carPalette[4], curve: skywayEB, speed: 0.088, offsetT: 0.05, laneOffset: 0 },
      { id: 'v-25', type: 'car', color: carPalette[1], curve: skywayEB, speed: 0.095, offsetT: 0.38, laneOffset: 0 },
      { id: 'v-26', type: 'ambulance', color: '#f8fafc', curve: skywayEB, speed: 0.11, offsetT: 0.68, laneOffset: 0 },
      { id: 'v-27', type: 'car', color: carPalette[2], curve: skywayWB, speed: 0.092, offsetT: 0.15, laneOffset: 0 },
      { id: 'v-28', type: 'police', color: '#0f172a', curve: skywayWB, speed: 0.105, offsetT: 0.52, laneOffset: 0 },
      { id: 'v-29', type: 'car', color: carPalette[0], curve: skywayWB, speed: 0.086, offsetT: 0.82, laneOffset: 0 },
    ];

    return list;
  }, []);

  const tmpPos = useMemo(() => new THREE.Vector3(), []);
  const tmpTan = useMemo(() => new THREE.Vector3(), []);
  const tmpTarget = useMemo(() => new THREE.Vector3(), []);
  const simTimeRef = useRef(0);

  useFrame(({ clock }, rawDelta) => {
    const { isPlaying, simulationSpeed } = useEnvironmentStore.getState();
    const delta = Math.min(rawDelta, 0.05);
    if (isPlaying) {
      simTimeRef.current += delta * simulationSpeed;
    }
    const elapsed = simTimeRef.current;
    const realClock = clock.getElapsedTime();
    vehicles.forEach((v, i) => {
      const grp = meshRefs.current[i];
      if (!grp) return;

      const t = (v.offsetT + elapsed * v.speed) % 1;
      v.curve.getPointAt(t, tmpPos);
      v.curve.getTangentAt(t, tmpTan);

      grp.position.copy(tmpPos);
      tmpTarget.copy(tmpPos).add(tmpTan);
      grp.lookAt(tmpTarget);

      // Flash emergency lightbars
      const beacon = beaconRefs.current[i];
      if (beacon && (v.type === 'ambulance' || v.type === 'police')) {
        const mat = beacon.material as THREE.MeshStandardMaterial;
        const flash = Math.sin(realClock * 14 + i * 2.1) > 0;
        if (v.type === 'ambulance') {
          mat.emissive.set(flash ? '#ef4444' : '#ffffff');
          mat.emissiveIntensity = flash ? 3.5 : 1.4;
        } else {
          mat.emissive.set(flash ? '#3b82f6' : '#ef4444');
          mat.emissiveIntensity = 3.5;
        }
      }
    });
  });

  return (
    <group name="traffic-system">
      {vehicles.map((v, i) => {
        const isBus = v.type === 'bus';
        const isAmb = v.type === 'ambulance';
        const isPol = v.type === 'police';
        const length = isBus ? 7.8 : isAmb ? 4.8 : 3.9;
        const width = isBus ? 2.15 : isAmb ? 2.0 : 1.82;
        const bodyH = isBus ? 1.9 : isAmb ? 1.65 : 0.92;
        const wheelR = isBus ? 0.42 : 0.32;

        return (
          <group
            key={v.id}
            ref={(el) => {
              meshRefs.current[i] = el;
            }}
          >
            {/* Chassis body */}
            <mesh position={[0, wheelR + bodyH / 2, 0]} castShadow>
              <boxGeometry args={[width, bodyH, length]} />
              <meshStandardMaterial color={v.color} roughness={0.35} metalness={0.5} />
            </mesh>

            {/* Cabin roof for sedans & police */}
            {!isBus && !isAmb && (
              <mesh position={[0, wheelR + bodyH + 0.34, -0.22]}>
                <boxGeometry args={[width * 0.84, 0.62, length * 0.56]} />
                <meshStandardMaterial color={isPol ? '#f8fafc' : v.color} roughness={0.3} metalness={0.55} />
              </mesh>
            )}

            {/* Ambulance red stripe */}
            {isAmb && (
              <mesh position={[0, wheelR + bodyH * 0.52, 0]}>
                <boxGeometry args={[width + 0.06, 0.22, length * 0.96]} />
                <meshStandardMaterial color="#dc2626" emissive="#dc2626" emissiveIntensity={0.4} />
              </mesh>
            )}

            {/* Bus glowing passenger window strip */}
            {isBus && (
              <mesh position={[0, wheelR + bodyH * 0.64, 0]}>
                <boxGeometry args={[width + 0.05, 0.62, length * 0.88]} />
                <meshStandardMaterial color="#fef0c7" emissive="#fde68a" emissiveIntensity={0.85} />
              </mesh>
            )}

            {/* Emergency flashing roof lightbar */}
            {(isAmb || isPol) && (
              <mesh
                ref={(el) => {
                  beaconRefs.current[i] = el;
                }}
                position={[0, wheelR + bodyH + (isPol ? 0.72 : 0.16), isPol ? -0.15 : 1.1]}
              >
                <boxGeometry args={[1.05, 0.22, 0.38]} />
                <meshStandardMaterial
                  color={isAmb ? '#ef4444' : '#3b82f6'}
                  emissive={isAmb ? '#ef4444' : '#3b82f6'}
                  emissiveIntensity={3.2}
                  toneMapped={false}
                />
              </mesh>
            )}

            {/* Wheels */}
            {[-length * 0.33, length * 0.33].map((wz) =>
              [-width / 2, width / 2].map((wx) => (
                <mesh
                  key={`${wx}-${wz}`}
                  position={[wx, wheelR, wz]}
                  rotation={[0, 0, Math.PI / 2]}
                  material={shared.asphaltDark}
                >
                  <cylinderGeometry args={[wheelR, wheelR, 0.24, 8]} />
                </mesh>
              ))
            )}

            {/* Glowing Headlights (+Z forward because of lookAt) */}
            <mesh position={[-width * 0.32, wheelR + 0.42, length / 2 + 0.04]} material={shared.lampCool}>
              <boxGeometry args={[0.38, 0.18, 0.08]} />
            </mesh>
            <mesh position={[width * 0.32, wheelR + 0.42, length / 2 + 0.04]} material={shared.lampCool}>
              <boxGeometry args={[0.38, 0.18, 0.08]} />
            </mesh>

            {/* Red Taillights */}
            <mesh position={[-width * 0.32, wheelR + 0.44, -length / 2 - 0.04]} material={shared.redGlow}>
              <boxGeometry args={[0.42, 0.16, 0.08]} />
            </mesh>
            <mesh position={[width * 0.32, wheelR + 0.44, -length / 2 - 0.04]} material={shared.redGlow}>
              <boxGeometry args={[0.42, 0.16, 0.08]} />
            </mesh>
          </group>
        );
      })}
    </group>
  );
};
