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
const FIRE_SPEED = 18.0;
const AMB_SPEED = 19.5;
const TOW_SPEED = 15.0;

/** Compact articulated 3D crew/patient figure (zero heavy GLB clone cost) */
const CrewFigure: React.FC<{
  suitColor: string;
  vestColor: string;
  helmetColor: string;
  lying?: boolean;
}> = ({ suitColor, vestColor, helmetColor, lying = false }) => (
  <group rotation={lying ? [-Math.PI / 2, 0, 0] : [0, 0, 0]} position={lying ? [0, 0.25, 0] : [0, 0, 0]}>
    {/* Legs */}
    <mesh position={[-0.1, 0.42, 0]} castShadow>
      <boxGeometry args={[0.16, 0.78, 0.16]} />
      <meshStandardMaterial color={suitColor} roughness={0.85} />
    </mesh>
    <mesh position={[0.1, 0.42, 0]} castShadow>
      <boxGeometry args={[0.16, 0.78, 0.16]} />
      <meshStandardMaterial color={suitColor} roughness={0.85} />
    </mesh>
    {/* Torso + high-vis stripe */}
    <mesh position={[0, 1.08, 0]} castShadow>
      <boxGeometry args={[0.42, 0.58, 0.24]} />
      <meshStandardMaterial color={suitColor} roughness={0.78} />
    </mesh>
    <mesh position={[0, 1.06, 0]}>
      <boxGeometry args={[0.44, 0.14, 0.26]} />
      <meshStandardMaterial color={vestColor} emissive={vestColor} emissiveIntensity={0.22} />
    </mesh>
    {/* Head + helmet/cap */}
    <mesh position={[0, 1.54, 0]} castShadow>
      <sphereGeometry args={[0.16, 10, 10]} />
      <meshStandardMaterial color="#e8be9e" roughness={0.75} />
    </mesh>
    <mesh position={[0, 1.62, 0]}>
      <sphereGeometry args={[0.175, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.6]} />
      <meshStandardMaterial color={helmetColor} roughness={0.4} metalness={0.2} />
    </mesh>
  </group>
);

/** Wheeled emergency stretcher carrying an injured patient */
const StretcherUnit: React.FC = () => (
  <group>
    <mesh position={[0, 0.58, 0]} castShadow>
      <boxGeometry args={[0.72, 0.12, 1.85]} />
      <meshStandardMaterial color="#e2e8f0" roughness={0.5} />
    </mesh>
    <mesh position={[0, 0.65, 0]}>
      <boxGeometry args={[0.66, 0.08, 1.72]} />
      <meshStandardMaterial color="#ef4444" roughness={0.7} />
    </mesh>
    {[
      [-0.28, -0.72],
      [0.28, -0.72],
      [-0.28, 0.72],
      [0.28, 0.72],
    ].map(([wx, wz], idx) => (
      <mesh key={idx} position={[wx, 0.3, wz]}>
        <cylinderGeometry args={[0.04, 0.04, 0.56, 6]} />
        <meshStandardMaterial color="#64748b" metalness={0.6} roughness={0.35} />
      </mesh>
    ))}
    <group position={[0, 0.68, -0.68]}>
      <CrewFigure suitColor="#64748b" vestColor="#fca5a5" helmetColor="#7c2d12" lying />
    </group>
  </group>
);

/** Stylized Flatbed Tow Truck built with shared materials (+Z = forward) */
const TowTruckModel: React.FC<{ carryingWrecksRef?: React.MutableRefObject<THREE.Group | null> }> = ({
  carryingWrecksRef,
}) => (
  <group>
    {/* Heavy Chassis */}
    <mesh position={[0, 0.52, 0]} castShadow receiveShadow>
      <boxGeometry args={[2.25, 0.44, 7.6]} />
      <meshStandardMaterial color="#334155" roughness={0.6} metalness={0.35} />
    </mesh>
    {/* Yellow Cab */}
    <mesh position={[0, 1.55, 2.35]} castShadow receiveShadow>
      <boxGeometry args={[2.18, 1.8, 2.2]} />
      <meshStandardMaterial color="#f59e0b" roughness={0.36} metalness={0.22} />
    </mesh>
    {/* Cab Windshield */}
    <mesh position={[0, 1.78, 3.47]}>
      <boxGeometry args={[1.88, 0.78, 0.08]} />
      <meshStandardMaterial color="#1e3a5f" roughness={0.2} metalness={0.5} />
    </mesh>
    {/* Amber Light Bar */}
    <mesh position={[0, 2.55, 2.45]}>
      <boxGeometry args={[1.35, 0.22, 0.38]} />
      <meshStandardMaterial color="#facc15" emissive="#f59e0b" emissiveIntensity={2.6} toneMapped={false} />
    </mesh>
    {/* Flatbed Steel Deck */}
    <mesh position={[0, 0.86, -1.25]} castShadow receiveShadow>
      <boxGeometry args={[2.3, 0.24, 5.2]} />
      <meshStandardMaterial color="#475569" roughness={0.55} metalness={0.45} />
    </mesh>
    {/* Side Yellow Safety Rails */}
    {[-1.08, 1.08].map((rx, i) => (
      <mesh key={i} position={[rx, 1.06, -1.25]}>
        <boxGeometry args={[0.14, 0.2, 5.1]} />
        <meshStandardMaterial color="#eab308" roughness={0.4} />
      </mesh>
    ))}
    {/* Wheels */}
    {[
      [-1.12, 2.2],
      [1.12, 2.2],
      [-1.12, -1.2],
      [1.12, -1.2],
      [-1.12, -2.5],
      [1.12, -2.5],
    ].map(([wx, wz], idx) => (
      <mesh key={idx} position={[wx, 0.42, wz]} rotation={[0, 0, Math.PI / 2]}>
        <cylinderGeometry args={[0.42, 0.42, 0.34, 12]} />
        <meshStandardMaterial color="#1e293b" roughness={0.9} />
      </mesh>
    ))}
    {/* Optional mounted towed wreck group */}
    <group
      ref={(el) => {
        if (carryingWrecksRef) carryingWrecksRef.current = el;
      }}
      visible={false}
      position={[0, 1.02, -1.3]}
    >
      <group scale={0.72} position={[0, 0, 0.9]}>
        <ProceduralVehicleModel category="sedan" color="#e11d48" />
      </group>
      <group scale={0.72} position={[0, 0, -1.65]}>
        <ProceduralVehicleModel category="suv" color="#94a3b8" />
      </group>
    </group>
  </group>
);

const DEBRIS_VECTORS = Array.from({ length: 14 }, (_, i) => {
  const angle = (i / 14) * Math.PI * 2 + 0.3;
  const speed = 4.2 + (i % 4) * 1.9;
  return {
    vx: Math.cos(angle) * speed,
    vz: Math.sin(angle) * speed,
    vy: 2.6 + (i % 3) * 1.4,
    rot: (i % 2 === 0 ? 1 : -1) * (3 + (i % 5)),
    color: i % 3 === 0 ? '#e11d48' : i % 3 === 1 ? '#cbd5e1' : '#334155',
    size: 0.18 + (i % 3) * 0.08,
  };
});

/** Line-segment vs building AABB occlusion test so Follow Camera NEVER clips through a skyscraper or roof! */
function isCamPathBlocked(camX: number, camY: number, camZ: number, tgtX: number, tgtY: number, tgtZ: number): boolean {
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
function pickClearCameraOffset(tgtX: number, tgtY: number, tgtZ: number, height = 24, dist = 26): THREE.Vector3 {
  // Prefer open road-corridor diagonals & straight road sightlines before higher overhead views
  const candidates: [number, number, number][] = [
    [-dist * 0.65, height, dist * 0.78],
    [dist * 0.65, height, dist * 0.78],
    [-dist * 0.65, height, -dist * 0.78],
    [dist * 0.65, height, -dist * 0.78],
    [0, height + 2, dist * 0.92],
    [0, height + 2, -dist * 0.92],
    [dist * 0.92, height + 2, 0],
    [-dist * 0.92, height + 2, 0],
    [-12, 46, 16],
    [12, 46, 16],
    [0, 56, 12],
  ];
  for (const [ox, oy, oz] of candidates) {
    if (!isCamPathBlocked(tgtX + ox, tgtY + oy, tgtZ + oz, tgtX, tgtY, tgtZ)) {
      return new THREE.Vector3(ox, oy, oz);
    }
  }
  return new THREE.Vector3(0, 58, 12);
}

/**
 * Complete Road-Following Car Accident & Multi-Agency Rescue Simulation
 * Stages: approaching -> impact -> burning -> dispatched -> extinguishing -> rescuing -> transporting -> unloading -> towing -> cleared
 */
export const AccidentSimulation: React.FC = () => {
  const shared = useMemo(() => getSharedMaterials(), []);
  const accident = useEventStore((s) => s.accident);

  // Refs for animated 3D actors
  const carARef = useRef<THREE.Group>(null);
  const carBRef = useRef<THREE.Group>(null);
  const fireTruckRef = useRef<THREE.Group>(null);
  const ambRef = useRef<THREE.Group>(null);
  const towRef = useRef<THREE.Group>(null);
  const towLoadedRef = useRef<THREE.Group>(null);
  const fireLightsRef = useRef<VehicleLightRefs | null>(null);
  const ambLightsRef = useRef<VehicleLightRefs | null>(null);

  const skidGroupRef = useRef<THREE.Group>(null);
  const debrisGroupRef = useRef<THREE.Group>(null);
  const smokeGroupRef = useRef<THREE.Group>(null);
  const fireGroupRef = useRef<THREE.Group>(null);
  const fireLightGlowRef = useRef<THREE.PointLight>(null);
  const waterJetRef = useRef<THREE.Group>(null);
  const crewGroupRef = useRef<THREE.Group>(null);
  const ff1Ref = useRef<THREE.Group>(null);
  const ff2Ref = useRef<THREE.Group>(null);
  const paramedicGroupRef = useRef<THREE.Group>(null);
  const stretcher1Ref = useRef<THREE.Group>(null);
  const stretcher2Ref = useRef<THREE.Group>(null);
  const hospitalUnloadRef = useRef<THREE.Group>(null);
  const conesRef = useRef<THREE.Group>(null);

  // Runtime state (zero React setState inside useFrame!)
  const timerRef = useRef(0);
  const stageTimeRef = useRef(0);
  const firedImpactAudioRef = useRef(false);
  const firedSignalsRef = useRef<Set<string>>(new Set());
  const approachProgRef = useRef(0);
  const fireProgRef = useRef(0);
  const ambProgRef = useRef(0);
  const ambReturnProgRef = useRef(0);
  const towProgRef = useRef(0);
  const towLeaveProgRef = useRef(0);

  const tmpPos = useMemo(() => new THREE.Vector3(), []);
  const tmpTan = useMemo(() => new THREE.Vector3(), []);
  const tmpLook = useMemo(() => new THREE.Vector3(), []);
  const waterStart = useMemo(() => new THREE.Vector3(), []);
  const waterEnd = useMemo(() => new THREE.Vector3(), []);
  const waterMid = useMemo(() => new THREE.Vector3(), []);

  // Build deterministic collision trajectories & Dijkstra road-graph routes per active run.
  // Routes ALWAYS target exact road-graph coordinates (loc.x, loc.z) — NEVER off-axis shoulder points!
  const plan = useMemo(() => {
    const loc = accident.location;
    const approach = buildCollisionApproachCurves(loc, accident.collisionType);
    const fireRoute = planRoadRoute('fireStationBay', 'custom', { x: loc.x, z: loc.z }, undefined, 2.05, true);
    const ambToSite = planRoadRoute('hospitalBay', 'custom', { x: loc.x, z: loc.z }, undefined, 2.05, true);
    const ambToHospital = planRoadRoute('custom', 'hospitalBay', { x: loc.x, z: loc.z }, { x: loc.x, z: loc.z }, 2.05, true);
    const towIn = planRoadRoute('towDepot', 'custom', { x: loc.x, z: loc.z }, undefined, 2.05, false);
    const towOut = planRoadRoute('custom', 'towDepot', { x: loc.x, z: loc.z }, { x: loc.x, z: loc.z }, 2.05, false);

    // Stop emergency vehicles cleanly outside the 6.7m wreck perimeter along their exact road approach lanes
    const fireStopT = Math.max(0.55, 1 - 9.2 / Math.max(fireRoute.length, 1));
    const ambStopT = Math.max(0.5, 1 - 12.6 / Math.max(ambToSite.length, 1));
    const fireParkPt = fireRoute.curve.getPointAt(fireStopT);
    const ambParkPt = ambToSite.curve.getPointAt(ambStopT);
    // Avoid overlapping if Fire Truck & Ambulance share the exact same final approach side (e.g. Zone C/D)
    if (fireParkPt.distanceTo(ambParkPt) < 6.8) {
      const adjustedAmbT = Math.max(0.4, 1 - 18.0 / Math.max(ambToSite.length, 1));
      ambParkPt.copy(ambToSite.curve.getPointAt(adjustedAmbT));
    }
    const finalAmbStopT = Math.max(
      0.4,
      ambToSite.length > 0 ? 1 - (ambParkPt.distanceTo(new THREE.Vector3(loc.x, ELEV.asphalt + 0.08, loc.z)) / ambToSite.length) : 0.78
    );

    const fireStandPos: [number, number] = [fireParkPt.x, fireParkPt.z];
    const ambStandPos: [number, number] = [ambParkPt.x, ambParkPt.z];

    // Pre-build bold curved water jet tube directly from parked Fire Truck roof nozzle to crash fire center
    const fireNozzle = new THREE.Vector3(fireStandPos[0], ELEV.asphalt + 2.45, fireStandPos[1]);
    const crashPt = new THREE.Vector3(loc.x, ELEV.asphalt + 1.0, loc.z);
    const midPt = fireNozzle.clone().lerp(crashPt, 0.5);
    midPt.y += 3.1;
    const waterCurve = new THREE.QuadraticBezierCurve3(fireNozzle, midPt, crashPt);
    const waterGeo = new THREE.TubeGeometry(waterCurve, 20, 0.28, 8, false);

    // Clear unobstructed Follow Camera offset precomputed for the active crash site (never clips skyscrapers!)
    const clearSiteOffset = pickClearCameraOffset(loc.x, 1.8, loc.z, 24, 26);
    const clearHospitalOffset = pickClearCameraOffset(
      DEPOT_POSITIONS.hospitalBay.x,
      3.0,
      DEPOT_POSITIONS.hospitalBay.z - 4,
      18,
      24
    );

    // Return Ambulance curve starts seamlessly from its parked road spot -> returns via Dijkstra road graph to Hospital Bay
    const returnPts: THREE.Vector3[] = [ambParkPt.clone()];
    for (let i = 1; i <= 40; i++) {
      const u = i / 40;
      const p = ambToHospital.curve.getPointAt(u);
      // Skip initial points still overlapping the crash center before heading onto the return lane
      if (i < 5 && p.distanceTo(ambParkPt) < 4.5) continue;
      returnPts.push(p);
    }
    const ambReturnCurve = new THREE.CatmullRomCurve3(returnPts, false, 'centripetal', 0.25);
    ambReturnCurve.arcLengthDivisions = 400;

    const fireRouteGeo = new THREE.TubeGeometry(fireRoute.curve, 64, 0.28, 6, false);
    const ambRouteGeo = new THREE.TubeGeometry(ambToSite.curve, 64, 0.28, 6, false);
    const ambReturnGeo = new THREE.TubeGeometry(ambReturnCurve, 64, 0.28, 6, false);

    return {
      approach: {
        ...approach,
        fireStandPos,
        ambStandPos,
      },
      fireRoute,
      fireStopT,
      ambToSite,
      ambStopT: Math.min(ambStopT, finalAmbStopT),
      ambToHospital: {
        curve: ambReturnCurve,
        length: ambReturnCurve.getLength(),
        junctionIds: ambToHospital.junctionIds,
      },
      towIn,
      towOut,
      waterGeo,
      fireRouteGeo,
      ambRouteGeo,
      ambReturnGeo,
      clearSiteOffset,
      clearHospitalOffset,
    };
  }, [accident.runCount, accident.location, accident.collisionType]);

  // Dispose procedural tube geometries cleanly
  useEffect(() => {
    return () => {
      plan.waterGeo.dispose();
      plan.fireRouteGeo.dispose();
      plan.ambRouteGeo.dispose();
      plan.ambReturnGeo.dispose();
    };
  }, [plan]);

  // Reset all runtime progress strictly on start / clear / run change
  useEffect(() => {
    timerRef.current = 0;
    stageTimeRef.current = 0;
    firedImpactAudioRef.current = false;
    firedSignalsRef.current.clear();
    approachProgRef.current = 0;
    fireProgRef.current = 0;
    ambProgRef.current = 0;
    ambReturnProgRef.current = 0;
    towProgRef.current = 0;
    towLeaveProgRef.current = 0;
    if (towLoadedRef.current) towLoadedRef.current.visible = false;

    if (!accident.active) {
      accidentBridge.reset();
      audioEngine.stopEmergencySiren();
    } else {
      accidentBridge.cameraFocusPos.set(accident.location.x, 1.8, accident.location.z);
      accidentBridge.cameraOffset.copy(plan.clearSiteOffset);
    }
  }, [accident.active, accident.runCount, accident.location.x, accident.location.z, plan.clearSiteOffset]);

  const placeOnCurve = (
    grp: THREE.Group | null,
    curve: THREE.CatmullRomCurve3,
    t: number
  ) => {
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

  useFrame(({ clock }, rawDelta) => {
    const eStore = useEventStore.getState();
    const acc = eStore.accident;
    if (!acc.active) return;

    const env = useEnvironmentStore.getState();
    const delta = env.isPlaying ? Math.min(rawDelta, 0.05) * env.simulationSpeed : 0;
    const realT = clock.getElapsedTime();
    timerRef.current += delta;
    stageTimeRef.current += delta;

    const cx = acc.location.x;
    const cz = acc.location.z;
    const cy = ELEV.asphalt + 0.08;
    const carALen = plan.approach.carA.getLength();
    const carBLen = plan.approach.carB.getLength();

    // Update strobe light bars whenever emergency units are visible
    const emgActive =
      acc.phase === 'dispatched' ||
      acc.phase === 'extinguishing' ||
      acc.phase === 'rescuing' ||
      acc.phase === 'transporting' ||
      acc.phase === 'unloading' ||
      acc.phase === 'towing';
    if (emgActive) {
      flashEmergencyBar(fireLightsRef.current, realT);
      flashEmergencyBar(ambLightsRef.current, realT);
    }

    // ------------------------------------------------------------------
    // STAGE 1: APPROACHING (two cars drive along valid roads to collide)
    // ------------------------------------------------------------------
    if (acc.phase === 'approaching') {
      const maxLen = Math.max(carALen, carBLen, 1);
      approachProgRef.current = Math.min(1, approachProgRef.current + (CAR_SPEED * delta) / maxLen);
      const p = approachProgRef.current;

      placeOnCurve(carARef.current, plan.approach.carA, p);
      placeOnCurve(carBRef.current, plan.approach.carB, p);

      // Camera frames the approaching collision point cleanly without hitting buildings
      accidentBridge.cameraFocusPos.set(cx, 1.8, cz);
      accidentBridge.cameraOffset.copy(plan.clearSiteOffset);

      // Keep nearby traffic holding right before impact so innocent cars aren't inside the crash
      if (p > 0.65) {
        accidentBridge.blockActive = true;
        accidentBridge.blockX = cx;
        accidentBridge.blockZ = cz;
        accidentBridge.blockRadius = 15;
      }

      if (p >= 1) {
        stageTimeRef.current = 0;
        eStore.setAccidentPhase(
          'impact',
          `IMPACT! ${acc.collisionType === 'head-on' ? 'Head-On' : 'Side Impact'} crash at ${acc.location.label}`,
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
      accidentBridge.blockRadius = 17;

      const t = stageTimeRef.current;
      const damp = Math.exp(-t * 3.8);
      // Wrecked resting recoil pose
      if (carARef.current) {
        plan.approach.carA.getPointAt(1, tmpPos);
        carARef.current.position.set(
          tmpPos.x - plan.approach.skidDirA[0] * (1 - damp) * 0.6,
          cy + Math.abs(Math.sin(t * 14)) * damp * 0.45,
          tmpPos.z - plan.approach.skidDirA[1] * (1 - damp) * 0.6
        );
        carARef.current.rotation.y += delta * damp * 1.45;
      }
      if (carBRef.current) {
        plan.approach.carB.getPointAt(1, tmpPos);
        carBRef.current.position.set(
          tmpPos.x - plan.approach.skidDirB[0] * (1 - damp) * 0.6,
          cy + Math.abs(Math.sin(t * 12 + 1)) * damp * 0.4,
          tmpPos.z - plan.approach.skidDirB[1] * (1 - damp) * 0.6
        );
        carBRef.current.rotation.y -= delta * damp * 1.65;
      }

      // Flying debris shards
      if (debrisGroupRef.current) {
        debrisGroupRef.current.children.forEach((child, i) => {
          const dv = DEBRIS_VECTORS[i];
          const grav = 9.8;
          const flyY = Math.max(0.12, 0.7 + dv.vy * t - 0.5 * grav * t * t);
          const settleT = Math.min(t, 0.95);
          child.position.set(dv.vx * settleT * 0.55, flyY, dv.vz * settleT * 0.55);
          child.rotation.set(t * dv.rot, t * dv.rot * 0.7, 0);
        });
      }

      accidentBridge.cameraFocusPos.set(cx, 1.8, cz);
      accidentBridge.cameraOffset.copy(plan.clearSiteOffset);

      if (t >= 2.0) {
        stageTimeRef.current = 0;
        eStore.setAccidentPhase(
          'burning',
          `Fire & smoke spreading at ${acc.location.label} · Alerting Fire & EMS`
        );
      }
      return;
    }

    // Helper: animate flames & smoke while active
    const animateFireAndSmoke = (fireScale: number) => {
      if (fireGroupRef.current) {
        fireGroupRef.current.visible = fireScale > 0.04;
        fireGroupRef.current.children.forEach((child, i) => {
          const flicker = 0.78 + Math.sin(realT * 15 + i * 2.1) * 0.28;
          child.scale.set(fireScale * (0.85 + (i % 2) * 0.25), fireScale * flicker * 1.45, fireScale * 0.9);
          child.position.y = 0.55 + fireScale * (0.55 + (i % 3) * 0.25);
        });
      }
      if (fireLightGlowRef.current) {
        fireLightGlowRef.current.intensity = fireScale > 0.04 ? (14 + Math.sin(realT * 18) * 5) * fireScale : 0;
      }
      if (smokeGroupRef.current) {
        smokeGroupRef.current.children.forEach((child, i) => {
          const ph = (realT * 0.45 + i * 0.14) % 1;
          child.position.y = 1.4 + ph * (7.5 + fireScale * 5.0);
          child.position.x = Math.sin(realT * 1.3 + i) * (0.4 + ph * 1.5);
          child.position.z = Math.cos(realT * 1.1 + i) * (0.3 + ph * 0.8);
          child.scale.setScalar(0.55 + ph * (1.2 + fireScale * 1.2));
          const mat = (child as THREE.Mesh).material as THREE.MeshBasicMaterial;
          mat.opacity = (1 - ph) * (0.14 + fireScale * 0.28);
        });
      }
    };

    // ------------------------------------------------------------------
    // STAGE 3: BURNING (~2.2s before dispatch rolls out)
    // ------------------------------------------------------------------
    if (acc.phase === 'burning') {
      const fireRamp = Math.min(1, stageTimeRef.current / 1.4);
      animateFireAndSmoke(fireRamp);
      accidentBridge.cameraFocusPos.set(cx, 2.2, cz);
      accidentBridge.cameraOffset.copy(plan.clearSiteOffset);

      if (stageTimeRef.current >= 2.4) {
        stageTimeRef.current = 0;
        firedSignalsRef.current.clear();
        eStore.setAccidentPhase(
          'dispatched',
          `Fire Truck & Ambulance dispatched via road graph to ${acc.location.label}`,
          { dispatched: true }
        );
      }
      return;
    }

    // ------------------------------------------------------------------
    // STAGE 4: DISPATCHED (Fire Truck & Ambulance drive from depots!)
    // ------------------------------------------------------------------
    if (acc.phase === 'dispatched') {
      animateFireAndSmoke(1.0);
      fireProgRef.current = Math.min(plan.fireStopT, fireProgRef.current + (FIRE_SPEED * delta) / Math.max(1, plan.fireRoute.length));
      ambProgRef.current = Math.min(plan.ambStopT, ambProgRef.current + (AMB_SPEED * delta) / Math.max(1, plan.ambToSite.length));

      placeOnCurve(fireTruckRef.current, plan.fireRoute.curve, fireProgRef.current);
      plan.fireRoute.curve.getPointAt(fireProgRef.current, tmpPos);
      plan.fireRoute.curve.getTangentAt(fireProgRef.current, tmpTan);
      triggerGreenWaveFor(tmpPos, tmpTan, plan.fireRoute.junctionIds, 'fire');

      placeOnCurve(ambRef.current, plan.ambToSite.curve, ambProgRef.current);
      plan.ambToSite.curve.getPointAt(ambProgRef.current, tmpPos);
      plan.ambToSite.curve.getTangentAt(ambProgRef.current, tmpTan);
      triggerGreenWaveFor(tmpPos, tmpTan, plan.ambToSite.junctionIds, 'amb');

      // Camera glides smoothly on an unobstructed high view between Fire Truck & crash site
      if (fireTruckRef.current && fireProgRef.current < plan.fireStopT * 0.85) {
        accidentBridge.cameraFocusPos.lerp(fireTruckRef.current.position, 1 - Math.exp(-delta * 4));
        accidentBridge.cameraOffset.copy(plan.clearSiteOffset);
      } else {
        accidentBridge.cameraFocusPos.set(cx, 2.0, cz);
        accidentBridge.cameraOffset.copy(plan.clearSiteOffset);
      }

      if (fireProgRef.current >= plan.fireStopT && ambProgRef.current >= plan.ambStopT) {
        stageTimeRef.current = 0;
        eStore.setAccidentPhase(
          'extinguishing',
          `Fire Brigade spraying water · Ambulance standing by at ${acc.location.label}`
        );
      }
      return;
    }

    // ------------------------------------------------------------------
    // STAGE 5: EXTINGUISHING (bold water jet arc shrinks fire to 0!)
    // ------------------------------------------------------------------
    if (acc.phase === 'extinguishing') {
      const p = Math.min(1, stageTimeRef.current / 6.2);
      animateFireAndSmoke(Math.max(0, 1 - p));

      placeOnCurve(fireTruckRef.current, plan.fireRoute.curve, plan.fireStopT);
      // Park Ambulance with REAR doors oriented toward the crash site for realistic stretcher loading!
      if (ambRef.current) {
        ambRef.current.position.set(plan.approach.ambStandPos[0], cy, plan.approach.ambStandPos[1]);
        const awayX = plan.approach.ambStandPos[0] + (plan.approach.ambStandPos[0] - cx);
        const awayZ = plan.approach.ambStandPos[1] + (plan.approach.ambStandPos[1] - cz);
        ambRef.current.lookAt(awayX, cy, awayZ);
      }

      if (waterJetRef.current) {
        waterJetRef.current.visible = p < 0.98;
        // Pulsing high-visibility water droplets along arc
        waterStart.set(plan.approach.fireStandPos[0], cy + 2.45, plan.approach.fireStandPos[1]);
        waterEnd.set(cx, cy + 0.9, cz);
        waterMid.copy(waterStart).lerp(waterEnd, 0.5);
        waterMid.y += 3.1;
        waterJetRef.current.children.forEach((c, idx) => {
          if (idx === 0) return; // Tube mesh is child 0
          const dp = (realT * 2.6 + idx * 0.14) % 1;
          const omt = 1 - dp;
          c.position.set(
            omt * omt * waterStart.x + 2 * omt * dp * waterMid.x + dp * dp * waterEnd.x,
            omt * omt * waterStart.y + 2 * omt * dp * waterMid.y + dp * dp * waterEnd.y,
            omt * omt * waterStart.z + 2 * omt * dp * waterMid.z + dp * dp * waterEnd.z
          );
        });
      }

      // Position firefighters stepping up between truck and fire
      const fAlpha = Math.min(1, stageTimeRef.current / 1.1);
      if (ff1Ref.current) {
        ff1Ref.current.position.set(
          THREE.MathUtils.lerp(plan.approach.fireStandPos[0], cx - 3.6, fAlpha * 0.72),
          cy,
          THREE.MathUtils.lerp(plan.approach.fireStandPos[1], cz + 1.8, fAlpha * 0.72)
        );
        ff1Ref.current.lookAt(cx, cy, cz);
      }
      if (ff2Ref.current) {
        ff2Ref.current.position.set(
          THREE.MathUtils.lerp(plan.approach.fireStandPos[0] + 1.2, cx - 2.2, fAlpha * 0.68),
          cy,
          THREE.MathUtils.lerp(plan.approach.fireStandPos[1] - 0.8, cz + 2.8, fAlpha * 0.68)
        );
        ff2Ref.current.lookAt(cx, cy, cz);
      }

      accidentBridge.cameraFocusPos.set(cx, 1.8, cz);
      accidentBridge.cameraOffset.copy(plan.clearSiteOffset);

      if (p >= 1) {
        if (waterJetRef.current) waterJetRef.current.visible = false;
        stageTimeRef.current = 0;
        eStore.setAccidentPhase(
          'rescuing',
          `Fire out! Firefighters & paramedics loading injured patients onto stretchers`,
          { fireOut: true }
        );
      }
      return;
    }

    // ------------------------------------------------------------------
    // STAGE 6: RESCUING (patients carried on stretchers to Ambulance REAR doors!)
    // ------------------------------------------------------------------
    if (acc.phase === 'rescuing') {
      animateFireAndSmoke(0);
      const p = Math.min(1, stageTimeRef.current / 5.8);
      const loadAlpha = THREE.MathUtils.clamp((p - 0.25) / 0.68, 0, 1);

      const ax = plan.approach.ambStandPos[0];
      const az = plan.approach.ambStandPos[1];
      // Ensure ambulance rear doors point cleanly toward the crash site
      if (ambRef.current) {
        ambRef.current.position.set(ax, cy, az);
        ambRef.current.lookAt(ax + (ax - cx), cy, az + (az - cz));
      }
      // Rear doorway sits 2.8m toward the crash site from Ambulance center!
      const dx = cx - ax;
      const dz = cz - az;
      const dLen = Math.hypot(dx, dz) || 1;
      const rearX = ax + (dx / dLen) * 2.8;
      const rearZ = az + (dz / dLen) * 2.8;

      if (stretcher1Ref.current) {
        stretcher1Ref.current.position.set(
          THREE.MathUtils.lerp(cx - 1.0, rearX - 0.45, loadAlpha),
          cy,
          THREE.MathUtils.lerp(cz + 0.5, rearZ, loadAlpha)
        );
        stretcher1Ref.current.lookAt(rearX, cy, rearZ);
      }
      if (stretcher2Ref.current) {
        const l2 = THREE.MathUtils.clamp((p - 0.38) / 0.58, 0, 1);
        stretcher2Ref.current.position.set(
          THREE.MathUtils.lerp(cx + 1.0, rearX + 0.45, l2),
          cy,
          THREE.MathUtils.lerp(cz - 0.5, rearZ, l2)
        );
        stretcher2Ref.current.lookAt(rearX, cy, rearZ);
      }

      accidentBridge.cameraFocusPos.set((cx + ax) * 0.5, 1.8, (cz + az) * 0.5);
      accidentBridge.cameraOffset.copy(plan.clearSiteOffset);

      if (p >= 1) {
        stageTimeRef.current = 0;
        firedSignalsRef.current.clear();
        if (!acc.sirenMuted) audioEngine.startEmergencySiren(false);
        eStore.setAccidentPhase(
          'transporting',
          `Patients loaded · Ambulance en route to ATLAS General Hospital`,
          { patientsRescued: true }
        );
      }
      return;
    }

    // ------------------------------------------------------------------
    // STAGE 7: TRANSPORTING (Ambulance drives patients back to Hospital)
    // ------------------------------------------------------------------
    if (acc.phase === 'transporting') {
      animateFireAndSmoke(0);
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
          `Ambulance arrived at Hospital ER Bay · Unloading patients`
        );
      }
      return;
    }

    // ------------------------------------------------------------------
    // STAGE 8: UNLOADING AT HOSPITAL ER BAY
    // ------------------------------------------------------------------
    if (acc.phase === 'unloading') {
      animateFireAndSmoke(0);
      const p = Math.min(1, stageTimeRef.current / 3.8);
      if (hospitalUnloadRef.current) {
        // Move stretchers north from ER Bay z=46.5 straight under canopy z=42.8
        hospitalUnloadRef.current.position.set(
          DEPOT_POSITIONS.hospitalBay.x,
          ELEV.asphalt + 0.08,
          THREE.MathUtils.lerp(DEPOT_POSITIONS.hospitalBay.z, DEPOT_POSITIONS.hospitalBay.z - 4.2, p)
        );
      }
      accidentBridge.cameraFocusPos.set(DEPOT_POSITIONS.hospitalBay.x, 3.0, DEPOT_POSITIONS.hospitalBay.z - 4);
      accidentBridge.cameraOffset.copy(plan.clearHospitalOffset);

      if (p >= 1) {
        stageTimeRef.current = 0;
        eStore.setAccidentPhase(
          'towing',
          `Patients safely at Hospital · Tow truck clearing wrecks from ${acc.location.label}`,
          { atHospital: true }
        );
      }
      return;
    }

    // ------------------------------------------------------------------
    // STAGE 9: TOWING WRECKS & RESTORING ROAD
    // ------------------------------------------------------------------
    if (acc.phase === 'towing') {
      animateFireAndSmoke(0);
      const half = towProgRef.current < 1;
      if (half) {
        towProgRef.current = Math.min(1, towProgRef.current + (TOW_SPEED * delta) / Math.max(1, plan.towIn.length));
        placeOnCurve(towRef.current, plan.towIn.curve, towProgRef.current);
      } else {
        // Wrecks loaded onto tow flatbed & hauled away!
        if (towLoadedRef.current) towLoadedRef.current.visible = true;
        if (carARef.current) carARef.current.visible = false;
        if (carBRef.current) carBRef.current.visible = false;
        towLeaveProgRef.current = Math.min(1, towLeaveProgRef.current + (TOW_SPEED * delta) / Math.max(1, plan.towOut.length));
        placeOnCurve(towRef.current, plan.towOut.curve, towLeaveProgRef.current);
      }

      accidentBridge.cameraFocusPos.set(cx, 2.0, cz);
      accidentBridge.cameraOffset.copy(plan.clearSiteOffset);

      if (towLeaveProgRef.current >= 1) {
        stageTimeRef.current = 0;
        accidentBridge.reset();
        eStore.setAccidentPhase(
          'cleared',
          `Wrecks towed away · Road cleared & normal traffic restored at ${acc.location.label}`,
          { roadCleared: true }
        );
      }
      return;
    }

    // ------------------------------------------------------------------
    // STAGE 10: CLEARED (brief 3.5s confirmation banner then reset)
    // ------------------------------------------------------------------
    if (acc.phase === 'cleared') {
      if (stageTimeRef.current >= 3.5) {
        eStore.clearAccident();
      }
    }
  });

  if (!accident.active) return null;

  const cx = accident.location.x;
  const cz = accident.location.z;
  const cy = ELEV.asphalt + 0.08;
  const showImpactFX = accident.phase !== 'approaching' && accident.phase !== 'cleared';
  const showWrecksOnRoad =
    accident.phase !== 'cleared' &&
    !(accident.phase === 'towing' && towProgRef.current >= 1);
  const showRescueUnits =
    accident.phase === 'dispatched' ||
    accident.phase === 'extinguishing' ||
    accident.phase === 'rescuing' ||
    accident.phase === 'transporting' ||
    accident.phase === 'unloading' ||
    accident.phase === 'towing';
  const showFirefighters = accident.phase === 'extinguishing' || accident.phase === 'rescuing';
  const showStretchers = accident.phase === 'rescuing';

  return (
    <group name="accident-simulation">
      {/* Subtle Active Route Guides during Dispatch & Return */}
      {accident.phase === 'dispatched' && (
        <>
          <mesh geometry={plan.fireRouteGeo}>
            <meshBasicMaterial color="#ef4444" transparent opacity={0.55} />
          </mesh>
          <mesh geometry={plan.ambRouteGeo}>
            <meshBasicMaterial color="#38bdf8" transparent opacity={0.55} />
          </mesh>
        </>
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

      {/* Crash Site Visual FX: Skid marks, debris, red ring, smoke, fire, cones */}
      {showImpactFX && (
        <group position={[cx, cy, cz]}>
          {/* Warning Ring */}
          <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.03, 0]}>
            <ringGeometry args={[5.8, 6.7, 32]} />
            <meshBasicMaterial color="#ef4444" transparent opacity={0.78} />
          </mesh>

          {/* Dark Tire Skid Marks behind collision point */}
          <group ref={skidGroupRef}>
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
                  <planeGeometry args={[0.32, 7.5]} />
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
                  <planeGeometry args={[0.32, 7.5]} />
                  <meshBasicMaterial color="#0f172a" transparent opacity={0.85} />
                </mesh>
              </React.Fragment>
            ))}
          </group>

          {/* Flying & Settled Debris Shards */}
          <group ref={debrisGroupRef}>
            {DEBRIS_VECTORS.map((dv, i) => (
              <mesh key={`deb-${i}`}>
                <boxGeometry args={[dv.size * 1.4, dv.size * 0.55, dv.size]} />
                <meshStandardMaterial color={dv.color} roughness={0.65} />
              </mesh>
            ))}
          </group>

          {/* Animated Flickering Fire Flames */}
          <group ref={fireGroupRef} visible={false}>
            {[
              [-0.8, 0.2],
              [0.0, 0.0],
              [0.85, -0.25],
              [0.25, 0.7],
              [-0.4, -0.6],
            ].map(([fx, fz], i) => (
              <mesh key={`fl-${i}`} position={[fx, 0.8, fz]}>
                <coneGeometry args={[0.62, 1.9, 7]} />
                <meshBasicMaterial
                  color={i % 2 === 0 ? '#f97316' : '#facc15'}
                  transparent
                  opacity={0.9}
                  depthWrite={false}
                />
              </mesh>
            ))}
          </group>
          <pointLight ref={fireLightGlowRef} position={[0, 2.5, 0]} color="#fb923c" intensity={0} distance={24} decay={2} />

          {/* Rising Layered Smoke Plume */}
          <group ref={smokeGroupRef}>
            {Array.from({ length: 8 }).map((_, i) => (
              <mesh key={`smk-${i}`}>
                <sphereGeometry args={[1.05, 8, 8]} />
                <meshBasicMaterial color="#475569" transparent opacity={0} depthWrite={false} />
              </mesh>
            ))}
          </group>

          {/* Safety Perimeter Cones */}
          <group ref={conesRef}>
            {[
              [-6.5, 4.2],
              [6.5, 4.2],
              [-6.5, -4.2],
              [6.5, -4.2],
              [0, 6.8],
              [0, -6.8],
            ].map(([ox, oz], i) => (
              <mesh key={`acn-${i}`} position={[ox, 0.48, oz]} material={shared.orangeCone}>
                <coneGeometry args={[0.32, 0.95, 8]} />
              </mesh>
            ))}
          </group>
        </group>
      )}

      {/* Fire Truck (dispatched from Fire Station 01 along road graph) */}
      {showRescueUnits && (
        <group ref={fireTruckRef}>
          <ProceduralVehicleModel
            category="fire"
            color="#dc2626"
            onLightsRef={(r) => {
              fireLightsRef.current = r;
            }}
          />
        </group>
      )}

      {/* Ambulance (dispatched from Hospital ER Bay & returns with patients) */}
      {showRescueUnits && (
        <group ref={ambRef}>
          <ProceduralVehicleModel
            category="ambulance"
            color="#f8fafc"
            onLightsRef={(r) => {
              ambLightsRef.current = r;
            }}
          />
        </group>
      )}

      {/* High-Visibility Curved Water Jet Arc & Animated Splash Droplets */}
      <group ref={waterJetRef} visible={accident.phase === 'extinguishing'}>
        <mesh geometry={plan.waterGeo}>
          <meshBasicMaterial color="#38bdf8" transparent opacity={0.88} depthWrite={false} />
        </mesh>
        {Array.from({ length: 8 }).map((_, i) => (
          <mesh key={`wd-${i}`}>
            <sphereGeometry args={[0.34, 6, 6]} />
            <meshBasicMaterial color="#f0f9ff" transparent opacity={0.95} depthWrite={false} />
          </mesh>
        ))}
      </group>

      {/* Firefighters working beside the Fire Truck */}
      <group ref={crewGroupRef} visible={showFirefighters}>
        <group ref={ff1Ref}>
          <CrewFigure suitColor="#991b1b" vestColor="#facc15" helmetColor="#facc15" />
        </group>
        <group ref={ff2Ref}>
          <CrewFigure suitColor="#991b1b" vestColor="#facc15" helmetColor="#facc15" />
        </group>
      </group>

      {/* Paramedics & Wheeled Stretchers loading injured patients */}
      <group ref={paramedicGroupRef} visible={showStretchers}>
        <group ref={stretcher1Ref}>
          <StretcherUnit />
          <group position={[0, 0, 1.3]}>
            <CrewFigure suitColor="#f1f5f9" vestColor="#0ea5e9" helmetColor="#0284c7" />
          </group>
        </group>
        <group ref={stretcher2Ref}>
          <StretcherUnit />
          <group position={[0, 0, 1.3]}>
            <CrewFigure suitColor="#f1f5f9" vestColor="#0ea5e9" helmetColor="#0284c7" />
          </group>
        </group>
      </group>

      {/* Hospital Unloading Stretchers rolling into ER Canopy */}
      {accident.phase === 'unloading' && (
        <group ref={hospitalUnloadRef} position={[DEPOT_POSITIONS.hospitalBay.x, cy, DEPOT_POSITIONS.hospitalBay.z]}>
          <group position={[-0.95, 0, 0]}>
            <StretcherUnit />
          </group>
          <group position={[0.95, 0, 0]}>
            <StretcherUnit />
          </group>
        </group>
      )}

      {/* Flatbed Tow Truck removing both wrecks */}
      {accident.phase === 'towing' && (
        <group ref={towRef}>
          <TowTruckModel carryingWrecksRef={towLoadedRef} />
        </group>
      )}
    </group>
  );
};
