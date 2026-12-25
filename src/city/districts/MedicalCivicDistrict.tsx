import React, { useMemo } from 'react';
import { ELEV, getBlock, registerBuildingCollider } from '../CityConfig';
import { ProceduralBuilding } from '../buildings/BuildingPrimitives';
import { getSharedMaterials } from '../materials';
import { createSignTexture } from '../textures';

/**
 * ZONE D – MEDICAL & CIVIC
 * Framing J4 – Medical Junction (-64, 64)
 * - ATLAS MAIN HOSPITAL (major recognizable white/blue landmark, glowing red medical cross,
 *   large readable HOSPITAL sign, emergency canopy with red LED edges, ambulance drop-off loop)
 * - Medical Research & Outpatient Wing
 * - Metro Police Station & Fire Station 01
 * - Civic Hall / City Services Plaza
 */
export const MedicalCivicDistrict: React.FC = () => {
  const shared = useMemo(() => getSharedMaterials(), []);
  const hosp = getBlock(0, 2);
  const b12 = getBlock(1, 2);
  const b03 = getBlock(0, 3);
  const b13 = getBlock(1, 3);

  const hospitalSignTex = useMemo(
    () =>
      createSignTexture({
        text: 'HOSPITAL',
        subtext: 'ATLAS MEDICAL CENTER · EMERGENCY',
        bgColor: '#0c2444',
        borderColor: '#60a5fa',
        textColor: '#f8fafc',
        accentColor: '#93c5fd',
        width: 1024,
        height: 256,
        fontSize: 96,
        showCross: true,
      }),
    []
  );

  const emergencySignTex = useMemo(
    () =>
      createSignTexture({
        text: 'EMERGENCY',
        bgColor: '#7f1d1d',
        borderColor: '#ef4444',
        textColor: '#ffffff',
        width: 512,
        height: 128,
        fontSize: 64,
      }),
    []
  );

  const policeSignTex = useMemo(
    () =>
      createSignTexture({
        text: 'METRO POLICE',
        subtext: 'PRECINCT 04',
        bgColor: '#0f2957',
        borderColor: '#3b82f6',
        textColor: '#e0f2fe',
        width: 512,
        height: 192,
        fontSize: 52,
      }),
    []
  );

  const fireSignTex = useMemo(
    () =>
      createSignTexture({
        text: 'FIRE DEPT',
        subtext: 'STATION 01',
        bgColor: '#450a0a',
        borderColor: '#ef4444',
        textColor: '#fee2e2',
        width: 512,
        height: 192,
        fontSize: 56,
      }),
    []
  );

  const busTerminalSignTex = useMemo(
    () =>
      createSignTexture({
        text: 'BUS TERMINAL',
        subtext: 'METRO TRANSIT BAY · ZONE D',
        bgColor: '#0c3b6e',
        borderColor: '#7dd3fc',
        textColor: '#f8fafc',
        accentColor: '#bae6fd',
        width: 768,
        height: 160,
        fontSize: 58,
      }),
    []
  );

  useMemo(() => {
    registerBuildingCollider({
      id: 'main-hospital-wing',
      minX: hosp.minX + 5,
      maxX: hosp.maxX - 5,
      minZ: hosp.minZ + 5,
      maxZ: hosp.maxZ - 14,
      maxY: 32,
    });
    registerBuildingCollider({
      id: 'civic-fire-station-01',
      minX: b03.maxX - 20.5,
      maxX: b03.maxX - 3.5,
      minZ: b03.maxZ - 21.0,
      maxZ: b03.maxZ - 7.0,
      maxY: 14,
    });
    registerBuildingCollider({
      id: 'metro-bus-terminal',
      minX: b13.centerX - 13,
      maxX: b13.centerX + 13,
      minZ: b13.maxZ - 11.4,
      maxZ: b13.maxZ - 2.2,
      maxY: 6.5,
    });
  }, [hosp, b03, b13]);

  return (
    <group name="district-medical-civic">
      {/* ================================================================ */}
      {/* Block (0,2) – ATLAS MAIN HOSPITAL CAMPUS                         */}
      {/* ================================================================ */}
      <group name="atlas-main-hospital">
        {/* Landscaped Campus Ground */}
        <mesh position={[hosp.centerX, ELEV.parkGrass - 0.02, hosp.centerZ]} material={shared.grass} receiveShadow>
          <boxGeometry args={[hosp.width - 1.2, 0.06, hosp.depth - 1.2]} />
        </mesh>

        {/* Dedicated Ambulance Access Roadway Loop & Drop-Off Apron */}
        <mesh position={[hosp.centerX, ELEV.sidewalk + 0.03, hosp.maxZ - 7.5]} material={shared.asphaltDark} receiveShadow>
          <boxGeometry args={[hosp.width - 3, 0.05, 11.5]} />
        </mesh>
        {/* Red Emergency Lane Markings & Reference AMBULANCE BAY */}
        <mesh position={[hosp.centerX, ELEV.sidewalk + 0.06, hosp.maxZ - 3.0]} material={shared.markingRed}>
          <boxGeometry args={[28, 0.03, 0.36]} />
        </mesh>
        <mesh position={[hosp.centerX, ELEV.sidewalk + 0.06, hosp.maxZ - 11.8]} material={shared.markingWhite}>
          <boxGeometry args={[30, 0.03, 0.25]} />
        </mesh>
        {/* Dashed red-and-white perimeter markings inside emergency bay */}
        {[-5.2, -2.6, 0, 2.6, 5.2].map((ox, i) => (
          <mesh key={`abay-${i}`} position={[hosp.centerX + ox, ELEV.sidewalk + 0.065, hosp.maxZ - 6.8]} material={i % 2 === 0 ? shared.markingRed : shared.markingWhite}>
            <boxGeometry args={[1.4, 0.025, 0.35]} />
          </mesh>
        ))}

        {/* Main Multi-Story White & Blue Clinical Tower */}
        <ProceduralBuilding
          id="hosp-main-tower"
          position={[hosp.centerX, ELEV.sidewalk, hosp.centerZ - 7.2]}
          width={30}
          depth={16.5}
          height={25}
          style="hospital-clinical"
          archetype="civic"
          accentColor="#3b82f6"
          hasHelipad
          seed={4101}
        />

        {/* Lower East & West Clinical Wings with Crisp White Architectural Cladding */}
        {[-12.5, 12.5].map((wx, idx) => (
          <group key={`hwing-${idx}`} position={[hosp.centerX + wx, ELEV.sidewalk, hosp.centerZ + 3.8]}>
            <mesh position={[0, 6.2, 0]} castShadow receiveShadow>
              <boxGeometry args={[11, 12.4, 8.6]} />
              <meshStandardMaterial color="#edf2f7" roughness={0.55} metalness={0.08} />
            </mesh>
            {/* Blue architectural stripe */}
            <mesh position={[0, 11.6, 0]}>
              <boxGeometry args={[11.3, 0.9, 8.9]} />
              <meshStandardMaterial color="#2563eb" emissive="#3b82f6" emissiveIntensity={0.12} />
            </mesh>
            {/* Clinical glass ribbon windows */}
            {[2.8, 6.0, 9.2].map((wy) => (
              <mesh key={`hw-${wy}`} position={[0, wy, 4.35]}>
                <boxGeometry args={[8.8, 1.45, 0.14]} />
                <meshStandardMaterial color="#6d9ec8" emissive="#bae6fd" emissiveIntensity={0.15} />
              </mesh>
            ))}
          </group>
        ))}

        {/* Curved Glass Entrance Atrium Linking Wings */}
        <mesh position={[hosp.centerX, ELEV.sidewalk + 4.8, hosp.centerZ + 3.5]} material={shared.glassCyan} castShadow>
          <boxGeometry args={[14.5, 9.6, 9.4]} />
        </mesh>

        {/* Large Readable Illuminated HOSPITAL Rooftop Sign */}
        <group position={[hosp.centerX, ELEV.sidewalk + 27.6, hosp.centerZ + 1.1]}>
          <mesh material={shared.steelDark}>
            <boxGeometry args={[21.5, 5.4, 0.7]} />
          </mesh>
          <mesh position={[0, 0, 0.42]}>
            <planeGeometry args={[20.6, 4.8]} />
            <meshStandardMaterial
              map={hospitalSignTex}
              emissiveMap={hospitalSignTex}
              emissive="#ffffff"
              emissiveIntensity={1.15}
              toneMapped={false}
            />
          </mesh>
          <mesh position={[0, 0, -0.42]} rotation={[0, Math.PI, 0]}>
            <planeGeometry args={[20.6, 4.8]} />
            <meshStandardMaterial
              map={hospitalSignTex}
              emissiveMap={hospitalSignTex}
              emissive="#ffffff"
              emissiveIntensity={1.15}
              toneMapped={false}
            />
          </mesh>
        </group>

        {/* Iconic Glowing 3D Red Medical Cross on East & South Facades */}
        {[
          { pos: [hosp.centerX, ELEV.sidewalk + 18.2, hosp.centerZ + 1.5] as [number, number, number], rotY: 0 },
          { pos: [hosp.centerX + 15.35, ELEV.sidewalk + 18.2, hosp.centerZ - 7.2] as [number, number, number], rotY: Math.PI / 2 },
        ].map((cr, idx) => (
          <group key={`cross-${idx}`} position={cr.pos} rotation={[0, cr.rotY, 0]}>
            <mesh material={shared.redGlow}>
              <boxGeometry args={[1.65, 5.6, 0.55]} />
            </mesh>
            <mesh material={shared.redGlow}>
              <boxGeometry args={[5.6, 1.65, 0.55]} />
            </mesh>
          </group>
        ))}

        {/* Cantilevered Emergency Drop-Off Canopy with Red LED Edge Lights */}
        <group position={[hosp.centerX, ELEV.sidewalk, hosp.centerZ + 11.4]}>
          {/* Support columns */}
          {[-6.2, 6.2].map((cx) => (
            <mesh key={`col-${cx}`} position={[cx, 2.3, 2.6]} material={shared.steelLight} castShadow>
              <cylinderGeometry args={[0.28, 0.34, 4.6, 10]} />
            </mesh>
          ))}
          {/* White canopy deck */}
          <mesh position={[0, 4.75, 0.4]} castShadow receiveShadow>
            <boxGeometry args={[14.8, 0.65, 7.6]} />
            <meshStandardMaterial color="#e2e8f0" roughness={0.45} />
          </mesh>
          {/* Red LED perimeter edge glow */}
          <mesh position={[0, 4.75, 4.24]} material={shared.redGlow}>
            <boxGeometry args={[14.95, 0.28, 0.16]} />
          </mesh>
          <mesh position={[-7.44, 4.75, 0.4]} material={shared.redGlow}>
            <boxGeometry args={[0.16, 0.28, 7.7]} />
          </mesh>
          <mesh position={[7.44, 4.75, 0.4]} material={shared.redGlow}>
            <boxGeometry args={[0.16, 0.28, 7.7]} />
          </mesh>
          {/* Illuminated EMERGENCY Sign */}
          <mesh position={[0, 5.75, 4.18]}>
            <boxGeometry args={[7.4, 1.5, 0.25]} />
            <meshStandardMaterial
              map={emergencySignTex}
              emissiveMap={emergencySignTex}
              emissive="#ef4444"
              emissiveIntensity={1.1}
              toneMapped={false}
            />
          </mesh>
          {/* Single warm/red landmark glow pool beneath canopy */}
          <pointLight position={[0, 4.1, 2.2]} color="#fca5a5" intensity={18} distance={22} decay={2} />
        </group>

        {/* Rooftop H Helipad Label Glow */}
        <mesh position={[hosp.centerX, ELEV.sidewalk + 26.02, hosp.centerZ - 7.2]} rotation={[-Math.PI / 2, 0, 0]} material={shared.cyanGlow}>
          <ringGeometry args={[3.4, 3.8, 28]} />
        </mesh>
      </group>

      {/* Block (1,2) – Medical Research & Outpatient Center */}
      <mesh position={[b12.centerX, ELEV.parkGrass - 0.02, b12.centerZ]} material={shared.grass} receiveShadow>
        <boxGeometry args={[b12.width - 1.5, 0.06, b12.depth - 1.5]} />
      </mesh>
      <ProceduralBuilding
        id="med-research-lab"
        position={[b12.minX + 13.5, ELEV.sidewalk, b12.minZ + 12]}
        width={15}
        depth={10.5}
        height={17}
        style="hospital-clinical"
        archetype="civic"
        accentColor="#60a5fa"
        seed={4201}
      />
      <ProceduralBuilding
        id="med-outpatient"
        position={[b12.maxX - 11.5, ELEV.sidewalk, b12.maxZ - 12]}
        width={12}
        depth={10.5}
        height={14}
        style="glass-blue"
        archetype="tech"
        accentColor="#38bdf8"
        seed={4202}
      />
      {/* Ambulance Staging Bays */}
      <mesh position={[b12.minX + 12, ELEV.sidewalk + 0.03, b12.maxZ - 9.5]} material={shared.asphaltDark}>
        <boxGeometry args={[16, 0.04, 8]} />
      </mesh>

      {/* Block (0,3) – METRO POLICE STATION & FIRE STATION 01 */}
      <mesh position={[b03.centerX, ELEV.sidewalk + 0.02, b03.centerZ]} material={shared.asphaltDark} receiveShadow>
        <boxGeometry args={[b03.width - 1.2, 0.04, b03.depth - 1.2]} />
      </mesh>
      {/* Metro Police Station */}
      <group position={[b03.minX + 12.5, ELEV.sidewalk, b03.minZ + 13]}>
        <ProceduralBuilding
          id="civic-police-hq"
          position={[0, 0, 0]}
          width={14}
          depth={11.5}
          height={13}
          style="civic-stone"
          archetype="civic"
          accentColor="#3b82f6"
          seed={4301}
        />
        <mesh position={[0, 10.6, 6.2]}>
          <boxGeometry args={[8.5, 2.4, 0.28]} />
          <meshStandardMaterial
            map={policeSignTex}
            emissiveMap={policeSignTex}
            emissive="#60a5fa"
            emissiveIntensity={0.85}
          />
        </mesh>
      </group>
      {/* Fire Station 01 — Connected directly to Station Blvd (z = 128) via paved driveway apron */}
      <group position={[b03.maxX - 12, ELEV.sidewalk, b03.maxZ - 14]}>
        <mesh position={[0, 4.6, 0]} castShadow receiveShadow>
          <boxGeometry args={[16, 9.2, 13]} />
          <meshStandardMaterial color="#7a2926" roughness={0.78} />
        </mesh>
        {/* Slate parapet roof cap (prevents flat pink/salmon night roof!) */}
        <mesh position={[0, 9.36, 0]} material={shared.steelDark} castShadow receiveShadow>
          <boxGeometry args={[16.5, 0.36, 13.5]} />
        </mesh>
        {/* Subtle front accent strip */}
        <mesh position={[0, 9.18, 6.56]} material={shared.markingRed}>
          <boxGeometry args={[16.1, 0.22, 0.08]} />
        </mesh>
        {/* Apparatus Bay Doors */}
        {[-4.4, 0, 4.4].map((bx) => (
          <mesh key={`fbay-${bx}`} position={[bx, 2.4, 6.58]}>
            <boxGeometry args={[3.3, 4.6, 0.14]} />
            <meshStandardMaterial color="#591816" emissive="#dc2626" emissiveIntensity={0.05} roughness={0.55} />
          </mesh>
        ))}
        {/* Paved Driveway Apron connecting bays (z=112) straight across curb to Station Blvd (z=128) */}
        <mesh position={[0, -ELEV.sidewalk + ELEV.asphalt + 0.05, 11.4]} material={shared.asphaltDark} receiveShadow>
          <boxGeometry args={[14.2, 0.08, 11.2]} />
        </mesh>
        {/* Red/Yellow Emergency Exit Bay Lane Lines */}
        {[-6.2, -2.2, 2.2, 6.2].map((lx, idx) => (
          <mesh key={`fline-${idx}`} position={[lx, -ELEV.sidewalk + ELEV.roadMarking + 0.04, 11.4]} material={idx === 0 || idx === 3 ? shared.markingRed : shared.markingYellow}>
            <boxGeometry args={[0.26, 0.02, 10.6]} />
          </mesh>
        ))}
        {/* Flashing Exit Warning Bollards at Curb Gate */}
        {[-6.8, 6.8].map((bx, idx) => (
          <group key={`fbol-${idx}`} position={[bx, -ELEV.sidewalk + ELEV.sidewalk, 14.8]}>
            <mesh position={[0, 0.65, 0]} material={shared.steelDark}>
              <cylinderGeometry args={[0.14, 0.18, 1.3, 8]} />
            </mesh>
            <mesh position={[0, 1.4, 0]} material={shared.redGlow}>
              <sphereGeometry args={[0.2, 8, 8]} />
            </mesh>
          </group>
        ))}
        {/* Hose Drying Tower with slate cap */}
        <mesh position={[6.2, 10.5, -4]} castShadow receiveShadow>
          <boxGeometry args={[3.6, 11.5, 3.6]} />
          <meshStandardMaterial color="#692320" roughness={0.8} />
        </mesh>
        <mesh position={[6.2, 16.38, -4]} material={shared.steelDark}>
          <boxGeometry args={[3.9, 0.3, 3.9]} />
        </mesh>
        <mesh position={[0, 7.4, 6.72]}>
          <boxGeometry args={[7.4, 2.0, 0.24]} />
          <meshStandardMaterial
            map={fireSignTex}
            emissiveMap={fireSignTex}
            emissive="#ef4444"
            emissiveIntensity={0.85}
          />
        </mesh>
      </group>

      {/* Block (1,3) – Civic Hall & Public Services Plaza */}
      <mesh position={[b13.centerX, ELEV.sidewalk + 0.03, b13.centerZ]} material={shared.sidewalk} receiveShadow>
        <boxGeometry args={[b13.width - 1.2, 0.05, b13.depth - 1.2]} />
      </mesh>
      <ProceduralBuilding
        id="civic-city-hall"
        position={[b13.centerX, ELEV.sidewalk, b13.minZ + 14.5]}
        width={22}
        depth={12.5}
        height={19}
        style="civic-stone"
        archetype="civic"
        accentColor="#818cf8"
        seed={4401}
      />
      {/* Illuminated Colonnade Pillars & Civic Forecourt */}
      {[-10, -6, -2, 2, 6, 10].map((px) => (
        <mesh key={`cpil-${px}`} position={[b13.centerX + px, ELEV.sidewalk + 4.2, b13.minZ + 22.8]} material={shared.concreteLight} castShadow>
          <cylinderGeometry args={[0.45, 0.55, 8.4, 10]} />
        </mesh>
      ))}

      {/* Reference-Matched METRO BUS TERMINAL Shelter Canopy (South edge of Civic Plaza) */}
      <group name="metro-bus-terminal" position={[b13.centerX, ELEV.sidewalk, b13.maxZ - 6.8]}>
        {/* Concrete Bus Boarding Apron */}
        <mesh position={[0, 0.04, 0]} material={shared.asphaltDark} receiveShadow>
          <boxGeometry args={[26, 0.06, 9.2]} />
        </mesh>
        {/* Sloped Blue Transit Roof Canopy */}
        <mesh position={[0, 4.9, 0]} rotation={[-0.06, 0, 0]} castShadow receiveShadow>
          <boxGeometry args={[24.5, 0.42, 7.6]} />
          <meshStandardMaterial color="#3b82f6" roughness={0.38} metalness={0.35} />
        </mesh>
        {/* Support Steel Columns */}
        {[-10, -3.5, 3.5, 10].map((px) => (
          <React.Fragment key={`btcol-${px}`}>
            <mesh position={[px, 2.45, -2.5]} material={shared.steelLight} castShadow>
              <cylinderGeometry args={[0.2, 0.24, 4.9, 8]} />
            </mesh>
            <mesh position={[px, 2.45, 2.5]} material={shared.steelLight} castShadow>
              <cylinderGeometry args={[0.2, 0.24, 4.9, 8]} />
            </mesh>
          </React.Fragment>
        ))}
        {/* Glazed Waiting Concourse Back Wall */}
        <mesh position={[0, 2.1, -2.2]} material={shared.glassCyan}>
          <boxGeometry args={[19.5, 3.6, 0.22]} />
        </mesh>
        {/* BUS TERMINAL Illuminated Fascia Sign */}
        <mesh position={[0, 5.55, 3.85]}>
          <boxGeometry args={[10.5, 1.55, 0.28]} />
          <meshStandardMaterial
            map={busTerminalSignTex}
            emissiveMap={busTerminalSignTex}
            emissive="#bae6fd"
            emissiveIntensity={0.65}
          />
        </mesh>
        {/* Reference-Matched Flanking Surface Parking Lots (West & East of Bus Terminal) */}
        {[-16.5, 16.5].map((lx, lIdx) => (
          <group key={`btlot-${lIdx}`} position={[lx, 0.04, 0]}>
            <mesh material={shared.asphaltDark} receiveShadow>
              <boxGeometry args={[7.2, 0.05, 8.8]} />
            </mesh>
            {[-3.0, -1.5, 0, 1.5, 3.0].map((oz, sIdx) => (
              <mesh key={`st-${sIdx}`} position={[0, 0.04, oz]} material={shared.markingWhite}>
                <boxGeometry args={[5.4, 0.02, 0.12]} />
              </mesh>
            ))}
          </group>
        ))}
      </group>
    </group>
  );
};
