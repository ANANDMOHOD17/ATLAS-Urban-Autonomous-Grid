import React, { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { getFacadeTextures, FacadeStyle } from '../textures';
import { getSharedMaterials } from '../materials';
import { registerBuildingCollider } from '../CityConfig';
import { createSeededRandom } from '../../utils/seededRandom';
import { useEnvironmentStore } from '../../store/environmentStore';
import { computeDayNightState } from '../../environment/dayNight/dayNightCycle';
import { useEventStore } from '../../store/eventStore';

export interface ProceduralTowerProps {
  id: string;
  position: [number, number, number];
  width: number;
  depth: number;
  height: number;
  style: FacadeStyle;
  seed: number;
  rotationY?: number;
  archetype?: 'skyscraper' | 'setback' | 'spire' | 'diagrid' | 'corporate' | 'residential' | 'tech' | 'civic';
  accentColor?: string;
  hasHelipad?: boolean;
  hasSpire?: boolean;
}

/**
 * Advanced Procedural Multi-Part Building Generator
 * Avoids repetitive primitive cubes by composing podiums, lobbies, setbacks,
 * vertical/horizontal fins, balconies, rooftop mechanical penthouses, HVAC units,
 * spires and restrained architectural accent lighting.
 */
export const ProceduralBuilding: React.FC<ProceduralTowerProps> = ({
  id,
  position,
  width,
  depth,
  height,
  style,
  seed,
  rotationY = 0,
  archetype = 'skyscraper',
  accentColor = '#22d3ee',
  hasHelipad = false,
  hasSpire = false,
}) => {
  const rng = useMemo(() => createSeededRandom(seed), [seed]);
  const shared = useMemo(() => getSharedMaterials(), []);
  const tex = useMemo(() => getFacadeTextures(style, seed), [style, seed]);
  const beaconRef = useRef<THREE.Mesh>(null);
  const selectedId = useEventStore((s) => s.selectedObject?.id);
  const setSelectedObject = useEventStore((s) => s.setSelectedObject);
  const setHoveredBuildingName = useEventStore((s) => s.setHoveredBuildingName);
  const isSelected = selectedId === id;

  const districtLabel =
    position[0] >= 0 && position[2] < 0
      ? 'Zone A – Downtown Hub'
      : position[0] < 0 && position[2] < 0
        ? 'Zone B – Greenview Residential'
        : position[0] >= 0 && position[2] >= 0
          ? 'Zone C – Tech & Logistics'
          : 'Zone D – Medical & Civic';
  const prettyName = id.replace(/^[a-z]+-/, '').replace(/-/g, ' ').toUpperCase();
  const estFloors = Math.max(2, Math.round(height / 3.6));
  const estEnergy = ((width * depth * estFloors) / 1400).toFixed(2);

  // Register AABB collider for Free Exploration camera collision clamping
  useMemo(() => {
    const pad = 1.6;
    const hw = width / 2 + pad;
    const hd = depth / 2 + pad;
    registerBuildingCollider({
      id,
      minX: position[0] - hw,
      maxX: position[0] + hw,
      minZ: position[2] - hd,
      maxZ: position[2] + hd,
      maxY: position[1] + height + (hasSpire ? 16 : 5),
    });
  }, [id, position, width, depth, height, hasSpire]);

  // Material tuned per architectural style with scaled UV repeats
  const wallMat = useMemo(() => {
    const isGlass = style.startsWith('glass-') || style === 'tech-ribbon';
    const repX = Math.max(1, Math.round(width / (isGlass ? 11 : 10)));
    const repY = Math.max(1, Math.round(height / (isGlass ? 26 : 22)));

    const map = tex.map.clone();
    map.needsUpdate = true;
    map.repeat.set(repX, repY);

    const emissiveMap = tex.emissiveMap.clone();
    emissiveMap.needsUpdate = true;
    emissiveMap.repeat.set(repX, repY);

    const roughnessMap = tex.roughnessMap.clone();
    roughnessMap.needsUpdate = true;
    roughnessMap.repeat.set(repX, repY);

    return new THREE.MeshStandardMaterial({
      map,
      emissive: new THREE.Color('#ffffff'),
      emissiveMap,
      emissiveIntensity: style === 'hospital-clinical' ? 1.15 : 1.35,
      roughnessMap,
      roughness: isGlass ? 0.28 : 0.62,
      metalness: isGlass ? 0.55 : 0.2,
    });
  }, [tex, style, width, height]);

  const accentMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: '#b8c4d0',
        emissive: accentColor,
        emissiveIntensity: 0.0,
        toneMapped: true,
        roughness: 0.35,
        metalness: 0.35,
      }),
    [accentColor]
  );

  const lobbyMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: '#6b94b8',
        emissive: archetype === 'tech' ? '#7dd3fc' : '#ffd282',
        emissiveIntensity: 0.0,
        roughness: 0.22,
        metalness: 0.32,
      }),
    [archetype]
  );

  // Smoothly adapt window illumination, lobby glow, facade tone & accents across day/night!
  const baseEmissive = style === 'hospital-clinical' ? 1.15 : 1.38;
  const isGlassStyle = style.startsWith('glass-') || style === 'tech-ribbon';
  const dayTint = useMemo(() => new THREE.Color('#c6d1de'), []);
  const nightTint = useMemo(() => new THREE.Color('#a4b2c4'), []);
  const dayAccentCol = useMemo(() => new THREE.Color('#a4b0be'), []);
  const nightAccentCol = useMemo(() => new THREE.Color(accentColor), [accentColor]);
  const dayLobbyCol = useMemo(() => new THREE.Color('#6f98bc'), []);
  const nightLobbyCol = useMemo(() => new THREE.Color('#ffe2a6'), []);
  useFrame(({ clock }) => {
    const { cityTimeHours, weatherMode } = useEnvironmentStore.getState();
    const dn = computeDayNightState(cityTimeHours);
    const stormBoost = weatherMode === 'thunderstorm' ? 1.15 : weatherMode === 'rain' ? 1.05 : 1.0;
    const nightWeight = dn.isDay ? 0.0 : Math.max(0.18, dn.nightFactor * stormBoost);
    wallMat.emissiveIntensity = baseEmissive * nightWeight + (isSelected ? 0.35 : 0);
    wallMat.color.lerp(dn.isDay ? dayTint : nightTint, 0.14);
    wallMat.metalness = THREE.MathUtils.lerp(wallMat.metalness, dn.isDay ? (isGlassStyle ? 0.14 : 0.05) : (isGlassStyle ? 0.45 : 0.16), 0.14);
    wallMat.roughness = THREE.MathUtils.lerp(wallMat.roughness, dn.isDay ? (isGlassStyle ? 0.42 : 0.78) : (isGlassStyle ? 0.28 : 0.62), 0.14);

    // Strictly neutralize neon accents on rooftops/bands in Daytime!
    accentMat.color.lerp(dn.isDay ? dayAccentCol : nightAccentCol, 0.14);
    accentMat.emissiveIntensity = isSelected ? 2.2 : dn.isDay ? 0.0 : 1.35;

    // Lobby curtain wall: sky-reflecting glass by day, restrained warm light at night
    lobbyMat.color.lerp(dn.isDay ? dayLobbyCol : nightLobbyCol, 0.14);
    lobbyMat.emissiveIntensity = dn.isDay ? 0.0 : archetype === 'residential' ? 0.36 : 0.46;

    if (beaconRef.current) {
      beaconRef.current.visible = !dn.isDay || weatherMode !== 'clear';
      const phase = Math.sin(clock.getElapsedTime() * 2.8 + seed * 0.13);
      beaconRef.current.scale.setScalar(phase > 0.2 ? 1.15 : 0.72);
    }
  });

  // Derived architectural dimensions
  const podiumH = archetype === 'residential' || archetype === 'tech' ? 2.8 : Math.min(8.5, height * 0.14 + 2.2);
  const hasUpperTier = archetype === 'setback' || archetype === 'spire' || archetype === 'skyscraper';
  const mainH = hasUpperTier ? height * 0.72 : height - podiumH;
  const upperH = hasUpperTier ? height - podiumH - mainH : 0;
  const upperScale = archetype === 'spire' ? 0.66 : 0.78;

  const finCountX = Math.max(2, Math.floor(width / 3.6));
  const finCountZ = Math.max(2, Math.floor(depth / 3.6));
  const balconyLevels = archetype === 'residential' ? Math.max(3, Math.floor((height - podiumH) / 4.2)) : 0;

  // Deterministic HVAC rooftop units
  const hvacUnits = useMemo(() => {
    const count = 2 + Math.floor(rng() * 3);
    const arr: { x: number; z: number; sx: number; sy: number; sz: number }[] = [];
    const topW = hasUpperTier ? width * upperScale : width;
    const topD = hasUpperTier ? depth * upperScale : depth;
    for (let i = 0; i < count; i++) {
      arr.push({
        x: (rng() - 0.5) * (topW * 0.52),
        z: (rng() - 0.5) * (topD * 0.52),
        sx: 1.2 + rng() * Math.min(2.2, topW * 0.18),
        sy: 0.8 + rng() * 1.1,
        sz: 1.2 + rng() * Math.min(2.2, topD * 0.18),
      });
    }
    return arr;
  }, [rng, width, depth, hasUpperTier, upperScale]);

  const topY = height;
  const upperW = hasUpperTier ? width * upperScale : width;
  const upperD = hasUpperTier ? depth * upperScale : depth;

  return (
    <group
      position={position}
      rotation={[0, rotationY, 0]}
      name={id}
      onPointerOver={(e) => {
        e.stopPropagation();
        setHoveredBuildingName(`${prettyName} · ${archetype}`);
        document.body.style.cursor = 'pointer';
      }}
      onPointerOut={() => {
        setHoveredBuildingName(null);
        document.body.style.cursor = 'auto';
      }}
      onClick={(e) => {
        e.stopPropagation();
        setSelectedObject({
          id,
          name: prettyName,
          category: archetype.toUpperCase(),
          district: districtLabel,
          position,
          height: Math.round(height),
          floors: estFloors,
          status: 'Operational (Sim)',
          energyMw: `${estEnergy} MW (Est.)`,
          alerts: 'None',
        });
      }}
    >
      {/* Podium / Bright Ground-Floor Lobby Base */}
      <mesh position={[0, podiumH / 2, 0]} material={shared.concrete} castShadow receiveShadow>
        <boxGeometry args={[width + 0.8, podiumH, depth + 0.8]} />
      </mesh>
      {/* Lobby curtain wall / shopfront glazing inset (sky-blue glass in Day, warm glow at Night) */}
      <mesh position={[0, podiumH * 0.44, 0]} material={lobbyMat}>
        <boxGeometry args={[width + 0.92, podiumH * 0.62, depth + 0.92]} />
      </mesh>
      {/* Shopfront Mullions framing individual ground-floor panes */}
      {[-0.36, -0.18, 0.18, 0.36].map((frac, idx) => (
        <React.Fragment key={`mull-${idx}`}>
          <mesh position={[width * frac, podiumH * 0.44, depth / 2 + 0.47]} material={shared.steelDark}>
            <boxGeometry args={[0.14, podiumH * 0.64, 0.09]} />
          </mesh>
          <mesh position={[width * frac, podiumH * 0.44, -depth / 2 - 0.47]} material={shared.steelDark}>
            <boxGeometry args={[0.14, podiumH * 0.64, 0.09]} />
          </mesh>
        </React.Fragment>
      ))}
      {/* Corner Architectural Pilasters & Drainage Downspouts */}
      {[-1, 1].map((sx) =>
        [-1, 1].map((sz) => (
          <React.Fragment key={`pil-${sx}-${sz}`}>
            <mesh position={[sx * (width / 2 + 0.32), podiumH / 2, sz * (depth / 2 + 0.32)]} material={shared.concreteLight} castShadow>
              <boxGeometry args={[0.52, podiumH + 0.1, 0.52]} />
            </mesh>
            {sz < 0 && (
              <mesh position={[sx * (width / 2 + 0.08), podiumH + mainH / 2, sz * (depth / 2 + 0.12)]} material={shared.steelDark}>
                <cylinderGeometry args={[0.075, 0.075, mainH, 6]} />
              </mesh>
            )}
          </React.Fragment>
        ))
      )}
      {/* Modeled Front Entrance Platform, Double Glass Doors, Frames & Handles (+Z face) */}
      <group position={[0, 0, depth / 2 + 0.52]}>
        {/* Threshold step & entry mat */}
        <mesh position={[0, 0.09, 0.45]} material={shared.concreteLight} receiveShadow>
          <boxGeometry args={[4.4, 0.18, 1.35]} />
        </mesh>
        {/* Brushed steel outer door portal frame */}
        <mesh position={[0, 1.32, 0.02]} material={shared.steelDark} castShadow>
          <boxGeometry args={[2.85, 2.48, 0.22]} />
        </mesh>
        {/* Double glass door leaves */}
        <mesh position={[-0.64, 1.24, 0.09]} material={shared.glassCyan}>
          <boxGeometry args={[1.18, 2.22, 0.08]} />
        </mesh>
        <mesh position={[0.64, 1.24, 0.09]} material={shared.glassCyan}>
          <boxGeometry args={[1.18, 2.22, 0.08]} />
        </mesh>
        {/* Vertical metallic push/pull door handles */}
        <mesh position={[-0.14, 1.15, 0.16]} material={shared.steelLight}>
          <cylinderGeometry args={[0.028, 0.028, 0.65, 6]} />
        </mesh>
        <mesh position={[0.14, 1.15, 0.16]} material={shared.steelLight}>
          <cylinderGeometry args={[0.028, 0.028, 0.65, 6]} />
        </mesh>
      </group>
      {/* Modeled Rear Service / Secondary Entrance Door (-Z face) */}
      <group position={[0, 0, -depth / 2 - 0.48]}>
        <mesh position={[0, 1.16, -0.02]} material={shared.steelDark}>
          <boxGeometry args={[1.75, 2.28, 0.14]} />
        </mesh>
        <mesh position={[0, 1.14, -0.06]} material={shared.concreteDark}>
          <boxGeometry args={[1.45, 2.08, 0.08]} />
        </mesh>
      </group>
      {/* Podium cornice ledge */}
      <mesh position={[0, podiumH + 0.16, 0]} material={shared.steelDark} castShadow receiveShadow>
        <boxGeometry args={[width + 1.3, 0.36, depth + 1.3]} />
      </mesh>

      {/* Entrance canopy */}
      <mesh position={[0, Math.min(2.9, podiumH * 0.62), depth / 2 + 1.3]} material={shared.steelDark} castShadow>
        <boxGeometry args={[Math.min(width * 0.55, 8.2), 0.24, 2.2]} />
      </mesh>
      <mesh position={[0, Math.min(2.74, podiumH * 0.62 - 0.16), depth / 2 + 2.2]} material={shared.lampWarm}>
        <boxGeometry args={[Math.min(width * 0.48, 7.2), 0.08, 0.16]} />
      </mesh>

      {/* Main Shaft */}
      <mesh position={[0, podiumH + mainH / 2, 0]} material={wallMat} castShadow receiveShadow>
        <boxGeometry args={[width, mainH, depth]} />
      </mesh>

      {/* Projected Horizontal Window Floor Sills / Spandrel Frames (lower 4 stories for crisp street-level depth) */}
      {Array.from({ length: Math.min(4, Math.floor((mainH - 1.2) / 3.6)) }).map((_, i) => {
        const sy = podiumH + 1.8 + i * 3.6;
        return (
          <mesh key={`sill-${i}`} position={[0, sy, 0]} material={shared.concreteLight}>
            <boxGeometry args={[width + 0.22, 0.14, depth + 0.22]} />
          </mesh>
        );
      })}

      {/* Architectural vertical structural fins / mullions */}
      {(archetype === 'skyscraper' || archetype === 'diagrid' || archetype === 'corporate' || archetype === 'spire') && (
        <group>
          {Array.from({ length: finCountX }).map((_, i) => {
            const fx = -width / 2 + ((i + 0.5) / finCountX) * width;
            return (
              <React.Fragment key={`fx-${i}`}>
                <mesh position={[fx, podiumH + mainH / 2, depth / 2 + 0.14]} material={shared.steelDark}>
                  <boxGeometry args={[0.24, mainH, 0.3]} />
                </mesh>
                <mesh position={[fx, podiumH + mainH / 2, -depth / 2 - 0.14]} material={shared.steelDark}>
                  <boxGeometry args={[0.24, mainH, 0.3]} />
                </mesh>
              </React.Fragment>
            );
          })}
          {Array.from({ length: finCountZ }).map((_, i) => {
            const fz = -depth / 2 + ((i + 0.5) / finCountZ) * depth;
            return (
              <React.Fragment key={`fz-${i}`}>
                <mesh position={[width / 2 + 0.14, podiumH + mainH / 2, fz]} material={shared.steelDark}>
                  <boxGeometry args={[0.3, mainH, 0.24]} />
                </mesh>
                <mesh position={[-width / 2 - 0.14, podiumH + mainH / 2, fz]} material={shared.steelDark}>
                  <boxGeometry args={[0.3, mainH, 0.24]} />
                </mesh>
              </React.Fragment>
            );
          })}
        </group>
      )}

      {/* Horizontal tech accent bands */}
      {archetype === 'tech' &&
        Array.from({ length: Math.max(2, Math.floor((height - podiumH) / 4.2)) }).map((_, i) => {
          const ly = podiumH + (i + 1) * 3.8;
          if (ly > height - 1) return null;
          return (
            <group key={`tb-${i}`}>
              <mesh position={[0, ly, 0]} material={shared.steelDark}>
                <boxGeometry args={[width + 0.75, 0.28, depth + 0.75]} />
              </mesh>
              <mesh position={[0, ly + 0.18, depth / 2 + 0.38]} material={accentMat}>
                <boxGeometry args={[width + 0.5, 0.08, 0.08]} />
              </mesh>
            </group>
          );
        })}

      {/* Residential Balcony Ledges */}
      {archetype === 'residential' &&
        Array.from({ length: balconyLevels }).map((_, i) => {
          const by = podiumH + 2.4 + i * 3.8;
          if (by > height - 1.5) return null;
          return (
            <group key={`bal-${i}`}>
              <mesh position={[0, by, depth / 2 + 0.45]} material={shared.concreteLight} castShadow>
                <boxGeometry args={[width * 0.84, 0.22, 0.9]} />
              </mesh>
              <mesh position={[0, by + 0.38, depth / 2 + 0.86]} material={shared.glassCyan}>
                <boxGeometry args={[width * 0.82, 0.55, 0.08]} />
              </mesh>
              <mesh position={[0, by, -depth / 2 - 0.45]} material={shared.concreteLight} castShadow>
                <boxGeometry args={[width * 0.84, 0.22, 0.9]} />
              </mesh>
              <mesh position={[0, by + 0.38, -depth / 2 - 0.86]} material={shared.glassCyan}>
                <boxGeometry args={[width * 0.82, 0.55, 0.08]} />
              </mesh>
            </group>
          );
        })}

      {/* Upper Setback Tier for tall towers */}
      {hasUpperTier && upperH > 1.2 && (
        <group>
          {/* Transition slab & subtle glowing ring */}
          <mesh position={[0, podiumH + mainH + 0.18, 0]} material={shared.steelDark} castShadow>
            <boxGeometry args={[width + 0.7, 0.45, depth + 0.7]} />
          </mesh>
          <mesh position={[0, podiumH + mainH + 0.45, 0]} material={accentMat}>
            <boxGeometry args={[width + 0.5, 0.12, depth + 0.5]} />
          </mesh>
          {/* Upper stepped shaft */}
          <mesh position={[0, podiumH + mainH + upperH / 2, 0]} material={wallMat} castShadow receiveShadow>
            <boxGeometry args={[upperW, upperH, upperD]} />
          </mesh>
        </group>
      )}

      {/* Architectural Roof Parapet (clean concrete/aluminum, zero neon slab capping!) */}
      <mesh position={[0, topY + 0.45, 0]} material={shared.concreteLight} castShadow receiveShadow>
        <boxGeometry args={[upperW + 0.65, 0.95, upperD + 0.65]} />
      </mesh>
      {/* Thin perimeter trim accent (neutral steel by day, restrained accent at night) */}
      {(archetype === 'skyscraper' || archetype === 'spire' || archetype === 'diagrid') && (
        <mesh position={[0, topY + 0.94, 0]} material={accentMat}>
          <boxGeometry args={[upperW + 0.42, 0.08, upperD + 0.42]} />
        </mesh>
      )}

      {/* Tapered crown / spire geometry */}
      {archetype === 'spire' && (
        <group position={[0, topY + 0.9, 0]}>
          <mesh position={[0, 4.2, 0]} material={shared.steelLight} castShadow>
            <cylinderGeometry args={[upperW * 0.16, upperW * 0.44, 8.4, 4]} />
          </mesh>
          <mesh position={[0, 8.6, 0]} material={accentMat}>
            <boxGeometry args={[upperW * 0.25, 0.25, upperD * 0.25]} />
          </mesh>
          <mesh position={[0, 15.5, 0]} material={shared.steelLight}>
            <cylinderGeometry args={[0.08, 0.28, 15, 8]} />
          </mesh>
          <mesh ref={beaconRef} position={[0, 23.2, 0]} material={shared.redGlow}>
            <sphereGeometry args={[0.28, 8, 8]} />
          </mesh>
        </group>
      )}

      {/* Diagrid crown cap */}
      {archetype === 'diagrid' && (
        <group position={[0, topY + 0.9, 0]}>
          <mesh position={[0, 2.2, 0]} rotation={[0, Math.PI / 4, 0]} material={shared.glassCyan}>
            <cylinderGeometry args={[upperW * 0.36, upperW * 0.56, 4.4, 4]} />
          </mesh>
          <mesh position={[0, 4.5, 0]} material={accentMat}>
            <boxGeometry args={[upperW * 0.46, 0.18, upperD * 0.46]} />
          </mesh>
        </group>
      )}

      {/* Helipad marking on selected flat rooftops */}
      {hasHelipad && !hasSpire && archetype !== 'spire' && (
        <group position={[0, topY + 0.98, 0]}>
          <mesh rotation={[-Math.PI / 2, 0, 0]} material={shared.asphaltDark}>
            <circleGeometry args={[Math.min(upperW, upperD) * 0.34, 24]} />
          </mesh>
          <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.02, 0]} material={shared.markingYellow}>
            <ringGeometry args={[Math.min(upperW, upperD) * 0.26, Math.min(upperW, upperD) * 0.31, 24]} />
          </mesh>
        </group>
      )}

      {/* Rooftop HVAC & Mechanical Equipment */}
      {!hasHelipad &&
        hvacUnits.map((u, idx) => (
          <mesh
            key={`hvac-${idx}`}
            position={[u.x, topY + 0.92 + u.sy / 2, u.z]}
            material={shared.concreteLight}
            castShadow
          >
            <boxGeometry args={[u.sx, u.sy, u.sz]} />
          </mesh>
        ))}

      {/* Rooftop communication antenna mast */}
      {hasSpire && archetype !== 'spire' && (
        <group position={[upperW * 0.18, topY + 0.95, -upperD * 0.16]}>
          <mesh position={[0, 6.2, 0]} material={shared.steelLight}>
            <cylinderGeometry args={[0.07, 0.22, 12.4, 8]} />
          </mesh>
          <mesh position={[0, 12.5, 0]} material={shared.redGlow}>
            <sphereGeometry args={[0.24, 8, 8]} />
          </mesh>
        </group>
      )}
    </group>
  );
};
