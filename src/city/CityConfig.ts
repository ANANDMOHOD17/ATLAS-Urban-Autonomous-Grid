import { CameraPresetId, DistrictId } from '../store/useCityStore';

/**
 * ATLAS – URBAN AUTONOMOUS GRID
 * Centralized Metropolitan Spatial Configuration
 *
 * Coordinate System:
 *   Y = Up (0 = ground plane)
 *   X = East (+) / West (-)
 *   Z = South (+) / North (-)
 *   Core city footprint: X in [-136.5, +136.5], Z in [-136.5, +188]
 */

export interface RoadAxis {
  coord: number;
  width: number; // asphalt width
  sidewalk: number; // sidewalk width on each side
  isOuter: boolean;
  name: string;
}

export interface JunctionDef {
  id: string;
  label: string;
  x: number;
  z: number;
  district: DistrictId;
  accentColor: string;
}

export interface SuperblockBounds {
  col: number;
  row: number;
  district: DistrictId;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  centerX: number;
  centerZ: number;
  width: number;
  depth: number;
}

export interface BuildingCollider {
  id: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  maxY: number;
}

export interface CameraPresetConfig {
  id: CameraPresetId;
  label: string;
  district: DistrictId;
  landmark: string;
  description: string;
  position: [number, number, number];
  target: [number, number, number];
}

export interface DistrictMeta {
  id: DistrictId;
  zone: string;
  name: string;
  junctionId: string;
  summary: string;
  color: string;
  center: [number, number];
}

// ============================================================================
// ELEVATIONS (strictly layered to prevent z-fighting)
// ============================================================================
export const ELEV = {
  outerGround: -0.18,
  cityBase: -0.06,
  asphalt: 0.02,
  roadMarking: 0.055,
  lightPool: 0.068,
  railBallast: 0.04,
  railSleeper: 0.14,
  railTop: 0.28,
  sidewalk: 0.22,
  parkGrass: 0.25,
  parkPath: 0.285,
  flyoverPeakY: 13.8,
  flyoverCruiseY: 12.2,
} as const;

// ============================================================================
// ROAD NETWORK AXES (ALL 10 corridors upgraded to 4-lane 14m width!)
// Outer beltways keep width/2 + sidewalk = 7.0 + 1.5 = 8.5m (exact invariant
// with prior 6.0 + 2.5 = 8.5m, so ZERO buildings, trees or walls shift!)
// ============================================================================
export const NS_ROADS: RoadAxis[] = [
  { coord: -128, width: 14, sidewalk: 1.5, isOuter: true, name: 'West Ring Expressway' },
  { coord: -64, width: 14, sidewalk: 3.0, isOuter: false, name: 'Greenview / Medical Ave' },
  { coord: 0, width: 14, sidewalk: 3.0, isOuter: false, name: 'ATLAS Central Spine' },
  { coord: 64, width: 14, sidewalk: 3.0, isOuter: false, name: 'Downtown / Tech Ave' },
  { coord: 128, width: 14, sidewalk: 1.5, isOuter: true, name: 'East Ring Expressway' },
];

export const EW_ROADS: RoadAxis[] = [
  { coord: -128, width: 14, sidewalk: 1.5, isOuter: true, name: 'North Ring Expressway' },
  { coord: -64, width: 14, sidewalk: 3.0, isOuter: false, name: 'North Grand Boulevard' },
  { coord: 0, width: 14, sidewalk: 3.0, isOuter: false, name: 'Skyway Central Boulevard' },
  { coord: 64, width: 14, sidewalk: 3.0, isOuter: false, name: 'Civic / Logistics Boulevard' },
  { coord: 128, width: 14, sidewalk: 1.5, isOuter: true, name: 'Station Boulevard' },
];

export const CITY_EXTENT = {
  minX: -136.5,
  maxX: 136.5,
  minZ: -136.5,
  maxZ: 188,
  horizonSize: 960,
} as const;

// ============================================================================
// DISTRICTS METADATA
// ============================================================================
export const DISTRICTS: Record<DistrictId, DistrictMeta> = {
  downtown: {
    id: 'downtown',
    zone: 'ZONE A',
    name: 'Downtown Hub',
    junctionId: 'J1',
    summary: 'High-density central business core with curtain-wall supertall towers and sky lobbies.',
    color: '#22d3ee',
    center: [64, -64],
  },
  greenview: {
    id: 'greenview',
    zone: 'ZONE B',
    name: 'Greenview Residential',
    junctionId: 'J2',
    summary: 'Residential towers, terraced apartments and landscaped central park with fountain.',
    color: '#34d399',
    center: [-64, -64],
  },
  'tech-logistics': {
    id: 'tech-logistics',
    zone: 'ZONE C',
    name: 'Tech & Logistics',
    junctionId: 'J3',
    summary: 'Innovation offices, distribution warehouses, utility substation and active roadwork site.',
    color: '#f59e0b',
    center: [64, 64],
  },
  'medical-civic': {
    id: 'medical-civic',
    zone: 'ZONE D',
    name: 'Medical & Civic',
    junctionId: 'J4',
    summary: 'Main Hospital campus, emergency drop-off, metro police, fire station and civic hall.',
    color: '#60a5fa',
    center: [-64, 64],
  },
  railway: {
    id: 'railway',
    zone: 'CORRIDOR',
    name: 'Central Railway Station',
    junctionId: 'J0',
    summary: 'Multi-track electrified transit hub with vaulted concourse and express train platforms.',
    color: '#818cf8',
    center: [0, 156],
  },
};

// ============================================================================
// MAJOR JUNCTIONS
// ============================================================================
export const JUNCTIONS: JunctionDef[] = [
  { id: 'J1', label: 'J1 · DOWNTOWN JUNCTION', x: 64, z: -64, district: 'downtown', accentColor: '#22d3ee' },
  { id: 'J2', label: 'J2 · GREENVIEW JUNCTION', x: -64, z: -64, district: 'greenview', accentColor: '#34d399' },
  { id: 'J3', label: 'J3 · TECH & LOGISTICS JUNCTION', x: 64, z: 64, district: 'tech-logistics', accentColor: '#f59e0b' },
  { id: 'J4', label: 'J4 · MEDICAL JUNCTION', x: -64, z: 64, district: 'medical-civic', accentColor: '#60a5fa' },
  { id: 'J0', label: 'CENTRAL SKYWAY INTERCHANGE', x: 0, z: 0, district: 'downtown', accentColor: '#38bdf8' },
];

// ============================================================================
// COMPUTED SUPERBLOCKS (4 × 4 interior plots between road corridors)
// ============================================================================
function computeSuperblocks(): SuperblockBounds[] {
  const blocks: SuperblockBounds[] = [];
  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 4; col++) {
      const westRoad = NS_ROADS[col];
      const eastRoad = NS_ROADS[col + 1];
      const northRoad = EW_ROADS[row];
      const southRoad = EW_ROADS[row + 1];

      const minX = westRoad.coord + westRoad.width / 2 + westRoad.sidewalk;
      const maxX = eastRoad.coord - eastRoad.width / 2 - eastRoad.sidewalk;
      const minZ = northRoad.coord + northRoad.width / 2 + northRoad.sidewalk;
      const maxZ = southRoad.coord - southRoad.width / 2 - southRoad.sidewalk;

      let district: DistrictId;
      if (col < 2 && row < 2) district = 'greenview';
      else if (col >= 2 && row < 2) district = 'downtown';
      else if (col < 2 && row >= 2) district = 'medical-civic';
      else district = 'tech-logistics';

      blocks.push({
        col,
        row,
        district,
        minX,
        maxX,
        minZ,
        maxZ,
        centerX: (minX + maxX) / 2,
        centerZ: (minZ + maxZ) / 2,
        width: maxX - minX,
        depth: maxZ - minZ,
      });
    }
  }
  return blocks;
}

export const SUPERBLOCKS: SuperblockBounds[] = computeSuperblocks();

export function getBlock(col: number, row: number): SuperblockBounds {
  const found = SUPERBLOCKS.find((b) => b.col === col && b.row === row);
  if (!found) throw new Error(`Superblock (${col},${row}) not found`);
  return found;
}

// ============================================================================
// FLYOVER SKYWAY GEOMETRY CONFIGURATION
// ============================================================================
export const FLYOVER_MAIN_POINTS: [number, number, number][] = [
  [-196, 0.12, 0],
  [-168, 1.5, 0],
  [-142, 4.1, 0],
  [-116, 6.9, 0],
  [-86, 9.9, 0],
  [-54, 12.1, 0],
  [-24, 13.4, 0],
  [0, 13.8, 0],
  [24, 13.4, 0],
  [54, 12.1, 0],
  [86, 9.9, 0],
  [116, 6.9, 0],
  [142, 4.1, 0],
  [168, 1.5, 0],
  [196, 0.12, 0],
];

// Sweeping curved south exit/entry connector tucked seamlessly into south curb of widened 4-lane main flyover deck
export const FLYOVER_BRANCH_POINTS: [number, number, number][] = [
  [0, 13.78, 6.55],
  [0, 13.1, 12.5],
  [0, 11.85, 24],
  [0, 10.1, 38],
  [0, 7.6, 58],
  [0, 4.2, 82],
  [0, 1.25, 102],
  [0, 0.12, 116],
];

export const FLYOVER_DECK_WIDTH = 13.6;
export const FLYOVER_BRANCH_WIDTH = 6.8;

// ============================================================================
// CIRCULAR ELEVATED LOOP SKYWAY (outer ring corridor ±128, zero building overlap)
// Smooth rounded-corner perimeter viaduct at Y = 11.4m (clears E-W Flyover ramp at x=±128, y≈5.8)
// ============================================================================
function buildCircularLoopPoints(): [number, number, number][] {
  const half = 128;
  const cornerR = 30;
  const y = 13.2;
  const arcSteps = 10;
  const corners: { cx: number; cz: number; startA: number; endA: number }[] = [
    // NE corner (+x, -z)
    { cx: half - cornerR, cz: -half + cornerR, startA: -Math.PI / 2, endA: 0 },
    // SE corner (+x, +z)
    { cx: half - cornerR, cz: half - cornerR, startA: 0, endA: Math.PI / 2 },
    // SW corner (-x, +z)
    { cx: -half + cornerR, cz: half - cornerR, startA: Math.PI / 2, endA: Math.PI },
    // NW corner (-x, -z)
    { cx: -half + cornerR, cz: -half + cornerR, startA: Math.PI, endA: (Math.PI * 3) / 2 },
  ];

  const pts: [number, number, number][] = [];
  corners.forEach((c) => {
    for (let i = 0; i <= arcSteps; i++) {
      const a = c.startA + (i / arcSteps) * (c.endA - c.startA);
      pts.push([c.cx + Math.cos(a) * cornerR, y, c.cz + Math.sin(a) * cornerR]);
    }
  });
  return pts;
}

export const CIRCULAR_LOOP_POINTS: [number, number, number][] = buildCircularLoopPoints();
export const CIRCULAR_LOOP_DECK_WIDTH = 8.4;

// Upgraded North Entry/Exit Ramps (full 8.4m two-way centripetal ramps mirroring SE & SW)
export const CIRCULAR_LOOP_RAMPS: {
  id: 'loop-ramp-nw' | 'loop-ramp-ne';
  side: 1 | -1;
  width: number;
  points: [number, number, number][];
}[] = [
  {
    id: 'loop-ramp-nw',
    side: -1,
    width: CIRCULAR_LOOP_DECK_WIDTH,
    points: [
      [-84, 13.2, -128.0],
      [-96, 13.18, -128.0],
      [-106, 12.6, -129.6],
      [-118, 11.1, -135.2],
      [-132, 9.05, -142.2],
      [-148, 6.65, -146.4],
      [-166, 4.1, -146.0],
      [-184, 1.85, -139.6],
      [-200, 0.48, -131.2],
      [-212, 0.08, -128.0],
      [-222, 0.08, -128.0],
    ],
  },
  {
    id: 'loop-ramp-ne',
    side: 1,
    width: CIRCULAR_LOOP_DECK_WIDTH,
    points: [
      [84, 13.2, -128.0],
      [96, 13.18, -128.0],
      [106, 12.6, -129.6],
      [118, 11.1, -135.2],
      [132, 9.05, -142.2],
      [148, 6.65, -146.4],
      [166, 4.1, -146.0],
      [184, 1.85, -139.6],
      [200, 0.48, -131.2],
      [212, 0.08, -128.0],
      [222, 0.08, -128.0],
    ],
  },
];

// Bidirectional Railway Station-side curved ramp extensions continuing tangentially
// from the south edge of CircularLoopSkyway (±96, 128, y=13.20) past the station
// east/west wings (z max ~146.4, >8m north of railway corridor wall z=159.0) down
// to flush ground-level connection on Station Boulevard (z=128, x=±222).
// Average grade ~9.0%, full 8.4m width matching CircularLoopSkyway.
export const RAILWAY_SIDE_RAMPS: {
  id: 'loop-ramp-rail-se' | 'loop-ramp-rail-sw';
  side: 1 | -1;
  width: number;
  points: [number, number, number][];
}[] = [
  {
    id: 'loop-ramp-rail-se',
    side: 1,
    width: CIRCULAR_LOOP_DECK_WIDTH,
    points: [
      [84, 13.2, 128.0],
      [96, 13.18, 128.0],
      [106, 12.6, 129.6],
      [118, 11.1, 135.2],
      [132, 9.05, 142.2],
      [148, 6.65, 146.4],
      [166, 4.1, 146.0],
      [184, 1.85, 139.6],
      [200, 0.48, 131.2],
      [212, 0.08, 128.0],
      [222, 0.08, 128.0],
    ],
  },
  {
    id: 'loop-ramp-rail-sw',
    side: -1,
    width: CIRCULAR_LOOP_DECK_WIDTH,
    points: [
      [-84, 13.2, 128.0],
      [-96, 13.18, 128.0],
      [-106, 12.6, 129.6],
      [-118, 11.1, 135.2],
      [-132, 9.05, 142.2],
      [-148, 6.65, 146.4],
      [-166, 4.1, 146.0],
      [-184, 1.85, 139.6],
      [-200, 0.48, 131.2],
      [-212, 0.08, 128.0],
      [-222, 0.08, 128.0],
    ],
  },
];

// ============================================================================
// CENTRAL RAILWAY STATION CONFIGURATION
// ============================================================================
export const RAILWAY_CONFIG = {
  corridorMinX: -256,
  corridorMaxX: 256,
  stationCenter: [0, 0, 148] as [number, number, number],
  stationWidth: 78,
  stationDepth: 16,
  stationHeight: 12.5,
  // Exact millimeter-matched Indian BG clearances (~0.23m step gap between train & platform coping!)
  platforms: [
    { id: 'platform-1', label: 'PF 1', z: 159.0, width: 136, depth: 6.0 },
    { id: 'platform-2', label: 'PF 2', z: 172.25, width: 136, depth: 6.9 },
  ],
  trackZs: [163.55, 167.25, 177.25, 181.25],
  trackGauge: 1.55,
  expressTrainTrackZ: 163.55,
  shatabdiTrainTrackZ: 167.25,
  commuterTrainTrackZ: 177.25,
  loopTrackZ: 181.25,
  contactWireY: 5.3,
  fobX: 12,
} as const;

// ============================================================================
// CAMERA PRESETS (Exact 7 required presets)
// ============================================================================
export const CAMERA_PRESETS: CameraPresetConfig[] = [
  {
    id: 'city-overview',
    label: 'City Overview',
    district: 'downtown',
    landmark: 'ATLAS Metropolitan Grid',
    description: 'Panoramic aerial view spanning all four districts, Flyover Skyway and Central Railway Station.',
    position: [-172, 138, 212],
    target: [4, 6, 6],
  },
  {
    id: 'greenview-park',
    label: 'Greenview Park',
    district: 'greenview',
    landmark: 'Greenview Central Park & Fountain',
    description: 'Landscaped park with diagonal walkways, illuminated water fountain and ornamental trees.',
    position: [-46, 26, -15],
    target: [-32, 2.5, -34],
  },
  {
    id: 'downtown-j1',
    label: 'Downtown J1',
    district: 'downtown',
    landmark: 'J1 – Downtown Junction',
    description: 'Glass supertall skyline framing the primary central business intersection.',
    position: [64, 36, -18],
    target: [64, 4, -64],
  },
  {
    id: 'zone-c-work',
    label: 'Zone C Work',
    district: 'tech-logistics',
    landmark: 'Zone C Construction & Roadwork Site',
    description: 'Active tower crane, excavation bay, safety barriers, cones and tech logistics hub.',
    position: [6, 26, 138],
    target: [32, 9, 96],
  },
  {
    id: 'flyover-skyway',
    label: 'Flyover Skyway',
    district: 'downtown',
    landmark: 'ATLAS Elevated Skyway Arch',
    description: 'Curved multi-lane elevated expressway with twin illuminated steel arches and connector ramp.',
    position: [-68, 28, 48],
    target: [4, 11, 0],
  },
  {
    id: 'circular-loop',
    label: 'Circular Loop',
    district: 'downtown',
    landmark: 'ATLAS Elevated Ring Loop',
    description: 'Continuous elevated rounded-corner perimeter skyway encircling the 4-zone core with entry/exit ramps.',
    position: [176, 98, -182],
    target: [0, 8, -16],
  },
  {
    id: 'hospital',
    label: 'Hospital',
    district: 'medical-civic',
    landmark: 'ATLAS Main Hospital Campus',
    description: 'White and blue medical landmark with glowing red cross, emergency canopy and ambulance loop.',
    position: [-46, 25, 76],
    target: [-96, 9, 32],
  },
  {
    id: 'railway-station',
    label: 'Railway Station',
    district: 'railway',
    landmark: 'ATLAS Central Railway Station',
    description: 'Clean 3D railway station exterior with arched entrance, two sheltered platforms, foot overbridge, overhead wires and silent looping train.',
    position: [-56, 22, 198],
    target: [2, 4.0, 159],
  },
];

// ============================================================================
// COLLISION VOLUMES (for Free Exploration Camera Clamping)
// Populated declaratively from building layouts so camera stays outside buildings.
// ============================================================================
export const BUILDING_COLLIDERS: BuildingCollider[] = [];

export function registerBuildingCollider(collider: BuildingCollider): void {
  const idx = BUILDING_COLLIDERS.findIndex((c) => c.id === collider.id);
  if (idx >= 0) BUILDING_COLLIDERS[idx] = collider;
  else BUILDING_COLLIDERS.push(collider);
}

export function clearBuildingColliders(): void {
  BUILDING_COLLIDERS.length = 0;
}
