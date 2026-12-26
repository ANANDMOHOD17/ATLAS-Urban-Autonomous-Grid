import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { BUILDING_COLLIDERS, ELEV } from '../CityConfig';
import { JUNCTION_COORDS } from '../../sim/traffic/LaneGraph';
import {
  buildCollisionApproachCurves,
  DEPOT_POSITIONS,
  planRoadRoute,
} from '../../sim/accident/roadGraph';
import { accidentBridge } from '../../sim/accident/accidentBridge';
import { useEventStore } from '../../store/eventStore';
import { useEnvironmentStore } from '../../store/environmentStore';
import { useTrafficStore } from '../../store/trafficStore';
import { audioEngine } from '../../audio/ProceduralAudioEngine';
import { ProceduralVehicleModel, VehicleLightRefs } from '../traffic/VehicleModels';
import { getSharedMaterials } from '../materials';

const CAR_SPEED = 16.5; // world units / s (~60 km/h city crash approach)
const AMB_SPEED = 18.5; // ambulance road response speed
const SMOKE_PUFFS_PER_CAR = 10;

/** Generates a soft radial feathered grey-white smoke CanvasTexture (zero orange/yellow) */
function createSmokeTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, size, size);
    const g = ctx.createRadialGradient(size / 2, size / 2, 6, size / 2, size / 2, size / 2);
    g.addColorStop(0.0, 'rgba(232, 238, 244, 0.92)');
    g.addColorStop(0.35, 'rgba(209, 218, 228, 0.62)');
    g.addColorStop(0.68, 'rgba(182, 194, 208, 0.24)');
    g.addColorStop(1.0, 'rgba(164, 178, 194, 0.0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

/** Compact articulated 3D paramedic / patient figure (zero heavy GLB clone cost) */
const CrewFigure: React.FC<{
  suitColor: string;
  vestColor: string;
  helmetColor: string;
  lying?: boolean;
}> = ({ suitColor, vestColor, helmetColor, lying = false }) => (
  <group rotation={lying ? [-Math.PI / 2, 0, 0] : [0, 0, 0]} position={lying ? [0, 0.22, 0] : [0, 0, 0]}>
    {/* Legs */}
    <mesh position={[-0.1, 0.42, 0]} castShadow>
      <boxGeometry args={[0.16, 0.78, 0.16]} />
      <meshStandardMaterial color={suitColor} roughness={0.85} />
    </mesh>
    <mesh position={[0.1, 0.42, 0]} castShadow>
      <boxGeometry args={[0.16, 0.78, 0.16]} />
      <meshStandardMaterial color={suitColor} roughness={0.85} />
    </mesh>
    {/* Torso + high-vis reflective stripe */}
    <mesh position={[0, 1.08, 0]} castShadow>
      <boxGeometry args={[0.44, 0.58, 0.25]} />
      <meshStandardMaterial color={suitColor} roughness={0.78} />
    </mesh>
    <mesh position={[0, 1.06, 0]}>
      <boxGeometry args={[0.46, 0.16, 0.27]} />
      <meshStandardMaterial color={vestColor} emissive={vestColor} emissiveIntensity={0.22} />
    </mesh>
    {/* Arms */}
    <mesh position={[-0.29, 1.02, lying ? 0 : 0.08]} rotation={[lying ? 0 : -0.4, 0, 0]} castShadow>
      <boxGeometry args={[0.12, 0.46, 0.12]} />
      <meshStandardMaterial color={suitColor} roughness={0.82} />
    </mesh>
    <mesh position={[0.29, 1.02, lying ? 0 : 0.08]} rotation={[lying ? 0 : -0.4, 0, 0]} castShadow>
      <boxGeometry args={[0.12, 0.46, 0.12]} />
      <meshStandardMaterial color={suitColor} roughness={0.82} />
    </mesh>
    {/* Head + cap */}
    <mesh position={[0, 1.54, 0]} castShadow>
      <sphereGeometry args={[0.165, 10, 10]} />
      <meshStandardMaterial color="#e8be9e" roughness={0.75} />
    </mesh>
    <mesh position={[0, 1.62, 0]}>
      <sphereGeometry args={[0.18, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.6]} />
      <meshStandardMaterial color={helmetColor} roughness={0.42} metalness={0.18} />
    </mesh>
  </group>
);

/** Wheeled ambulance stretcher with toggleable patient figure */
const StretcherUnit: React.FC<{
  patientRef?: React.MutableRefObject<THREE.Group | null>;
  blanketColor?: string;
}> = ({ patientRef, blanketColor = '#38bdf8' }) => (
  <group>
    {/* Frame & white mattress */}
    <mesh position={[0, 0.58, 0]} castShadow>
      <boxGeometry args={[0.78, 0.12, 1.92]} />
      <meshStandardMaterial color="#f1f5f9" roughness={0.48} />
    </mesh>
    {/* Blue/cyan stretcher cushion & rails */}
    <mesh position={[0, 0.66, 0]}>
      <boxGeometry args={[0.7, 0.08, 1.78]} />
      <meshStandardMaterial color={blanketColor} roughness={0.68} />
    </mesh>
    {[-0.4, 0.4].map((rx, i) => (
      <mesh key={i} position={[rx, 0.72, 0]}>
        <boxGeometry args={[0.04, 0.12, 1.7]} />
        <meshStandardMaterial color="#cbd5e1" metalness={0.65} roughness={0.3} />
      </mesh>
    ))}
    {/* Folding wheels */}
    {[
      [-0.3, -0.74],
      [0.3, -0.74],
      [-0.3, 0.74],
      [0.3, 0.74],
    ].map(([wx, wz], idx) => (
      <group key={idx} position={[wx, 0.3, wz]}>
        <mesh>
          <cylinderGeometry args={[0.045, 0.045, 0.56, 6]} />
          <meshStandardMaterial color="#64748b" metalness={0.6} roughness={0.35} />
        </mesh>
        <mesh position={[0, -0.25, 0]} rotation={[0, 0, Math.PI / 2]}>
          <cylinderGeometry args={[0.09, 0.09, 0.06, 8]} />
          <meshStandardMaterial color="#1e293b" roughness={0.85} />
        </mesh>
      </group>
    ))}
    {/* Patient figure lying on stretcher (shown ONLY after extraction from car) */}
    <group
      ref={(el) => {
        if (patientRef) patientRef.current = el;
      }}
      visible={false}
      position={[0, 0.7, -0.7]}
    >
      <CrewFigure suitColor="#475569" vestColor="#e2e8f0" helmetColor="#7c2d12" lying />
    </group>
  </group>
);

const DEBRIS_VECTORS = Array.from({ length: 12 }, (_, i) => {
  const angle = (i / 12) * Math.PI * 2 + 0.35;
  const speed = 3.8 + (i % 4) * 1.6;
  return {
    vx: Math.cos(angle) * speed,
    vz: Math.sin(angle) * speed,
    vy: 2.2 + (i % 3) * 1.2,
    rot: (i % 2 === 0 ? 1 : -1) * (2.6 + (i % 5)),
    color: i % 3 === 0 ? '#e11d48' : i % 3 === 1 ? '#cbd5e1' : '#334155',
    size: 0.16 + (i % 3) * 0.07,
  };
});

/** Line-segment vs building AABB occlusion test so Follow Camera NEVER clips through a skyscraper or roof! */
function isCamPathBlocked(
  camX: number,
  camY: number,
  camZ: number,
  tgtX: number,
  tgtY: number,
  tgtZ: number
): boolean {
  const dx = tgtX - camX;
  const dy = tgtY - camY;
  const dz = tgtZ - camZ;
  const pad = 2.2;
  for (let i = 0; i < BUILDING_COLLIDERS.length; i++) {
    const b = BUILDING_COLLIDERS[i];
    if (b.maxY < 2.5) continue;
    let tmin = 0.0;
    let tmax = 0.96;

    if (Math.abs(dx) < 1e-6) {
      if (camX < b.minX - pad || camX > b.maxX + pad) continue;
    } else {
      const o = 1 / dx;
      let t1 = (b.minX - pad - camX) * o;
      let t2 = (b.maxX + pad - camX) * o;
      if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
      tmin = Math.max(tmin, t1);
      tmax = Math.min(tmax, t2);
      if (tmin > tmax) continue;
    }
    if (Math.abs(dz) < 1e-6) {
      if (camZ < b.minZ - pad || camZ > b.maxZ + pad) continue;
    } else {
      const o = 1 / dz;
      let t1 = (b.minZ - pad - camZ) * o;
      let t2 = (b.maxZ + pad - camZ) * o;
      if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
      tmin = Math.max(tmin, t1);
      tmax = Math.min(tmax, t2);
      if (tmin > tmax) continue;
    }
    if (Math.abs(dy) < 1e-6) {
      if (camY < 0 || camY > b.maxY + pad) continue;
    } else {
      const o = 1 / dy;
      let t1 = (0 - camY) * o;
      let t2 = (b.maxY + pad - camY) * o;
      if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
      tmin = Math.max(tmin, t1);
      tmax = Math.min(tmax, t2);
      if (tmin > tmax) continue;
    }
    return true;
  }
  return false;
}

/** Picks an unobstructed aerial camera offset overlooking (tgtX, tgtY, tgtZ) strictly clear of all buildings */
function pickClearCameraOffset(tgtX: number, tgtY: number, tgtZ: number, height = 20, dist = 24): THREE.Vector3 {
  const candidates: [number, number, number][] = [
    [-dist * 0.65, height, dist * 0.78],
    [dist * 0.65, height, dist * 0.78],
    [-dist * 0.65, height, -dist * 0.78],
    [dist * 0.65, height, -dist * 0.78],
    [0, height + 2, dist * 0.92],
    [0, height + 2, -dist * 0.92],
    [dist * 0.92, height + 2, 0],
    [-dist * 0.92, height + 2, 0],
    [-10, Math.max(height + 16, 36), 14],
    [10, Math.max(height + 16, 36), 14],
    [0, Math.max(height + 24, 52), 12],
  ];
  for (const [ox, oy, oz] of candidates) {
    if (!isCamPathBlocked(tgtX + ox, tgtY + oy, tgtZ + oz, tgtX, tgtY, tgtZ)) {
      return new THREE.Vector3(ox, oy, oz);
    }
  }
  return new THREE.Vector3(0, 56, 12);
}

/**
 * Smoke-Only, Ambulance-Only Car Accident & Rescue Simulation
 * Stages: approaching -> impact -> smoke -> dispatched -> arrived -> loading1 -> loading2 -> transporting -> unloading -> cleared
 * - Strictly NO fire, flames, orange glow, fire truck, Fire Station, firefighters, or water spray.
 * - Soft semi-transparent grey-white smoke rises from the damaged FRONT hoods of both crashed cars.
 * - Paramedics visibly extract & load Patient 1 (Car A) and then Patient 2 (Car B) ONE AT A TIME into the open Ambulance rear doors.
 * - Ambulance departs to ATLAS Hospital ONLY after both patients are loaded, unloads them under the ER canopy, and cleans up the scene.
 */
export const AccidentSimulation: React.FC = () => {
  const shared = useMemo(() => getSharedMaterials(), []);
  const accident = useEventStore((s) => s.accident);
  const smokeTexture = useMemo(() => createSmokeTexture(), []);

  useEffect(() => {
    return () => {
      smokeTexture.dispose();
    };
  }, [smokeTexture]);

  // Refs for animated 3D actors
  const carARef = useRef<THREE.Group>(null);
  const carBRef = useRef<THREE.Group>(null);
  const ambRef = useRef<THREE.Group>(null);
  const ambLightsRef = useRef<VehicleLightRefs | null>(null);
  const ambRearDoorLRef = useRef<THREE.Group>(null);
  const ambRearDoorRRef = useRef<THREE.Group>(null);
  const ambRearBayRef = useRef<THREE.Group>(null);

  const debrisGroupRef = useRef<THREE.Group>(null);
  const smokeARef = useRef<THREE.Group>(null);
  const smokeBRef = useRef<THREE.Group>(null);
  const rescueCrewRef = useRef<THREE.Group>(null);
  const stretcherCarrierRef = useRef<THREE.Group>(null);
  const activePatientRef = useRef<THREE.Group | null>(null);
  const hospitalUnloadRef = useRef<THREE.Group>(null);
  const unloadPatient1Ref = useRef<THREE.Group>(null);
  const unloadPatient2Ref = useRef<THREE.Group>(null);
  const unloadPat1BodyRef = useRef<THREE.Group | null>(null);
  const unloadPat2BodyRef = useRef<THREE.Group | null>(null);

  // Runtime state (zero React setState inside useFrame!)
  const stageTimeRef = useRef(0);
  const firedImpactAudioRef = useRef(false);
  const firedSignalsRef = useRef<Set<string>>(new Set());
  const approachProgRef = useRef(0);
  const ambProgRef = useRef(0);
  const ambReturnProgRef = useRef(0);
  const smokeOpacityRef = useRef(0);
  const doorAngleRef = useRef(0);
  const carAHoodWorld = useRef(new THREE.Vector3());
  const carBHoodWorld = useRef(new THREE.Vector3());
  const carARescueWorld = useRef(new THREE.Vector3());
  const carBRescueWorld = useRef(new THREE.Vector3());
  const carAYawAtImpact = useRef(0);
  const carBYawAtImpact = useRef(0);

  const tmpPos = useMemo(() => new THREE.Vector3(), []);
  const tmpTan = useMemo(() => new THREE.Vector3(), []);
  const tmpLook = useMemo(() => new THREE.Vector3(), []);
  const localHoodA = useMemo(() => new THREE.Vector3(0, 0.96, 1.62), []);
  const localHoodB = useMemo(() => new THREE.Vector3(0, 1.08, 1.72), []);
  const localDoorA = useMemo(() => new THREE.Vector3(-2.1, 0, -0.3), []);
  const localDoorB = useMemo(() => new THREE.Vector3(2.1, 0, -0.3), []);

  // Build deterministic collision trajectories & Dijkstra road-graph routes per active run.
  const plan = useMemo(() => {
    const loc = accident.location;
    const approach = buildCollisionApproachCurves(loc, accident.collisionType);
    const ambToSite = planRoadRoute('hospitalBay', 'custom', { x: loc.x, z: loc.z }, undefined, 2.05, true);
    const ambToHospital = planRoadRoute('custom', 'hospitalBay', { x: loc.x, z: loc.z }, { x: loc.x, z: loc.z }, 2.05, true);

    // Stop Ambulance cleanly beside the crashed cars (~9.8m away on its exact road approach lane)
    const ambStopDist = 9.8;
    const ambStopT = Math.max(0.45, 1 - ambStopDist / Math.max(ambToSite.length, 1));
    const ambParkPt = ambToSite.curve.getPointAt(ambStopT);
    const ambStandPos: [number, number] = [ambParkPt.x, ambParkPt.z];

    // Precompute unobstructed Follow Camera offsets (never clip skyscrapers!)
    const clearSiteOffset = pickClearCameraOffset(loc.x, 1.8, loc.z, 20, 23);
    const midX = (loc.x + ambStandPos[0]) * 0.5;
    const midZ = (loc.z + ambStandPos[1]) * 0.5;
    const clearRescueOffset = pickClearCameraOffset(midX, 1.4, midZ, 11, 15.5);
    const clearHospitalOffset = pickClearCameraOffset(
      DEPOT_POSITIONS.hospitalBay.x,
      2.2,
      DEPOT_POSITIONS.hospitalBay.z - 2.2,
      12.5,
      17.5
    );

    // Return Ambulance curve starts smoothly from parked spot -> returns via Dijkstra road graph to Hospital ER Bay
    const returnPts: THREE.Vector3[] = [ambParkPt.clone()];
    for (let i = 1; i <= 40; i++) {
      const u = i / 40;
      const p = ambToHospital.curve.getPointAt(u);
      if (i < 5 && p.distanceTo(ambParkPt) < 4.5) continue;
      returnPts.push(p);
    }
    const ambReturnCurve = new THREE.CatmullRomCurve3(returnPts, false, 'centripetal', 0.25);
    ambReturnCurve.arcLengthDivisions = 400;

    const ambRouteGeo = new THREE.TubeGeometry(ambToSite.curve, 64, 0.26, 6, false);
    const ambReturnGeo = new THREE.TubeGeometry(ambReturnCurve, 64, 0.26, 6, false);

    return {
      approach: {
        ...approach,
        ambStandPos,
      },
      ambToSite,
      ambStopT,
      ambToHospital: {
        curve: ambReturnCurve,
        length: ambReturnCurve.getLength(),
        junctionIds: ambToHospital.junctionIds,
      },
      ambRouteGeo,
      ambReturnGeo,
      clearSiteOffset,
      clearRescueOffset,
      clearHospitalOffset,
    };
  }, [accident.runCount, accident.location, accident.collisionType]);

  // Dispose procedural tube geometries cleanly
  useEffect(() => {
    return () => {
      plan.ambRouteGeo.dispose();
      plan.ambReturnGeo.dispose();
    };
  }, [plan]);

  // Reset all runtime state strictly on start / clear / run change
  useEffect(() => {
    stageTimeRef.current = 0;
    firedImpactAudioRef.current = false;
    firedSignalsRef.current.clear();
    approachProgRef.current = 0;
    ambProgRef.current = 0;
    ambReturnProgRef.current = 0;
    smokeOpacityRef.current = 0;
    doorAngleRef.current = 0;

    if (!accident.active) {
      accidentBridge.reset();
      audioEngine.stopEmergencySiren();
    } else {
      accidentBridge.cameraFocusPos.set(accident.location.x, 1.8, accident.location.z);
      accidentBridge.cameraOffset.copy(plan.clearSiteOffset);
    }
  }, [accident.active, accident.runCount, accident.location.x, accident.location.z, plan.clearSiteOffset]);

  const placeOnCurve = (grp: THREE.Group | null, curve: THREE.CatmullRomCurve3, t: number) => {
    if (!grp) return;
    const clamped = THREE.MathUtils.clamp(t, 0, 1);
    curve.getPointAt(clamped, tmpPos);
    curve.getTangentAt(clamped, tmpTan);
    grp.position.copy(tmpPos);
    tmpLook.copy(tmpPos).add(tmpTan);
    grp.lookAt(tmpLook);
  };

  const triggerGreenWaveFor = (
    pos: THREE.Vector3,
    tan: THREE.Vector3,
    junctionIds: string[],
    keyPrefix: string
  ) => {
    const tStore = useTrafficStore.getState();
    for (const jId of junctionIds) {
      const k = `${keyPrefix}-${jId}`;
      if (firedSignalsRef.current.has(k)) continue;
      const jc = JUNCTION_COORDS[jId as keyof typeof JUNCTION_COORDS];
      if (!jc) continue;
      if (Math.hypot(pos.x - jc.x, pos.z - jc.z) < 48) {
        firedSignalsRef.current.add(k);
        const axis: 'ns' | 'ew' = Math.abs(tan.z) >= Math.abs(tan.x) ? 'ns' : 'ew';
        tStore.requestForceGreen(jId as any, axis);
      }
    }
  };

  const flashEmergencyBar = (refs: VehicleLightRefs | null, realT: number) => {
    if (!refs) return;
    const on = Math.sin(realT * 14) > 0;
    if (refs.emergencyBarA) {
      const m = refs.emergencyBarA.material as THREE.MeshStandardMaterial;
      m.emissiveIntensity = on ? 3.2 : 0.25;
    }
    if (refs.emergencyBarB) {
      const m = refs.emergencyBarB.material as THREE.MeshStandardMaterial;
      m.emissiveIntensity = !on ? 3.2 : 0.25;
    }
  };

  const animateRearDoors = (openTarget: number, delta: number) => {
    const targetAng = openTarget * 1.92; // ~110° outward swing
    doorAngleRef.current = THREE.MathUtils.lerp(doorAngleRef.current, targetAng, 1 - Math.exp(-delta * 6.5));
    if (ambRearDoorLRef.current) ambRearDoorLRef.current.rotation.y = doorAngleRef.current;
    if (ambRearDoorRRef.current) ambRearDoorRRef.current.rotation.y = -doorAngleRef.current;
    if (ambRearBayRef.current) ambRearBayRef.current.visible = doorAngleRef.current > 0.08;
  };

  /** Soft, semi-transparent grey-white smoke drifting upward from each car's damaged FRONT hood */
  const animateHoodSmoke = (groupRef: React.RefObject<THREE.Group | null>, anchor: THREE.Vector3, strength: number, realT: number, phaseOffset: number) => {
    const grp = groupRef.current;
    if (!grp) return;
    grp.visible = strength > 0.02;
    if (!grp.visible) return;
    grp.position.set(anchor.x, anchor.y, anchor.z);

    grp.children.forEach((child, i) => {
      const sprite = child as THREE.Sprite;
      const ph = (realT * 0.34 + i / SMOKE_PUFFS_PER_CAR + phaseOffset) % 1;
      // Gentle upward drift with slight sideways breeze
      const driftX = Math.sin(realT * 0.9 + i * 1.1 + phaseOffset * 4) * (0.28 + ph * 0.95) + ph * 1.1;
      const driftZ = Math.cos(realT * 0.7 + i * 0.8 + phaseOffset * 2) * (0.22 + ph * 0.7) - ph * 0.65;
      sprite.position.set(driftX, ph * 6.8, driftZ);
      const scale = 1.05 + ph * 3.1;
      sprite.scale.set(scale, scale * 0.92, 1);
      // Soft fade-in then smooth fade-out upward
      const envelope = Math.sin(Math.min(1, ph * 1.05) * Math.PI);
      const mat = sprite.material as THREE.SpriteMaterial;
      mat.opacity = Math.max(0, envelope * 0.46 * strength);
    });
  };

  const updateCarHoodAnchors = () => {
    if (carARef.current) {
      carARef.current.updateMatrixWorld();
      carAHoodWorld.current.copy(localHoodA);
      carARef.current.localToWorld(carAHoodWorld.current);
      carARescueWorld.current.copy(localDoorA);
      carARef.current.localToWorld(carARescueWorld.current);
    }
    if (carBRef.current) {
      carBRef.current.updateMatrixWorld();
      carBHoodWorld.current.copy(localHoodB);
      carBRef.current.localToWorld(carBHoodWorld.current);
      carBRescueWorld.current.copy(localDoorB);
      carBRef.current.localToWorld(carBRescueWorld.current);
    }
  };

  useFrame(({ clock }, rawDelta) => {
    const eStore = useEventStore.getState();
    const acc = eStore.accident;
    if (!acc.active) return;

    const env = useEnvironmentStore.getState();
    const delta = env.isPlaying ? Math.min(rawDelta, 0.05) * env.simulationSpeed : 0;
    const realT = clock.getElapsedTime();
    stageTimeRef.current += delta;

    const cx = acc.location.x;
    const cz = acc.location.z;
    const cy = ELEV.asphalt + 0.08;
    const ax = plan.approach.ambStandPos[0];
    const az = plan.approach.ambStandPos[1];

    // Vector pointing from Ambulance center to Crash site (Ambulance REAR doors face crash site!)
    const dxToSite = cx - ax;
    const dzToSite = cz - az;
    const dSiteLen = Math.hypot(dxToSite, dzToSite) || 1;
    const rearX = ax + (dxToSite / dSiteLen) * 2.85;
    const rearZ = az + (dzToSite / dSiteLen) * 2.85;
    const insideX = ax + (dxToSite / dSiteLen) * 1.15;
    const insideZ = az + (dzToSite / dSiteLen) * 1.15;

    // Flash ambulance strobe bar whenever active on screen
    const ambVisible =
      acc.phase === 'dispatched' ||
      acc.phase === 'arrived' ||
      acc.phase === 'loading1' ||
      acc.phase === 'loading2' ||
      acc.phase === 'transporting' ||
      acc.phase === 'unloading';
    if (ambVisible) flashEmergencyBar(ambLightsRef.current, realT);

    // Determine desired smoke opacity & rear door state
    const wantSmoke =
      acc.phase === 'impact' ||
      acc.phase === 'smoke' ||
      acc.phase === 'dispatched' ||
      acc.phase === 'arrived' ||
      acc.phase === 'loading1' ||
      acc.phase === 'loading2';
    const smokeTarget = acc.phase === 'impact' ? Math.min(0.65, stageTimeRef.current * 0.5) : wantSmoke ? 1.0 : 0.0;
    smokeOpacityRef.current = THREE.MathUtils.lerp(
      smokeOpacityRef.current,
      smokeTarget,
      1 - Math.exp(-delta * (wantSmoke ? 1.8 : 2.8))
    );

    const doorsOpen =
      acc.phase === 'arrived' ||
      acc.phase === 'loading1' ||
      acc.phase === 'loading2' ||
      acc.phase === 'unloading';
    animateRearDoors(doorsOpen ? 1 : 0, Math.max(delta, 0.016));

    // Continuously animate soft grey-white smoke from both cars' damaged FRONT hoods
    if (acc.phase !== 'approaching' && acc.phase !== 'cleared') {
      updateCarHoodAnchors();
      animateHoodSmoke(smokeARef, carAHoodWorld.current, smokeOpacityRef.current, realT, 0.0);
      animateHoodSmoke(smokeBRef, carBHoodWorld.current, smokeOpacityRef.current, realT, 0.37);
    } else {
      if (smokeARef.current) smokeARef.current.visible = false;
      if (smokeBRef.current) smokeBRef.current.visible = false;
    }

    // ------------------------------------------------------------------
    // STAGE 1: APPROACHING (two cars drive along valid roads to collide)
    // ------------------------------------------------------------------
    if (acc.phase === 'approaching') {
      const maxLen = Math.max(plan.approach.carA.getLength(), plan.approach.carB.getLength(), 1);
      approachProgRef.current = Math.min(1, approachProgRef.current + (CAR_SPEED * delta) / maxLen);
      const p = approachProgRef.current;

      placeOnCurve(carARef.current, plan.approach.carA, p);
      placeOnCurve(carBRef.current, plan.approach.carB, p);

      accidentBridge.cameraFocusPos.set(cx, 1.8, cz);
      accidentBridge.cameraOffset.copy(plan.clearSiteOffset);

      // Hold ambient traffic early so no innocent car enters the crash zone
      if (p > 0.42) {
        accidentBridge.blockActive = true;
        accidentBridge.blockX = cx;
        accidentBridge.blockZ = cz;
        accidentBridge.blockRadius = 19;
      }

      if (p >= 1) {
        stageTimeRef.current = 0;
        if (carARef.current) carAYawAtImpact.current = carARef.current.rotation.y;
        if (carBRef.current) carBYawAtImpact.current = carBRef.current.rotation.y;
        eStore.setAccidentPhase(
          'impact',
          `Crash! ${acc.collisionType === 'head-on' ? 'Head-On' : 'Side Impact'} at ${acc.location.label}`,
          { crash: true }
        );
      }
      return;
    }

    // ------------------------------------------------------------------
    // STAGE 2: IMPACT (recoil spin, crash audio, siren, skid & debris)
    // ------------------------------------------------------------------
    if (acc.phase === 'impact') {
      if (!firedImpactAudioRef.current) {
        firedImpactAudioRef.current = true;
        if (!acc.sirenMuted) {
          audioEngine.playCrashImpact();
          audioEngine.startEmergencySiren(false);
        }
      }
      accidentBridge.blockActive = true;
      accidentBridge.blockX = cx;
      accidentBridge.blockZ = cz;
      accidentBridge.blockRadius = 19;

      const t = stageTimeRef.current;
      const damp = Math.exp(-t * 3.8);
      if (carARef.current) {
        plan.approach.carA.getPointAt(1, tmpPos);
        carARef.current.position.set(
          tmpPos.x - plan.approach.skidDirA[0] * (1 - damp) * 0.55,
          cy + Math.abs(Math.sin(t * 14)) * damp * 0.36,
          tmpPos.z - plan.approach.skidDirA[1] * (1 - damp) * 0.55
        );
        carARef.current.rotation.y += delta * damp * 1.1;
      }
      if (carBRef.current) {
        plan.approach.carB.getPointAt(1, tmpPos);
        carBRef.current.position.set(
          tmpPos.x - plan.approach.skidDirB[0] * (1 - damp) * 0.55,
          cy + Math.abs(Math.sin(t * 12 + 1)) * damp * 0.34,
          tmpPos.z - plan.approach.skidDirB[1] * (1 - damp) * 0.55
        );
        carBRef.current.rotation.y -= delta * damp * 1.25;
      }

      if (debrisGroupRef.current) {
        debrisGroupRef.current.children.forEach((child, i) => {
          const dv = DEBRIS_VECTORS[i];
          const flyY = Math.max(0.11, 0.65 + dv.vy * t - 4.9 * t * t);
          const settleT = Math.min(t, 0.9);
          child.position.set(dv.vx * settleT * 0.52, flyY, dv.vz * settleT * 0.52);
          child.rotation.set(t * dv.rot, t * dv.rot * 0.6, 0);
        });
      }

      accidentBridge.cameraFocusPos.set(cx, 1.8, cz);
      accidentBridge.cameraOffset.copy(plan.clearSiteOffset);

      if (t >= 1.8) {
        stageTimeRef.current = 0;
        eStore.setAccidentPhase(
          'smoke',
          `Grey-white smoke rising from damaged hoods at ${acc.location.label} · Alerting Ambulance`
        );
      }
      return;
    }

    // ------------------------------------------------------------------
    // STAGE 3: SMOKE ONLY (~2.6s clear view of smoke rising from hoods)
    // ------------------------------------------------------------------
    if (acc.phase === 'smoke') {
      accidentBridge.cameraFocusPos.set(cx, 2.2, cz);
      accidentBridge.cameraOffset.copy(plan.clearSiteOffset);

      if (stageTimeRef.current >= 2.6) {
        stageTimeRef.current = 0;
        firedSignalsRef.current.clear();
        eStore.setAccidentPhase(
          'dispatched',
          `Ambulance dispatched from ATLAS Hospital to ${acc.location.label}`,
          { dispatched: true }
        );
      }
      return;
    }

    // ------------------------------------------------------------------
    // STAGE 4: AMBULANCE DISPATCHED (Hospital ER Bay -> Crash Site via road graph)
    // ------------------------------------------------------------------
    if (acc.phase === 'dispatched') {
      ambProgRef.current = Math.min(
        plan.ambStopT,
        ambProgRef.current + (AMB_SPEED * delta) / Math.max(1, plan.ambToSite.length)
      );
      placeOnCurve(ambRef.current, plan.ambToSite.curve, ambProgRef.current);
      plan.ambToSite.curve.getPointAt(ambProgRef.current, tmpPos);
      plan.ambToSite.curve.getTangentAt(ambProgRef.current, tmpTan);
      triggerGreenWaveFor(tmpPos, tmpTan, plan.ambToSite.junctionIds, 'amb');

      if (ambRef.current && ambProgRef.current < plan.ambStopT * 0.85) {
        accidentBridge.cameraFocusPos.lerp(ambRef.current.position, 1 - Math.exp(-delta * 4.2));
        accidentBridge.cameraOffset.copy(plan.clearSiteOffset);
      } else {
        accidentBridge.cameraFocusPos.set((cx + ax) * 0.5, 1.8, (cz + az) * 0.5);
        accidentBridge.cameraOffset.copy(plan.clearRescueOffset);
      }

      if (ambProgRef.current >= plan.ambStopT) {
        stageTimeRef.current = 0;
        eStore.setAccidentPhase(
          'arrived',
          `Ambulance arrived beside crash at ${acc.location.label} · Opening rear doors`,
          { arrived: true }
        );
      }
      return;
    }

    // Helper: lock Ambulance parked with REAR doors facing directly toward the crashed cars
    const parkAmbulanceRearFacing = () => {
      if (!ambRef.current) return;
      ambRef.current.position.set(ax, cy, az);
      ambRef.current.lookAt(ax + (ax - cx), cy, az + (az - cz));
    };

    // ------------------------------------------------------------------
    // STAGE 5: ARRIVED (Ambulance parked, rear doors open, paramedics step out)
    // ------------------------------------------------------------------
    if (acc.phase === 'arrived') {
      parkAmbulanceRearFacing();
      if (stretcherCarrierRef.current) {
        stretcherCarrierRef.current.position.set(rearX, cy, rearZ);
        stretcherCarrierRef.current.lookAt(cx, cy, cz);
      }
      if (activePatientRef.current) activePatientRef.current.visible = false;

      accidentBridge.cameraFocusPos.set((cx + ax) * 0.5, 1.4, (cz + az) * 0.5);
      accidentBridge.cameraOffset.copy(plan.clearRescueOffset);

      if (stageTimeRef.current >= 1.6) {
        stageTimeRef.current = 0;
        eStore.setAccidentPhase(
          'loading1',
          `Paramedics extracting Patient 1 from sedan & loading into Ambulance (1/2)`,
          undefined,
          0
        );
      }
      return;
    }

    // ------------------------------------------------------------------
    // STAGE 6: LOADING PATIENT 1 (Car A -> Ambulance rear doors)
    // ------------------------------------------------------------------
    if (acc.phase === 'loading1') {
      parkAmbulanceRearFacing();
      updateCarHoodAnchors();
      const targetX = carARescueWorld.current.x;
      const targetZ = carARescueWorld.current.z;
      const p = Math.min(1, stageTimeRef.current / 6.0);

      if (stretcherCarrierRef.current) {
        if (p < 0.28) {
          // Roll EMPTY stretcher from Ambulance rear doors -> Car A
          const u = p / 0.28;
          stretcherCarrierRef.current.position.set(
            THREE.MathUtils.lerp(rearX, targetX, u),
            cy,
            THREE.MathUtils.lerp(rearZ, targetZ, u)
          );
          stretcherCarrierRef.current.lookAt(targetX, cy, targetZ);
          if (activePatientRef.current) activePatientRef.current.visible = false;
        } else if (p < 0.44) {
          // Extract Patient 1 onto stretcher beside Car A
          stretcherCarrierRef.current.position.set(targetX, cy, targetZ);
          stretcherCarrierRef.current.lookAt(rearX, cy, rearZ);
          if (activePatientRef.current) activePatientRef.current.visible = true;
        } else if (p < 0.88) {
          // Wheel loaded Patient 1 stretcher straight to Ambulance rear doorway!
          const u = (p - 0.44) / 0.44;
          stretcherCarrierRef.current.position.set(
            THREE.MathUtils.lerp(targetX, rearX, u),
            cy,
            THREE.MathUtils.lerp(targetZ, rearZ, u)
          );
          stretcherCarrierRef.current.lookAt(rearX, cy, rearZ);
          if (activePatientRef.current) activePatientRef.current.visible = true;
        } else {
          // Slide Patient 1 inside the open Ambulance rear bay!
          const u = (p - 0.88) / 0.12;
          stretcherCarrierRef.current.position.set(
            THREE.MathUtils.lerp(rearX, insideX, u),
            cy,
            THREE.MathUtils.lerp(rearZ, insideZ, u)
          );
          stretcherCarrierRef.current.lookAt(insideX, cy, insideZ);
          if (activePatientRef.current) activePatientRef.current.visible = u < 0.8;
        }
      }

      accidentBridge.cameraFocusPos.set((cx + ax) * 0.5, 1.4, (cz + az) * 0.5);
      accidentBridge.cameraOffset.copy(plan.clearRescueOffset);

      if (p >= 1) {
        stageTimeRef.current = 0;
        eStore.setAccidentPhase(
          'loading2',
          `Patient 1 loaded (1/2) · Paramedics returning for Patient 2 from SUV`,
          undefined,
          1
        );
      }
      return;
    }

    // ------------------------------------------------------------------
    // STAGE 7: LOADING PATIENT 2 (Car B -> Ambulance rear doors, one at a time!)
    // ------------------------------------------------------------------
    if (acc.phase === 'loading2') {
      parkAmbulanceRearFacing();
      updateCarHoodAnchors();
      const targetX = carBRescueWorld.current.x;
      const targetZ = carBRescueWorld.current.z;
      const p = Math.min(1, stageTimeRef.current / 6.2);

      if (stretcherCarrierRef.current) {
        if (p < 0.28) {
          // Roll EMPTY stretcher from Ambulance rear doors -> Car B
          const u = p / 0.28;
          stretcherCarrierRef.current.position.set(
            THREE.MathUtils.lerp(rearX, targetX, u),
            cy,
            THREE.MathUtils.lerp(rearZ, targetZ, u)
          );
          stretcherCarrierRef.current.lookAt(targetX, cy, targetZ);
          if (activePatientRef.current) activePatientRef.current.visible = false;
        } else if (p < 0.44) {
          // Extract Patient 2 onto stretcher beside Car B
          stretcherCarrierRef.current.position.set(targetX, cy, targetZ);
          stretcherCarrierRef.current.lookAt(rearX, cy, rearZ);
          if (activePatientRef.current) activePatientRef.current.visible = true;
        } else if (p < 0.88) {
          // Wheel loaded Patient 2 stretcher straight to Ambulance rear doorway!
          const u = (p - 0.44) / 0.44;
          stretcherCarrierRef.current.position.set(
            THREE.MathUtils.lerp(targetX, rearX, u),
            cy,
            THREE.MathUtils.lerp(targetZ, rearZ, u)
          );
          stretcherCarrierRef.current.lookAt(rearX, cy, rearZ);
          if (activePatientRef.current) activePatientRef.current.visible = true;
        } else {
          // Slide Patient 2 inside open Ambulance rear bay!
          const u = (p - 0.88) / 0.12;
          stretcherCarrierRef.current.position.set(
            THREE.MathUtils.lerp(rearX, insideX, u),
            cy,
            THREE.MathUtils.lerp(rearZ, insideZ, u)
          );
          stretcherCarrierRef.current.lookAt(insideX, cy, insideZ);
          if (activePatientRef.current) activePatientRef.current.visible = u < 0.8;
        }
      }

      accidentBridge.cameraFocusPos.set((cx + ax) * 0.5, 1.4, (cz + az) * 0.5);
      accidentBridge.cameraOffset.copy(plan.clearRescueOffset);

      if (p >= 1) {
        stageTimeRef.current = 0;
        firedSignalsRef.current.clear();
        if (!acc.sirenMuted) audioEngine.startEmergencySiren(false);
        eStore.setAccidentPhase(
          'transporting',
          `Both patients loaded (2/2) · Ambulance returning to ATLAS Hospital`,
          { patientLoaded: true },
          2
        );
      }
      return;
    }

    // ------------------------------------------------------------------
    // STAGE 8: TRANSPORTING (ONLY after both patients loaded, return to Hospital)
    // ------------------------------------------------------------------
    if (acc.phase === 'transporting') {
      ambReturnProgRef.current = Math.min(
        1,
        ambReturnProgRef.current + (AMB_SPEED * delta) / Math.max(1, plan.ambToHospital.length)
      );
      placeOnCurve(ambRef.current, plan.ambToHospital.curve, ambReturnProgRef.current);
      plan.ambToHospital.curve.getPointAt(ambReturnProgRef.current, tmpPos);
      plan.ambToHospital.curve.getTangentAt(ambReturnProgRef.current, tmpTan);
      triggerGreenWaveFor(tmpPos, tmpTan, plan.ambToHospital.junctionIds, 'ret');

      if (ambRef.current) {
        accidentBridge.cameraFocusPos.lerp(ambRef.current.position, 1 - Math.exp(-delta * 4.5));
        accidentBridge.cameraOffset.copy(plan.clearHospitalOffset);
      }

      if (ambReturnProgRef.current >= 1) {
        stageTimeRef.current = 0;
        audioEngine.stopEmergencySiren();
        eStore.setAccidentPhase(
          'unloading',
          `Ambulance arrived at ATLAS Hospital ER · Unloading patients one by one`
        );
      }
      return;
    }

    // ------------------------------------------------------------------
    // STAGE 9: UNLOADING AT HOSPITAL ER BAY (one stretcher at a time under canopy!)
    // ------------------------------------------------------------------
    if (acc.phase === 'unloading') {
      // Park Ambulance with rear doors facing north toward the ER canopy entrance (z = 42.3)
      if (ambRef.current) {
        ambRef.current.position.set(DEPOT_POSITIONS.hospitalBay.x, cy, DEPOT_POSITIONS.hospitalBay.z);
        ambRef.current.lookAt(DEPOT_POSITIONS.hospitalBay.x, cy, DEPOT_POSITIONS.hospitalBay.z + 10);
      }
      const p = Math.min(1, stageTimeRef.current / 5.2);
      const u1 = THREE.MathUtils.clamp(p / 0.56, 0, 1);
      const u2 = THREE.MathUtils.clamp((p - 0.36) / 0.64, 0, 1);

      if (unloadPatient1Ref.current) {
        unloadPatient1Ref.current.visible = p < 0.96;
        unloadPatient1Ref.current.position.set(
          -0.9,
          0,
          THREE.MathUtils.lerp(0, -4.6, u1)
        );
        if (unloadPat1BodyRef.current) unloadPat1BodyRef.current.visible = true;
      }
      if (unloadPatient2Ref.current) {
        unloadPatient2Ref.current.visible = p > 0.32;
        unloadPatient2Ref.current.position.set(
          0.9,
          0,
          THREE.MathUtils.lerp(0, -4.6, u2)
        );
        if (unloadPat2BodyRef.current) unloadPat2BodyRef.current.visible = true;
      }

      accidentBridge.cameraFocusPos.set(DEPOT_POSITIONS.hospitalBay.x, 2.2, DEPOT_POSITIONS.hospitalBay.z - 2.2);
      accidentBridge.cameraOffset.copy(plan.clearHospitalOffset);

      if (p >= 1) {
        stageTimeRef.current = 0;
        accidentBridge.reset();
        eStore.setAccidentPhase(
          'cleared',
          `Patients inside Hospital ER · Smoke stopped, wrecks removed & traffic restored`,
          { atHospital: true, roadClear: true },
          2
        );
      }
      return;
    }

    // ------------------------------------------------------------------
    // STAGE 10: CLEANUP / ROAD CLEAR (wrecks gone, smoke stopped, traffic normal)
    // ------------------------------------------------------------------
    if (acc.phase === 'cleared') {
      accidentBridge.cameraFocusPos.set(cx, 1.8, cz);
      accidentBridge.cameraOffset.copy(plan.clearSiteOffset);
      if (stageTimeRef.current >= 3.8) {
        eStore.clearAccident();
      }
    }
  });

  if (!accident.active) return null;

  const cx = accident.location.x;
  const cz = accident.location.z;
  const cy = ELEV.asphalt + 0.08;
  const showImpactFX = accident.phase !== 'approaching' && accident.phase !== 'cleared';
  const showWrecksOnRoad = accident.phase !== 'cleared';
  const showAmbulance =
    accident.phase === 'dispatched' ||
    accident.phase === 'arrived' ||
    accident.phase === 'loading1' ||
    accident.phase === 'loading2' ||
    accident.phase === 'transporting' ||
    accident.phase === 'unloading';
  const showRescueParamedics =
    accident.phase === 'arrived' ||
    accident.phase === 'loading1' ||
    accident.phase === 'loading2';

  return (
    <group name="accident-simulation">
      {/* Subtle Active Route Guides for Ambulance Dispatch & Return */}
      {accident.phase === 'dispatched' && (
        <mesh geometry={plan.ambRouteGeo}>
          <meshBasicMaterial color="#38bdf8" transparent opacity={0.55} />
        </mesh>
      )}
      {accident.phase === 'transporting' && (
        <mesh geometry={plan.ambReturnGeo}>
          <meshBasicMaterial color="#22d3ee" transparent opacity={0.65} />
        </mesh>
      )}

      {/* Two Moving Civilian Collision Vehicles */}
      <group ref={carARef} visible={showWrecksOnRoad}>
        <ProceduralVehicleModel category="sedan" color="#e11d48" />
      </group>
      <group ref={carBRef} visible={showWrecksOnRoad}>
        <ProceduralVehicleModel category="suv" color="#cbd5e1" />
      </group>

      {/* Soft Semi-Transparent Grey-White Smoke Rising from Car A & Car B Damaged FRONT Hoods (NO fire/orange glow!) */}
      <group ref={smokeARef} visible={false} name="accident-smoke-car-a">
        {Array.from({ length: SMOKE_PUFFS_PER_CAR }).map((_, i) => (
          <sprite key={`smk-a-${i}`}>
            <spriteMaterial
              map={smokeTexture}
              color="#dde4ec"
              transparent
              opacity={0}
              depthWrite={false}
            />
          </sprite>
        ))}
      </group>
      <group ref={smokeBRef} visible={false} name="accident-smoke-car-b">
        {Array.from({ length: SMOKE_PUFFS_PER_CAR }).map((_, i) => (
          <sprite key={`smk-b-${i}`}>
            <spriteMaterial
              map={smokeTexture}
              color="#d5dde6"
              transparent
              opacity={0}
              depthWrite={false}
            />
          </sprite>
        ))}
      </group>

      {/* Crash Site Ground FX: Subtle warning ring, skid marks, debris, cones (ZERO fire or orange light!) */}
      {showImpactFX && (
        <group position={[cx, cy, cz]}>
          <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.03, 0]}>
            <ringGeometry args={[5.8, 6.5, 32]} />
            <meshBasicMaterial color="#ef4444" transparent opacity={0.68} />
          </mesh>

          {/* Tire Skid Marks behind impact point */}
          {[-0.65, 0.65].map((off, i) => (
            <React.Fragment key={`skid-${i}`}>
              <mesh
                position={[
                  -plan.approach.skidDirA[0] * 5.2 + plan.approach.skidDirA[1] * off,
                  0.02,
                  -plan.approach.skidDirA[1] * 5.2 - plan.approach.skidDirA[0] * off,
                ]}
                rotation={[-Math.PI / 2, 0, Math.atan2(plan.approach.skidDirA[0], plan.approach.skidDirA[1])]}
              >
                <planeGeometry args={[0.32, 7.2]} />
                <meshBasicMaterial color="#0f172a" transparent opacity={0.85} />
              </mesh>
              <mesh
                position={[
                  -plan.approach.skidDirB[0] * 5.2 + plan.approach.skidDirB[1] * off,
                  0.02,
                  -plan.approach.skidDirB[1] * 5.2 - plan.approach.skidDirB[0] * off,
                ]}
                rotation={[-Math.PI / 2, 0, Math.atan2(plan.approach.skidDirB[0], plan.approach.skidDirB[1])]}
              >
                <planeGeometry args={[0.32, 7.2]} />
                <meshBasicMaterial color="#0f172a" transparent opacity={0.85} />
              </mesh>
            </React.Fragment>
          ))}

          {/* Flying & Settled Debris Shards */}
          <group ref={debrisGroupRef}>
            {DEBRIS_VECTORS.map((dv, i) => (
              <mesh key={`deb-${i}`}>
                <boxGeometry args={[dv.size * 1.4, dv.size * 0.55, dv.size]} />
                <meshStandardMaterial color={dv.color} roughness={0.65} />
              </mesh>
            ))}
          </group>

          {/* Safety Perimeter Cones */}
          {[
            [-6.4, 4.0],
            [6.4, 4.0],
            [-6.4, -4.0],
            [6.4, -4.0],
            [0, 6.6],
            [0, -6.6],
          ].map(([ox, oz], i) => (
            <mesh key={`acn-${i}`} position={[ox, 0.45, oz]} material={shared.orangeCone}>
              <coneGeometry args={[0.3, 0.9, 8]} />
            </mesh>
          ))}
        </group>
      )}

      {/* Ambulance (dispatched from Hospital ER Bay & returns ONLY after both patients are loaded) */}
      {showAmbulance && (
        <group ref={ambRef}>
          <ProceduralVehicleModel
            category="ambulance"
            color="#f8fafc"
            onLightsRef={(r) => {
              ambLightsRef.current = r;
            }}
          />
          {/* Animated Openable Rear Doorway & Hinged White Doors (at exact Ambulance rear z = -2.61) */}
          <group ref={ambRearBayRef} visible={false} position={[0, 1.32, -2.59]}>
            {/* Recessed dark interior bay */}
            <mesh position={[0, 0, 0.08]}>
              <boxGeometry args={[1.66, 1.42, 0.16]} />
              <meshStandardMaterial color="#1e293b" roughness={0.9} />
            </mesh>
            {/* Subtle overhead cool cabin interior light strip */}
            <mesh position={[0, 0.62, 0.02]}>
              <boxGeometry args={[1.2, 0.08, 0.06]} />
              <meshBasicMaterial color="#e0f2fe" />
            </mesh>
            {/* Left Rear Door hinged at x = +0.86 */}
            <group ref={ambRearDoorLRef} position={[0.86, 0, -0.02]}>
              <mesh position={[-0.42, 0, 0]}>
                <boxGeometry args={[0.84, 1.42, 0.07]} />
                <meshStandardMaterial color="#f8fafc" roughness={0.4} />
              </mesh>
              <mesh position={[-0.42, -0.18, -0.04]}>
                <boxGeometry args={[0.84, 0.2, 0.02]} />
                <meshStandardMaterial color="#dc2626" roughness={0.5} />
              </mesh>
            </group>
            {/* Right Rear Door hinged at x = -0.86 */}
            <group ref={ambRearDoorRRef} position={[-0.86, 0, -0.02]}>
              <mesh position={[0.42, 0, 0]}>
                <boxGeometry args={[0.84, 1.42, 0.07]} />
                <meshStandardMaterial color="#f8fafc" roughness={0.4} />
              </mesh>
              <mesh position={[0.42, -0.18, -0.04]}>
                <boxGeometry args={[0.84, 0.2, 0.02]} />
                <meshStandardMaterial color="#dc2626" roughness={0.5} />
              </mesh>
            </group>
          </group>
        </group>
      )}

      {/* Two Paramedics + Single Wheeled Stretcher Loading Patients ONE AT A TIME */}
      <group ref={rescueCrewRef} visible={showRescueParamedics} name="accident-paramedic-rescue">
        <group ref={stretcherCarrierRef}>
          <StretcherUnit patientRef={activePatientRef} blanketColor="#38bdf8" />
          {/* Lead Paramedic pushing at foot of stretcher */}
          <group position={[-0.58, 0, -0.2]}>
            <CrewFigure suitColor="#f1f5f9" vestColor="#0ea5e9" helmetColor="#0284c7" />
          </group>
          {/* Second Paramedic guiding at head of stretcher */}
          <group position={[0.58, 0, 0.2]}>
            <CrewFigure suitColor="#f1f5f9" vestColor="#0ea5e9" helmetColor="#0284c7" />
          </group>
        </group>
      </group>

      {/* Hospital Unloading Stretchers rolling one by one under ER Canopy */}
      {accident.phase === 'unloading' && (
        <group ref={hospitalUnloadRef} position={[DEPOT_POSITIONS.hospitalBay.x, cy, DEPOT_POSITIONS.hospitalBay.z - 2.6]}>
          <group ref={unloadPatient1Ref} position={[-0.9, 0, 0]}>
            <StretcherUnit patientRef={unloadPat1BodyRef} blanketColor="#38bdf8" />
            <group position={[0, 0, 1.25]}>
              <CrewFigure suitColor="#f1f5f9" vestColor="#0ea5e9" helmetColor="#0284c7" />
            </group>
          </group>
          <group ref={unloadPatient2Ref} position={[0.9, 0, 0]} visible={false}>
            <StretcherUnit patientRef={unloadPat2BodyRef} blanketColor="#60a5fa" />
            <group position={[0, 0, 1.25]}>
              <CrewFigure suitColor="#f1f5f9" vestColor="#0ea5e9" helmetColor="#0284c7" />
            </group>
          </group>
        </group>
      )}
    </group>
  );
};
