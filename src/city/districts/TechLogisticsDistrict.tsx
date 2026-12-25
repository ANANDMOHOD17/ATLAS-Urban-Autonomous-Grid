import React, { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { ELEV, getBlock, registerBuildingCollider } from '../CityConfig';
import { ProceduralBuilding } from '../buildings/BuildingPrimitives';
import { getSharedMaterials } from '../materials';
import { createSignTexture } from '../textures';

/**
 * ZONE C – TECH & LOGISTICS
 * Framing J3 – Tech & Logistics Junction (64, 64)
 * - Tech Innovation Office Blocks with cyan ribbon facades
 * - Industrial Warehouses with loading bays & shipping containers
 * - Active Construction & Roadwork Zone with animated Yellow Tower Crane,
 *   excavation zone, orange cones, hazard safety barriers & temporary roadwork signs
 * - Utility Substation & Storage Facility
 */
export const TechLogisticsDistrict: React.FC = () => {
  const shared = useMemo(() => getSharedMaterials(), []);
  const b22 = getBlock(2, 2);
  const b32 = getBlock(3, 2);
  const b23 = getBlock(2, 3);
  const b33 = getBlock(3, 3);

  const craneJibRef = useRef<THREE.Group>(null);
  const beaconRef = useRef<THREE.Mesh>(null);

  useFrame(({ clock }) => {
    const t = clock.getElapsedTime();
    if (craneJibRef.current) {
      craneJibRef.current.rotation.y = Math.sin(t * 0.22) * 0.48 + 0.55;
    }
    if (beaconRef.current) {
      const mat = beaconRef.current.material as THREE.MeshStandardMaterial;
      mat.emissiveIntensity = Math.sin(t * 4.5) > 0 ? 3.2 : 0.4;
    }
  });

  const roadworkSignTex = useMemo(
    () =>
      createSignTexture({
        text: 'ROAD WORK',
        subtext: 'ZONE C · CAUTION',
        bgColor: '#f59e0b',
        borderColor: '#111827',
        textColor: '#111827',
        accentColor: '#1f2937',
        width: 512,
        height: 256,
        fontSize: 64,
      }),
    []
  );

  // Register crane, warehouse & construction core colliders
  useMemo(() => {
    registerBuildingCollider({
      id: 'zc-warehouse-1',
      minX: b32.centerX - 18.8,
      maxX: b32.centerX + 18.8,
      minZ: b32.minZ + 3.4,
      maxZ: b32.minZ + 19.6,
      maxY: 14,
    });
    registerBuildingCollider({
      id: 'zc-construction-core',
      minX: b23.minX + 6.0,
      maxX: b23.minX + 18.0,
      minZ: b23.maxZ - 19.0,
      maxZ: b23.maxZ - 9.0,
      maxY: 14,
    });
  }, [b32, b23]);

  // Safety barrier positions framing the Zone C excavation & roadwork zone
  const barriers = useMemo(
    () => [
      { x: b23.minX + 8, z: b23.minZ + 4, rotY: 0 },
      { x: b23.minX + 14, z: b23.minZ + 4, rotY: 0 },
      { x: b23.minX + 20, z: b23.minZ + 4, rotY: 0 },
      { x: b23.minX + 26, z: b23.minZ + 4, rotY: 0 },
      { x: b23.minX + 32, z: b23.minZ + 4, rotY: 0 },
      { x: b23.minX + 8, z: b23.maxZ - 4, rotY: 0 },
      { x: b23.minX + 14, z: b23.maxZ - 4, rotY: 0 },
      { x: b23.minX + 20, z: b23.maxZ - 4, rotY: 0 },
      { x: b23.minX + 4, z: b23.minZ + 10, rotY: Math.PI / 2 },
      { x: b23.minX + 4, z: b23.minZ + 16, rotY: Math.PI / 2 },
      { x: b23.minX + 4, z: b23.minZ + 22, rotY: Math.PI / 2 },
    ],
    [b23]
  );

  // Orange traffic cones scattered along active roadwork perimeter
  const cones: [number, number][] = useMemo(
    () => [
      [b23.minX + 5.5, b23.minZ + 6.5],
      [b23.minX + 9.5, b23.minZ + 6.5],
      [b23.minX + 13.5, b23.minZ + 6.5],
      [b23.minX + 17.5, b23.minZ + 6.5],
      [b23.minX + 21.5, b23.minZ + 6.5],
      [b23.minX + 25.5, b23.minZ + 6.5],
      [b23.minX + 29.5, b23.minZ + 6.5],
      [b23.maxX - 6, b23.minZ + 10],
      [b23.maxX - 6, b23.minZ + 14],
      [b23.maxX - 6, b23.minZ + 18],
      [b23.maxX - 6, b23.minZ + 22],
      [b23.minX + 28, b23.maxZ - 6],
      [b23.minX + 32, b23.maxZ - 6],
      // Road repair cones spilling realistically onto edge of J3 south approach
      [58.5, 82],
      [58.5, 87],
      [58.5, 92],
      [58.5, 97],
    ],
    [b23]
  );

  return (
    <group name="district-tech-logistics">
      {/* Block (2,2) – Modern Tech Innovation Office Campus */}
      <mesh position={[b22.centerX, 0.24, b22.centerZ]} material={shared.concreteDark} receiveShadow>
        <boxGeometry args={[b22.width - 1.5, 0.06, b22.depth - 1.5]} />
      </mesh>
      <ProceduralBuilding
        id="tc-hq-alpha"
        position={[b22.minX + 13.5, 0.22, b22.minZ + 12]}
        width={15.5}
        depth={10.5}
        height={19}
        style="tech-ribbon"
        archetype="tech"
        accentColor="#22d3ee"
        seed={3101}
      />
      {/* Reference-Matched 3×2 Rooftop Photovoltaic Solar Array on Tech HQ Alpha */}
      <group position={[b22.minX + 13.5, 19.35, b22.minZ + 12]}>
        {[-4.2, 0, 4.2].map((sx) =>
          [-2.2, 2.2].map((sz) => (
            <mesh key={`sol-a-${sx}-${sz}`} position={[sx, 0, sz]} rotation={[0.18, 0, 0]} castShadow>
              <boxGeometry args={[3.4, 0.14, 3.2]} />
              <meshStandardMaterial color="#182a45" roughness={0.28} metalness={0.62} />
            </mesh>
          ))
        )}
      </group>
      <ProceduralBuilding
        id="tc-hq-beta"
        position={[b22.maxX - 11.5, 0.22, b22.maxZ - 13]}
        width={11.5}
        depth={13.5}
        height={22}
        style="tech-ribbon"
        archetype="tech"
        accentColor="#38bdf8"
        seed={3102}
      />
      {/* Reference-Matched 2×3 Rooftop Photovoltaic Solar Array on Tech HQ Beta */}
      <group position={[b22.maxX - 11.5, 22.35, b22.maxZ - 13]}>
        {[-2.4, 2.4].map((sx) =>
          [-3.8, 0, 3.8].map((sz) => (
            <mesh key={`sol-b-${sx}-${sz}`} position={[sx, 0, sz]} rotation={[0.18, 0, 0]} castShadow>
              <boxGeometry args={[3.6, 0.14, 2.9]} />
              <meshStandardMaterial color="#182a45" roughness={0.28} metalness={0.62} />
            </mesh>
          ))
        )}
      </group>
      <ProceduralBuilding
        id="tc-datacenter"
        position={[b22.minX + 12, 0.22, b22.maxZ - 11.5]}
        width={12}
        depth={9.5}
        height={11}
        style="glass-blue"
        archetype="tech"
        accentColor="#06b6d4"
        seed={3103}
      />
      {/* Reference-Matched 3×2 Rooftop Solar Array on Data Center */}
      <group position={[b22.minX + 12, 11.35, b22.maxZ - 11.5]}>
        {[-3.4, 0, 3.4].map((sx) =>
          [-2.0, 2.0].map((sz) => (
            <mesh key={`sol-d-${sx}-${sz}`} position={[sx, 0, sz]} rotation={[0.18, 0, 0]} castShadow>
              <boxGeometry args={[2.8, 0.14, 2.8]} />
              <meshStandardMaterial color="#182a45" roughness={0.28} metalness={0.62} />
            </mesh>
          ))
        )}
      </group>
      {/* Rooftop Solar Array Frame on Tech Courtyard Pavilion */}
      <group position={[b22.maxX - 10, 0.26, b22.minZ + 9]}>
        <mesh material={shared.concreteLight}>
          <boxGeometry args={[10, 0.4, 8]} />
        </mesh>
        {[-3, 0, 3].map((ox) => (
          <mesh key={ox} position={[ox, 0.8, 0]} rotation={[0.28, 0, 0]} material={shared.glassCyan}>
            <boxGeometry args={[2.3, 0.08, 6.2]} />
          </mesh>
        ))}
      </group>

      {/* Block (3,2) – Logistics Warehouses & Loading Yard */}
      <mesh position={[b32.centerX, 0.24, b32.centerZ]} material={shared.asphaltDark} receiveShadow>
        <boxGeometry args={[b32.width - 1, 0.05, b32.depth - 1]} />
      </mesh>
      {/* Main Distribution Warehouse */}
      <group position={[b32.centerX, ELEV.sidewalk, b32.minZ + 11.5]}>
        <mesh position={[0, 5.2, 0]} material={shared.concrete} castShadow receiveShadow>
          <boxGeometry args={[36, 10.4, 15]} />
        </mesh>
        {/* Parapet & roofline industrial trim */}
        <mesh position={[0, 10.6, 0]} material={shared.steelDark}>
          <boxGeometry args={[36.8, 0.65, 15.8]} />
        </mesh>
        {/* Amber logistics stripe */}
        <mesh position={[0, 9.6, 7.6]} material={shared.amberGlow}>
          <boxGeometry args={[35, 0.22, 0.14]} />
        </mesh>
        {/* Glowing Loading Dock Bay Doors */}
        {[-12, -6, 0, 6, 12].map((dx) => (
          <group key={`dock-${dx}`} position={[dx, 2.2, 7.56]}>
            <mesh material={shared.steelDark}>
              <boxGeometry args={[3.6, 4.2, 0.22]} />
            </mesh>
            <mesh position={[0, 0.2, 0.08]}>
              <boxGeometry args={[2.9, 3.3, 0.1]} />
              <meshStandardMaterial color="#38475c" emissive="#fbbf24" emissiveIntensity={0.28} />
            </mesh>
          </group>
        ))}
        {/* Roof HVAC vents */}
        {[-11, -3, 5, 12].map((rx) => (
          <mesh key={`rv-${rx}`} position={[rx, 11.4, -2]} material={shared.steelLight}>
            <boxGeometry args={[2.6, 1.2, 2.6]} />
          </mesh>
        ))}
      </group>

      {/* Stacked Shipping Containers in Yard */}
      {[
        { x: b32.minX + 10, z: b32.maxZ - 11, color: '#0e7490', h: 1 },
        { x: b32.minX + 10, z: b32.maxZ - 11, color: '#b45309', h: 2 },
        { x: b32.minX + 10, z: b32.maxZ - 7.5, color: '#1d4ed8', h: 1 },
        { x: b32.minX + 21, z: b32.maxZ - 11, color: '#991b1b', h: 1 },
        { x: b32.minX + 21, z: b32.maxZ - 7.5, color: '#334155', h: 1 },
        { x: b32.minX + 21, z: b32.maxZ - 7.5, color: '#0f766e', h: 2 },
      ].map((c, idx) => (
        <mesh
          key={`cont-${idx}`}
          position={[c.x, ELEV.sidewalk + (c.h - 0.5) * 2.55, c.z]}
          castShadow
          receiveShadow
        >
          <boxGeometry args={[7.4, 2.45, 2.5]} />
          <meshStandardMaterial color={c.color} roughness={0.62} metalness={0.35} />
        </mesh>
      ))}

      {/* High-Mast Industrial Floodlight Tower */}
      <group position={[b32.maxX - 7, ELEV.sidewalk, b32.maxZ - 7]}>
        <mesh position={[0, 8.5, 0]} material={shared.steelDark}>
          <cylinderGeometry args={[0.18, 0.28, 17, 6]} />
        </mesh>
        <mesh position={[0, 17.1, 0]} material={shared.lampCool}>
          <boxGeometry args={[2.2, 0.38, 1.4]} />
        </mesh>
      </group>

      {/* Block (2,3) – ZONE C CONSTRUCTION & ROADWORK SITE */}
      <group name="zone-c-construction-site">
        {/* Gravel / Excavated Dirt Surface */}
        <mesh position={[b23.centerX, ELEV.sidewalk + 0.04, b23.centerZ]} receiveShadow>
          <boxGeometry args={[b23.width - 1.2, 0.04, b23.depth - 1.2]} />
          <meshStandardMaterial color="#a6957c" roughness={0.96} />
        </mesh>

        {/* Excavated Foundation Pit */}
        <mesh position={[b23.centerX - 3, ELEV.sidewalk + 0.09, b23.centerZ - 1]} receiveShadow>
          <boxGeometry args={[18, 0.06, 16]} />
          <meshStandardMaterial color="#7d6e5a" roughness={0.98} />
        </mesh>
        {/* Exposed Structural Rebar / Concrete Footings in Pit */}
        {[-8, -2, 4].map((ox) =>
          [-5, 3].map((oz) => (
            <mesh
              key={`ft-${ox}-${oz}`}
              position={[b23.centerX - 3 + ox, ELEV.sidewalk + 0.9, b23.centerZ - 1 + oz]}
              material={shared.concreteLight}
              castShadow
            >
              <boxGeometry args={[2.6, 1.8, 2.6]} />
            </mesh>
          ))
        )}

        {/* Half-built concrete steel-frame core beside crane */}
        <group position={[b23.minX + 12, ELEV.sidewalk, b23.maxZ - 14]}>
          <mesh position={[0, 5.2, 0]} material={shared.concrete} castShadow>
            <boxGeometry args={[11, 10.4, 9]} />
          </mesh>
          {[0, 3.6, 7.2, 10.6].map((fy) => (
            <mesh key={`slab-${fy}`} position={[0, fy, 0]} material={shared.concreteLight}>
              <boxGeometry args={[12.4, 0.4, 10.4]} />
            </mesh>
          ))}
        </group>

        {/* HUGE YELLOW LATTICE TOWER CRANE */}
        <group position={[b23.centerX + 5, ELEV.sidewalk, b23.centerZ - 2]} name="tower-crane">
          {/* Heavy Concrete Ballast Base */}
          <mesh position={[0, 1.1, 0]} material={shared.concreteLight} castShadow>
            <boxGeometry args={[4.8, 2.2, 4.8]} />
          </mesh>
          {/* Vertical Lattice Mast (composed of 4 corner chords + cross rings for realistic silhouette) */}
          {[
            [-0.75, -0.75],
            [0.75, -0.75],
            [-0.75, 0.75],
            [0.75, 0.75],
          ].map(([cx, cz], i) => (
            <mesh key={`chord-${i}`} position={[cx, 19, cz]} material={shared.hazardYellow} castShadow>
              <boxGeometry args={[0.24, 36, 0.24]} />
            </mesh>
          ))}
          {Array.from({ length: 12 }).map((_, i) => (
            <mesh key={`brace-${i}`} position={[0, 3.2 + i * 3, 0]} material={shared.hazardYellow}>
              <boxGeometry args={[1.75, 0.2, 1.75]} />
            </mesh>
          ))}

          {/* Operator Cab */}
          <mesh position={[1.2, 35.2, 0.8]} material={shared.hazardYellow} castShadow>
            <boxGeometry args={[2.1, 2.4, 2.1]} />
          </mesh>
          <mesh position={[1.65, 35.3, 1.4]} material={shared.lampWarm}>
            <boxGeometry args={[1.2, 1.1, 0.9]} />
          </mesh>

          {/* Rotating Slewing Unit, Jib, Counterweight & Hook */}
          <group ref={craneJibRef} position={[0, 37.2, 0]}>
            {/* Peak A-frame cathead */}
            <mesh position={[0, 3.2, 0]} material={shared.hazardYellow}>
              <coneGeometry args={[1.4, 6.4, 4]} />
            </mesh>
            {/* Blinking Aviation Warning Beacon */}
            <mesh ref={beaconRef} position={[0, 6.6, 0]}>
              <sphereGeometry args={[0.42, 10, 10]} />
              <meshStandardMaterial color="#ef4444" emissive="#ef4444" emissiveIntensity={3.0} toneMapped={false} />
            </mesh>

            {/* Long Forward Working Jib */}
            <mesh position={[13.5, 0.4, 0]} material={shared.hazardYellow} castShadow>
              <boxGeometry args={[28, 1.25, 1.35]} />
            </mesh>
            {/* Counter-Jib */}
            <mesh position={[-6.2, 0.35, 0]} material={shared.hazardYellow} castShadow>
              <boxGeometry args={[12.4, 1.05, 1.35]} />
            </mesh>
            {/* Concrete Counterweights */}
            <mesh position={[-10.8, -0.35, 0]} material={shared.concreteLight} castShadow>
              <boxGeometry args={[3.4, 2.2, 2.1]} />
            </mesh>
            {/* Pendant Tension Cables */}
            <mesh position={[10, 3.3, 0]} rotation={[0, 0, -0.26]} material={shared.steelLight}>
              <cylinderGeometry args={[0.06, 0.06, 20.5, 5]} />
            </mesh>
            <mesh position={[-5.5, 3.2, 0]} rotation={[0, 0, 0.48]} material={shared.steelLight}>
              <cylinderGeometry args={[0.06, 0.06, 12.2, 5]} />
            </mesh>
            {/* Trolley & Hoist Cable + Load Hook */}
            <mesh position={[17, -0.35, 0]} material={shared.steelDark}>
              <boxGeometry args={[1.8, 0.7, 1.6]} />
            </mesh>
            <mesh position={[17, -8.5, 0]} material={shared.steelLight}>
              <cylinderGeometry args={[0.06, 0.06, 16.2, 5]} />
            </mesh>
            <mesh position={[17, -16.8, 0]} material={shared.hazardYellow}>
              <boxGeometry args={[1.2, 0.9, 0.7]} />
            </mesh>
          </group>
        </group>

        {/* Excavated Concrete Pipes */}
        {[-1.5, 0, 1.5].map((oz, i) => (
          <mesh
            key={`pipe-${i}`}
            position={[b23.maxX - 9, ELEV.sidewalk + 0.72, b23.maxZ - 11 + oz]}
            rotation={[0, 0, Math.PI / 2]}
            material={shared.concreteLight}
            castShadow
          >
            <cylinderGeometry args={[0.68, 0.68, 5.2, 12]} />
          </mesh>
        ))}

        {/* Yellow Excavator Prop */}
        <group position={[b23.centerX - 6, ELEV.sidewalk + 0.08, b23.centerZ - 4]} rotation={[0, 0.6, 0]}>
          <mesh position={[0, 0.55, 0]} material={shared.steelDark}>
            <boxGeometry args={[2.8, 0.9, 3.8]} />
          </mesh>
          <mesh position={[0, 1.55, -0.2]} material={shared.hazardYellow} castShadow>
            <boxGeometry args={[2.3, 1.5, 2.7]} />
          </mesh>
          <mesh position={[0, 2.8, 1.7]} rotation={[-0.6, 0, 0]} material={shared.hazardYellow}>
            <boxGeometry args={[0.55, 3.8, 0.55]} />
          </mesh>
        </group>

        {/* Hazard Safety Barriers */}
        {barriers.map((bar, i) => (
          <group key={`bar-${i}`} position={[bar.x, ELEV.sidewalk + 0.55, bar.z]} rotation={[0, bar.rotY, 0]}>
            <mesh material={shared.concreteLight} castShadow>
              <boxGeometry args={[4.2, 0.95, 0.52]} />
            </mesh>
            <mesh position={[0, 0.35, 0]} material={shared.orangeCone}>
              <boxGeometry args={[4.25, 0.24, 0.56]} />
            </mesh>
          </group>
        ))}

        {/* Construction Orange Cones */}
        {cones.map(([cx, cz], i) => (
          <mesh key={`cone-${i}`} position={[cx, i >= 13 ? 0.45 : ELEV.sidewalk + 0.48, cz]} material={shared.orangeCone}>
            <coneGeometry args={[0.32, 0.92, 8]} />
          </mesh>
        ))}

        {/* Temporary Yellow Roadwork Signs */}
        {[
          { x: b23.maxX - 4, z: b23.minZ + 6, rotY: Math.PI / 2 },
          { x: b23.minX + 6, z: b23.maxZ - 2, rotY: Math.PI },
        ].map((sg, i) => (
          <group key={`rws-${i}`} position={[sg.x, ELEV.sidewalk, sg.z]} rotation={[0, sg.rotY, 0]}>
            <mesh position={[0, 1.9, 0]} material={shared.steelDark}>
              <cylinderGeometry args={[0.08, 0.08, 3.8, 6]} />
            </mesh>
            <mesh position={[0, 3.6, 0.1]}>
              <boxGeometry args={[3.4, 1.7, 0.1]} />
              <meshStandardMaterial
                map={roadworkSignTex}
                emissiveMap={roadworkSignTex}
                emissive="#fbbf24"
                emissiveIntensity={0.45}
              />
            </mesh>
          </group>
        ))}

        {/* Portable Floodlight Work Tower */}
        <group position={[b23.centerX - 11, ELEV.sidewalk, b23.minZ + 8]}>
          <mesh position={[0, 3.6, 0]} material={shared.steelDark}>
            <cylinderGeometry args={[0.08, 0.12, 7.2, 6]} />
          </mesh>
          <mesh position={[0, 7.2, 0]} material={shared.lampWarm}>
            <boxGeometry args={[1.4, 0.45, 0.4]} />
          </mesh>
          <pointLight position={[0, 6.8, 0]} color="#ffd580" intensity={18} distance={26} decay={2} />
        </group>
      </group>

      {/* Block (3,3) – Automated Utility Substation & Storage */}
      <mesh position={[b33.centerX, 0.24, b33.centerZ]} material={shared.concreteDark} receiveShadow>
        <boxGeometry args={[b33.width - 1.5, 0.06, b33.depth - 1.5]} />
      </mesh>
      <ProceduralBuilding
        id="tc-utility-ctrl"
        position={[b33.minX + 12, 0.22, b33.minZ + 11]}
        width={11.5}
        depth={9}
        height={10}
        style="warehouse-metal"
        archetype="tech"
        accentColor="#f59e0b"
        seed={3401}
      />
      {/* Cylindrical Storage Tanks */}
      {[
        [b33.maxX - 12, b33.minZ + 12],
        [b33.maxX - 12, b33.maxZ - 12],
        [b33.minX + 12, b33.maxZ - 12],
      ].map(([tx, tz], idx) => (
        <group key={`tank-${idx}`} position={[tx, ELEV.sidewalk, tz]}>
          <mesh position={[0, 5.2, 0]} material={shared.steelLight} castShadow receiveShadow>
            <cylinderGeometry args={[4.4, 4.4, 10.4, 20]} />
          </mesh>
          <mesh position={[0, 10.55, 0]} material={shared.steelDark}>
            <cylinderGeometry args={[4.6, 4.6, 0.35, 20]} />
          </mesh>
          {/* Matte industrial cap + thin amber safety ring (no giant glowing yellow disc!) */}
          <mesh position={[0, 10.78, 0]} material={shared.concreteDark}>
            <cylinderGeometry args={[4.1, 4.1, 0.14, 20]} />
          </mesh>
          <mesh position={[0, 10.87, 0]} rotation={[-Math.PI / 2, 0, 0]} material={shared.markingYellow}>
            <ringGeometry args={[3.85, 4.08, 24]} />
          </mesh>
        </group>
      ))}
    </group>
  );
};
