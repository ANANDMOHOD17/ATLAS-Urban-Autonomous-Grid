import * as THREE from 'three';
import { ELEV, EW_ROADS, NS_ROADS, SUPERBLOCKS, getBlock } from '../city/CityConfig';

const RAY_ORIGIN = new THREE.Vector3();
const RAY_DIR = new THREE.Vector3(0, -1, 0);
const TEMP_BOX = new THREE.Box3();
const TEMP_RAYCASTER = new THREE.Raycaster();
const TEMP_POS = new THREE.Vector3();
const TEMP_QUAT = new THREE.Quaternion();
const TEMP_EULER = new THREE.Euler();
const TEMP_SCALE = new THREE.Vector3();

const EXCLUDED_ANCESTOR_NAMES = new Set([
  'city-vegetation',
  'outskirts-vegetation',
  'atlas-traffic-manager',
  'city-pedestrians',
  'city-environment',
  'floating-city-labels',
  'adaptive-streetlights',
  'tour-marker-3d',
  'fountain-water-particles',
  'flyover-skyway',
  'circular-loop-skyway',
  'street-micro-details',
  'railway-compound',
  'live-traffic-signals',
  'step5-events-layer',
]);

function isExcludedObject(obj: THREE.Object3D): boolean {
  let curr: THREE.Object3D | null = obj;
  while (curr) {
    if (curr.userData?.nonGround || EXCLUDED_ANCESTOR_NAMES.has(curr.name)) {
      return true;
    }
    curr = curr.parent;
  }
  return false;
}

/**
 * Collect only valid horizontal ground, sidewalk, grass, planter, and terrain meshes
 * from the active Three.js scene — explicitly excluding buildings, flyover decks,
 * vehicles, props, streetlights, and vegetation itself.
 */
export function collectGroundMeshes(root: THREE.Object3D): THREE.Mesh[] {
  const meshes: THREE.Mesh[] = [];
  root.updateMatrixWorld(true);

  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh) || !obj.visible) return;
    if (isExcludedObject(obj)) return;

    // Inspect world-space bounding box to skip tall buildings, signs, towers, and sky domes
    TEMP_BOX.setFromObject(obj);
    if (TEMP_BOX.isEmpty()) return;
    const height = TEMP_BOX.max.y - TEMP_BOX.min.y;
    const spanX = TEMP_BOX.max.x - TEMP_BOX.min.x;
    const spanZ = TEMP_BOX.max.z - TEMP_BOX.min.z;

    // Valid ground surfaces (terrain, road slabs, sidewalks, grass pads, plazas, raised flower beds)
    // all sit below y = 1.6 and are wider than tall.
    if (TEMP_BOX.max.y <= 1.6 && TEMP_BOX.min.y >= -4.0 && height <= 1.8 && Math.max(spanX, spanZ) >= 1.5) {
      meshes.push(obj);
    }
  });

  return meshes;
}

/**
 * Analytical ground elevation lookup matching CityConfig, RoadNetwork, District grass/plaza pads,
 * raised Greenview flower beds, and EndlessOutskirts patches. Used immediately on first render
 * and as a safe fallback if raycasting hits no ground mesh at an edge coordinate.
 */
export function getDeterministicGroundY(x: number, z: number): number {
  const park = getBlock(1, 1);

  // 1. Check raised Greenview Park flower beds (top surface y ~ 0.59)
  const flowerOffsets = [
    [-11.5, -11.5],
    [11.5, -11.5],
    [-11.5, 11.5],
    [11.5, 11.5],
  ];
  for (const [ox, oz] of flowerOffsets) {
    if (Math.abs(x - (park.centerX + ox)) <= 3.1 && Math.abs(z - (park.centerZ + oz)) <= 1.6) {
      return ELEV.parkGrass + 0.08 + 0.16 + 0.11;
    }
  }

  // 2. Check inside Greenview Park plaza / grass
  if (x >= park.minX && x <= park.maxX && z >= park.minZ && z <= park.maxZ) {
    const distCenter = Math.hypot(x - park.centerX, z - park.centerZ);
    if (distCenter <= 11.2) return ELEV.parkPath + 0.065; // Central circular stone plaza
    if (
      Math.abs(x - park.centerX) <= park.width / 2 - 0.6 &&
      Math.abs(z - park.centerZ) <= park.depth / 2 - 0.6
    ) {
      return ELEV.parkGrass + 0.03; // Park grass surface (0.28)
    }
    return ELEV.sidewalk;
  }

  // 3. Check all 16 core superblocks
  for (const b of SUPERBLOCKS) {
    if (x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ) {
      // Grass residential / hospital blocks (col<2 && row<2, or (0,2), (1,2))
      const isGrassBlock =
        (b.col < 2 && b.row < 2 && !(b.col === 1 && b.row === 1)) ||
        (b.col === 0 && b.row === 2) ||
        (b.col === 1 && b.row === 2);

      if (isGrassBlock) {
        const margin = b.col === 0 && b.row === 2 ? 0.6 : 1.0;
        if (x >= b.minX + margin && x <= b.maxX - margin && z >= b.minZ + margin && z <= b.maxZ - margin) {
          return ELEV.parkGrass + 0.01; // Grass top (0.26)
        }
        return ELEV.sidewalk;
      }

      // Downtown / Tech concrete plaza pads
      const isConcretePad =
        (b.col >= 2 && b.row < 2) || (b.col === 2 && b.row === 2);
      if (isConcretePad) {
        if (x >= b.minX + 0.75 && x <= b.maxX - 0.75 && z >= b.minZ + 0.75 && z <= b.maxZ - 0.75) {
          return 0.27;
        }
        return ELEV.sidewalk;
      }

      // Civic plaza (1,3)
      if (b.col === 1 && b.row === 3) {
        return ELEV.sidewalk + 0.055;
      }

      return ELEV.sidewalk;
    }
  }

  // 4. Check sidewalks framing roads
  const onNSRoadSidewalk = NS_ROADS.some(
    (r) => Math.abs(x - r.coord) >= r.width / 2 && Math.abs(x - r.coord) <= r.width / 2 + r.sidewalk
  );
  const onEWRoadSidewalk = EW_ROADS.some(
    (r) => Math.abs(z - r.coord) >= r.width / 2 && Math.abs(z - r.coord) <= r.width / 2 + r.sidewalk
  );
  if (onNSRoadSidewalk || onEWRoadSidewalk) {
    return ELEV.sidewalk;
  }

  // 5. Railway Station platforms & forecourt (for Street-Level / Free-Roam exploration)
  if (Math.abs(x) <= 66) {
    if (Math.abs(z - 158.6) <= 2.6 || Math.abs(z - 171.8) <= 2.7) {
      return 1.16;
    }
  }
  if (Math.abs(x) <= 72 && z >= 135 && z <= 147) {
    return ELEV.sidewalk;
  }

  // 6. Road asphalt slab vs outskirts ground
  if (x >= -136.5 && x <= 136.5 && z >= -136.5 && z <= 188) {
    return ELEV.asphalt;
  }

  return ELEV.outerGround;
}

/**
 * Raycast downward from above terrain against collected ground meshes at world (x, z).
 * Returns the highest valid ground-surface hit Y within [-2.5, 2.0], falling back cleanly
 * to analytical height if no ground mesh is currently under that point.
 */
export function raycastGroundHeight(
  x: number,
  z: number,
  groundMeshes: THREE.Mesh[],
  fallbackY?: number
): number {
  const safeFallback = fallbackY ?? getDeterministicGroundY(x, z);
  if (groundMeshes.length === 0) return safeFallback;

  RAY_ORIGIN.set(x, 12, z);
  TEMP_RAYCASTER.set(RAY_ORIGIN, RAY_DIR);
  TEMP_RAYCASTER.near = 0.1;
  TEMP_RAYCASTER.far = 20;

  const hits = TEMP_RAYCASTER.intersectObjects(groundMeshes, false);
  for (let i = 0; i < hits.length; i++) {
    const hy = hits[i].point.y;
    if (hy >= -2.5 && hy <= 2.0) {
      return hy;
    }
  }
  return safeFallback;
}

/**
 * Normalize a BufferGeometry vertically so its exact lowest vertex (bbox.min.y)
 * sits cleanly at local y = 0. Prevents bounding-box floating drift across models.
 */
export function normalizeGeometryBaseToZero(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  geometry.computeBoundingBox();
  if (geometry.boundingBox && Math.abs(geometry.boundingBox.min.y) > 1e-5) {
    geometry.translate(0, -geometry.boundingBox.min.y, 0);
    geometry.computeBoundingBox();
  }
  return geometry;
}

/**
 * Build a grounded world transform Matrix4 for an instanced tree or shrub,
 * seating roots slightly (-rootEmbed) into the resolved ground surface so
 * no gap ever appears on curbs, slight slopes, or grazing camera angles.
 */
export function composeGroundedMatrix(
  x: number,
  groundY: number,
  z: number,
  rotY: number,
  scaleX: number,
  scaleY = scaleX,
  scaleZ = scaleX,
  rootEmbed = 0.035,
  targetMatrix = new THREE.Matrix4()
): THREE.Matrix4 {
  TEMP_POS.set(x, groundY - rootEmbed * scaleY, z);
  TEMP_EULER.set(0, rotY, 0);
  TEMP_QUAT.setFromEuler(TEMP_EULER);
  TEMP_SCALE.set(scaleX, scaleY, scaleZ);
  return targetMatrix.compose(TEMP_POS, TEMP_QUAT, TEMP_SCALE);
}
