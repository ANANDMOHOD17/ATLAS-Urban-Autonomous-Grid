import React from 'react';
import { getBlock, registerBuildingCollider } from '../CityConfig';
import { ProceduralBuilding } from '../buildings/BuildingPrimitives';
import { getSharedMaterials } from '../materials';
import { useMemo } from 'react';

/**
 * ZONE A – DOWNTOWN HUB
 * Central business centerpiece framing J1 – Downtown Junction (64, -64)
 * Features varied heights, setbacks, spires, diagrid crowns and illuminated plazas.
 */
export const DowntownDistrict: React.FC = () => {
  const shared = useMemo(() => getSharedMaterials(), []);
  const b20 = getBlock(2, 0);
  const b30 = getBlock(3, 0);
  const b21 = getBlock(2, 1);
  const b31 = getBlock(3, 1);

  // Subtle decorative plaza around the flagship towers
  useMemo(() => {
    registerBuildingCollider({ id: 'dt-plaza-clear', minX: 0, maxX: 0, minZ: 0, maxZ: 0, maxY: 0 });
  }, []);

  return (
    <group name="district-downtown">
      {/* Block (2,0) – Northwest Downtown Core */}
      <mesh position={[b20.centerX, 0.24, b20.centerZ]} material={shared.concreteDark} receiveShadow>
        <boxGeometry args={[b20.width - 1.5, 0.06, b20.depth - 1.5]} />
      </mesh>
      <ProceduralBuilding
        id="dt-sovereign-spire"
        position={[b20.minX + 12.5, 0.22, b20.minZ + 12.5]}
        width={12.5}
        depth={12.5}
        height={42}
        style="glass-cyan"
        archetype="spire"
        accentColor="#22d3ee"
        hasSpire
        seed={1101}
      />
      <ProceduralBuilding
        id="dt-north-corp"
        position={[b20.maxX - 11.5, 0.22, b20.minZ + 11.5]}
        width={11}
        depth={10.5}
        height={28}
        style="glass-blue"
        archetype="setback"
        accentColor="#38bdf8"
        seed={1102}
      />
      <ProceduralBuilding
        id="dt-west-financial"
        position={[b20.minX + 12, 0.22, b20.maxZ - 11]}
        width={11.5}
        depth={9.5}
        height={22}
        style="corporate-warm"
        archetype="corporate"
        accentColor="#60a5fa"
        hasHelipad
        seed={1103}
      />
      <ProceduralBuilding
        id="dt-j1-corner-nw"
        position={[b20.maxX - 12, 0.22, b20.maxZ - 12]}
        width={10}
        depth={10}
        height={27}
        style="glass-silver"
        archetype="skyscraper"
        accentColor="#22d3ee"
        seed={1104}
      />

      {/* Block (3,0) – Northeast Downtown Twin Diagrid Complex */}
      <mesh position={[b30.centerX, 0.24, b30.centerZ]} material={shared.concreteDark} receiveShadow>
        <boxGeometry args={[b30.width - 1.5, 0.06, b30.depth - 1.5]} />
      </mesh>
      <ProceduralBuilding
        id="dt-diagrid-east"
        position={[b30.maxX - 12.5, 0.22, b30.minZ + 12.5]}
        width={12}
        depth={12}
        height={38}
        style="glass-blue"
        archetype="diagrid"
        accentColor="#3b82f6"
        seed={1201}
      />
      <ProceduralBuilding
        id="dt-diagrid-west"
        position={[b30.minX + 12, 0.22, b30.minZ + 11.5]}
        width={10.5}
        depth={10.5}
        height={26}
        style="glass-cyan"
        archetype="diagrid"
        accentColor="#22d3ee"
        seed={1202}
      />
      <ProceduralBuilding
        id="dt-meridian-tower"
        position={[b30.minX + 12, 0.22, b30.maxZ - 12]}
        width={10.5}
        depth={9.5}
        height={24}
        style="corporate-warm"
        archetype="setback"
        accentColor="#fbbf24"
        seed={1203}
      />
      <ProceduralBuilding
        id="dt-east-exchange"
        position={[b30.maxX - 11.5, 0.22, b30.maxZ - 11.5]}
        width={11.5}
        depth={10}
        height={30}
        style="glass-silver"
        archetype="skyscraper"
        accentColor="#38bdf8"
        hasSpire
        seed={1204}
      />

      {/* Block (2,1) – Tallest Landmark Centerpiece right beside J0 Skyway & J1 */}
      <mesh position={[b21.centerX, 0.24, b21.centerZ]} material={shared.concreteDark} receiveShadow>
        <boxGeometry args={[b21.width - 1.5, 0.06, b21.depth - 1.5]} />
      </mesh>
      <ProceduralBuilding
        id="dt-atlas-crown"
        position={[b21.minX + 13, 0.22, b21.minZ + 13]}
        width={13}
        depth={13}
        height={48}
        style="glass-cyan"
        archetype="spire"
        accentColor="#22d3ee"
        hasSpire
        seed={1301}
      />
      <ProceduralBuilding
        id="dt-skyline-terrace"
        position={[b21.maxX - 11.5, 0.22, b21.minZ + 11.5]}
        width={10}
        depth={10}
        height={32}
        style="glass-blue"
        archetype="setback"
        accentColor="#38bdf8"
        seed={1302}
      />
      <ProceduralBuilding
        id="dt-plaza-annex"
        position={[b21.maxX - 11.5, 0.22, b21.maxZ - 12]}
        width={10.5}
        depth={9.5}
        height={22}
        style="corporate-warm"
        archetype="corporate"
        accentColor="#60a5fa"
        hasHelipad
        seed={1303}
      />
      {/* Illuminated entrance reflecting pool beside Atlas Crown */}
      <group position={[b21.minX + 14, 0.26, b21.maxZ - 9]}>
        <mesh material={shared.concreteLight}>
          <boxGeometry args={[14, 0.35, 8]} />
        </mesh>
        <mesh position={[0, 0.2, 0]} material={shared.water}>
          <boxGeometry args={[12.4, 0.08, 6.4]} />
        </mesh>
        <mesh position={[0, 0.26, 0]} material={shared.cyanGlow}>
          <boxGeometry args={[9, 0.04, 0.2]} />
        </mesh>
      </group>

      {/* Block (3,1) – Southeast Downtown Corporate District */}
      <mesh position={[b31.centerX, 0.24, b31.centerZ]} material={shared.concreteDark} receiveShadow>
        <boxGeometry args={[b31.width - 1.5, 0.06, b31.depth - 1.5]} />
      </mesh>
      <ProceduralBuilding
        id="dt-apex-hq"
        position={[b31.minX + 12, 0.22, b31.minZ + 12]}
        width={11.5}
        depth={11}
        height={34}
        style="glass-silver"
        archetype="skyscraper"
        accentColor="#22d3ee"
        hasSpire
        seed={1401}
      />
      <ProceduralBuilding
        id="dt-omni-center"
        position={[b31.maxX - 11.5, 0.22, b31.minZ + 12]}
        width={10.5}
        depth={10.5}
        height={25}
        style="glass-blue"
        archetype="setback"
        accentColor="#3b82f6"
        seed={1402}
      />
      <ProceduralBuilding
        id="dt-capital-bank"
        position={[b31.minX + 12, 0.22, b31.maxZ - 11.5]}
        width={10.5}
        depth={9.5}
        height={22}
        style="corporate-warm"
        archetype="corporate"
        accentColor="#fbbf24"
        seed={1403}
      />
      <ProceduralBuilding
        id="dt-east-vista"
        position={[b31.maxX - 11.5, 0.22, b31.maxZ - 11.5]}
        width={10.5}
        depth={10.5}
        height={28}
        style="glass-cyan"
        archetype="diagrid"
        accentColor="#22d3ee"
        seed={1404}
      />
    </group>
  );
};
