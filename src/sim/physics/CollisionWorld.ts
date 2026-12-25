import * as THREE from 'three';
import {
  BUILDING_COLLIDERS,
  CIRCULAR_LOOP_POINTS,
  CIRCULAR_LOOP_RAMPS,
  FLYOVER_BRANCH_POINTS,
  FLYOVER_MAIN_POINTS,
  RAILWAY_SIDE_RAMPS,
  getBlock,
} from '../../city/CityConfig';

/**
 * Centralized Physics & Collision World for ATLAS
 * Provides lightweight, zero-allocation collision checks for:
 * - Cross-route vehicle-to-vehicle oriented proximity (front, side & intersection yield)
 * - Vehicle-to-pedestrian forward safety cone detection
 * - Static obstacles (flyover & loop support pillars, construction site, buildings)
 * - Global pedestrian-to-pedestrian lateral avoidance & separation
 */

export interface PillarCollider {
  id: string;
  x: number;
  z: number;
  radius: number;
  maxY: number;
}

export interface ZoneCollider {
  id: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  maxY: number;
}

let cachedPillars: PillarCollider[] | null = null;
let cachedRestrictedZones: ZoneCollider[] | null = null;

function sampleCurvePillars(
  prefix: string,
  points: [number, number, number][],
  ts: number[],
  radius: number,
  closed = false
): PillarCollider[] {
  const curve = new THREE.CatmullRomCurve3(
    points.map(([x, y, z]) => new THREE.Vector3(x, y, z)),
    closed,
    'catmullrom',
    closed ? 0.5 : 0.4
  );
  const out: PillarCollider[] = [];
  ts.forEach((t, i) => {
    const p = curve.getPointAt(t);
    if (p.y < 1.8) return;
    out.push({ id: `${prefix}-${i}`, x: p.x, z: p.z, radius, maxY: p.y - 0.5 });
  });
  return out;
}

/** Pre-computed cylindrical colliders around every Flyover & Circular Loop support pier */
export function getSupportPillarColliders(): PillarCollider[] {
  if (cachedPillars) return cachedPillars;
  const mainPiers = sampleCurvePillars(
    'flyover-pier',
    FLYOVER_MAIN_POINTS,
    [0.14, 0.27, 0.37, 0.44, 0.56, 0.63, 0.73, 0.86],
    1.55
  );
  const branchPiers = sampleCurvePillars(
    'branch-pier',
    FLYOVER_BRANCH_POINTS,
    [0.16, 0.36, 0.58, 0.76],
    1.35
  );
  const loopTs: number[] = [];
  for (let i = 0; i < 36; i++) loopTs.push(i / 36);
  const loopPiers = sampleCurvePillars('loop-pier', CIRCULAR_LOOP_POINTS, loopTs, 1.35, true);

  // All 4 elevated loop curved ramp piers (SE, SW, NE, NW — strictly clear of Ring Expressways)
  const railRampPiers: PillarCollider[] = [];
  [...RAILWAY_SIDE_RAMPS, ...CIRCULAR_LOOP_RAMPS].forEach((ramp) => {
    const curve = new THREE.CatmullRomCurve3(
      ramp.points.map(([x, y, z]) => new THREE.Vector3(x, y, z)),
      false,
      'centripetal'
    );
    [0.24, 0.44, 0.62, 0.78].forEach((t, idx) => {
      const p = curve.getPointAt(t);
      if (p.y < 2.2) return;
      // Keep piers clear of East/West Ring (x = ±128) and North Ring / Station Blvd (z = ±128)
      if (Math.abs(Math.abs(p.x) - 128) < 9.5) return;
      if (Math.abs(Math.abs(p.z) - 128) < 7.5) return;
      railRampPiers.push({
        id: `${ramp.id}-pier-${idx}`,
        x: p.x,
        z: p.z,
        radius: 1.05,
        maxY: p.y - 0.6,
      });
    });
  });

  cachedPillars = [...mainPiers, ...branchPiers, ...loopPiers, ...railRampPiers];
  return cachedPillars;
}

/** Non-drivable restricted zones (Zone C active construction excavation & roadwork site) */
export function getRestrictedZones(): ZoneCollider[] {
  if (cachedRestrictedZones) return cachedRestrictedZones;
  const b23 = getBlock(2, 3);
  cachedRestrictedZones = [
    {
      id: 'zone-c-construction-site',
      minX: b23.minX + 0.5,
      maxX: b23.maxX - 0.5,
      minZ: b23.minZ + 0.5,
      maxZ: b23.maxZ - 0.5,
      maxY: 40,
    },
  ];
  return cachedRestrictedZones;
}

export interface VehiclePoseSnapshot {
  index: number;
  id: string;
  x: number;
  y: number;
  z: number;
  fx: number; // unit forward X
  fz: number; // unit forward Z
  length: number;
  width: number;
  speed: number;
  routeId: string;
  isEmergency: boolean;
}

/**
 * Checks whether a ground-level point violates any static building, construction zone,
 * or flyover support pillar collider. Used as a permanent safety invariant.
 */
export function isBlockedByStaticObstacle(x: number, y: number, z: number, margin = 0.6): boolean {
  const pillars = getSupportPillarColliders();
  for (let i = 0; i < pillars.length; i++) {
    const p = pillars[i];
    if (y > p.maxY) continue;
    const dx = x - p.x;
    const dz = z - p.z;
    const r = p.radius + margin;
    if (dx * dx + dz * dz < r * r) return true;
  }

  const zones = getRestrictedZones();
  for (let i = 0; i < zones.length; i++) {
    const zc = zones[i];
    if (y > zc.maxY) continue;
    if (x > zc.minX - margin && x < zc.maxX + margin && z > zc.minZ - margin && z < zc.maxZ + margin) {
      return true;
    }
  }

  for (let i = 0; i < BUILDING_COLLIDERS.length; i++) {
    const bc = BUILDING_COLLIDERS[i];
    if (bc.maxY <= 0.1 || y > bc.maxY) continue;
    if (x > bc.minX - margin && x < bc.maxX + margin && z > bc.minZ - margin && z < bc.maxZ + margin) {
      return true;
    }
  }

  return false;
}

/**
 * Evaluates cross-route 3D collision clearance ahead of vehicle `self`.
 * Detects:
 * - Same-lane front-to-rear queuing
 * - Perpendicular crossing vehicles inside intersections (with deterministic priority so no deadlocks!)
 * - Side-by-side lane-merge overlap
 */
export function computeCrossRouteClearance(
  self: VehiclePoseSnapshot,
  all: VehiclePoseSnapshot[],
  minGap: number,
  lookAhead = 14
): { gap: number; leadSpeed: number; mustYield: boolean } {
  let minGapFound = 9999;
  let leadSpeed = self.speed;
  let mustYield = false;

  const isElevatedSelf = self.y > 2.5 || self.routeId.startsWith('skyway-') || self.routeId.startsWith('loop-');

  for (let j = 0; j < all.length; j++) {
    const other = all[j];
    if (other.index === self.index) continue;
    // Strict elevation separation: ground traffic NEVER blocks flyover/loop traffic and vice versa!
    if (Math.abs(other.y - self.y) > (isElevatedSelf ? 2.2 : 2.8)) continue;

    const dx = other.x - self.x;
    const dz = other.z - self.z;
    const distSq = dx * dx + dz * dz;
    const maxCheck = self.length * 0.5 + other.length * 0.5 + lookAhead;
    if (distSq > maxCheck * maxCheck) continue;

    // Project relative vector into `self`'s local frame (fwd, right)
    const fwd = dx * self.fx + dz * self.fz;
    if (fwd <= 0.2) continue; // behind or directly alongside already passed

    const sameDir = self.fx * other.fx + self.fz * other.fz;

    // Elevated divided highways: IGNORE opposing traffic across the concrete median!
    if (isElevatedSelf && sameDir < -0.15) continue;

    const lat = Math.abs(-dx * self.fz + dz * self.fx);

    // Tighter lateral lane band on elevated parallel lanes (2.9m lane spacing must NOT cross-block!)
    const latBand =
      sameDir > 0.35
        ? self.width * 0.5 + other.width * 0.5 + (isElevatedSelf ? 0.16 : 0.35)
        : isElevatedSelf
          ? self.width * 0.5 + other.width * 0.5 + 0.55
          : self.width * 0.5 + other.length * 0.45 + 0.85;

    if (lat > latBand) continue;

    const longitudinalHalfSum =
      sameDir > 0.35
        ? self.length * 0.5 + other.length * 0.5
        : self.length * 0.5 + other.width * 0.55;

    const gap = fwd - longitudinalHalfSum;

    // Elevated crossing/merging vehicles are coordinated cleanly by TrafficManager's stateless yield!
    if (isElevatedSelf && sameDir <= 0.35) continue;

    // Ground crossing-path deadlock breaker: NEVER ghost physically through a solid car!
    // Emergency vehicles get signal preemption; physically they still yield to an occupied box.
    if (!isElevatedSelf && sameDir <= 0.55 && gap < minGap + 5.5) {
      const centerDist = Math.hypot(other.x - self.x, other.z - self.z);
      const physOverlapRisk = centerDist < self.length * 0.65 + other.length * 0.65 + 0.8;
      const otherHasRightOfWay = other.speed > 0.8 || other.isEmergency || other.index < self.index;
      if (physOverlapRisk && (otherHasRightOfWay || !self.isEmergency)) {
        if (gap < minGapFound) {
          minGapFound = Math.max(0, gap);
          leadSpeed = 0;
          mustYield = true;
        }
      }
      continue;
    }

    if (gap < minGapFound) {
      minGapFound = gap;
      leadSpeed = other.speed;
      if (gap < minGap) mustYield = true;
    }
  }

  return { gap: minGapFound, leadSpeed, mustYield };
}

/**
 * Checks whether any pedestrian is inside this vehicle's forward safety zone (at same elevation).
 */
export function isPedestrianBlockingForward(
  self: VehiclePoseSnapshot,
  pedestrians: { position: THREE.Vector3 }[],
  stopBuffer = 5.6
): boolean {
  const halfLen = self.length * 0.5;
  const halfWid = self.width * 0.5 + 1.1;
  for (let i = 0; i < pedestrians.length; i++) {
    const p = pedestrians[i].position;
    if (Math.abs(p.y - self.y) > 2.4) continue;
    const dx = p.x - self.x;
    const dz = p.z - self.z;
    const fwd = dx * self.fx + dz * self.fz;
    if (fwd < 0.2 || fwd > halfLen + stopBuffer) continue;
    const lat = Math.abs(-dx * self.fz + dz * self.fx);
    if (lat <= halfWid) return true;
  }
  return false;
}

/**
 * Computes smooth 2D world-space lateral steering offset & hold signal for pedestrians
 * so agents walking in opposite directions OR across intersecting paths NEVER overlap.
 */
export function computePedestrianAvoidance(
  idx: number,
  x: number,
  z: number,
  fx: number,
  fz: number,
  all: { x: number; z: number }[]
): { lateralPush: number; shouldSlow: boolean; shouldStop: boolean } {
  let lateralPush = 0;
  let shouldSlow = false;
  let shouldStop = false;
  const personalR = 1.25;

  for (let j = 0; j < all.length; j++) {
    if (j === idx) continue;
    const other = all[j];
    const dx = other.x - x;
    const dz = other.z - z;
    const distSq = dx * dx + dz * dz;
    if (distSq > 2.6 * 2.6 || distSq < 0.0001) continue;

    const dist = Math.sqrt(distSq);
    const fwd = dx * fx + dz * fz;
    const right = -dx * fz + dz * fx;

    if (fwd > -0.25 && dist < 2.2) {
      shouldSlow = true;
      // Gently steer to the right (or away from whichever side the blocker is on)
      const sign = right >= 0 ? -1 : 1;
      const strength = Math.max(0, (2.2 - dist) / 2.2);
      lateralPush += sign * strength * 0.85;
      // Anti-overlap brake if another agent is directly ahead inside personal radius
      if (fwd > 0.05 && Math.abs(right) < 0.55 && dist < personalR) {
        shouldStop = true;
      }
    }
  }

  return {
    lateralPush: THREE.MathUtils.clamp(lateralPush, -0.82, 0.82),
    shouldSlow,
    shouldStop,
  };
}
