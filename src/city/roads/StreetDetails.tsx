import React, { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { ELEV, EW_ROADS, JUNCTIONS, NS_ROADS, getBlock } from '../CityConfig';
import { getSharedMaterials } from '../materials';
import { BUS_STOP_SHELTERS } from './RoadNetwork';

const tempObj = new THREE.Object3D();

/**
 * Street-Level Urban Micro-Details (InstancedMesh — only 5 draw calls!)
 * Adds close-up environmental realism without cluttering or blocking movement:
 * - Storm drainage grates & manhole covers along asphalt edges
 * - Pedestrian safety bollards around J1–J4 crosswalk corners & civic forecourt
 * - Urban litter bins & electrical distribution cabinets along sidewalks
 * - Park flower clusters along Greenview Park garden edges
 */
export const StreetDetails: React.FC = () => {
  const shared = useMemo(() => getSharedMaterials(), []);

  const manholeRef = useRef<THREE.InstancedMesh>(null);
  const bollardRef = useRef<THREE.InstancedMesh>(null);
  const binRef = useRef<THREE.InstancedMesh>(null);
  const cabinetRef = useRef<THREE.InstancedMesh>(null);
  const flowerRef = useRef<THREE.InstancedMesh>(null);

  const items = useMemo(() => {
    const manholes: { x: number; z: number }[] = [];
    const bollards: { x: number; z: number }[] = [];
    const bins: { x: number; z: number; rotY: number }[] = [];
    const cabinets: { x: number; z: number; rotY: number }[] = [];
    const flowers: { x: number; z: number; scale: number }[] = [];

    // 1. Storm drainage grates / manholes tucked along street gutters
    NS_ROADS.filter((r) => !r.isOuter).forEach((ns) => {
      for (let z = -104; z <= 104; z += 34) {
        if (EW_ROADS.some((ew) => Math.abs(z - ew.coord) < 12)) continue;
        manholes.push({ x: ns.coord - ns.width / 2 + 1.0, z });
        manholes.push({ x: ns.coord + ns.width / 2 - 1.0, z });
      }
    });

    // 2. Sidewalk safety bollards protecting main intersections J1–J4
    JUNCTIONS.filter((j) => j.id !== 'J0').forEach((j) => {
      [-9.2, 9.2].forEach((ox) => {
        [-9.2, 9.2].forEach((oz) => {
          bollards.push(
            { x: j.x + ox, z: j.z + oz + (oz > 0 ? 1.5 : -1.5) },
            { x: j.x + ox + (ox > 0 ? 1.5 : -1.5), z: j.z + oz }
          );
        });
      });
    });

    // 3. Roadside litter bins beside bus stops & Greenview Park entrances
    BUS_STOP_SHELTERS.forEach((bs) => {
      bins.push({ x: bs.x + 3.4, z: bs.z, rotY: bs.rotY });
    });

    // 4. Electrical control cabinets along outer arterial corners
    [
      { x: 52.5, z: -76.2, rotY: 0 },
      { x: -52.5, z: -76.2, rotY: 0 },
      { x: 52.5, z: 76.2, rotY: Math.PI },
      { x: -52.5, z: 76.2, rotY: Math.PI },
      { x: 118.2, z: -52.5, rotY: Math.PI / 2 },
      { x: -118.2, z: 52.5, rotY: -Math.PI / 2 },
    ].forEach((c) => cabinets.push(c));

    // 5. Park flower tufts bordering Greenview Central Park paths
    const park = getBlock(1, 1);
    const bedOffsets = [
      [-11.5, -11.5],
      [11.5, -11.5],
      [-11.5, 11.5],
      [11.5, 11.5],
    ];
    bedOffsets.forEach(([ox, oz]) => {
      [-2.2, 0, 2.2].forEach((dx, idx) => {
        flowers.push({
          x: park.centerX + ox + dx,
          z: park.centerZ + oz + (idx % 2 === 0 ? 0.55 : -0.55),
          scale: 0.75 + (idx % 2) * 0.25,
        });
      });
    });

    return { manholes, bollards, bins, cabinets, flowers };
  }, []);

  useEffect(() => {
    if (manholeRef.current) {
      items.manholes.forEach((m, i) => {
        tempObj.position.set(m.x, ELEV.roadMarking - 0.015, m.z);
        tempObj.rotation.set(0, 0, 0);
        tempObj.scale.set(1, 1, 1);
        tempObj.updateMatrix();
        manholeRef.current!.setMatrixAt(i, tempObj.matrix);
      });
      manholeRef.current.instanceMatrix.needsUpdate = true;
    }

    if (bollardRef.current) {
      items.bollards.forEach((b, i) => {
        tempObj.position.set(b.x, ELEV.sidewalk + 0.42, b.z);
        tempObj.rotation.set(0, 0, 0);
        tempObj.scale.set(1, 1, 1);
        tempObj.updateMatrix();
        bollardRef.current!.setMatrixAt(i, tempObj.matrix);
      });
      bollardRef.current.instanceMatrix.needsUpdate = true;
    }

    if (binRef.current) {
      items.bins.forEach((b, i) => {
        tempObj.position.set(b.x, ELEV.sidewalk + 0.45, b.z);
        tempObj.rotation.set(0, b.rotY, 0);
        tempObj.scale.set(1, 1, 1);
        tempObj.updateMatrix();
        binRef.current!.setMatrixAt(i, tempObj.matrix);
      });
      binRef.current.instanceMatrix.needsUpdate = true;
    }

    if (cabinetRef.current) {
      items.cabinets.forEach((c, i) => {
        tempObj.position.set(c.x, ELEV.sidewalk + 0.65, c.z);
        tempObj.rotation.set(0, c.rotY, 0);
        tempObj.scale.set(1, 1, 1);
        tempObj.updateMatrix();
        cabinetRef.current!.setMatrixAt(i, tempObj.matrix);
      });
      cabinetRef.current.instanceMatrix.needsUpdate = true;
    }

    if (flowerRef.current) {
      items.flowers.forEach((f, i) => {
        tempObj.position.set(f.x, ELEV.parkGrass + 0.38, f.z);
        tempObj.rotation.set(0, i * 0.9, 0);
        tempObj.scale.set(f.scale, f.scale * 0.65, f.scale);
        tempObj.updateMatrix();
        flowerRef.current!.setMatrixAt(i, tempObj.matrix);
      });
      flowerRef.current.instanceMatrix.needsUpdate = true;
    }
  }, [items]);

  return (
    <group name="street-micro-details" userData={{ nonGround: true }}>
      <instancedMesh
        ref={manholeRef}
        args={[undefined, undefined, items.manholes.length]}
        material={shared.steelDark}
      >
        <cylinderGeometry args={[0.42, 0.42, 0.04, 12]} />
      </instancedMesh>

      <instancedMesh
        ref={bollardRef}
        args={[undefined, undefined, items.bollards.length]}
        material={shared.steelLight}
        castShadow
      >
        <cylinderGeometry args={[0.09, 0.11, 0.84, 8]} />
      </instancedMesh>

      <instancedMesh
        ref={binRef}
        args={[undefined, undefined, items.bins.length]}
        material={shared.concreteDark}
        castShadow
      >
        <cylinderGeometry args={[0.24, 0.22, 0.9, 10]} />
      </instancedMesh>

      <instancedMesh
        ref={cabinetRef}
        args={[undefined, undefined, items.cabinets.length]}
        material={shared.concreteLight}
        castShadow
      >
        <boxGeometry args={[0.95, 1.3, 0.55]} />
      </instancedMesh>

      <instancedMesh
        ref={flowerRef}
        args={[undefined, undefined, items.flowers.length]}
        material={shared.foliageRed}
      >
        <dodecahedronGeometry args={[0.38, 0]} />
      </instancedMesh>
    </group>
  );
};
