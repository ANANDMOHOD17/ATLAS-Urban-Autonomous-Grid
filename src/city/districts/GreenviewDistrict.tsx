import React, { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { ELEV, getBlock } from '../CityConfig';
import { ProceduralBuilding } from '../buildings/BuildingPrimitives';
import { getSharedMaterials } from '../materials';

/**
 * ZONE B – GREENVIEW RESIDENTIAL
 * Peaceful apartment complexes with balconies, parking spaces and
 * Greenview Central Park featuring diagonal paths, tiered animated fountain,
 * benches, garden beds and multi-color ornamental trees (red, green, blue).
 */
export const GreenviewDistrict: React.FC = () => {
  const shared = useMemo(() => getSharedMaterials(), []);
  const b00 = getBlock(0, 0);
  const b10 = getBlock(1, 0);
  const b01 = getBlock(0, 1);
  const park = getBlock(1, 1);

  // Subtle animated water jet shimmer in Greenview Fountain
  const jetRingRef = useRef<THREE.Mesh>(null);
  const jetPlumeRef = useRef<THREE.Mesh>(null);

  useFrame(({ clock }) => {
    const t = clock.getElapsedTime();
    if (jetRingRef.current) {
      const s = 1 + Math.sin(t * 2.8) * 0.06;
      jetRingRef.current.scale.set(s, 1, s);
    }
    if (jetPlumeRef.current) {
      jetPlumeRef.current.scale.y = 0.92 + Math.sin(t * 4.5) * 0.14;
    }
  });

  // Helper for painted parking bays raised cleanly above the grass slab (y = 0.26 top)
  const ParkingLot: React.FC<{ x: number; z: number; width: number; depth: number; bays: number }> = ({
    x,
    z,
    width,
    depth,
    bays,
  }) => (
    <group position={[x, ELEV.parkGrass + 0.045, z]}>
      <mesh material={shared.asphaltDark} receiveShadow>
        <boxGeometry args={[width, 0.04, depth]} />
      </mesh>
      {Array.from({ length: bays + 1 }).map((_, i) => {
        const bx = -width / 2 + 0.6 + (i / bays) * (width - 1.2);
        return (
          <mesh key={i} position={[bx, 0.028, 0]} material={shared.markingWhite}>
            <boxGeometry args={[0.1, 0.015, depth * 0.72]} />
          </mesh>
        );
      })}
    </group>
  );

  // Park benches around the central fountain plaza
  const benches = useMemo(() => {
    const out: { x: number; z: number; rotY: number }[] = [];
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
      out.push({
        x: park.centerX + Math.cos(a) * 8.4,
        z: park.centerZ + Math.sin(a) * 8.4,
        rotY: -a + Math.PI / 2,
      });
    }
    return out;
  }, [park.centerX, park.centerZ]);

  // Pedestrian bollard lamps lining park plaza
  const bollards = useMemo(() => {
    const out: [number, number][] = [];
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      out.push([park.centerX + Math.cos(a) * 10.6, park.centerZ + Math.sin(a) * 10.6]);
    }
    return out;
  }, [park.centerX, park.centerZ]);

  return (
    <group name="district-greenview">
      {/* Block (0,0) – Residential Apartment Complexes */}
      <mesh position={[b00.centerX, ELEV.parkGrass - 0.02, b00.centerZ]} material={shared.grass} receiveShadow>
        <boxGeometry args={[b00.width - 2, 0.06, b00.depth - 2]} />
      </mesh>
      <ProceduralBuilding
        id="gv-apt-alpha"
        position={[b00.minX + 12, 0.22, b00.minZ + 11.5]}
        width={12}
        depth={8.8}
        height={18}
        style="residential-warm"
        archetype="residential"
        accentColor="#34d399"
        seed={2101}
      />
      <ProceduralBuilding
        id="gv-apt-beta"
        position={[b00.maxX - 11.5, 0.22, b00.minZ + 11.5]}
        width={11}
        depth={9}
        height={20}
        style="residential-cool"
        archetype="residential"
        accentColor="#60a5fa"
        seed={2102}
      />
      <ProceduralBuilding
        id="gv-apt-gamma"
        position={[b00.minX + 12, 0.22, b00.maxZ - 11]}
        width={11.5}
        depth={9}
        height={16}
        style="residential-warm"
        archetype="residential"
        accentColor="#34d399"
        seed={2103}
      />
      <ParkingLot x={b00.maxX - 12} z={b00.maxZ - 10} width={15} depth={8} bays={5} />

      {/* Block (1,0) – Residential Towers + Landscaped Courtyard */}
      <mesh position={[b10.centerX, ELEV.parkGrass - 0.02, b10.centerZ]} material={shared.grass} receiveShadow>
        <boxGeometry args={[b10.width - 2, 0.06, b10.depth - 2]} />
      </mesh>
      <ProceduralBuilding
        id="gv-tower-north"
        position={[b10.minX + 12, 0.22, b10.minZ + 12]}
        width={10}
        depth={10}
        height={26}
        style="residential-cool"
        archetype="residential"
        accentColor="#38bdf8"
        seed={2201}
      />
      <ProceduralBuilding
        id="gv-tower-east"
        position={[b10.maxX - 11.5, 0.22, b10.minZ + 12]}
        width={9.8}
        depth={9.8}
        height={23}
        style="residential-warm"
        archetype="residential"
        accentColor="#34d399"
        seed={2202}
      />
      <ProceduralBuilding
        id="gv-tower-south"
        position={[b10.minX + 12, 0.22, b10.maxZ - 10.5]}
        width={11.5}
        depth={8.5}
        height={16}
        style="residential-warm"
        archetype="residential"
        accentColor="#fbbf24"
        seed={2203}
      />
      <ParkingLot x={b10.maxX - 11.5} z={b10.maxZ - 10} width={13} depth={7.5} bays={4} />

      {/* Block (0,1) – Terrace Apartments & Residential Lane */}
      <mesh position={[b01.centerX, ELEV.parkGrass - 0.02, b01.centerZ]} material={shared.grass} receiveShadow>
        <boxGeometry args={[b01.width - 2, 0.06, b01.depth - 2]} />
      </mesh>
      {/* Internal residential paved access lane (cleanly above grass top 0.26) */}
      <mesh position={[b01.centerX, ELEV.parkGrass + 0.03, b01.centerZ]} material={shared.asphaltDark} receiveShadow>
        <boxGeometry args={[b01.width - 2, 0.04, 6]} />
      </mesh>
      <ProceduralBuilding
        id="gv-terrace-nw"
        position={[b01.minX + 12, 0.22, b01.minZ + 10.5]}
        width={11.5}
        depth={8.5}
        height={15}
        style="residential-warm"
        archetype="residential"
        accentColor="#34d399"
        seed={2301}
      />
      <ProceduralBuilding
        id="gv-terrace-ne"
        position={[b01.maxX - 11.5, 0.22, b01.minZ + 10.5]}
        width={10.5}
        depth={8.8}
        height={18}
        style="residential-cool"
        archetype="residential"
        accentColor="#38bdf8"
        seed={2302}
      />
      <ProceduralBuilding
        id="gv-terrace-sw"
        position={[b01.minX + 12, 0.22, b01.maxZ - 10.5]}
        width={11}
        depth={8.8}
        height={17}
        style="residential-warm"
        archetype="residential"
        accentColor="#34d399"
        seed={2303}
      />
      <ProceduralBuilding
        id="gv-terrace-se"
        position={[b01.maxX - 11.5, 0.22, b01.maxZ - 10.5]}
        width={10.5}
        depth={8.8}
        height={21}
        style="residential-cool"
        archetype="residential"
        accentColor="#60a5fa"
        seed={2304}
      />

      {/* Block (1,1) – GREENVIEW CENTRAL PARK */}
      <group name="greenview-central-park">
        {/* Lush Grass Surface (strictly above sidewalk — zero z-fighting!) */}
        <mesh position={[park.centerX, ELEV.parkGrass + 0.01, park.centerZ]} material={shared.grass} receiveShadow>
          <boxGeometry args={[park.width - 1.2, 0.04, park.depth - 1.2]} />
        </mesh>

        {/* Reference-Matched Crisp Cross (+) Pedestrian Walkways bisecting 4 equal quadrants */}
        <mesh position={[park.centerX, ELEV.parkPath, park.centerZ]} material={shared.parkPath} receiveShadow>
          <boxGeometry args={[park.width - 1.2, 0.055, 3.2]} />
        </mesh>
        <mesh position={[park.centerX, ELEV.parkPath, park.centerZ]} material={shared.parkPath} receiveShadow>
          <boxGeometry args={[3.2, 0.055, park.depth - 1.2]} />
        </mesh>

        {/* Central Circular Stone Plaza */}
        <mesh position={[park.centerX, ELEV.parkPath + 0.02, park.centerZ]} material={shared.sidewalk} receiveShadow>
          <cylinderGeometry args={[10.8, 11.2, 0.09, 32]} />
        </mesh>

        {/* Ornamental Tiered Fountain */}
        <group position={[park.centerX, ELEV.parkPath + 0.06, park.centerZ]}>
          {/* Outer stone rim */}
          <mesh position={[0, 0.52, 0]} material={shared.concreteLight} castShadow receiveShadow>
            <cylinderGeometry args={[5.4, 5.7, 1.04, 28]} />
          </mesh>
          {/* Glowing water basin */}
          <mesh position={[0, 0.85, 0]} material={shared.water}>
            <cylinderGeometry args={[4.85, 4.85, 0.42, 28]} />
          </mesh>
          {/* Animated illuminated water ring */}
          <mesh ref={jetRingRef} position={[0, 1.08, 0]} rotation={[-Math.PI / 2, 0, 0]}>
            <ringGeometry args={[2.1, 2.45, 28]} />
            <meshBasicMaterial color="#7dd3fc" transparent opacity={0.75} />
          </mesh>
          {/* Lower pedestal & middle tier */}
          <mesh position={[0, 1.45, 0]} material={shared.concreteLight} castShadow>
            <cylinderGeometry args={[1.05, 1.35, 1.8, 16]} />
          </mesh>
          <mesh position={[0, 2.35, 0]} material={shared.concreteLight} castShadow>
            <cylinderGeometry args={[2.4, 1.4, 0.5, 20]} />
          </mesh>
          <mesh position={[0, 2.62, 0]} material={shared.cyanGlow}>
            <cylinderGeometry args={[1.95, 1.95, 0.08, 20]} />
          </mesh>
          {/* Upper animated water plume */}
          <mesh ref={jetPlumeRef} position={[0, 4.1, 0]}>
            <coneGeometry args={[0.85, 3.0, 14]} />
            <meshBasicMaterial color="#bae6fd" transparent opacity={0.55} />
          </mesh>
          {/* Subtle fountain point light (single landmark light) */}
          <pointLight position={[0, 2.6, 0]} color="#67e8f9" intensity={18} distance={24} decay={2} />
        </group>

        {/* Garden Flower Beds in the 4 Park Quadrants */}
        {[
          [-11.5, -11.5],
          [11.5, -11.5],
          [-11.5, 11.5],
          [11.5, 11.5],
        ].map(([ox, oz], idx) => (
          <group key={`garden-${idx}`} position={[park.centerX + ox, ELEV.parkGrass + 0.08, park.centerZ + oz]}>
            <mesh material={shared.concreteLight}>
              <boxGeometry args={[6.4, 0.28, 3.4]} />
            </mesh>
            <mesh position={[0, 0.16, 0]} material={idx % 2 === 0 ? shared.foliageRed : shared.foliageBlue}>
              <boxGeometry args={[5.6, 0.22, 2.6]} />
            </mesh>
          </group>
        ))}

        {/* Park Benches */}
        {benches.map((b, i) => (
          <group key={`bench-${i}`} position={[b.x, ELEV.parkPath + 0.08, b.z]} rotation={[0, b.rotY, 0]}>
            <mesh position={[0, 0.36, 0]} material={shared.bark} castShadow>
              <boxGeometry args={[2.1, 0.14, 0.55]} />
            </mesh>
            <mesh position={[0, 0.65, -0.22]} material={shared.bark}>
              <boxGeometry args={[2.1, 0.36, 0.1]} />
            </mesh>
            <mesh position={[-0.8, 0.18, 0]} material={shared.steelDark}>
              <boxGeometry args={[0.14, 0.36, 0.48]} />
            </mesh>
            <mesh position={[0.8, 0.18, 0]} material={shared.steelDark}>
              <boxGeometry args={[0.14, 0.36, 0.48]} />
            </mesh>
          </group>
        ))}

        {/* Warm Pedestrian Bollard Lamps */}
        {bollards.map(([bx, bz], i) => (
          <group key={`bol-${i}`} position={[bx, ELEV.parkPath + 0.06, bz]}>
            <mesh position={[0, 0.58, 0]} material={shared.steelDark}>
              <cylinderGeometry args={[0.1, 0.12, 1.16, 6]} />
            </mesh>
            <mesh position={[0, 1.2, 0]} material={shared.lampWarm}>
              <cylinderGeometry args={[0.11, 0.11, 0.22, 6]} />
            </mesh>
          </group>
        ))}
      </group>
    </group>
  );
};
