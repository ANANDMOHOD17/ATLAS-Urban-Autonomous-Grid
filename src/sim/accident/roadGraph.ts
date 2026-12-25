import * as THREE from 'three';
import { ELEV } from '../../city/CityConfig';
import { JunctionId } from '../traffic/TrafficTypes';
import { ZoneKey } from '../../store/atlasStore';

/**
 * Connected Metropolitan Road Graph & Dijkstra Pathfinding for Accident Simulation
 * - Exact 5×5 arterial road grid (X, Z ∈ {-128, -64, 0, 64, 128})
 * - Connected depot nodes for ATLAS General Hospital ER Bay & Fire Station 01
 * - Strict India Left-Hand Traffic (LHT) lane offsets & smooth filleted corners
 * - Guarantees ZERO building clipping and continuous road-following motion!
 */

export const ROAD_COORDS = [-128, -64, 0, 64, 128] as const;
export const LHT_LANE_OFFSET = 2.05; // left side of travel direction on 14m 4-lane roads

export interface AccidentLocation {
  x: number;
  z: number;
  zone: ZoneKey;
  junctionId: JunctionId;
  label: string;
  isCustomRoadPoint: boolean;
  roadAxis?: 'ns' | 'ew' | 'intersection';
}

export const ZONE_DEFAULT_LOCATIONS: Record<ZoneKey, AccidentLocation> = {
  A: {
    x: 64,
    z: -64,
    zone: 'A',
    junctionId: 'J1',
    label: 'J1 · Downtown Junction',
    isCustomRoadPoint: false,
    roadAxis: 'intersection',
  },
  B: {
    x: -64,
    z: -64,
    zone: 'B',
    junctionId: 'J2',
    label: 'J2 · Greenview Junction',
    isCustomRoadPoint: false,
    roadAxis: 'intersection',
  },
  C: {
    x: 64,
    z: 64,
    zone: 'C',
    junctionId: 'J3',
    label: 'J3 · Tech & Logistics Junction',
    isCustomRoadPoint: false,
    roadAxis: 'intersection',
  },
  D: {
    x: -64,
    z: 64,
    zone: 'D',
    junctionId: 'J4',
    label: 'J4 · Medical Junction',
    isCustomRoadPoint: false,
    roadAxis: 'intersection',
  },
};

export const DEPOT_POSITIONS = {
  hospitalBay: { x: -96.75, z: 46.5 },
  hospitalGate: { x: -64, z: 46.5 },
  fireStationBay: { x: -86.0, z: 112.5 },
  fireStationGate: { x: -86.0, z: 128.0 },
  towDepot: { x: 128.0, z: 128.0 },
} as const;

export function getNearestJunction(x: number, z: number): JunctionId {
  const candidates: { id: JunctionId; x: number; z: number }[] = [
    { id: 'J1', x: 64, z: -64 },
    { id: 'J2', x: -64, z: -64 },
    { id: 'J3', x: 64, z: 64 },
    { id: 'J4', x: -64, z: 64 },
  ];
  let best = candidates[0];
  let bestD = Infinity;
  for (const c of candidates) {
    const d = Math.hypot(c.x - x, c.z - z);
    if (d < bestD) {
      bestD = d;
      best = c;
    }
  }
  return best.id;
}

export function getZoneForCoord(x: number, z: number): ZoneKey {
  if (x >= 0 && z < 0) return 'A';
  if (x < 0 && z < 0) return 'B';
  if (x >= 0 && z >= 0) return 'C';
  return 'D';
}

/**
 * Snaps an arbitrary world XZ click to the nearest valid arterial road axis.
 * Returns null if the click is too far from any road centerline (> 10.5m).
 */
export function snapWorldClickToRoad(rawX: number, rawZ: number): AccidentLocation | null {
  if (rawX < -136 || rawX > 136 || rawZ < -136 || rawZ > 136) return null;

  let bestNS = 0;
  let bestNSDist = Infinity;
  for (const c of ROAD_COORDS) {
    const d = Math.abs(rawX - c);
    if (d < bestNSDist) {
      bestNSDist = d;
      bestNS = c;
    }
  }

  let bestEW = 0;
  let bestEWDist = Infinity;
  for (const c of ROAD_COORDS) {
    const d = Math.abs(rawZ - c);
    if (d < bestEWDist) {
      bestEWDist = d;
      bestEW = c;
    }
  }

  if (Math.min(bestNSDist, bestEWDist) > 10.5) return null;

  let x = rawX;
  let z = rawZ;
  let roadAxis: 'ns' | 'ew' | 'intersection' = 'intersection';

  if (bestNSDist < 9 && bestEWDist < 9) {
    x = bestNS;
    z = bestEW;
    roadAxis = 'intersection';
  } else if (bestNSDist <= bestEWDist) {
    x = bestNS;
    z = THREE.MathUtils.clamp(rawZ, -124, 124);
    roadAxis = 'ns';
  } else {
    x = THREE.MathUtils.clamp(rawX, -124, 124);
    z = bestEW;
    roadAxis = 'ew';
  }

  const zone = getZoneForCoord(x, z);
  const junctionId = getNearestJunction(x, z);
  const label =
    roadAxis === 'intersection'
      ? `Intersection (${Math.round(x)}, ${Math.round(z)}) · Zone ${zone}`
      : `Road Point (${Math.round(x)}, ${Math.round(z)}) · Zone ${zone}`;

  return { x, z, zone, junctionId, label, isCustomRoadPoint: true, roadAxis };
}

interface GraphNode {
  id: string;
  x: number;
  z: number;
  edges: { to: string; weight: number }[];
}

function buildRoadGraph(extraPoints: { id: string; x: number; z: number }[]): Map<string, GraphNode> {
  const nodes = new Map<string, GraphNode>();

  const ensureNode = (id: string, x: number, z: number) => {
    if (!nodes.has(id)) nodes.set(id, { id, x, z, edges: [] });
    return nodes.get(id)!;
  };
  const connect = (aId: string, bId: string) => {
    const a = nodes.get(aId)!;
    const b = nodes.get(bId)!;
    const w = Math.hypot(b.x - a.x, b.z - a.z);
    if (!a.edges.some((e) => e.to === bId)) a.edges.push({ to: bId, weight: w });
    if (!b.edges.some((e) => e.to === aId)) b.edges.push({ to: aId, weight: w });
  };

  // Base 5×5 intersections
  for (const x of ROAD_COORDS) {
    for (const z of ROAD_COORDS) {
      ensureNode(`g_${x}_${z}`, x, z);
    }
  }

  // Group collinear nodes along each NS road and EW road so custom points + gates split edges cleanly!
  const nsBuckets = new Map<number, GraphNode[]>();
  const ewBuckets = new Map<number, GraphNode[]>();
  for (const c of ROAD_COORDS) {
    nsBuckets.set(c, []);
    ewBuckets.set(c, []);
  }
  for (const n of nodes.values()) {
    if (nsBuckets.has(n.x)) nsBuckets.get(n.x)!.push(n);
    if (ewBuckets.has(n.z)) ewBuckets.get(n.z)!.push(n);
  }

  const attachOnAxis = (id: string, x: number, z: number) => {
    const node = ensureNode(id, x, z);
    for (const rx of ROAD_COORDS) {
      if (Math.abs(x - rx) < 0.05) nsBuckets.get(rx)!.push(node);
    }
    for (const rz of ROAD_COORDS) {
      if (Math.abs(z - rz) < 0.05) ewBuckets.get(rz)!.push(node);
    }
    return node;
  };

  // Fixed depot gate nodes strictly sitting on the road centerline
  attachOnAxis('hospitalGate', DEPOT_POSITIONS.hospitalGate.x, DEPOT_POSITIONS.hospitalGate.z);
  attachOnAxis('fireStationGate', DEPOT_POSITIONS.fireStationGate.x, DEPOT_POSITIONS.fireStationGate.z);

  for (const ep of extraPoints) {
    attachOnAxis(ep.id, ep.x, ep.z);
  }

  // Connect sorted neighbors along every NS & EW corridor
  nsBuckets.forEach((list) => {
    list.sort((a, b) => a.z - b.z);
    for (let i = 0; i < list.length - 1; i++) {
      if (list[i].id !== list[i + 1].id && Math.hypot(list[i + 1].x - list[i].x, list[i + 1].z - list[i].z) > 0.05) {
        connect(list[i].id, list[i + 1].id);
      }
    }
  });
  ewBuckets.forEach((list) => {
    list.sort((a, b) => a.x - b.x);
    for (let i = 0; i < list.length - 1; i++) {
      if (list[i].id !== list[i + 1].id && Math.hypot(list[i + 1].x - list[i].x, list[i + 1].z - list[i].z) > 0.05) {
        connect(list[i].id, list[i + 1].id);
      }
    }
  });

  // Connect Hospital ER Bay & Fire Station 01 aprons directly to their road gates
  ensureNode('hospitalBay', DEPOT_POSITIONS.hospitalBay.x, DEPOT_POSITIONS.hospitalBay.z);
  connect('hospitalBay', 'hospitalGate');

  ensureNode('fireStationBay', DEPOT_POSITIONS.fireStationBay.x, DEPOT_POSITIONS.fireStationBay.z);
  connect('fireStationBay', 'fireStationGate');

  return nodes;
}

function dijkstra(nodes: Map<string, GraphNode>, startId: string, endId: string): { x: number; z: number }[] {
  const dist = new Map<string, number>();
  const prev = new Map<string, string | null>();
  const unvisited = new Set<string>(nodes.keys());

  for (const id of unvisited) {
    dist.set(id, Infinity);
    prev.set(id, null);
  }
  dist.set(startId, 0);

  while (unvisited.size > 0) {
    let curr: string | null = null;
    let bestD = Infinity;
    for (const id of unvisited) {
      const d = dist.get(id)!;
      if (d < bestD) {
        bestD = d;
        curr = id;
      }
    }
    if (!curr || curr === endId || bestD === Infinity) break;
    unvisited.delete(curr);

    const node = nodes.get(curr)!;
    for (const edge of node.edges) {
      if (!unvisited.has(edge.to)) continue;
      const alt = bestD + edge.weight;
      if (alt < dist.get(edge.to)!) {
        dist.set(edge.to, alt);
        prev.set(edge.to, curr);
      }
    }
  }

  const path: { x: number; z: number }[] = [];
  let step: string | null = endId;
  while (step) {
    const n = nodes.get(step);
    if (n) path.push({ x: n.x, z: n.z });
    step = prev.get(step) ?? null;
  }
  path.reverse();
  return path;
}

/** Shifts a road centerline polyline into India Left-Hand Traffic (left of travel direction) & rounds corners */
function offsetPolylineLHTAndFillet(
  rawPts: { x: number; z: number }[],
  laneOffset = LHT_LANE_OFFSET,
  keepEndpointsExact = false
): THREE.CatmullRomCurve3 {
  const y = ELEV.asphalt + 0.08;
  // Remove near-duplicate points
  const pts: { x: number; z: number }[] = [];
  for (const p of rawPts) {
    const last = pts[pts.length - 1];
    if (!last || Math.hypot(p.x - last.x, p.z - last.z) > 0.25) pts.push(p);
  }
  if (pts.length < 2) {
    return new THREE.CatmullRomCurve3([new THREE.Vector3(pts[0]?.x ?? 0, y, pts[0]?.z ?? 0), new THREE.Vector3((pts[0]?.x ?? 0) + 1, y, pts[0]?.z ?? 0)]);
  }

  // Offset each segment perpendicular LEFT (in XZ Y-up: forward = (fx, fz) -> LEFT = (fz, -fx))
  const segOff: { ax: number; az: number; bx: number; bz: number; lx: number; lz: number }[] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dz) || 1;
    const fx = dx / len;
    const fz = dz / len;
    const lx = fz; // cross((fx,0,fz), (0,-1,0)) = (fz, 0, -fx) => left of travel!
    const lz = -fx;
    segOff.push({
      ax: a.x + lx * laneOffset,
      az: a.z + lz * laneOffset,
      bx: b.x + lx * laneOffset,
      bz: b.z + lz * laneOffset,
      lx,
      lz,
    });
  }

  const shifted: THREE.Vector3[] = [];
  if (keepEndpointsExact) {
    shifted.push(new THREE.Vector3(pts[0].x, y, pts[0].z));
  } else {
    shifted.push(new THREE.Vector3(segOff[0].ax, y, segOff[0].az));
  }

  for (let i = 0; i < segOff.length - 1; i++) {
    const s1 = segOff[i];
    const s2 = segOff[i + 1];
    const mx = (s1.bx + s2.ax) * 0.5;
    const mz = (s1.bz + s2.az) * 0.5;
    const v1x = s1.bx - s1.ax;
    const v1z = s1.bz - s1.az;
    const v2x = s2.bx - s2.ax;
    const v2z = s2.bz - s2.az;
    const l1 = Math.hypot(v1x, v1z) || 1;
    const l2 = Math.hypot(v2x, v2z) || 1;
    const dot = (v1x * v2x + v1z * v2z) / (l1 * l2);

    if (dot < 0.92) {
      // Smooth corner fillet
      const r = Math.min(4.6, l1 * 0.42, l2 * 0.42);
      shifted.push(new THREE.Vector3(s1.bx - (v1x / l1) * r, y, s1.bz - (v1z / l1) * r));
      shifted.push(new THREE.Vector3(mx, y, mz));
      shifted.push(new THREE.Vector3(s2.ax + (v2x / l2) * r, y, s2.az + (v2z / l2) * r));
    } else {
      shifted.push(new THREE.Vector3(mx, y, mz));
    }
  }

  const lastSeg = segOff[segOff.length - 1];
  if (keepEndpointsExact) {
    shifted.push(new THREE.Vector3(pts[pts.length - 1].x, y, pts[pts.length - 1].z));
  } else {
    shifted.push(new THREE.Vector3(lastSeg.bx, y, lastSeg.bz));
  }

  const curve = new THREE.CatmullRomCurve3(shifted, false, 'centripetal', 0.25);
  curve.arcLengthDivisions = 400;
  return curve;
}

export interface PlannedRoute {
  curve: THREE.CatmullRomCurve3;
  length: number;
  junctionIds: JunctionId[];
}

function collectJunctionsOnPath(pts: { x: number; z: number }[]): JunctionId[] {
  const found: JunctionId[] = [];
  const jCoords: { id: JunctionId; x: number; z: number }[] = [
    { id: 'J1', x: 64, z: -64 },
    { id: 'J2', x: -64, z: -64 },
    { id: 'J3', x: 64, z: 64 },
    { id: 'J4', x: -64, z: 64 },
  ];
  for (const p of pts) {
    for (const jc of jCoords) {
      if (Math.hypot(p.x - jc.x, p.z - jc.z) < 6 && !found.includes(jc.id)) {
        found.push(jc.id);
      }
    }
  }
  return found;
}

export function planRoadRoute(
  fromKey: 'hospitalBay' | 'fireStationBay' | 'towDepot' | 'custom',
  toKey: 'hospitalBay' | 'fireStationBay' | 'towDepot' | 'custom',
  customTarget: { x: number; z: number },
  customStart?: { x: number; z: number },
  laneOffset = LHT_LANE_OFFSET,
  keepEndpointsExact = false
): PlannedRoute {
  const extras: { id: string; x: number; z: number }[] = [];
  if (fromKey === 'custom' && customStart) extras.push({ id: 'startCustom', x: customStart.x, z: customStart.z });
  if (toKey === 'custom') extras.push({ id: 'endCustom', x: customTarget.x, z: customTarget.z });
  if (fromKey === 'towDepot' || toKey === 'towDepot') {
    extras.push({ id: 'towDepot', x: DEPOT_POSITIONS.towDepot.x, z: DEPOT_POSITIONS.towDepot.z });
  }

  const graph = buildRoadGraph(extras);
  const startId = fromKey === 'custom' ? 'startCustom' : fromKey;
  const endId = toKey === 'custom' ? 'endCustom' : toKey;

  const rawPts = dijkstra(graph, startId, endId);
  const curve = offsetPolylineLHTAndFillet(rawPts, laneOffset, keepEndpointsExact);
  return {
    curve,
    length: curve.getLength(),
    junctionIds: collectJunctionsOnPath(rawPts),
  };
}

/**
 * Generates two road-following collision trajectories arriving from different directions
 * (strictly inside valid LHT road lanes, starting ~62m away out of close-up view).
 */
export function buildCollisionApproachCurves(
  loc: AccidentLocation,
  type: 'head-on' | 'side-impact'
): {
  carA: THREE.CatmullRomCurve3;
  carB: THREE.CatmullRomCurve3;
  impactPos: THREE.Vector3;
  skidDirA: [number, number];
  skidDirB: [number, number];
  fireStandPos: [number, number];
  ambStandPos: [number, number];
} {
  const y = ELEV.asphalt + 0.08;
  const cx = loc.x;
  const cz = loc.z;
  const dist = 58; // spawn 58m out along connected roads!

  let aStart: [number, number];
  let aEnd: [number, number];
  let bStart: [number, number];
  let bEnd: [number, number];
  let fireStandPos: [number, number];
  let ambStandPos: [number, number];

  if (type === 'head-on') {
    if (loc.roadAxis === 'ns') {
      // Northbound vs Southbound drifting into shared collision lane
      aStart = [cx - LHT_LANE_OFFSET, cz + dist];
      aEnd = [cx - 0.5, cz + 1.9];
      bStart = [cx + LHT_LANE_OFFSET, cz - dist];
      bEnd = [cx + 0.4, cz - 1.9];
      fireStandPos = [cx - 4.8, cz + 11.5];
      ambStandPos = [cx + 4.8, cz - 11.5];
    } else {
      // Eastbound vs Westbound drifting into shared collision lane
      aStart = [cx - dist, cz - LHT_LANE_OFFSET];
      aEnd = [cx - 1.9, cz - 0.4];
      bStart = [cx + dist, cz + LHT_LANE_OFFSET];
      bEnd = [cx + 1.9, cz + 0.5];
      fireStandPos = [cx - 11.5, cz + 4.8];
      ambStandPos = [cx + 11.5, cz - 4.8];
    }
  } else {
    // Side impact (T-bone at intersection or cross-lane drift on straight road)
    if (loc.roadAxis === 'intersection') {
      aStart = [cx - dist, cz - LHT_LANE_OFFSET];
      aEnd = [cx - 1.4, cz - 0.6];
      bStart = [cx - LHT_LANE_OFFSET, cz + dist];
      bEnd = [cx + 0.6, cz + 1.6];
      fireStandPos = [cx - 11.5, cz + 4.2];
      ambStandPos = [cx + 11.5, cz - 4.2];
    } else if (loc.roadAxis === 'ns') {
      aStart = [cx - LHT_LANE_OFFSET, cz + dist];
      aEnd = [cx - 0.6, cz + 1.2];
      bStart = [cx - 34, cz - LHT_LANE_OFFSET];
      bEnd = [cx + 1.2, cz - 0.9];
      fireStandPos = [cx - 4.8, cz + 11.5];
      ambStandPos = [cx + 4.8, cz - 11.5];
    } else {
      aStart = [cx - dist, cz - LHT_LANE_OFFSET];
      aEnd = [cx - 1.2, cz - 0.6];
      bStart = [cx + LHT_LANE_OFFSET, cz - 34];
      bEnd = [cx + 0.9, cz + 1.2];
      fireStandPos = [cx - 11.5, cz + 4.8];
      ambStandPos = [cx + 11.5, cz - 4.8];
    }
  }

  // Clamp straight road approach segments safely inside city bounds (never off edge)
  const clampIn = (v: number) => THREE.MathUtils.clamp(v, -130, 130);
  const aMid: [number, number] = [
    (clampIn(aStart[0]) + aEnd[0]) * 0.5,
    (clampIn(aStart[1]) + aEnd[1]) * 0.5,
  ];
  const bMid: [number, number] = [
    (clampIn(bStart[0]) + bEnd[0]) * 0.5,
    (clampIn(bStart[1]) + bEnd[1]) * 0.5,
  ];

  // For straight-road side-impact, route the cross car neatly out of the nearest perpendicular side road or curved drift
  const carA = new THREE.CatmullRomCurve3(
    [
      new THREE.Vector3(clampIn(aStart[0]), y, clampIn(aStart[1])),
      new THREE.Vector3(aMid[0], y, aMid[1]),
      new THREE.Vector3(aEnd[0], y, aEnd[1]),
    ],
    false,
    'centripetal'
  );
  const carB = new THREE.CatmullRomCurve3(
    [
      new THREE.Vector3(clampIn(bStart[0]), y, clampIn(bStart[1])),
      new THREE.Vector3(bMid[0], y, bMid[1]),
      new THREE.Vector3(bEnd[0], y, bEnd[1]),
    ],
    false,
    'centripetal'
  );

  // If straight-road side impact, keep carB strictly on the road corridor (swerving across opposite lane!)
  if (loc.roadAxis === 'ns' && type === 'side-impact') {
    const startX = cx + 4.8;
    const startZ = cz - dist;
    carB.points = [
      new THREE.Vector3(startX, y, clampIn(startZ)),
      new THREE.Vector3(cx + 3.2, y, cz - 14),
      new THREE.Vector3(cx + 0.8, y, cz - 1.1),
    ];
    carB.updateArcLengths();
  } else if (loc.roadAxis === 'ew' && type === 'side-impact') {
    const startX = cx + dist;
    const startZ = cz + 4.8;
    carB.points = [
      new THREE.Vector3(clampIn(startX), y, startZ),
      new THREE.Vector3(cx + 14, y, cz + 3.2),
      new THREE.Vector3(cx + 1.1, y, cz + 0.8),
    ];
    carB.updateArcLengths();
  }

  const dAx = aEnd[0] - clampIn(aStart[0]);
  const dAz = aEnd[1] - clampIn(aStart[1]);
  const lA = Math.hypot(dAx, dAz) || 1;
  const dBx = bEnd[0] - carB.points[0].x;
  const dBz = bEnd[1] - carB.points[0].z;
  const lB = Math.hypot(dBx, dBz) || 1;

  return {
    carA,
    carB,
    impactPos: new THREE.Vector3(cx, y, cz),
    skidDirA: [dAx / lA, dAz / lA],
    skidDirB: [dBx / lB, dBz / lB],
    fireStandPos,
    ambStandPos,
  };
}
