import React, { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { ELEV } from '../CityConfig';
import { JUNCTION_COORDS } from '../../sim/traffic/LaneGraph';
import { ZoneKey } from '../../store/atlasStore';
import { useEventStore } from '../../store/eventStore';
import { useEnvironmentStore } from '../../store/environmentStore';
import { useTrafficStore } from '../../store/trafficStore';
import { ProceduralVehicleModel } from '../traffic/VehicleModels';
import { getSharedMaterials } from '../materials';

// Shared live world position written every frame for Follow Ambulance camera mode
export const ambulanceWorldPos = new THREE.Vector3(-96, 0.2, 44);

const AMBULANCE_ROUTES: Record<ZoneKey, [number, number, number][]> = {
  A: [
    [67.2, 0.25, -86],
    [67.2, 0.25, -64],
    [0, 0.25, -64],
    [-64, 0.25, -64],
    [-64, 0.25, 0],
    [-64, 0.25, 44],
    [-96, 0.25, 44],
  ],
  B: [
    [-60.8, 0.25, -92],
    [-60.8, 0.25, -64],
    [-60.8, 0.25, 0],
    [-60.8, 0.25, 44],
    [-96, 0.25, 44],
  ],
  C: [
    [67.2, 0.25, 88],
    [67.2, 0.25, 64],
    [0, 0.25, 64],
    [-64, 0.25, 64],
    [-64, 0.25, 44],
    [-96, 0.25, 44],
  ],
  D: [
    [-60.8, 0.25, 96],
    [-60.8, 0.25, 64],
    [-60.8, 0.25, 44],
    [-96, 0.25, 44],
  ],
};

const ZONE_CENTERS: Record<ZoneKey, [number, number]> = {
  A: [64, -64],
  B: [-64, -64],
  C: [64, 64],
  D: [-64, 64],
};

/**
 * Step 5 Dynamic 3D Events, Emergency Response, Roadwork Crews, CCTV Markers & Heatmaps
 */
export const Step5EventsLayer: React.FC = () => {
  const shared = useMemo(() => getSharedMaterials(), []);
  const ambulance = useEventStore((s) => s.ambulance);
  const accident = useEventStore((s) => s.accident);
  const gridSurges = useEventStore((s) => s.gridSurges);
  const roadworks = useEventStore((s) => s.roadworks);
  const layers = useEventStore((s) => s.advancedLayers);
  const highlightedDistrict = useEventStore((s) => s.highlightedDistrict);

  const ambMeshRef = useRef<THREE.Group>(null);
  const smokeGroupRef = useRef<THREE.Group>(null);
  const beaconMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const surgeMatRefs = useRef<(THREE.MeshBasicMaterial | null)[]>([]);
  const lastEtaPushRef = useRef(0);
  const firedPriorityRef = useRef<Set<string>>(new Set());

  const ambCurve = useMemo(() => {
    const pts = AMBULANCE_ROUTES[ambulance.sourceZone];
    return new THREE.CatmullRomCurve3(
      pts.map(([x, y, z]) => new THREE.Vector3(x, y, z)),
      false,
      'catmullrom',
      0.15
    );
  }, [ambulance.sourceZone]);

  const ambTubeGeo = useMemo(
    () => new THREE.TubeGeometry(ambCurve, 64, 0.55, 8, false),
    [ambCurve]
  );

  const ambLen = useMemo(() => ambCurve.getLength(), [ambCurve]);
  const tmpP = useMemo(() => new THREE.Vector3(), []);
  const tmpT = useMemo(() => new THREE.Vector3(), []);
  const tmpL = useMemo(() => new THREE.Vector3(), []);

  useFrame(({ clock }, rawDelta) => {
    const env = useEnvironmentStore.getState();
    const eStore = useEventStore.getState();
    const tStore = useTrafficStore.getState();
    const delta = env.isPlaying ? Math.min(rawDelta, 0.05) * env.simulationSpeed : 0;
    const realT = clock.getElapsedTime();

    // 1. Move Emergency Ambulance along glowing 3D road path + Green Wave safe priority
    if (eStore.ambulance.active) {
      let prog = eStore.ambulance.progress;
      if (prog === 0) firedPriorityRef.current.clear();

      prog = Math.min(1, prog + (eStore.ambulance.speed * delta) / Math.max(1, ambLen));
      ambCurve.getPointAt(prog, tmpP);
      ambCurve.getTangentAt(prog, tmpT);
      ambulanceWorldPos.copy(tmpP);

      if (ambMeshRef.current) {
        ambMeshRef.current.position.copy(tmpP);
        tmpL.copy(tmpP).add(tmpT);
        ambMeshRef.current.lookAt(tmpL);
      }

      // Safe Green Wave signal priority ahead of ambulance (respects yellow + all-red!)
      eStore.ambulance.priorityJunctions.forEach((jId) => {
        const jc = JUNCTION_COORDS[jId];
        const dist = Math.hypot(tmpP.x - jc.x, tmpP.z - jc.z);
        if (dist < 42 && !firedPriorityRef.current.has(jId)) {
          firedPriorityRef.current.add(jId);
          const axis = Math.abs(tmpT.z) >= Math.abs(tmpT.x) ? 'ns' : 'ew';
          tStore.requestForceGreen(jId, axis);
        }
      });

      const remDist = (1 - prog) * ambLen;
      const etaSec = Math.max(0, Math.round(remDist / Math.max(1, eStore.ambulance.speed)));

      if (prog >= 1) {
        eStore.completeAmbulance();
      } else if (realT - lastEtaPushRef.current > 0.25) {
        lastEtaPushRef.current = realT;
        eStore.updateAmbulanceProgress(prog, etaSec);
      }
    }

    // 2. Subtle rising smoke plume at active controlled accident
    if (smokeGroupRef.current && eStore.accident.active) {
      smokeGroupRef.current.children.forEach((child, i) => {
        const phase = (realT * 0.48 + i * 0.19) % 1;
        child.position.y = 1.6 + phase * 10.5;
        child.position.x = Math.sin(realT * 1.4 + i) * (0.4 + phase * 1.2);
        const s = 0.65 + phase * 2.1;
        child.scale.setScalar(s);
        const mat = (child as THREE.Mesh).material as THREE.MeshBasicMaterial;
        mat.opacity = (1 - phase) * 0.34;
      });
    }

    // 3. Flashing yellow warning beacons on roadwork barriers
    if (beaconMatRef.current) {
      beaconMatRef.current.emissiveIntensity = Math.sin(realT * 6.5) > 0 ? 3.2 : 0.3;
    }

    // 4. Flickering amber grid surge district overlay (protected Hospital & Signals remain bright!)
    (['A', 'B', 'C', 'D'] as ZoneKey[]).forEach((zk, idx) => {
      const m = surgeMatRefs.current[idx];
      if (!m) return;
      if (eStore.gridSurges[zk]) {
        const flicker = 0.16 + Math.abs(Math.sin(realT * 9 + idx)) * 0.14;
        m.opacity = flicker;
      } else {
        m.opacity = 0;
      }
    });
  });

  const accCoord = JUNCTION_COORDS[accident.junctionId];
  const anySurgeActive = Object.values(gridSurges).some(Boolean);

  return (
    <group name="step5-events-layer">
      {/* ================================================================ */}
      {/* 1. AMBULANCE DISPATCH, GLOWING ROUTE & PRIORITY RINGS            */}
      {/* ================================================================ */}
      {ambulance.active && layers.emergencyVehicles && (
        <group>
          <mesh geometry={ambTubeGeo}>
            <meshBasicMaterial color="#36D6F5" transparent opacity={0.78} />
          </mesh>
          {/* Green Wave Priority Rings on active junctions */}
          {ambulance.priorityJunctions.map((jId) => (
            <mesh
              key={`gw-${jId}`}
              position={[JUNCTION_COORDS[jId].x, ELEV.lightPool + 0.08, JUNCTION_COORDS[jId].z]}
              rotation={[-Math.PI / 2, 0, 0]}
            >
              <ringGeometry args={[10.8, 12.6, 32]} />
              <meshBasicMaterial color="#36D399" transparent opacity={0.7} />
            </mesh>
          ))}
          {/* Live Dispatched Emergency Ambulance */}
          <group ref={ambMeshRef}>
            <ProceduralVehicleModel category="ambulance" color="#f8fafc" />
          </group>
        </group>
      )}

      {/* ================================================================ */}
      {/* 2. CONTROLLED ACCIDENT SIMULATION & SMOKE PLUME                  */}
      {/* ================================================================ */}
      {accident.active && (
        <group position={[accCoord.x + 16, ELEV.asphalt + 0.08, accCoord.z + 3.2]}>
          {/* Blocked-lane red overlay */}
          <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.02, 0]}>
            <planeGeometry args={[16, 5.2]} />
            <meshBasicMaterial color="#F15B64" transparent opacity={0.34} />
          </mesh>
          {/* Stopped angled vehicles with hazard state */}
          <group position={[-1.4, 0, 0.2]} rotation={[0, 0.35, 0]}>
            <ProceduralVehicleModel category="sedan" color="#e11d48" />
          </group>
          <group position={[2.6, 0, -0.4]} rotation={[0, -0.55, 0]}>
            <ProceduralVehicleModel category="suv" color="#94a3b8" />
          </group>
          {/* Warning Ring */}
          <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0.4, 0.06, 0]}>
            <ringGeometry args={[4.4, 5.2, 24]} />
            <meshBasicMaterial color="#F15B64" transparent opacity={0.75} />
          </mesh>
          {/* Animated Smoke Plume */}
          <group ref={smokeGroupRef}>
            {Array.from({ length: 6 }).map((_, i) => (
              <mesh key={`sm-${i}`}>
                <sphereGeometry args={[1.1, 8, 8]} />
                <meshBasicMaterial color="#64748b" transparent opacity={0.25} depthWrite={false} />
              </mesh>
            ))}
          </group>
          {/* Safety Cones framing blockage */}
          {[-6.5, -4.5, 5.2, 7.0].map((cx, i) => (
            <mesh key={`ac-${i}`} position={[cx, 0.5, 2.2]} material={shared.orangeCone}>
              <coneGeometry args={[0.32, 0.95, 8]} />
            </mesh>
          ))}
        </group>
      )}

      {/* ================================================================ */}
      {/* 3. DEPLOYABLE ROADWORK CREWS (Zone A, Zone B, Zone C)            */}
      {/* ================================================================ */}
      {layers.roadworkLayer &&
        (['A', 'B', 'C'] as const).map((zk) => {
          const rw = roadworks[zk];
          if (!rw.active) return null;
          return (
            <group key={`rw-${zk}`} position={rw.position} rotation={[0, rw.rotY, 0]}>
              {/* Closed lane warning strip */}
              <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.05, 0]}>
                <planeGeometry args={[4.8, 18]} />
                <meshBasicMaterial color="#F5B942" transparent opacity={0.28} />
              </mesh>
              {/* Hazard Barriers & Flashing Warning Beacons */}
              {[-6, 0, 6].map((oz, idx) => (
                <group key={`br-${idx}`} position={[0, 0.52, oz]}>
                  <mesh material={shared.concreteLight}>
                    <boxGeometry args={[3.8, 0.95, 0.48]} />
                  </mesh>
                  <mesh position={[0, 0.25, 0]} material={shared.orangeCone}>
                    <boxGeometry args={[3.85, 0.24, 0.52]} />
                  </mesh>
                  <mesh position={[0, 0.72, 0]}>
                    <sphereGeometry args={[0.2, 8, 8]} />
                    <meshStandardMaterial
                      ref={zk === 'A' && idx === 0 ? beaconMatRef : undefined}
                      color="#facc15"
                      emissive="#f59e0b"
                      emissiveIntensity={2.6}
                      toneMapped={false}
                    />
                  </mesh>
                </group>
              ))}
              {/* Orange Traffic Cones */}
              {[-8.5, -3, 3, 8.5].map((oz, idx) => (
                <mesh key={`cn-${idx}`} position={[-2.0, 0.48, oz]} material={shared.orangeCone}>
                  <coneGeometry args={[0.32, 0.92, 8]} />
                </mesh>
              ))}
              {/* High-Vis Construction Workers */}
              {[-2.2, 2.5].map((oz, idx) => (
                <group key={`wk-${idx}`} position={[0.6, 0.05, oz]}>
                  <mesh position={[0, 0.45, 0]}><boxGeometry args={[0.26, 0.8, 0.22]} /><meshStandardMaterial color="#1e293b" /></mesh>
                  <mesh position={[0, 1.1, 0]}><boxGeometry args={[0.42, 0.6, 0.24]} /><meshStandardMaterial color="#f97316" emissive="#ea580c" emissiveIntensity={0.25} /></mesh>
                  <mesh position={[0, 1.56, 0]}><sphereGeometry args={[0.18, 8, 8]} /><meshStandardMaterial color="#facc15" /></mesh>
                </group>
              ))}
            </group>
          );
        })}

      {/* ================================================================ */}
      {/* 4. GRID SURGE OVERLAYS & PROTECTED HOSPITAL/SIGNAL SHIELDS       */}
      {/* ================================================================ */}
      {(['A', 'B', 'C', 'D'] as ZoneKey[]).map((zk, idx) => (
        <mesh
          key={`surge-${zk}`}
          position={[ZONE_CENTERS[zk][0], ELEV.parkPath + 0.14, ZONE_CENTERS[zk][1]]}
          rotation={[-Math.PI / 2, 0, 0]}
          visible={gridSurges[zk]}
        >
          <ringGeometry args={[36, 48, 4]} />
          <meshBasicMaterial
            ref={(el) => { surgeMatRefs.current[idx] = el; }}
            color="#F5B942"
            transparent
            opacity={0}
            depthWrite={false}
          />
        </mesh>
      ))}
      {anySurgeActive && (
        <mesh position={[-96, ELEV.parkPath + 0.2, 32]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[20, 22.5, 32]} />
          <meshBasicMaterial color="#36D399" transparent opacity={0.78} />
        </mesh>
      )}

      {/* ================================================================ */}
      {/* 5. ENVIRONMENTAL & ENERGY DISTRICT HEATMAPS                      */}
      {/* ================================================================ */}
      {layers.envHeatmap &&
        (['A', 'B', 'C', 'D'] as ZoneKey[]).map((zk) => {
          const color = zk === 'C' ? '#F5B942' : zk === 'A' ? '#36D6F5' : '#36D399';
          return (
            <mesh key={`envh-${zk}`} position={[ZONE_CENTERS[zk][0], ELEV.parkPath + 0.08, ZONE_CENTERS[zk][1]]} rotation={[-Math.PI / 2, 0, 0]}>
              <planeGeometry args={[102, 102]} />
              <meshBasicMaterial color={color} transparent opacity={0.14} depthWrite={false} />
            </mesh>
          );
        })}

      {layers.energyHeatmap &&
        (['A', 'B', 'C', 'D'] as ZoneKey[]).map((zk) => {
          const color = zk === 'A' ? '#F15B64' : zk === 'C' ? '#F5B942' : zk === 'B' ? '#4285FF' : '#36D399';
          return (
            <mesh key={`enh-${zk}`} position={[ZONE_CENTERS[zk][0], ELEV.parkPath + 0.1, ZONE_CENTERS[zk][1]]} rotation={[-Math.PI / 2, 0, 0]}>
              <planeGeometry args={[96, 96]} />
              <meshBasicMaterial color={color} transparent opacity={0.16} depthWrite={false} />
            </mesh>
          );
        })}

      {/* District Selection Boundary Highlight */}
      {highlightedDistrict && (
        <mesh
          position={[ZONE_CENTERS[highlightedDistrict][0], ELEV.parkPath + 0.16, ZONE_CENTERS[highlightedDistrict][1]]}
          rotation={[-Math.PI / 2, 0, Math.PI / 4]}
        >
          <ringGeometry args={[62, 65, 4]} />
          <meshBasicMaterial color="#36D6F5" transparent opacity={0.62} />
        </mesh>
      )}

      {/* CCTV Camera Pole Indicators at J1–J4 */}
      {layers.cctvIndicators &&
        (['J1', 'J2', 'J3', 'J4'] as const).map((jId) => {
          const jc = JUNCTION_COORDS[jId];
          return (
            <group key={`cctv-ind-${jId}`} position={[jc.x - 24, 22, jc.z + 26]}>
              <mesh>
                <boxGeometry args={[0.9, 0.7, 1.4]} />
                <meshStandardMaterial color="#1e293b" metalness={0.7} roughness={0.3} />
              </mesh>
              <mesh position={[0, 0.6, 0]}>
                <sphereGeometry args={[0.25, 8, 8]} />
                <meshStandardMaterial color="#36D6F5" emissive="#36D6F5" emissiveIntensity={2.6} toneMapped={false} />
              </mesh>
            </group>
          );
        })}
    </group>
  );
};
