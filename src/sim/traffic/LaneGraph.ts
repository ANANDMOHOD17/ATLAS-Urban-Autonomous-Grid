import * as THREE from 'three';
import { CIRCULAR_LOOP_POINTS, CIRCULAR_LOOP_RAMPS, ELEV, FLYOVER_MAIN_POINTS, RAILWAY_SIDE_RAMPS } from '../../city/CityConfig';
import { JunctionId, SignalAxis } from './TrafficTypes';

/**
 * Connected Metropolitan Road & Lane Graph (4-Lane Bidirectional, Left-Hand India Traffic)
 * Pre-samples smooth curves + exact stop-line progress markers at J1, J2, J3 and J4
 * so vehicles NEVER leave the road, NEVER clip buildings, and stop strictly before stop lines.
 */

export const LANE_OFFSET = 1.9; // inner lane center on 14m 4-lane corridors
export const OUTER_LANE_OFFSET = 5.1; // outer lane center on 14m 4-lane corridors

export interface JunctionStopMarker {
  junctionId: JunctionId;
  axis: SignalAxis;
  stopT: number; // curve progress where vehicle front must stop before crosswalk
  curveLength: number;
}

export interface LaneRoute {
  id: string;
  label: string;
  curve: THREE.CatmullRomCurve3;
  length: number;
  closed: boolean;
  isElevated: boolean;
  stops: JunctionStopMarker[];
}

export const JUNCTION_COORDS: Record<JunctionId, { x: number; z: number }> = {
  J1: { x: 64, z: -64 },
  J2: { x: -64, z: -64 },
  J3: { x: 64, z: 64 },
  J4: { x: -64, z: 64 },
};

const STOP_DIST_FROM_CENTER = 10.6; // strictly behind zebra crossings (±8.5..±10)

/**
 * Rounds sharp 90° polyline corners with smooth cubic/quadratic tangent fillet arcs
 * so vehicles turn naturally along realistic intersection curb radii with zero snaps.
 */
function filletClosedPolyline(
  pts: [number, number, number][],
  radius = 4.2,
  arcSteps = 4
): [number, number, number][] {
  const out: [number, number, number][] = [];
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const prev = new THREE.Vector3(...pts[(i - 1 + n) % n]);
    const curr = new THREE.Vector3(...pts[i]);
    const next = new THREE.Vector3(...pts[(i + 1) % n]);

    const vIn = new THREE.Vector3().subVectors(curr, prev);
    const vOut = new THREE.Vector3().subVectors(next, curr);
    const lenIn = vIn.length();
    const lenOut = vOut.length();
    if (lenIn < 0.01 || lenOut < 0.01) {
      out.push(pts[i]);
      continue;
    }
    vIn.normalize();
    vOut.normalize();

    const dot = vIn.dot(vOut);
    // Only fillet corners with a real turn (collinear points pass straight through)
    if (dot > 0.96) {
      out.push(pts[i]);
      continue;
    }

    const r = Math.min(radius, lenIn * 0.35, lenOut * 0.35);
    const pStart = curr.clone().addScaledVector(vIn, -r);
    const pEnd = curr.clone().addScaledVector(vOut, r);

    for (let s = 0; s <= arcSteps; s++) {
      const t = s / arcSteps;
      const omt = 1 - t;
      const x = omt * omt * pStart.x + 2 * omt * t * curr.x + t * t * pEnd.x;
      const y = omt * omt * pStart.y + 2 * omt * t * curr.y + t * t * pEnd.y;
      const z = omt * omt * pStart.z + 2 * omt * t * curr.z + t * t * pEnd.z;
      out.push([x, y, z]);
    }
  }
  return out;
}

/**
 * Builds a closed polyline loop with smooth rounded corner fillet arcs, then locates
 * exact stop-line progress `t` for every controlled junction (J1–J4) encountered.
 */
function buildRoute(
  id: string,
  label: string,
  rawPts: [number, number, number][],
  closed: boolean,
  isElevated: boolean,
  tension = 0.28,
  cornerRadius = 4.4
): LaneRoute {
  const finalPts = closed && !isElevated ? filletClosedPolyline(rawPts, cornerRadius, 4) : rawPts;
  const curve = new THREE.CatmullRomCurve3(
    finalPts.map(([x, y, z]) => new THREE.Vector3(x, y, z)),
    closed,
    'catmullrom',
    tension
  );
  const length = curve.getLength();
  const stops: JunctionStopMarker[] = [];

  if (!isElevated) {
    const samples = 360;
    const tmpP = new THREE.Vector3();
    const tmpT = new THREE.Vector3();

    (Object.keys(JUNCTION_COORDS) as JunctionId[]).forEach((jId) => {
      const jc = JUNCTION_COORDS[jId];
      let prevDist = 9999;
      for (let i = 0; i < samples; i++) {
        const t = i / samples;
        curve.getPointAt(t, tmpP);
        // Box metric (Chebyshev) ensures inner (1.9m) and outer (5.1m) lanes stop side-by-side at the same stop bar
        const d = Math.max(Math.abs(tmpP.x - jc.x), Math.abs(tmpP.z - jc.z));
        // Detect crossing the approach stop line box coming TOWARD junction center
        if (prevDist > STOP_DIST_FROM_CENTER && d <= STOP_DIST_FROM_CENTER && d > 5.0) {
          curve.getTangentAt(t, tmpT);
          const axis: SignalAxis = Math.abs(tmpT.z) >= Math.abs(tmpT.x) ? 'ns' : 'ew';
          // Avoid duplicate trigger for the same junction within 30 units
          const dup = stops.some(
            (s) => s.junctionId === jId && Math.abs(s.stopT - t) * length < 35
          );
          if (!dup) {
            stops.push({ junctionId: jId, axis, stopT: t, curveLength: length });
          }
        }
        prevDist = d;
      }
    });
  }

  return { id, label, curve, length, closed, isElevated, stops };
}

// ============================================================================
// SINGLE SOURCE OF TRUTH: MASTER CENTRIPETAL LOOP SPLINE
// Used by BOTH CircularLoopSkyway geometry AND LaneGraph car lanes!
// ============================================================================
let cachedLoopMasterCurve: THREE.CatmullRomCurve3 | null = null;
const cachedRailwayRampCurves = new Map<string, THREE.CatmullRomCurve3>();

export function getCircularLoopMasterCurve(): THREE.CatmullRomCurve3 {
  if (cachedLoopMasterCurve) return cachedLoopMasterCurve;
  cachedLoopMasterCurve = new THREE.CatmullRomCurve3(
    CIRCULAR_LOOP_POINTS.map(([x, y, z]) => new THREE.Vector3(x, y + 0.07, z)),
    true,
    'centripetal'
  );
  cachedLoopMasterCurve.arcLengthDivisions = 600;
  return cachedLoopMasterCurve;
}

/**
 * Master centripetal spline for ANY of the 4 elevated loop curved ramp extensions (SE, SW, NE, NW).
 * Top deck surface sits directly at `curve.getPointAt(u).y` (matches CircularLoopSkyway `13.20m` start).
 */
export function getLoopRampCurve(
  rampId: 'loop-ramp-rail-se' | 'loop-ramp-rail-sw' | 'loop-ramp-nw' | 'loop-ramp-ne'
): THREE.CatmullRomCurve3 {
  const existing = cachedRailwayRampCurves.get(rampId);
  if (existing) return existing;
  const def = [...RAILWAY_SIDE_RAMPS, ...CIRCULAR_LOOP_RAMPS].find((r) => r.id === rampId);
  if (!def) throw new Error(`Loop ramp ${rampId} not found`);
  const curve = new THREE.CatmullRomCurve3(
    def.points.map(([x, y, z]) => new THREE.Vector3(x, y, z)),
    false,
    'centripetal'
  );
  curve.arcLengthDivisions = 320;
  cachedRailwayRampCurves.set(rampId, curve);
  return curve;
}

export function getRailwaySideRampCurve(rampId: 'loop-ramp-rail-se' | 'loop-ramp-rail-sw'): THREE.CatmullRomCurve3 {
  return getLoopRampCurve(rampId);
}

/**
 * Estimates signed horizontal curvature (rad/m) at arc-length parameter u in [0, 1].
 * Positive/negative sign drives deck superelevation banking; magnitude drives speed easing.
 */
export function getSignedCurvatureAt(
  curve: THREE.CatmullRomCurve3,
  u: number,
  sampleStep = 0.008
): number {
  const uPrev = curve.closed ? (u - sampleStep + 1) % 1 : Math.max(0, u - sampleStep);
  const uNext = curve.closed ? (u + sampleStep) % 1 : Math.min(1, u + sampleStep);
  const tPrev = curve.getTangentAt(uPrev);
  const tNext = curve.getTangentAt(uNext);
  const crossY = tPrev.x * tNext.z - tPrev.z * tNext.x;
  const ds = Math.max(0.5, (uNext > uPrev ? uNext - uPrev : 1 - uPrev + uNext) * curve.getLength());
  return crossY / ds;
}

let cachedRoutes: LaneRoute[] | null = null;

export function getCityLaneRoutes(): LaneRoute[] {
  if (cachedRoutes) return cachedRoutes;

  const y = ELEV.asphalt + 0.06;
  const Li = LANE_OFFSET; // 1.9m (inner lane on 4-lane 14m corridors)
  const Lo = OUTER_LANE_OFFSET; // 5.1m (outer lane on 4-lane 14m corridors)

  // Helper to build a grand inner ring (CW or CCW) with concentric right-angle corner fillets
  // so inner (1.9m) and outer (5.1m) lanes stay strictly parallel through every intersection turn.
  const buildGrandCW = (id: string, label: string, L: number) =>
    buildRoute(
      id,
      label,
      [
        [-64 - L, y, -64 - L],
        [0, y, -64 - L],
        [64 + L, y, -64 - L],
        [64 + L, y, 0],
        [64 + L, y, 64 + L],
        [0, y, 64 + L],
        [-64 - L, y, 64 + L],
        [-64 - L, y, 0],
      ],
      true,
      false,
      0.16,
      3.3 + L // inner 5.2m, outer 8.4m -> concentric arcs starting side-by-side at ±60.7m
    );

  const buildGrandCCW = (id: string, label: string, L: number) =>
    buildRoute(
      id,
      label,
      [
        [-64 + L, y, -64 + L],
        [-64 + L, y, 0],
        [-64 + L, y, 64 - L],
        [0, y, 64 - L],
        [64 - L, y, 64 - L],
        [64 - L, y, 0],
        [64 - L, y, -64 + L],
        [0, y, -64 + L],
      ],
      true,
      false,
      0.16,
      Math.max(2.4, 8.3 - L) // inner 6.4m, outer 3.2m -> concentric arcs starting side-by-side at ±55.7m
    );

  const buildOuterCW = (id: string, label: string, L: number) =>
    buildRoute(
      id,
      label,
      [
        [-128 - L, y, -128 - L],
        [0, y, -128 - L],
        [128 + L, y, -128 - L],
        [128 + L, y, -64],
        [128 + L, y, 64],
        [128 + L, y, 128 + L],
        [0, y, 128 + L],
        [-128 - L, y, 128 + L],
        [-128 - L, y, 64],
        [-128 - L, y, -64],
      ],
      true,
      false,
      0.16,
      3.3 + L
    );

  const buildOuterCCW = (id: string, label: string, L: number) =>
    buildRoute(
      id,
      label,
      [
        [128 - L, y, -128 + L],
        [0, y, -128 + L],
        [-128 + L, y, -128 + L],
        [-128 + L, y, -64],
        [-128 + L, y, 64],
        [-128 + L, y, 128 - L],
        [0, y, 128 - L],
        [128 - L, y, 128 - L],
        [128 - L, y, 64],
        [128 - L, y, -64],
      ],
      true,
      false,
      0.16,
      Math.max(2.4, 8.3 - L)
    );

  // Inner Grand Arterial Ring — 4-LANE BIDIRECTIONAL (2 CW lanes + 2 CCW lanes)
  const grandCW = buildGrandCW('grand-cw', 'Inner Grand Ring CW (Inner)', Li);
  const grandCWOuter = buildGrandCW('grand-cw-outer', 'Inner Grand Ring CW (Outer)', Lo);
  const grandCCW = buildGrandCCW('grand-ccw', 'Inner Grand Ring CCW (Inner)', Li);
  const grandCCWOuter = buildGrandCCW('grand-ccw-outer', 'Inner Grand Ring CCW (Outer)', Lo);

  // Outer Metropolitan Beltway — 4-LANE BIDIRECTIONAL (2 CW lanes + 2 CCW lanes)
  const outerCW = buildOuterCW('outer-cw', 'Outer Beltway CW (Inner)', Li);
  const outerCWOuter = buildOuterCW('outer-cw-outer', 'Outer Beltway CW (Outer)', Lo);
  const outerCCW = buildOuterCCW('outer-ccw', 'Outer Beltway CCW (Inner)', Li);
  const outerCCWOuter = buildOuterCCW('outer-ccw-outer', 'Outer Beltway CCW (Outer)', Lo);

  // Hospital Emergency Circuit — BIDIRECTIONAL TWO-WAY (left-hand consistent!)
  const medicalLoop = buildRoute(
    'medical-loop',
    'Medical District Loop (CCW)',
    [
      [-128 + Li, y, 64],
      [-128 + Li, y, 128 - Li],
      [-64, y, 128 - Li],
      [-64 - Li, y, 64],
      [-64 - Li, y, 0],
      [-64 - Li, y, -64],
      [-128 + Li, y, -64],
    ],
    true,
    false
  );
  const medicalLoopRev = buildRoute(
    'medical-loop-rev',
    'Medical District Loop (CW)',
    [
      [-128 - Li, y, -64],
      [-64, y, -64 - Li],
      [-64 + Li, y, -64],
      [-64 + Li, y, 0],
      [-64 + Li, y, 64],
      [-64, y, 128 + Li],
      [-128 - Li, y, 128 + Li],
      [-128 - Li, y, 64],
    ],
    true,
    false
  );

  // Tech & Downtown North-South Corridor — BIDIRECTIONAL TWO-WAY (left-hand consistent!)
  const eastLoop = buildRoute(
    'east-loop',
    'Downtown-Tech Corridor (CW)',
    [
      [64 - Li, y, 128 - Li],
      [64 - Li, y, 64],
      [64 - Li, y, 0],
      [64 - Li, y, -64],
      [64 - Li, y, -128 - Li],
      [128 + Li, y, -128 - Li],
      [128 + Li, y, -64],
      [128 + Li, y, 0],
      [128 + Li, y, 64],
      [128 + Li, y, 128 + Li],
    ],
    true,
    false
  );
  const eastLoopRev = buildRoute(
    'east-loop-rev',
    'Downtown-Tech Corridor (CCW)',
    [
      [64 + Li, y, -128 + Li],
      [64 + Li, y, -64],
      [64 + Li, y, 0],
      [64 + Li, y, 64],
      [64 + Li, y, 128 - Li],
      [128 - Li, y, 128 - Li],
      [128 - Li, y, 64],
      [128 - Li, y, 0],
      [128 - Li, y, -64],
      [128 - Li, y, -128 + Li],
    ],
    true,
    false
  );

  // Elevated Flyover Skyway — 4-lane LEFT-HAND TRAFFIC (India):
  // Eastbound (+X) uses LEFT side (-Z): inner lane -2.0, outer lane -4.9
  // Westbound (-X) uses LEFT side (+Z): inner lane +2.0, outer lane +4.9
  const skywayEB = buildRoute(
    'skyway-eb',
    'Flyover Skyway Eastbound (Inner)',
    FLYOVER_MAIN_POINTS.map(([x, py, z]) => [x, py + 0.08, z - 2.0]),
    false,
    true,
    0.4
  );

  const skywayEBOuter = buildRoute(
    'skyway-eb-outer',
    'Flyover Skyway Eastbound (Outer)',
    FLYOVER_MAIN_POINTS.map(([x, py, z]) => [x, py + 0.08, z - 4.9]),
    false,
    true,
    0.4
  );

  const skywayWB = buildRoute(
    'skyway-wb',
    'Flyover Skyway Westbound (Inner)',
    [...FLYOVER_MAIN_POINTS].reverse().map(([x, py, z]) => [x, py + 0.08, z + 2.0]),
    false,
    true,
    0.4
  );

  const skywayWBOuter = buildRoute(
    'skyway-wb-outer',
    'Flyover Skyway Westbound (Outer)',
    [...FLYOVER_MAIN_POINTS].reverse().map(([x, py, z]) => [x, py + 0.08, z + 4.9]),
    false,
    true,
    0.4
  );

  // Elevated Circular Loop Skyway CW & CCW derived DIRECTLY from master centripetal spline (ONE source of truth!)
  const loopCenterCurve = getCircularLoopMasterCurve();
  const loopUp = new THREE.Vector3(0, 1, 0);
  const loopSampleCount = 160;
  const loopCWPts: [number, number, number][] = [];
  const loopCCWPts: [number, number, number][] = [];
  for (let i = 0; i < loopSampleCount; i++) {
    const u = i / loopSampleCount;
    const p = loopCenterCurve.getPointAt(u);
    const tan = loopCenterCurve.getTangentAt(u).normalize();
    const right = new THREE.Vector3().crossVectors(tan, loopUp).normalize();
    const pCW = p.clone().addScaledVector(right, 2.05);
    const pCCW = p.clone().addScaledVector(right, -2.05);
    loopCWPts.push([pCW.x, pCW.y, pCW.z]);
    loopCCWPts.push([pCCW.x, pCCW.y, pCCW.z]);
  }
  const loopCWCurve = new THREE.CatmullRomCurve3(
    loopCWPts.map(([x, py, z]) => new THREE.Vector3(x, py, z)),
    true,
    'centripetal'
  );
  loopCWCurve.arcLengthDivisions = 600;
  const loopCCWCurve = new THREE.CatmullRomCurve3(
    loopCCWPts.reverse().map(([x, py, z]) => new THREE.Vector3(x, py, z)),
    true,
    'centripetal'
  );
  loopCCWCurve.arcLengthDivisions = 600;
  const loopCW: LaneRoute = {
    id: 'loop-skyway-cw',
    label: 'Circular Loop Skyway CW',
    curve: loopCWCurve,
    length: loopCWCurve.getLength(),
    closed: true,
    isElevated: true,
    stops: [],
  };
  const loopCCW: LaneRoute = {
    id: 'loop-skyway-ccw',
    label: 'Circular Loop Skyway CCW',
    curve: loopCCWCurve,
    length: loopCCWCurve.getLength(),
    closed: true,
    isElevated: true,
    stops: [],
  };

  // Bidirectional Elevated Flyover Y-Junction Routes (Left-Hand India Traffic!)
  // South branch left lane northbound (-Z) = x = -1.65; left lane southbound (+Z) = x = +1.65
  const skywayWtoS = buildRoute(
    'skyway-w-to-s',
    'Flyover West-to-South Ramp',
    [
      [-196, 0.2, -2.0],
      [-142, 4.18, -2.0],
      [-86, 9.98, -2.0],
      [-24, 13.48, -2.0],
      [-10.5, 13.78, 1.8],
      [-3.0, 13.52, 9.5],
      [1.65, 12.6, 18.5],
      [1.65, 10.18, 38],
      [1.65, 7.68, 58],
      [1.65, 4.28, 82],
      [1.65, 1.33, 102],
      [1.65, 0.2, 116],
    ],
    false,
    true,
    0.35
  );

  const skywayStoE = buildRoute(
    'skyway-s-to-e',
    'Flyover South-to-East Ramp',
    [
      [-1.65, 0.2, 116],
      [-1.65, 1.33, 102],
      [-1.65, 4.28, 82],
      [-1.65, 7.68, 58],
      [-1.65, 10.18, 38],
      [-1.65, 12.6, 18.5],
      [2.8, 13.52, 9.5],
      [10.5, 13.78, 1.8],
      [24, 13.48, -2.0],
      [86, 9.98, -2.0],
      [142, 4.18, -2.0],
      [196, 0.2, -2.0],
    ],
    false,
    true,
    0.35
  );

  const skywayEtoS = buildRoute(
    'skyway-e-to-s',
    'Flyover East-to-South Ramp',
    [
      [196, 0.2, 2.0],
      [142, 4.18, 2.0],
      [86, 9.98, 2.0],
      [24, 13.48, 2.0],
      [10.5, 13.78, 4.6],
      [3.2, 13.52, 10.0],
      [1.65, 12.6, 18.5],
      [1.65, 10.18, 38],
      [1.65, 7.68, 58],
      [1.65, 4.28, 82],
      [1.65, 1.33, 102],
      [1.65, 0.2, 116],
    ],
    false,
    true,
    0.35
  );

  const skywayStoW = buildRoute(
    'skyway-s-to-w',
    'Flyover South-to-West Ramp',
    [
      [-1.65, 0.2, 116],
      [-1.65, 1.33, 102],
      [-1.65, 4.28, 82],
      [-1.65, 7.68, 58],
      [-1.65, 10.18, 38],
      [-1.65, 12.6, 18.5],
      [-3.2, 13.52, 10.0],
      [-10.5, 13.78, 4.6],
      [-24, 13.48, 2.0],
      [-86, 9.98, 2.0],
      [-142, 4.18, 2.0],
      [-196, 0.2, 2.0],
    ],
    false,
    true,
    0.35
  );

  // Continuous bidirectional Railway Station-side ramp circuit (ZERO teleports!):
  // Shares exact south elevated CircularLoopSkyway lanes (±2.05m offset around z=128, y=13.27m):
  //   1) Elevated south span eastbound (z=130.05) -> descends SE curved ramp past station east wing
  //   2) Ground Station Boulevard east turnaround (x=222..244, flush on asphalt)
  //   3) Reverse direction UP SE curved ramp (north lane, z=125.95) -> back onto elevated south span
  //   4) Elevated south span westbound (z=125.95) -> descends SW curved ramp past station west wing
  //   5) Ground Station Boulevard west turnaround (x=-222..-244, flush on asphalt)
  //   6) Reverse direction UP SW curved ramp (south lane, z=130.05) -> back onto elevated south span
  const railSECurve = getRailwaySideRampCurve('loop-ramp-rail-se');
  const railSWCurve = getRailwaySideRampCurve('loop-ramp-rail-sw');
  const railCircuitPts: [number, number, number][] = [];
  const pushRailSample = (
    curve: THREE.CatmullRomCurve3,
    t: number,
    latSign: number,
    latMag = 2.05
  ) => {
    const p = curve.getPointAt(t);
    const tan = curve.getTangentAt(t).normalize();
    const right = new THREE.Vector3().crossVectors(tan, loopUp).normalize();
    const out = p.clone().addScaledVector(right, latSign * latMag);
    railCircuitPts.push([out.x, out.y + 0.07, out.z]);
  };
  // 1. Elevated south span eastbound (-70 -> +80)
  for (let x = -70; x <= 80; x += 25) railCircuitPts.push([x, 13.27, 130.05]);
  // 2. SE curved descending ramp (outer/south lane = +right)
  for (let i = 0; i <= 20; i++) pushRailSample(railSECurve, i / 20, 1, 2.05);
  // 3. East Station Boulevard smooth teardrop turnaround (stays inside z ∈ [122, 134])
  railCircuitPts.push([230, y, 130.4]);
  railCircuitPts.push([238, y, 131.6]);
  railCircuitPts.push([244, y, 129.8]);
  railCircuitPts.push([244, y, 126.2]);
  railCircuitPts.push([238, y, 124.4]);
  railCircuitPts.push([230, y, 125.6]);
  // 4. SE curved ascending ramp reverse (inner/north lane = -right)
  for (let i = 20; i >= 0; i--) pushRailSample(railSECurve, i / 20, -1, 2.05);
  // 5. Elevated south span westbound (+70 -> -80)
  for (let x = 70; x >= -80; x -= 25) railCircuitPts.push([x, 13.27, 125.95]);
  // 6. SW curved descending ramp (note SW runs -X, so +right is NORTH/z=125.95)
  for (let i = 0; i <= 20; i++) pushRailSample(railSWCurve, i / 20, 1, 2.05);
  // 7. West Station Boulevard smooth teardrop turnaround (stays inside z ∈ [122, 134])
  railCircuitPts.push([-230, y, 125.6]);
  railCircuitPts.push([-238, y, 124.4]);
  railCircuitPts.push([-244, y, 126.2]);
  railCircuitPts.push([-244, y, 129.8]);
  railCircuitPts.push([-238, y, 131.6]);
  railCircuitPts.push([-230, y, 130.4]);
  // 8. SW curved ascending ramp reverse (south lane = -right)
  for (let i = 20; i >= 0; i--) pushRailSample(railSWCurve, i / 20, -1, 2.05);

  const railCircuitCurve = new THREE.CatmullRomCurve3(
    railCircuitPts.map(([px, py, pz]) => new THREE.Vector3(px, py, pz)),
    true,
    'centripetal'
  );
  railCircuitCurve.arcLengthDivisions = 600;
  const loopRailCircuit: LaneRoute = {
    id: 'loop-rail-grand-circuit',
    label: 'Railway-Side Skyway Ramp Circuit',
    curve: railCircuitCurve,
    length: railCircuitCurve.getLength(),
    closed: true,
    isElevated: true,
    stops: [],
  };

  // Continuous bidirectional North Loop ramp circuit (exact mirror of SE/SW on z = -128):
  // Shares exact north elevated CircularLoopSkyway lanes (±2.05m around z=-128, y=13.27m)
  const neCurve = getLoopRampCurve('loop-ramp-ne');
  const nwCurve = getLoopRampCurve('loop-ramp-nw');
  const northCircuitPts: [number, number, number][] = [];
  const pushNorthSample = (
    curve: THREE.CatmullRomCurve3,
    t: number,
    latSign: number,
    latMag = 2.05
  ) => {
    const p = curve.getPointAt(t);
    const tan = curve.getTangentAt(t).normalize();
    const right = new THREE.Vector3().crossVectors(tan, loopUp).normalize();
    const out = p.clone().addScaledVector(right, latSign * latMag);
    northCircuitPts.push([out.x, out.y + 0.07, out.z]);
  };
  for (let x = -70; x <= 80; x += 25) northCircuitPts.push([x, 13.27, -125.95]);
  for (let i = 0; i <= 20; i++) pushNorthSample(neCurve, i / 20, 1, 2.05);
  northCircuitPts.push([230, y, -125.6]);
  northCircuitPts.push([238, y, -124.4]);
  northCircuitPts.push([244, y, -126.2]);
  northCircuitPts.push([244, y, -129.8]);
  northCircuitPts.push([238, y, -131.6]);
  northCircuitPts.push([230, y, -130.4]);
  for (let i = 20; i >= 0; i--) pushNorthSample(neCurve, i / 20, -1, 2.05);
  for (let x = 70; x >= -80; x -= 25) northCircuitPts.push([x, 13.27, -130.05]);
  for (let i = 0; i <= 20; i++) pushNorthSample(nwCurve, i / 20, 1, 2.05);
  northCircuitPts.push([-230, y, -130.4]);
  northCircuitPts.push([-238, y, -131.6]);
  northCircuitPts.push([-244, y, -129.8]);
  northCircuitPts.push([-244, y, -126.2]);
  northCircuitPts.push([-238, y, -124.4]);
  northCircuitPts.push([-230, y, -125.6]);
  for (let i = 20; i >= 0; i--) pushNorthSample(nwCurve, i / 20, -1, 2.05);

  const northCircuitCurve = new THREE.CatmullRomCurve3(
    northCircuitPts.map(([px, py, pz]) => new THREE.Vector3(px, py, pz)),
    true,
    'centripetal'
  );
  northCircuitCurve.arcLengthDivisions = 600;
  const loopNorthCircuit: LaneRoute = {
    id: 'loop-north-ramps-circuit',
    label: 'North Loop Ramp Circuit',
    curve: northCircuitCurve,
    length: northCircuitCurve.getLength(),
    closed: true,
    isElevated: true,
    stops: [],
  };

  cachedRoutes = [
    grandCW,
    grandCWOuter,
    grandCCW,
    grandCCWOuter,
    outerCW,
    outerCWOuter,
    outerCCW,
    outerCCWOuter,
    medicalLoop,
    medicalLoopRev,
    eastLoop,
    eastLoopRev,
    skywayEB,
    skywayEBOuter,
    skywayWB,
    skywayWBOuter,
    skywayWtoS,
    skywayStoE,
    skywayEtoS,
    skywayStoW,
    loopCW,
    loopCCW,
    loopRailCircuit,
    loopNorthCircuit,
  ];
  return cachedRoutes;
}
