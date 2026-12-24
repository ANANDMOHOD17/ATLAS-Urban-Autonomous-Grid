import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { getBlock } from '../city/CityConfig';
import { BUS_STOP_SHELTERS } from '../city/roads/RoadNetwork';
import { createSeededRandom } from '../utils/seededRandom';
import { useEnvironmentStore } from '../store/environmentStore';
import {
  collectGroundMeshes,
  composeGroundedMatrix,
  getDeterministicGroundY,
  raycastGroundHeight,
} from './groundPlacement';
import { getVegetationAssetPack, type TreeVariety } from './treeGeometries';

interface TreePlacement {
  x: number;
  z: number;
  scale: number;
  rotY: number;
  variety: TreeVariety;
  hasSoilPit?: boolean;
}

interface ShrubPlacement {
  x: number;
  z: number;
  scale: number;
  rotY: number;
}

const tempMatrix = new THREE.Matrix4();

/**
 * Website-Wide Grounded 3D Vegetation System
 * - Replaces basic spheres/cones with realistic multi-part trees (flared roots, branches, multi-lobe canopies)
 * - Uses Three.js world-space downward raycasting against valid ground/planter/plaza/park surfaces
 *   (falling back cleanly to analytical surface heights) so every trunk sits flush on its actual surface
 * - Wind sway runs purely on canopy vertices above branch joints via shader uniforms (zero vertical floating!)
 */
export const CityVegetation: React.FC = () => {
  const scene = useThree((s) => s.scene);
  const pack = useMemo(() => getVegetationAssetPack(), []);
  const rng = useMemo(() => createSeededRandom(5512), []);

  const { trees, shrubs } = useMemo(() => {
    const list: TreePlacement[] = [];
    const shrubList: ShrubPlacement[] = [];

    const park = getBlock(1, 1);
    const b00 = getBlock(0, 0);
    const b10 = getBlock(1, 0);
    const b01 = getBlock(0, 1);
    const hosp = getBlock(0, 2);
    const b12 = getBlock(1, 2);
    const b13 = getBlock(1, 3);
    const b21 = getBlock(2, 1);
    const b22 = getBlock(2, 2);

    const isInsideFlowerBed = (x: number, z: number, pad = 1.0) => {
      const offsets = [
        [-11.5, -11.5],
        [11.5, -11.5],
        [-11.5, 11.5],
        [11.5, 11.5],
      ];
      return offsets.some(
        ([ox, oz]) =>
          Math.abs(x - (park.centerX + ox)) < 3.2 + pad &&
          Math.abs(z - (park.centerZ + oz)) < 1.7 + pad
      );
    };

    const isOnParkWalkway = (x: number, z: number, margin = 2.8) => {
      if (Math.abs(x - park.centerX) < margin || Math.abs(z - park.centerZ) < margin) return true;
      if (Math.abs(Math.abs(x - park.centerX) - Math.abs(z - park.centerZ)) < margin) return true;
      return false;
    };

    // 1. Greenview Central Park — lush natural variety surrounding the fountain plaza
    const parkVarieties: TreeVariety[] = [
      'broadleaf-shade',
      'evergreen-pine',
      'ornamental-red',
      'ornamental-blue',
      'small-ornamental',
    ];
    for (let i = 0; i < 44; i++) {
      const ang = rng() * Math.PI * 2;
      const rad = 12.6 + rng() * 7.8;
      const tx = park.centerX + Math.cos(ang) * rad;
      const tz = park.centerZ + Math.sin(ang) * rad;
      if (tx < park.minX + 2.4 || tx > park.maxX - 2.4 || tz < park.minZ + 2.4 || tz > park.maxZ - 2.4) {
        continue;
      }
      if (isOnParkWalkway(tx, tz, 2.9)) continue;
      if (isInsideFlowerBed(tx, tz, 1.4)) continue;
      if (list.some((other) => Math.hypot(other.x - tx, other.z - tz) < 3.2)) continue;

      const variety = parkVarieties[Math.floor(rng() * parkVarieties.length)];
      list.push({
        x: tx,
        z: tz,
        scale: 0.88 + rng() * 0.42,
        rotY: rng() * Math.PI * 2,
        variety,
      });
    }

    // Guaranteed signature red, blue & pine accent trees framing the fountain quadrants
    const accents: [number, number, TreeVariety][] = [
      [park.centerX - 15.2, park.centerZ - 4.8, 'ornamental-red'],
      [park.centerX + 15.2, park.centerZ - 4.8, 'ornamental-blue'],
      [park.centerX - 15.2, park.centerZ + 4.8, 'ornamental-blue'],
      [park.centerX + 15.2, park.centerZ + 4.8, 'ornamental-red'],
      [park.centerX - 4.8, park.centerZ - 15.2, 'ornamental-red'],
      [park.centerX + 4.8, park.centerZ - 15.2, 'evergreen-pine'],
      [park.centerX - 4.8, park.centerZ + 15.2, 'ornamental-blue'],
      [park.centerX + 4.8, park.centerZ + 15.2, 'broadleaf-shade'],
    ];
    accents.forEach(([x, z, variety]) => {
      list.push({
        x,
        z,
        scale: 1.05 + rng() * 0.2,
        rotY: rng() * Math.PI * 2,
        variety,
      });
    });

    // 2. Zone B Residential Courtyard Trees (Blocks 0,0 · 1,0 · 0,1)
    const residentialPlacements: [number, number, TreeVariety][] = [
      [b00.maxX - 4.2, b00.centerZ, 'ornamental-red'],
      [b00.minX + 4.2, b00.centerZ, 'ornamental-blue'],
      [b00.centerX, b00.minZ + 4.0, 'broadleaf-shade'],
      [b10.centerX, b10.centerZ + 1.2, 'broadleaf-shade'],
      [b10.maxX - 3.8, b10.centerZ + 2.0, 'ornamental-red'],
      [b10.minX + 3.8, b10.centerZ + 2.0, 'small-ornamental'],
      [b01.centerX - 16, b01.centerZ - 5.0, 'ornamental-blue'],
      [b01.centerX + 16, b01.centerZ - 5.0, 'broadleaf-shade'],
    ];
    residentialPlacements.forEach(([x, z, variety]) => {
      list.push({ x, z, scale: 0.9 + rng() * 0.24, rotY: rng() * Math.PI * 2, variety });
    });

    // 3. Zone D Medical / Hospital Healing Greenery & Civic Plaza Perimeter
    const medicalPlacements: [number, number, TreeVariety, boolean][] = [
      [hosp.minX + 3.8, hosp.minZ + 6.5, 'broadleaf-shade', false],
      [hosp.minX + 3.8, hosp.minZ + 16.0, 'evergreen-pine', false],
      [hosp.maxX - 3.8, hosp.minZ + 6.5, 'broadleaf-shade', false],
      [hosp.maxX - 3.8, hosp.minZ + 16.0, 'evergreen-pine', false],
      [b12.maxX - 4.2, b12.minZ + 8.0, 'broadleaf-shade', false],
      [b12.minX + 4.2, b12.maxZ - 4.2, 'small-ornamental', false],
      [b13.minX + 4.0, b13.maxZ - 6.0, 'roadside-medium', true],
      [b13.maxX - 4.0, b13.maxZ - 6.0, 'roadside-medium', true],
      [b13.minX + 4.0, b13.maxZ - 14.5, 'evergreen-pine', true],
      [b13.maxX - 4.0, b13.maxZ - 14.5, 'evergreen-pine', true],
    ];
    medicalPlacements.forEach(([x, z, variety, hasSoilPit]) => {
      list.push({ x, z, scale: 0.92 + rng() * 0.22, rotY: rng() * Math.PI * 2, variety, hasSoilPit });
    });

    // 4. Downtown & Tech Courtyard Landscaped Plaza Planters (clear of buildings & pools)
    const plazaPlacements: [number, number, TreeVariety][] = [
      [b21.minX + 5.2, b21.maxZ - 9.0, 'small-ornamental'],
      [b21.maxX - 4.2, b21.centerZ, 'roadside-medium'],
      [b22.centerX + 2.5, b22.minZ + 6.0, 'roadside-medium'],
      [b22.minX + 4.5, b22.centerZ, 'small-ornamental'],
    ];
    plazaPlacements.forEach(([x, z, variety]) => {
      list.push({ x, z, scale: 0.88 + rng() * 0.16, rotY: rng() * Math.PI * 2, variety, hasSoilPit: true });
    });

    // 5. Boulevard Avenue Street Trees with Soil Pit Collars (avoiding bus stops, intersections, construction & yards)
    const boulevardCoords: [number, number][] = [];
    for (let x = -108; x <= 108; x += 26) {
      if (Math.abs(x) < 12 || Math.abs(Math.abs(x) - 64) < 12) continue;
      // North Grand Blvd edges (-52.2, -75.8) and Civic/Logistics Blvd edges (+52.2, +75.8)
      boulevardCoords.push([x, -52.2], [x, -75.8], [x, 52.2], [x, 75.8]);
    }
    boulevardCoords.forEach(([x, z], i) => {
      const hitsShelter = BUS_STOP_SHELTERS.some(
        (bs) => Math.abs(x - bs.x) < 8.5 && Math.abs(z - bs.z) < 6.0
      );
      if (hitsShelter) return;
      // Keep Zone C construction site (col 2, row 3), Warehouse yard (col 3, row 2), and Fire apron (col 0, row 3) clear
      if (x >= 10 && z >= 74) return;
      if (x >= 74 && z >= 10) return;
      if (x <= -74 && z >= 74) return;
      // Keep Downtown entrance canopy at x=22, z=-75.8 clear
      if (Math.abs(x - 22) < 5 && Math.abs(z + 75.8) < 3) return;

      list.push({
        x,
        z,
        scale: 0.82 + (i % 3) * 0.1,
        rotY: (i * 1.37) % (Math.PI * 2),
        variety: i % 5 === 0 ? 'small-ornamental' : 'roadside-medium',
        hasSoilPit: true,
      });
    });

    // 6. Landscaped Park Shrubs (kept strictly on park grass, clear of paths, plaza & trees)
    for (let i = 0; i < 42 && shrubList.length < 26; i++) {
      const a = rng() * Math.PI * 2;
      const r = 12.2 + rng() * 8.2;
      const bx = park.centerX + Math.cos(a) * r;
      const bz = park.centerZ + Math.sin(a) * r;
      if (bx < park.minX + 1.8 || bx > park.maxX - 1.8 || bz < park.minZ + 1.8 || bz > park.maxZ - 1.8) {
        continue;
      }
      if (isOnParkWalkway(bx, bz, 2.5)) continue;
      if (isInsideFlowerBed(bx, bz, 0.9)) continue;
      if (list.some((t) => Math.hypot(t.x - bx, t.z - bz) < 1.8)) continue;
      shrubList.push({ x: bx, z: bz, scale: 0.72 + rng() * 0.42, rotY: rng() * Math.PI * 2 });
    }

    // Add elevated planter shrubs directly on top of the 4 raised Greenview flower beds
    // (automatically grounded to raised bed surface y ~ 0.59 via downward raycast!)
    const bedOffsets = [
      [-11.5, -11.5],
      [11.5, -11.5],
      [-11.5, 11.5],
      [11.5, 11.5],
    ];
    bedOffsets.forEach(([ox, oz]) => {
      shrubList.push(
        { x: park.centerX + ox - 1.8, z: park.centerZ + oz, scale: 0.62, rotY: 0.4 },
        { x: park.centerX + ox + 1.8, z: park.centerZ + oz, scale: 0.62, rotY: 1.9 }
      );
    });

    return { trees: list, shrubs: shrubList };
  }, [rng]);

  // Group trees by variety for tight InstancedMesh batching
  const grouped = useMemo(() => {
    const byVariety: Record<TreeVariety, TreePlacement[]> = {
      'broadleaf-shade': [],
      'roadside-medium': [],
      'evergreen-pine': [],
      'ornamental-red': [],
      'ornamental-blue': [],
      'small-ornamental': [],
    };
    const soilPits: TreePlacement[] = [];
    trees.forEach((t) => {
      byVariety[t.variety].push(t);
      if (t.hasSoilPit) soilPits.push(t);
    });
    return { byVariety, soilPits };
  }, [trees]);

  const trunkRefs = useRef<Record<TreeVariety, THREE.InstancedMesh | null>>({
    'broadleaf-shade': null,
    'roadside-medium': null,
    'evergreen-pine': null,
    'ornamental-red': null,
    'ornamental-blue': null,
    'small-ornamental': null,
  });
  const foliageRefs = useRef<Record<TreeVariety, THREE.InstancedMesh | null>>({
    'broadleaf-shade': null,
    'roadside-medium': null,
    'evergreen-pine': null,
    'ornamental-red': null,
    'ornamental-blue': null,
    'small-ornamental': null,
  });
  const soilPitRef = useRef<THREE.InstancedMesh>(null);
  const shrubRef = useRef<THREE.InstancedMesh>(null);

  // Subtle vertex-shader canopy wind animation (trunks stay 100% locked to ground!)
  useFrame((_, rawDelta) => {
    const { isPlaying, simulationSpeed, weatherMode } = useEnvironmentStore.getState();
    const dt = isPlaying ? Math.min(rawDelta, 0.05) * simulationSpeed : 0;
    pack.windUniforms.uWindTime.value += dt;
    pack.windUniforms.uWindAmp.value =
      weatherMode === 'thunderstorm' ? 0.14 : weatherMode === 'rain' ? 0.085 : 0.045;
  });

  // Ground every tree, soil pit, and shrub using Three.js scene raycasting + analytical fallback
  useEffect(() => {
    const applyGroundedMatrices = () => {
      const groundMeshes = collectGroundMeshes(scene);

      (Object.keys(grouped.byVariety) as TreeVariety[]).forEach((variety) => {
        const items = grouped.byVariety[variety];
        const tMesh = trunkRefs.current[variety];
        const fMesh = foliageRefs.current[variety];
        if (!tMesh || !fMesh || items.length === 0) return;

        items.forEach((item, idx) => {
          const groundY = raycastGroundHeight(
            item.x,
            item.z,
            groundMeshes,
            getDeterministicGroundY(item.x, item.z)
          );
          composeGroundedMatrix(item.x, groundY, item.z, item.rotY, item.scale, item.scale, item.scale, 0.04, tempMatrix);
          tMesh.setMatrixAt(idx, tempMatrix);
          fMesh.setMatrixAt(idx, tempMatrix);
        });
        tMesh.instanceMatrix.needsUpdate = true;
        fMesh.instanceMatrix.needsUpdate = true;
        tMesh.computeBoundingSphere();
        fMesh.computeBoundingSphere();
      });

      if (soilPitRef.current && grouped.soilPits.length > 0) {
        grouped.soilPits.forEach((item, idx) => {
          const groundY = raycastGroundHeight(
            item.x,
            item.z,
            groundMeshes,
            getDeterministicGroundY(item.x, item.z)
          );
          composeGroundedMatrix(item.x, groundY, item.z, item.rotY, item.scale, 1, item.scale, 0.02, tempMatrix);
          soilPitRef.current!.setMatrixAt(idx, tempMatrix);
        });
        soilPitRef.current.instanceMatrix.needsUpdate = true;
        soilPitRef.current.computeBoundingSphere();
      }

      if (shrubRef.current && shrubs.length > 0) {
        shrubs.forEach((s, idx) => {
          const groundY = raycastGroundHeight(
            s.x,
            s.z,
            groundMeshes,
            getDeterministicGroundY(s.x, s.z)
          );
          composeGroundedMatrix(s.x, groundY, s.z, s.rotY, s.scale * 1.15, s.scale * 0.92, s.scale * 1.1, 0.03, tempMatrix);
          shrubRef.current!.setMatrixAt(idx, tempMatrix);
        });
        shrubRef.current.instanceMatrix.needsUpdate = true;
        shrubRef.current.computeBoundingSphere();
      }
    };

    applyGroundedMatrices();
    // Re-snap once sibling district & road ground meshes finish mounting
    const timer = window.setTimeout(applyGroundedMatrices, 250);
    return () => window.clearTimeout(timer);
  }, [scene, grouped, shrubs]);

  const varietyConfigs: {
    variety: TreeVariety;
    foliageMat: THREE.MeshStandardMaterial;
  }[] = [
    { variety: 'broadleaf-shade', foliageMat: pack.foliageMaterials.green },
    { variety: 'roadside-medium', foliageMat: pack.foliageMaterials.green },
    { variety: 'evergreen-pine', foliageMat: pack.foliageMaterials.pine },
    { variety: 'ornamental-red', foliageMat: pack.foliageMaterials.red },
    { variety: 'ornamental-blue', foliageMat: pack.foliageMaterials.blue },
    { variety: 'small-ornamental', foliageMat: pack.foliageMaterials.small },
  ];

  return (
    <group name="city-vegetation" userData={{ nonGround: true }}>
      {/* Grounded Soil Pit / Root Collars for Street & Plaza Trees */}
      {grouped.soilPits.length > 0 && (
        <instancedMesh
          ref={soilPitRef}
          args={[pack.soilPit, pack.soilMaterial, grouped.soilPits.length]}
          receiveShadow
          frustumCulled={false}
        />
      )}

      {/* Multi-Part Realistic Tree Varieties (Trunk+Roots+Branches + Vertex-Shaded Layered Canopies) */}
      {varietyConfigs.map(({ variety, foliageMat }) => {
        const items = grouped.byVariety[variety];
        if (items.length === 0) return null;
        const asset = pack.trees[variety];
        return (
          <React.Fragment key={variety}>
            <instancedMesh
              ref={(el) => {
                trunkRefs.current[variety] = el;
              }}
              args={[asset.trunk, pack.barkMaterial, items.length]}
              castShadow
              receiveShadow
              frustumCulled={false}
            />
            <instancedMesh
              ref={(el) => {
                foliageRefs.current[variety] = el;
              }}
              args={[asset.foliage, foliageMat, items.length]}
              castShadow
              receiveShadow
              frustumCulled={false}
            />
          </React.Fragment>
        );
      })}

      {/* Sculpted Multi-Lobe Shrubs (Park Grass & Raised Flower Beds) */}
      {shrubs.length > 0 && (
        <instancedMesh
          ref={shrubRef}
          args={[pack.shrub, pack.shrubMaterial, shrubs.length]}
          castShadow
          receiveShadow
          frustumCulled={false}
        />
      )}
    </group>
  );
};
