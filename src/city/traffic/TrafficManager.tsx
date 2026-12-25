import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { AdaptiveSignalController } from '../../sim/traffic/AdaptiveSignalController';
import { getCityLaneRoutes, getSignedCurvatureAt, LaneRoute } from '../../sim/traffic/LaneGraph';
import {
  CongestionLevel,
  JunctionId,
  TrafficDensityLevel,
  VEHICLE_SPECS,
  VehicleCategory,
} from '../../sim/traffic/TrafficTypes';
import { useTrafficStore } from '../../store/trafficStore';
import { useAtlasStore } from '../../store/atlasStore';
import { useEnvironmentStore } from '../../store/environmentStore';
import { computeDayNightState } from '../../environment/dayNight/dayNightCycle';
import { ProceduralVehicleModel, VehicleLightRefs } from './VehicleModels';
import { cctvBridge } from '../cctv/cctvBridge';
import { accidentBridge } from '../../sim/accident/accidentBridge';
import { flyoverDebugBridge } from '../../sim/traffic/flyoverDebugBridge';
import { Html } from '@react-three/drei';
import {
  computeCrossRouteClearance,
  isBlockedByStaticObstacle,
  isPedestrianBlockingForward,
  VehiclePoseSnapshot,
} from '../../sim/physics/CollisionWorld';

interface VehicleAgent {
  id: string;
  category: VehicleCategory;
  color: string;
  route: LaneRoute;
  t: number; // progress along spline [0..1]
  speed: number; // current world units/sec
  targetSpeed: number;
  waitTimeSec: number;
  isBraking: boolean;
  isTurning: boolean;
  isEmergencyActive: boolean;
  stopReason: string;
}

/** Single centralized active vehicle cap across the expanded 4-lane city simulation */
export const MAX_ACTIVE_VEHICLES = 44;
/** Explicit cap on simultaneous Flyover Skyway vehicles (prevents ramp/deck saturation!) */
export const MAX_FLYOVER_VEHICLES = 12;

const DENSITY_COUNTS: Record<TrafficDensityLevel, number> = {
  low: Math.min(20, MAX_ACTIVE_VEHICLES),
  normal: Math.min(36, MAX_ACTIVE_VEHICLES),
  rush: MAX_ACTIVE_VEHICLES,
};

const PALETTE = ['#cbd5e1', '#38bdf8', '#e11d48', '#2563eb', '#e2e8f0', '#64748b', '#0d9488', '#d97706', '#f8fafc'];

const CATEGORY_MIX: VehicleCategory[] = [
  'sedan',
  'suv',
  'hatchback',
  'taxi',
  'motorbike',
  'van',
  'truck',
  'bus',
  'sedan',
  'suv',
  'hatchback',
  'taxi',
];

/**
 * ATLAS Intelligent Traffic Simulation Engine
 * - Right-hand connected lane graph covering J1–J4 & Elevated Flyover Skyway
 * - All 11 procedural vehicle categories
 * - Real spacing/collision avoidance + neat queue formation
 * - Strict signal compliance (Red/Yellow/Green + All-Red safety clearance)
 * - Adaptive & Fixed signal intelligence + safe Manual Force Green
 * - Emergency vehicle dispatch (Ambulance / Police / Fire Truck)
 * - Zero per-frame React re-renders; throttled telemetry published to Zustand for Step 4!
 */
export const TrafficManager: React.FC = () => {
  const densityLevel = useTrafficStore((s) => s.densityLevel);
  const emergencyDispatch = useTrafficStore((s) => s.emergencyDispatch);
  const flyoverDebug = useTrafficStore((s) => s.flyoverDebug);
  const resolvedQuality = useEnvironmentStore((s) => s.resolvedQuality);

  const routes = useMemo(() => getCityLaneRoutes(), []);
  const controller = useMemo(() => new AdaptiveSignalController(), []);

  const groupRefs = useRef<(THREE.Group | null)[]>([]);
  const lightRefs = useRef<(VehicleLightRefs | null)[]>([]);
  const lastTelemetryRef = useRef(0);
  const lastForceSeqRef = useRef(0);
  const lastEmergSeqRef = useRef(0);

  // Build deterministic collision-free initial fleet sized to current density & quality tier
  const agents = useMemo<VehicleAgent[]>(() => {
    const qualityCap = resolvedQuality === 'low' ? 16 : resolvedQuality === 'medium' ? 28 : MAX_ACTIVE_VEHICLES;
    const desired = Math.min(DENSITY_COUNTS[densityLevel], qualityCap);
    const list: VehicleAgent[] = [];

    // Guaranteed baseline presence of emergency vehicles (matched by route ID after 4-lane expansion!)
    const medRoute = routes.find((r) => r.id === 'medical-loop') ?? routes[0];
    const grandCWRoute = routes.find((r) => r.id === 'grand-cw') ?? routes[0];
    const grandCCWRoute = routes.find((r) => r.id === 'grand-ccw') ?? routes[0];
    list.push({
      id: 'em-amb-1',
      category: 'ambulance',
      color: '#f8fafc',
      route: medRoute,
      t: 0.14,
      speed: 8,
      targetSpeed: VEHICLE_SPECS.ambulance.maxSpeed,
      waitTimeSec: 0,
      isBraking: false,
      isTurning: false,
      isEmergencyActive: false,
      stopReason: 'OK',
    });
    list.push({
      id: 'em-pol-1',
      category: 'police',
      color: '#0f172a',
      route: grandCWRoute,
      t: 0.35,
      speed: 8,
      targetSpeed: VEHICLE_SPECS.police.maxSpeed,
      waitTimeSec: 0,
      isBraking: false,
      isTurning: false,
      isEmergencyActive: false,
      stopReason: 'OK',
    });
    list.push({
      id: 'em-fire-1',
      category: 'fire',
      color: '#dc2626',
      route: grandCCWRoute,
      t: 0.58,
      speed: 7,
      targetSpeed: VEHICLE_SPECS.fire.maxSpeed,
      waitTimeSec: 0,
      isBraking: false,
      isTurning: false,
      isEmergencyActive: false,
      stopReason: 'OK',
    });

    // Distribute remaining fleet evenly across ALL routes, capping flyover traffic at MAX_FLYOVER_VEHICLES
    // and enforcing generous initial spacing (>= 22m) so zero vehicles spawn on top of each other!
    const routeCounts = new Array(routes.length).fill(0);
    let flyoverSpawned = 0;
    const nonFlyoverRoutes = routes.filter((r) => !r.id.startsWith('skyway-'));
    for (let i = list.length; i < desired; i++) {
      let rIdx = i % routes.length;
      let route = routes[rIdx];
      if (route.id.startsWith('skyway-') && flyoverSpawned >= MAX_FLYOVER_VEHICLES) {
        route = nonFlyoverRoutes[i % nonFlyoverRoutes.length];
        rIdx = routes.indexOf(route);
      }
      if (route.id.startsWith('skyway-')) flyoverSpawned += 1;

      const slot = routeCounts[rIdx]++;
      const perRouteApprox = Math.max(3, Math.ceil(desired / routes.length) + 1);
      const t = ((slot + 0.18 + (rIdx % 3) * 0.08) / perRouteApprox) % 0.92;
      const cat = route.isElevated
        ? (['sedan', 'suv', 'hatchback', 'taxi', 'van'][i % 5] as VehicleCategory)
        : CATEGORY_MIX[i % CATEGORY_MIX.length];

      list.push({
        id: `veh-${densityLevel}-${i}`,
        category: cat,
        color: PALETTE[i % PALETTE.length],
        route,
        t,
        speed: VEHICLE_SPECS[cat].maxSpeed * 0.65,
        targetSpeed: VEHICLE_SPECS[cat].maxSpeed * (0.88 + ((i * 13) % 24) / 100),
        waitTimeSec: 0,
        isBraking: false,
        isTurning: false,
        isEmergencyActive: false,
        stopReason: 'OK',
      });
    }
    return list;
  }, [densityLevel, resolvedQuality, routes]);

  // Activate requested emergency vehicle cleanly when user clicks dashboard button
  useEffect(() => {
    if (!emergencyDispatch || emergencyDispatch.seq === lastEmergSeqRef.current) return;
    lastEmergSeqRef.current = emergencyDispatch.seq;
    const match = agents.find((a) => a.category === emergencyDispatch.category);
    if (match) {
      match.isEmergencyActive = true;
      match.targetSpeed = VEHICLE_SPECS[match.category].maxSpeed * 1.1;
    }
  }, [emergencyDispatch, agents]);

  const tmpPos = useMemo(() => new THREE.Vector3(), []);
  const tmpTan = useMemo(() => new THREE.Vector3(), []);
  const tmpLook = useMemo(() => new THREE.Vector3(), []);
  const tmpNextTan = useMemo(() => new THREE.Vector3(), []);
  const tmpMat = useMemo(() => new THREE.Matrix4(), []);
  const tmpQuat = useMemo(() => new THREE.Quaternion(), []);
  const tmpUp = useMemo(() => new THREE.Vector3(0, 1, 0), []);
  const snapshotsRef = useRef<VehiclePoseSnapshot[]>([]);
  const routeMapRef = useRef<Map<string, VehicleAgent[]>>(new Map());
  const trackedPoolRef = useRef<{ id: string; label: 'VEH' | 'EMG'; category: VehicleCategory; position: THREE.Vector3 }[]>([]);
  const accumulatorRef = useRef(0);
  const FIXED_DT = 1 / 60;

  useFrame(({ clock }, rawDelta) => {
    const env = useEnvironmentStore.getState();
    const tStore = useTrafficStore.getState();
    const realTime = clock.getElapsedTime();
    const dn = computeDayNightState(env.cityTimeHours);

    // Fixed-timestep sub-stepping keeps collision checks deterministic across FPS fluctuations
    const clampedRaw = Math.min(rawDelta, 0.05);
    accumulatorRef.current = env.isPlaying ? Math.min(accumulatorRef.current + clampedRaw * env.simulationSpeed, FIXED_DT * 3) : 0;
    const steps: number[] = [];
    if (env.isPlaying) {
      while (accumulatorRef.current >= FIXED_DT) {
        steps.push(FIXED_DT);
        accumulatorRef.current -= FIXED_DT;
      }
      if (steps.length === 0) steps.push(clampedRaw * env.simulationSpeed);
    } else {
      steps.push(0);
    }
    const delta = steps.reduce((acc, s) => acc + s, 0);

    // Handle safe manual Force Green request from dashboard
    if (tStore.manualForceRequest && tStore.manualForceRequest.seq !== lastForceSeqRef.current) {
      lastForceSeqRef.current = tStore.manualForceRequest.seq;
      controller.requestForceGreen(tStore.manualForceRequest.junctionId, tStore.manualForceRequest.axis);
    }

    // 1. Pre-sample world-space poses for ALL vehicles (reusable buffer — zero GC churn!)
    const snapshots = snapshotsRef.current;
    snapshots.length = agents.length;
    const queues: Record<JunctionId, { ns: number; ew: number }> = {
      J1: { ns: 0, ew: 0 },
      J2: { ns: 0, ew: 0 },
      J3: { ns: 0, ew: 0 },
      J4: { ns: 0, ew: 0 },
    };
    const priorityClear: Record<JunctionId, boolean> = {
      J1: true,
      J2: true,
      J3: true,
      J4: true,
    };

    const routeMap = routeMapRef.current;
    routeMap.forEach((arr) => {
      arr.length = 0;
    });
    for (let i = 0; i < agents.length; i++) {
      const a = agents[i];
      const spec = VEHICLE_SPECS[a.category];
      let bucket = routeMap.get(a.route.id);
      if (!bucket) {
        bucket = [];
        routeMap.set(a.route.id, bucket);
      }
      bucket.push(a);

      a.route.curve.getPointAt(THREE.MathUtils.clamp(a.t, 0, 1), tmpPos);
      a.route.curve.getTangentAt(THREE.MathUtils.clamp(a.t, 0, 1), tmpTan);
      const horizLen = Math.hypot(tmpTan.x, tmpTan.z) || 1;
      const existingSnap = snapshots[i];
      if (existingSnap) {
        existingSnap.index = i;
        existingSnap.id = a.id;
        existingSnap.x = tmpPos.x;
        existingSnap.y = tmpPos.y;
        existingSnap.z = tmpPos.z;
        existingSnap.fx = tmpTan.x / horizLen;
        existingSnap.fz = tmpTan.z / horizLen;
        existingSnap.length = spec.length;
        existingSnap.width = spec.width;
        existingSnap.speed = a.speed;
        existingSnap.routeId = a.route.id;
        existingSnap.isEmergency = a.isEmergencyActive;
      } else {
        snapshots[i] = {
          index: i,
          id: a.id,
          x: tmpPos.x,
          y: tmpPos.y,
          z: tmpPos.z,
          fx: tmpTan.x / horizLen,
          fz: tmpTan.z / horizLen,
          length: spec.length,
          width: spec.width,
          speed: a.speed,
          routeId: a.route.id,
          isEmergency: a.isEmergencyActive,
        };
      }

      // Check approaching junctions for queue counting & safe emergency priority
      for (const stop of a.route.stops) {
        let dt = stop.stopT - a.t;
        if (dt < 0) dt += 1;
        const dist = dt * a.route.length;
        if (dist > 0 && dist < 32 && a.speed < 2.2) {
          queues[stop.junctionId][stop.axis] += 1;
        }
        if (a.isEmergencyActive && dist > 0 && dist < 44) {
          priorityClear[stop.junctionId] = false;
          controller.requestEmergencyPriority(stop.junctionId, stop.axis);
        }
      }
    }

    // 2. Step Adaptive/Fixed signal controller strictly respecting simulation play/pause, speed & per-junction sliders
    if (delta > 0) {
      const perJunction = useAtlasStore.getState().junctionDurations;
      controller.tick(delta, tStore.signalMode, tStore.fixedGreenDuration, queues, priorityClear, perJunction);
    }

    // 3. Update every vehicle with cross-route collision avoidance, pedestrian yield & static-obstacle guard
    let speedSum = 0;
    let totalQueued = 0;
    const trackedVehicles = trackedPoolRef.current;
    trackedVehicles.length = agents.length;
    const skywayEB = routes.find((r) => r.id === 'skyway-eb');
    const skywayEBOuter = routes.find((r) => r.id === 'skyway-eb-outer');
    const skywayWB = routes.find((r) => r.id === 'skyway-wb');
    const skywayWBOuter = routes.find((r) => r.id === 'skyway-wb-outer');
    const skywayEtoS = routes.find((r) => r.id === 'skyway-e-to-s');
    const skywayStoW = routes.find((r) => r.id === 'skyway-s-to-w');

    for (let i = 0; i < agents.length; i++) {
      const a = agents[i];
      const spec = VEHICLE_SPECS[a.category];
      const snap = snapshots[i];
      const sameRoute = routeMap.get(a.route.id) ?? [];

      let desiredMax = a.targetSpeed;
      a.isBraking = false;
      a.stopReason = 'OK';

      // A0. Smoothly ease speed down before elevated curves and accelerate back up after exiting
      if (a.route.isElevated) {
        const aheadU = a.route.closed
          ? (a.t + 16 / a.route.length) % 1
          : Math.min(0.999, a.t + 16 / a.route.length);
        const kAhead = Math.abs(getSignedCurvatureAt(a.route.curve, aheadU));
        const kNow = Math.abs(getSignedCurvatureAt(a.route.curve, THREE.MathUtils.clamp(a.t, 0, 1)));
        const kMax = Math.max(kAhead, kNow);
        if (kMax > 0.012) {
          const ease = THREE.MathUtils.clamp(1 - (kMax - 0.012) * 14, 0.58, 1.0);
          desiredMax = Math.min(desiredMax, a.targetSpeed * ease);
        }
      }

      // A. Same-route front-to-rear car-following
      let minLeadDist = 9999;
      let leadSpeed = a.targetSpeed;
      for (let j = 0; j < sameRoute.length; j++) {
        const other = sameRoute[j];
        if (other.id === a.id) continue;
        let dt = other.t - a.t;
        if (a.route.closed && dt < 0) dt += 1;
        if (dt <= 0) continue;
        const otherSpec = VEHICLE_SPECS[other.category];
        const centerDist = dt * a.route.length;
        const gap = centerDist - (spec.length / 2 + otherSpec.length / 2);
        if (gap < minLeadDist) {
          minLeadDist = gap;
          leadSpeed = other.speed;
        }
      }

      // B. Global cross-route 3D collision avoidance (prevents ghosting at intersections!)
      const cross = computeCrossRouteClearance(snap, snapshots, spec.minGap, 14);
      if (cross.gap < minLeadDist) {
        minLeadDist = cross.gap;
        leadSpeed = cross.leadSpeed;
      }

      // Dynamic speed-aware safe following gap (length + speed scaled!)
      const safeGap = spec.minGap + a.speed * (a.route.isElevated ? 0.42 : 0.48);
      if (minLeadDist < safeGap || cross.mustYield) {
        desiredMax = 0;
        a.isBraking = true;
        a.stopReason = cross.mustYield ? 'CROSS_YIELD' : 'FOLLOW_GAP';
      } else if (minLeadDist < safeGap + 11) {
        const factor = (minLeadDist - safeGap) / 11;
        desiredMax = Math.min(desiredMax, Math.max(leadSpeed * 0.9, a.targetSpeed * factor));
        if (a.speed > desiredMax + 0.8) a.isBraking = true;
        a.stopReason = 'FOLLOW_SLOW';
      }

      // Stateless, deadlock-free ramp merge/diverge yield (replaces leaky global mergeLockIdRef!).
      // Opposing Eastbound lanes (skyway-eb/eb-outer) are 100% unobstructed!
      if (a.route.id === 'skyway-s-to-w' && snap.x > -10 && snap.x < 10 && snap.z > 7.5 && snap.z < 16.0) {
        const wbBlocker = snapshots.some((o, idx) => {
          const oa = agents[idx];
          if (!oa || oa.id === a.id || (oa.route.id !== 'skyway-wb' && oa.route.id !== 'skyway-wb-outer')) return false;
          if (Math.abs(o.y - snap.y) > 2.2) return false;
          return o.x > -24 && o.x < 14 && o.z > 0.5 && o.z < 6.4 && o.speed > 0.5;
        });
        if (wbBlocker && a.waitTimeSec < 4.5) {
          desiredMax = 0;
          a.isBraking = true;
          a.stopReason = 'MERGE_YIELD';
        }
      } else if (a.route.id === 'skyway-e-to-s' && snap.x > 14 && snap.x < 34 && snap.z > 1.5 && snap.z < 3.4) {
        const outerBlocker = snapshots.some((o, idx) => {
          const oa = agents[idx];
          if (!oa || oa.id === a.id || oa.route.id !== 'skyway-wb-outer') return false;
          if (Math.abs(o.y - snap.y) > 2.2) return false;
          return o.x > 6 && o.x < 30 && Math.hypot(o.x - snap.x, o.z - snap.z) < 11;
        });
        if (outerBlocker && a.waitTimeSec < 4.5) {
          desiredMax = 0;
          a.isBraking = true;
          a.stopReason = 'EXIT_YIELD';
        }
      }

      // C. Pedestrian-in-forward-cone safety brake (ground vehicles yield to crossing humans!)
      if (!a.route.isElevated && isPedestrianBlockingForward(snap, cctvBridge.pedestrians, 5.4)) {
        desiredMax = 0;
        a.isBraking = true;
      }

      // C2. Active Accident Exclusion Zone — nearby normal traffic stops cleanly before crash site!
      if (!a.route.isElevated && accidentBridge.blockActive) {
        const dx = accidentBridge.blockX - snap.x;
        const dz = accidentBridge.blockZ - snap.z;
        const dist = Math.hypot(dx, dz);
        const fwdDot = dx * snap.fx + dz * snap.fz;
        if (dist < accidentBridge.blockRadius + spec.length * 0.5 && fwdDot > -1) {
          desiredMax = 0;
          a.isBraking = true;
        }
      }

      // D. Traffic Signal Compliance at J1, J2, J3, J4 (strictly ground-level only — zero signals on flyover!)
      if (!a.route.isElevated) {
        for (const stop of a.route.stops) {
          let dt = stop.stopT - a.t;
          if (dt < 0) dt += 1;
          const distToStop = dt * a.route.length - spec.length * 0.5;
          if (distToStop < -1 || distToStop > 26) continue;

          const sigState = controller.getAxisState(stop.junctionId, stop.axis);
          if (sigState === 'red') {
            if (distToStop <= 2.2) {
              desiredMax = 0;
              a.isBraking = true;
              a.stopReason = `SIGNAL:${stop.junctionId}`;
            } else {
              const safeSpeed = Math.sqrt(Math.max(0, 2 * spec.decel * 0.55 * (distToStop - 1.2)));
              desiredMax = Math.min(desiredMax, safeSpeed);
              a.isBraking = true;
            }
          } else if (sigState === 'yellow' && distToStop > 5.5) {
            const safeSpeed = Math.sqrt(Math.max(0, 2 * spec.decel * 0.65 * (distToStop - 1.0)));
            desiredMax = Math.min(desiredMax, safeSpeed);
            a.isBraking = true;
          }
        }
      }

      // Anti-deadlock release: if a ground vehicle sits yielded inside the middle of a junction box > 6.5s, allow cautious creep exit
      if (a.waitTimeSec > 6.5 && !a.route.isElevated) {
        const inJunctionBox =
          (Math.abs(snap.x - 64) < 8 && Math.abs(snap.z + 64) < 8) ||
          (Math.abs(snap.x + 64) < 8 && Math.abs(snap.z + 64) < 8) ||
          (Math.abs(snap.x - 64) < 8 && Math.abs(snap.z - 64) < 8) ||
          (Math.abs(snap.x + 64) < 8 && Math.abs(snap.z - 64) < 8);
        if (inJunctionBox && desiredMax === 0) {
          desiredMax = 3.2;
          a.isBraking = false;
        }
      }

      // Integrate velocity & position smoothly across substeps with static-obstacle guard
      if (delta > 0) {
        for (let st = 0; st < steps.length; st++) {
          const sdt = steps[st];
          if (a.speed < desiredMax) {
            a.speed = Math.min(desiredMax, a.speed + spec.accel * sdt);
          } else {
            a.speed = Math.max(desiredMax, a.speed - spec.decel * sdt);
          }

          if (a.speed < 0.8) a.waitTimeSec += sdt;
          else a.waitTimeSec = Math.max(0, a.waitTimeSec - sdt * 0.5);

          const nextT = a.t + (a.speed * sdt) / a.route.length;
          if (!a.route.isElevated) {
            // Permanent invariant: never step onto a building, construction site or flyover pillar
            const clampedNext = a.route.closed ? (nextT >= 1 ? nextT - 1 : nextT) : Math.min(1, nextT);
            a.route.curve.getPointAt(clampedNext, tmpPos);
            if (isBlockedByStaticObstacle(tmpPos.x, tmpPos.y, tmpPos.z, 0.25)) {
              a.speed = 0;
              a.isBraking = true;
              break;
            }
          }

          a.t = nextT;
          if (a.route.closed) {
            if (a.t >= 1) a.t -= 1;
          } else {
            // Smooth connected one-way turnarounds across ALL 6 legal Flyover Skyway lanes!
            // If primary return lane entry is occupied, fall back to an alternate free lane so exits never jam!
            if (a.t >= 0.992) {
              const preferRamp = i % 2 === 0;
              const candidates = (
                a.route.id === 'skyway-eb'
                  ? preferRamp
                    ? [skywayEtoS, skywayWB, skywayWBOuter]
                    : [skywayWB, skywayEtoS, skywayWBOuter]
                  : a.route.id === 'skyway-eb-outer'
                    ? [skywayWBOuter, skywayWB, skywayEtoS]
                    : a.route.id === 'skyway-wb'
                      ? [skywayEB, skywayEBOuter]
                      : a.route.id === 'skyway-wb-outer'
                        ? [skywayEBOuter, skywayEB]
                        : a.route.id === 'skyway-e-to-s'
                          ? [skywayStoW, skywayEB]
                          : a.route.id === 'skyway-s-to-w'
                            ? [skywayEB, skywayEBOuter]
                            : [skywayEB, skywayWB]
              ).filter((r): r is LaneRoute => Boolean(r));

              const chosen = candidates.find((cand) => {
                const startPt = cand.curve.getPointAt(0.008);
                const startTan = cand.curve.getTangentAt(0.008);
                const sLen = Math.hypot(startTan.x, startTan.z) || 1;
                const sfx = startTan.x / sLen;
                const sfz = startTan.z / sLen;
                const minDist = spec.length + spec.minGap + 5;
                return !agents.some((o, oi) => {
                  if (o.id === a.id) return false;
                  if (o.route.id === cand.id && o.t < minDist / cand.length) return true;
                  const os = snapshots[oi];
                  if (!os || Math.abs(os.y - startPt.y) > 2.2) return false;
                  // Ignore vehicles on opposing or parallel lanes — only check same-lane, same-direction traffic!
                  const dot = os.fx * sfx + os.fz * sfz;
                  if (dot < 0.5) return false;
                  const lat = Math.abs(-(os.x - startPt.x) * sfz + (os.z - startPt.z) * sfx);
                  return lat < 1.9 && Math.hypot(os.x - startPt.x, os.z - startPt.z) < minDist;
                });
              });
              if (chosen) {
                a.route = chosen;
                a.t = 0.008;
                a.speed = Math.max(4.0, Math.min(a.speed, 9.5));
              } else {
                a.t = 0.992;
                a.speed = 0;
                a.isBraking = true;
                a.stopReason = `EXIT_FULL:${candidates[0]?.id ?? 'skyway'}`;
              }
            }
          }
        }

        // Last-resort SAFETY NET ONLY (never replaces real fix!):
        // If an elevated vehicle is somehow stuck > 10s, safely relocate to clearest entry & log it.
        if (a.route.isElevated && a.waitTimeSec > 10.0) {
          const allSky = [skywayEB, skywayEBOuter, skywayWB, skywayWBOuter, skywayEtoS, skywayStoW].filter(
            (r): r is LaneRoute => Boolean(r)
          );
          const openLane =
            allSky.find((cand) => {
              const req = 24 / cand.length;
              return !agents.some((o) => o.id !== a.id && o.route.id === cand.id && o.t < req);
            }) ?? skywayEB ?? a.route;
          const logMsg = `[ATLAS Flyover Safety Net] Respawned ${a.id} from ${a.route.id} t=${(a.t * 100).toFixed(1)}% after ${a.waitTimeSec.toFixed(1)}s (${a.stopReason}) -> ${openLane.id}`;
          console.warn(logMsg);
          flyoverDebugBridge.respawnCount += 1;
          flyoverDebugBridge.respawnLogs = [logMsg, ...flyoverDebugBridge.respawnLogs.slice(0, 19)];
          a.route = openLane;
          a.t = 0.01;
          a.speed = a.targetSpeed * 0.6;
          a.waitTimeSec = 0;
          a.stopReason = 'OK';
        }
      }

      if (a.speed < 1.0) totalQueued += 1;
      speedSum += a.speed;

      // Update 3D transform & frame-rate-independent quaternion slerp orientation (no snap/wobble!)
      const grp = groupRefs.current[i];
      if (!grp) continue;
      const safeT = THREE.MathUtils.clamp(a.t, 0, 1);
      a.route.curve.getPointAt(safeT, tmpPos);
      a.route.curve.getTangentAt(safeT, tmpTan);
      grp.position.copy(tmpPos);
      tmpLook.copy(tmpPos).add(tmpTan);
      // Match subtle superelevation roll banking on Circular Loop & Railway-Side ramps so tires stay flush
      if (a.route.isElevated && a.route.id.startsWith('loop-')) {
        const kBank = getSignedCurvatureAt(a.route.curve, safeT);
        const isRampCircuit = a.route.id === 'loop-rail-grand-circuit' || a.route.id === 'loop-north-ramps-circuit';
        const bankMax = isRampCircuit ? 0.032 : 0.049;
        const bankAngle = THREE.MathUtils.clamp(kBank * 1.45, -bankMax, bankMax);
        const bankFade = isRampCircuit
          ? THREE.MathUtils.clamp((tmpPos.y - 0.6) / 2.2, 0, 1)
          : 1;
        tmpTan.normalize();
        tmpUp.set(0, 1, 0).applyAxisAngle(tmpTan, bankAngle * bankFade);
      } else {
        tmpUp.set(0, 1, 0);
      }
      tmpMat.lookAt(tmpLook, tmpPos, tmpUp);
      tmpQuat.setFromRotationMatrix(tmpMat);
      if (delta > 0) {
        const slerpAlpha = 1 - Math.exp(-10 * delta);
        grp.quaternion.slerp(tmpQuat, slerpAlpha);
      } else {
        grp.quaternion.copy(tmpQuat);
      }
      const tvLabel = (
        a.isEmergencyActive || a.category === 'ambulance' || a.category === 'police' || a.category === 'fire'
          ? 'EMG'
          : 'VEH'
      ) as 'VEH' | 'EMG';
      const existingTv = trackedVehicles[i];
      if (existingTv) {
        existingTv.id = a.id;
        existingTv.label = tvLabel;
        existingTv.category = a.category;
        existingTv.position.copy(tmpPos);
      } else {
        trackedVehicles[i] = {
          id: a.id,
          label: tvLabel,
          category: a.category,
          position: tmpPos.clone(),
        };
      }

      // Detect upcoming corner turn for blinking turn indicators (clamped on open flyover routes!)
      const lookT = a.route.closed
        ? (a.t + 10 / a.route.length) % 1
        : Math.min(0.999, a.t + 10 / a.route.length);
      a.route.curve.getTangentAt(lookT, tmpNextTan);
      const crossY = tmpTan.x * tmpNextTan.z - tmpTan.z * tmpNextTan.x;
      a.isTurning = Math.abs(crossY) > 0.14;

      // Time-based Vehicle Lights: STRICTLY OFF in clear daytime, smooth ramp through sunrise/sunset,
      // full ON at night (with brake lights activating strictly when slowing/stopping!).
      const lr = lightRefs.current[i];
      if (lr) {
        const weatherNeed =
          env.weatherMode === 'thunderstorm' ? 0.65 : env.weatherMode === 'fog' ? 0.48 : env.weatherMode === 'rain' ? 0.34 : 0.0;
        const rawN = Math.max(dn.nightFactor, weatherNeed);
        const nt = Math.max(0, Math.min(1, (rawN - 0.14) / 0.58));
        const smoothNight = nt * nt * (3 - 2 * nt);

        const tailBase = 0.92 * smoothNight;
        const brakeIntensity = a.isBraking ? Math.max(2.9, tailBase + 2.65) : tailBase;
        if (lr.brakeLeft) (lr.brakeLeft.material as THREE.MeshStandardMaterial).emissiveIntensity = brakeIntensity;
        if (lr.brakeRight) (lr.brakeRight.material as THREE.MeshStandardMaterial).emissiveIntensity = brakeIntensity;

        const headIntensity = 2.65 * smoothNight;
        if (lr.headLeft) (lr.headLeft.material as THREE.MeshStandardMaterial).emissiveIntensity = headIntensity;
        if (lr.headRight) (lr.headRight.material as THREE.MeshStandardMaterial).emissiveIntensity = headIntensity;

        if (lr.headBeam) {
          lr.headBeam.visible = smoothNight > 0.03;
          (lr.headBeam.material as THREE.MeshBasicMaterial).opacity = 0.68 * smoothNight;
        }

        const blinkOn = a.isTurning && Math.sin(realTime * 8 + i) > 0;
        if (lr.blinkerLeft) {
          (lr.blinkerLeft.material as THREE.MeshStandardMaterial).emissiveIntensity = blinkOn && crossY < 0 ? 2.6 : 0;
        }
        if (lr.blinkerRight) {
          (lr.blinkerRight.material as THREE.MeshStandardMaterial).emissiveIntensity = blinkOn && crossY > 0 ? 2.6 : 0;
        }

        if (lr.emergencyBarA && lr.emergencyBarB) {
          const flash = Math.sin(realTime * 16 + i * 1.9) > 0;
          const activeBoost = a.isEmergencyActive ? 1.0 : 0.45 * (0.4 + 0.6 * smoothNight);
          (lr.emergencyBarA.material as THREE.MeshStandardMaterial).emissiveIntensity = (flash ? 3.8 : 0.25) * activeBoost;
          (lr.emergencyBarB.material as THREE.MeshStandardMaterial).emissiveIntensity = (flash ? 0.25 : 3.8) * activeBoost;
        }
      }
    }

    // 4. Publish throttled live telemetry to Zustand (~every 350ms, zero React spam!)
    if (realTime - lastTelemetryRef.current >= 0.35) {
      lastTelemetryRef.current = realTime;
      const countsByCategory: Record<VehicleCategory, number> = {
        sedan: 0,
        suv: 0,
        hatchback: 0,
        taxi: 0,
        motorbike: 0,
        van: 0,
        truck: 0,
        bus: 0,
        ambulance: 0,
        police: 0,
        fire: 0,
      };
      let emergencyActiveCount = 0;
      const zoneCounts = { J1: 0, J2: 0, J3: 0, J4: 0 };
      const zoneSpeedSums = { J1: 0, J2: 0, J3: 0, J4: 0 };
      for (let i = 0; i < agents.length; i++) {
        const a = agents[i];
        const snap = snapshots[i];
        countsByCategory[a.category] += 1;
        if (a.isEmergencyActive) emergencyActiveCount += 1;
        const zId: JunctionId =
          snap.x >= 0 ? (snap.z < 0 ? 'J1' : 'J3') : snap.z < 0 ? 'J2' : 'J4';
        zoneCounts[zId] += 1;
        zoneSpeedSums[zId] += a.speed;
      }

      const jTel = controller.getTelemetry(queues);
      const overallCongestion: CongestionLevel =
        totalQueued >= 16 ? 'heavy' : totalQueued >= 7 ? 'moderate' : 'low';

      const avgSpeedKmh = Math.round((speedSum / Math.max(1, agents.length)) * 3.6);
      cctvBridge.vehicles = trackedVehicles;

      // Update live Flyover Debug Bridge (zero React churn!)
      flyoverDebugBridge.activeMergeLock = null;
      let flyCount = 0;
      let flySpeedSum = 0;
      let flyStopped = 0;
      const nextDbg = [];
      for (let i = 0; i < agents.length; i++) {
        const a = agents[i];
        if (!a.route.id.startsWith('skyway-')) continue;
        flyCount += 1;
        flySpeedSum += a.speed;
        if (a.speed < 0.8) flyStopped += 1;
        nextDbg.push({
          id: a.id,
          routeId: a.route.id,
          lane: a.route.id.replace('skyway-', ''),
          speedKmh: Math.round(a.speed * 3.6),
          progressPct: Math.round(a.t * 100),
          nextWaypoint: `${a.route.id}:${Math.min(100, Math.round(a.t * 100) + 10)}%`,
          stopReason: a.stopReason,
          waitSec: Number(a.waitTimeSec.toFixed(1)),
          pos: new THREE.Vector3(snapshots[i].x, snapshots[i].y + 3.2, snapshots[i].z),
        });
      }
      flyoverDebugBridge.items = nextDbg;
      tStore.setFlyoverStats({
        count: flyCount,
        cap: 12,
        avgSpeedKmh: flyCount > 0 ? Math.round((flySpeedSum / flyCount) * 3.6) : 0,
        stoppedCount: flyStopped,
        respawnCount: flyoverDebugBridge.respawnCount,
      });

      tStore.publishTelemetry({
        totalActiveVehicles: agents.length,
        averageSpeedKmh: avgSpeedKmh,
        totalQueuedVehicles: totalQueued,
        overallCongestion,
        countsByCategory,
        junctions: jTel,
        zones: [
          {
            zoneId: 'J1',
            label: 'Zone A · Downtown',
            activeCount: zoneCounts.J1,
            avgSpeedKmh: zoneCounts.J1 > 0 ? Math.round((zoneSpeedSums.J1 / zoneCounts.J1) * 3.6) : 0,
            avgWaitSec: Math.round(jTel.J1.queueNS * 2.1 + 4),
            congestion: jTel.J1.congestion,
          },
          {
            zoneId: 'J2',
            label: 'Zone B · Greenview',
            activeCount: zoneCounts.J2,
            avgSpeedKmh: zoneCounts.J2 > 0 ? Math.round((zoneSpeedSums.J2 / zoneCounts.J2) * 3.6) : 0,
            avgWaitSec: Math.round(jTel.J2.queueNS * 1.8 + 3),
            congestion: jTel.J2.congestion,
          },
          {
            zoneId: 'J3',
            label: 'Zone C · Tech/Log',
            activeCount: zoneCounts.J3,
            avgSpeedKmh: zoneCounts.J3 > 0 ? Math.round((zoneSpeedSums.J3 / zoneCounts.J3) * 3.6) : 0,
            avgWaitSec: Math.round(jTel.J3.queueEW * 2.4 + 5),
            congestion: jTel.J3.congestion,
          },
          {
            zoneId: 'J4',
            label: 'Zone D · Medical',
            activeCount: zoneCounts.J4,
            avgSpeedKmh: zoneCounts.J4 > 0 ? Math.round((zoneSpeedSums.J4 / zoneCounts.J4) * 3.6) : 0,
            avgWaitSec: Math.round(jTel.J4.queueEW * 1.9 + 3),
            congestion: jTel.J4.congestion,
          },
        ],
        emergencyActiveCount,
      });
    }
  });

  return (
    <group name="atlas-traffic-manager">
      {agents.map((a, i) => (
        <group
          key={a.id}
          ref={(el) => {
            groupRefs.current[i] = el;
          }}
        >
          <ProceduralVehicleModel
            category={a.category}
            color={a.color}
            onLightsRef={(r) => {
              lightRefs.current[i] = r;
            }}
          />
          {flyoverDebug && a.route.id.startsWith('skyway-') && (
            <Html position={[0, 3.3, 0]} center occlude={false}>
              <div className={`pointer-events-none whitespace-nowrap px-1.5 py-0.5 rounded bg-slate-950/90 border text-[8px] font-mono leading-tight ${
                a.stopReason !== 'OK' && a.speed < 1
                  ? 'border-red-500 text-red-200'
                  : 'border-sky-400/70 text-sky-200'
              }`}>
                {a.id.split('-').pop()} · {Math.round(a.speed * 3.6)}km/h · {a.route.id.replace('skyway-', '')} · t:{Math.round(a.t * 100)}% · {a.stopReason} ({a.waitTimeSec.toFixed(0)}s)
              </div>
            </Html>
          )}
        </group>
      ))}
    </group>
  );
};
