import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { CITY_EXTENT, ELEV, EW_ROADS, JUNCTIONS, NS_ROADS, SUPERBLOCKS } from '../CityConfig';
import { getSharedMaterials } from '../materials';
import { createSignTexture, getLightPoolTexture } from '../textures';
import { useEnvironmentStore } from '../../store/environmentStore';
import { computeDayNightState } from '../../environment/dayNight/dayNightCycle';
import { useEventStore } from '../../store/eventStore';
import { snapWorldClickToRoad } from '../../sim/accident/roadGraph';

// Shared single-source-of-truth bus stop coordinates (strictly inside raised sidewalks, clear of trees & zebra crossings)
export const BUS_STOP_SHELTERS: { x: number; z: number; rotY: number }[] = [
  { x: -43, z: -52.8, rotY: Math.PI },
  { x: 46, z: -52.8, rotY: Math.PI },
  { x: -43, z: 75.2, rotY: Math.PI },
  { x: 46, z: 75.2, rotY: Math.PI },
  { x: -18, z: 118.2, rotY: 0 },
  { x: 24, z: 118.2, rotY: 0 },
];

const tempObj = new THREE.Object3D();

/**
 * Complete Metropolitan Road Network
 * - Wet nighttime asphalt corridors + outer horizon highway extensions
 * - Raised sidewalks with curbs framing every superblock
 * - Instanced lane markings (yellow double centerlines, white dashes, zebra crossings, stop lines)
 * - Instanced streetlights with warm glowing heads + soft radial ground light pools
 * - Instanced traffic signals at all major junctions
 * - Overhead blue gantry signs for J1, J2, J3, J4
 * - Bus stop shelters with subtle backlit glass
 */
export const RoadNetwork: React.FC = () => {
  const shared = useMemo(() => getSharedMaterials(), []);
  const lightPoolTex = useMemo(() => getLightPoolTexture('warm'), []);

  // Scale ground slab UVs cleanly so shared.asphaltDark grain matches flyover decks 1:1 (no extra material!)
  const coreSlabGeo = useMemo(() => {
    const w = CITY_EXTENT.maxX - CITY_EXTENT.minX + 180;
    const d = CITY_EXTENT.maxZ - CITY_EXTENT.minZ + 60;
    const geo = new THREE.PlaneGeometry(w, d);
    const uv = geo.attributes.uv;
    for (let i = 0; i < uv.count; i++) {
      uv.setXY(i, uv.getX(i) * (w / 18), uv.getY(i) * (d / 18));
    }
    uv.needsUpdate = true;
    return geo;
  }, []);

  // Refs for InstancedMesh batches
  const whiteMarksRef = useRef<THREE.InstancedMesh>(null);
  const yellowMarksRef = useRef<THREE.InstancedMesh>(null);
  const poleRef = useRef<THREE.InstancedMesh>(null);
  const armRef = useRef<THREE.InstancedMesh>(null);
  const lampCapRef = useRef<THREE.InstancedMesh>(null);
  const lampHeadRef = useRef<THREE.InstancedMesh>(null);
  const lightPoolRef = useRef<THREE.InstancedMesh>(null);
  const sigPoleRef = useRef<THREE.InstancedMesh>(null);
  const sigBoxRef = useRef<THREE.InstancedMesh>(null);
  const sigRedRef = useRef<THREE.InstancedMesh>(null);
  const sigGreenRef = useRef<THREE.InstancedMesh>(null);
  const lightPoolMatRef = useRef<THREE.MeshBasicMaterial>(null);

  // Smooth Day/Sunset/Night/Sunrise ground pool fade (strictly 0.0 in normal daytime!)
  useFrame(() => {
    if (!lightPoolMatRef.current) return;
    const { cityTimeHours, weatherMode } = useEnvironmentStore.getState();
    const dn = computeDayNightState(cityTimeHours);
    const weatherNeed = weatherMode === 'thunderstorm' ? 0.65 : weatherMode === 'fog' ? 0.45 : weatherMode === 'rain' ? 0.32 : 0.0;
    const t = Math.max(0, Math.min(1, (Math.max(dn.nightFactor, weatherNeed) - 0.14) / 0.58));
    const smoothNight = t * t * (3 - 2 * t);
    lightPoolMatRef.current.opacity = smoothNight * 0.44;
    lightPoolMatRef.current.visible = smoothNight > 0.02;
  });

  // Compute all instanced transforms once
  const instances = useMemo(() => {
    const whiteMarks: { x: number; z: number; sx: number; sz: number }[] = [];
    const yellowMarks: { x: number; z: number; sx: number; sz: number }[] = [];
    const lamps: { x: number; z: number; rotY: number }[] = [];
    const signals: { x: number; z: number; rotY: number; isGreenEW: boolean }[] = [];

    const roadMinX = -268;
    const roadMaxX = 268;
    const roadMinZ = -236;
    const roadMaxZ = 134;

    // North-South roads markings & streetlights
    NS_ROADS.forEach((r) => {
      // Continuous double yellow centerline + solid white outer edge lines (strictly clear of stop bars & zebra crosswalks!)
      for (let z = roadMinZ; z < roadMaxZ; z += 4) {
        const zMid = z + 2.0;
        const inIntersection = EW_ROADS.some((ew) => Math.abs(zMid - ew.coord) < ew.width / 2 + 5.8);
        const inEdgeBreak = EW_ROADS.some((ew) => Math.abs(zMid - ew.coord) < ew.width / 2 + 3.8);
        if (!inIntersection) {
          yellowMarks.push({ x: r.coord - 0.22, z: zMid, sx: 0.16, sz: 4.0 });
          yellowMarks.push({ x: r.coord + 0.22, z: zMid, sx: 0.16, sz: 4.0 });
          if (r.width >= 14 && Math.floor(z / 4) % 2 === 0) {
            whiteMarks.push({ x: r.coord - 3.5, z: zMid, sx: 0.15, sz: 2.3 });
            whiteMarks.push({ x: r.coord + 3.5, z: zMid, sx: 0.15, sz: 2.3 });
          }
        }
        // Solid white outer curb edge lines
        if (!inEdgeBreak) {
          whiteMarks.push({ x: r.coord - r.width / 2 + 0.35, z: zMid, sx: 0.15, sz: 4.0 });
          whiteMarks.push({ x: r.coord + r.width / 2 - 0.35, z: zMid, sx: 0.15, sz: 4.0 });
        }
      }

      // Streetlights along both sidewalks (adjusted cleanly for 1.5m outer / 3.0m interior sidewalks)
      const lampOff = r.isOuter ? 0.92 : 1.2;
      for (let z = -114; z <= 114; z += 22) {
        const nearInt = EW_ROADS.some((ew) => Math.abs(z - ew.coord) < 12);
        if (nearInt) continue;
        lamps.push({ x: r.coord - r.width / 2 - lampOff, z, rotY: Math.PI / 2 });
        lamps.push({ x: r.coord + r.width / 2 + lampOff, z, rotY: -Math.PI / 2 });
      }
    });

    // East-West roads markings & streetlights
    EW_ROADS.forEach((r) => {
      for (let x = roadMinX; x < roadMaxX; x += 4) {
        const xMid = x + 2.0;
        const inIntersection = NS_ROADS.some((ns) => Math.abs(xMid - ns.coord) < ns.width / 2 + 5.8);
        const inEdgeBreak = NS_ROADS.some((ns) => Math.abs(xMid - ns.coord) < ns.width / 2 + 3.8);
        // Suppress ground double-yellow line inside Flyover Skyway & ALL 4 loop ramp touchdown zones!
        const inFlyoverTouchdown = r.coord === 0 && Math.abs(xMid) > 154 && Math.abs(xMid) < 204;
        const inLoopRampTouchdown = Math.abs(r.coord) === 128 && Math.abs(xMid) > 204 && Math.abs(xMid) < 229;
        if (!inIntersection && !inFlyoverTouchdown && !inLoopRampTouchdown) {
          yellowMarks.push({ x: xMid, z: r.coord - 0.22, sx: 4.0, sz: 0.16 });
          yellowMarks.push({ x: xMid, z: r.coord + 0.22, sx: 4.0, sz: 0.16 });
          if (r.width >= 14 && Math.floor(x / 4) % 2 === 0) {
            whiteMarks.push({ x: xMid, z: r.coord - 3.5, sx: 2.3, sz: 0.15 });
            whiteMarks.push({ x: xMid, z: r.coord + 3.5, sx: 2.3, sz: 0.15 });
          }
        }
        // Solid white outer curb edge lines
        if (!inEdgeBreak) {
          whiteMarks.push({ x: xMid, z: r.coord - r.width / 2 + 0.35, sx: 4.0, sz: 0.15 });
          whiteMarks.push({ x: xMid, z: r.coord + r.width / 2 - 0.35, sx: 4.0, sz: 0.15 });
        }
      }

      const lampOff = r.isOuter ? 0.92 : 1.2;
      for (let x = -114; x <= 114; x += 22) {
        const nearInt = NS_ROADS.some((ns) => Math.abs(x - ns.coord) < 12);
        if (nearInt) continue;
        lamps.push({ x, z: r.coord - r.width / 2 - lampOff, rotY: 0 });
        lamps.push({ x, z: r.coord + r.width / 2 + lampOff, rotY: Math.PI });
      }
    });

    // Zebra Crossings & Stop Lines at every intersection
    NS_ROADS.forEach((ns) => {
      EW_ROADS.forEach((ew) => {
        const hwNS = ns.width / 2;
        const hwEW = ew.width / 2;

        // North & South zebra bars crossing NS road
        [-1, 1].forEach((dir) => {
          const zCross = ew.coord + dir * (hwEW + 1.5);
          for (let offset = -hwNS + 1.2; offset <= hwNS - 1.2; offset += 1.45) {
            whiteMarks.push({ x: ns.coord + offset, z: zCross, sx: 0.68, sz: 2.3 });
          }
          // Stop line
          whiteMarks.push({ x: ns.coord, z: ew.coord + dir * (hwEW + 3.2), sx: ns.width - 1, sz: 0.42 });
        });

        // West & East zebra bars crossing EW road
        [-1, 1].forEach((dir) => {
          const xCross = ns.coord + dir * (hwNS + 1.5);
          for (let offset = -hwEW + 1.2; offset <= hwEW - 1.2; offset += 1.45) {
            whiteMarks.push({ x: xCross, z: ew.coord + offset, sx: 2.3, sz: 0.68 });
          }
          whiteMarks.push({ x: ns.coord + dir * (hwNS + 3.2), z: ew.coord, sx: 0.42, sz: ew.width - 1 });
        });

        // Traffic signals at interior intersections
        if (!ns.isOuter || !ew.isOuter) {
          const cornerOffsets: [number, number, number, boolean][] = [
            [-hwNS - 1.2, -hwEW - 1.2, 0, true],
            [hwNS + 1.2, hwEW + 1.2, Math.PI, true],
            [hwNS + 1.2, -hwEW - 1.2, -Math.PI / 2, false],
            [-hwNS - 1.2, hwEW + 1.2, Math.PI / 2, false],
          ];
          cornerOffsets.forEach(([ox, oz, rotY, isGreenEW]) => {
            signals.push({ x: ns.coord + ox, z: ew.coord + oz, rotY, isGreenEW });
          });
        }
      });
    });

    return { whiteMarks, yellowMarks, lamps, signals };
  }, []);

  // Populate InstancedMesh matrices
  useEffect(() => {
    const wm = whiteMarksRef.current;
    if (wm) {
      instances.whiteMarks.forEach((m, i) => {
        tempObj.position.set(m.x, ELEV.roadMarking + 0.004, m.z);
        tempObj.rotation.set(0, 0, 0);
        tempObj.scale.set(m.sx, 0.02, m.sz);
        tempObj.updateMatrix();
        wm.setMatrixAt(i, tempObj.matrix);
      });
      wm.instanceMatrix.needsUpdate = true;
    }

    const ym = yellowMarksRef.current;
    if (ym) {
      instances.yellowMarks.forEach((m, i) => {
        tempObj.position.set(m.x, ELEV.roadMarking + 0.002, m.z);
        tempObj.rotation.set(0, 0, 0);
        tempObj.scale.set(m.sx, 0.02, m.sz);
        tempObj.updateMatrix();
        ym.setMatrixAt(i, tempObj.matrix);
      });
      ym.instanceMatrix.needsUpdate = true;
    }

    const pr = poleRef.current;
    const ar = armRef.current;
    const lc = lampCapRef.current;
    const lh = lampHeadRef.current;
    const lp = lightPoolRef.current;
    if (pr && ar && lc && lh && lp) {
      instances.lamps.forEach((l, i) => {
        // Vertical pole
        tempObj.position.set(l.x, ELEV.sidewalk + 3.1, l.z);
        tempObj.rotation.set(0, l.rotY, 0);
        tempObj.scale.set(1, 1, 1);
        tempObj.updateMatrix();
        pr.setMatrixAt(i, tempObj.matrix);

        // Cantilever arm reaching strictly inward over road
        const dx = Math.sin(l.rotY) * 1.1;
        const dz = Math.cos(l.rotY) * 1.1;
        tempObj.position.set(l.x + dx, ELEV.sidewalk + 6.12, l.z + dz);
        tempObj.rotation.set(0, l.rotY, 0);
        tempObj.updateMatrix();
        ar.setMatrixAt(i, tempObj.matrix);

        // Dark top luminaire hood (shielded upward so light aims strictly DOWNWARD onto asphalt!)
        const hx = l.x + Math.sin(l.rotY) * 1.95;
        const hz = l.z + Math.cos(l.rotY) * 1.95;
        tempObj.position.set(hx, ELEV.sidewalk + 6.06, hz);
        tempObj.rotation.set(0, l.rotY, 0);
        tempObj.updateMatrix();
        lc.setMatrixAt(i, tempObj.matrix);

        // Downward-facing warm LED lens tucked underneath hood
        tempObj.position.set(hx, ELEV.sidewalk + 5.97, hz);
        tempObj.rotation.set(0, l.rotY, 0);
        tempObj.updateMatrix();
        lh.setMatrixAt(i, tempObj.matrix);

        // Soft warm pool projected on asphalt directly beneath luminaire
        tempObj.position.set(hx, ELEV.lightPool, hz);
        tempObj.rotation.set(-Math.PI / 2, 0, 0);
        tempObj.scale.set(1, 1, 1);
        tempObj.updateMatrix();
        lp.setMatrixAt(i, tempObj.matrix);
      });
      pr.instanceMatrix.needsUpdate = true;
      ar.instanceMatrix.needsUpdate = true;
      lc.instanceMatrix.needsUpdate = true;
      lh.instanceMatrix.needsUpdate = true;
      lp.instanceMatrix.needsUpdate = true;
    }

    const sp = sigPoleRef.current;
    const sb = sigBoxRef.current;
    const sr = sigRedRef.current;
    const sg = sigGreenRef.current;
    if (sp && sb && sr && sg) {
      instances.signals.forEach((s, i) => {
        tempObj.position.set(s.x, ELEV.sidewalk + 2.3, s.z);
        tempObj.rotation.set(0, s.rotY, 0);
        tempObj.scale.set(1, 1, 1);
        tempObj.updateMatrix();
        sp.setMatrixAt(i, tempObj.matrix);

        tempObj.position.set(s.x, ELEV.sidewalk + 4.4, s.z);
        tempObj.rotation.set(0, s.rotY, 0);
        tempObj.updateMatrix();
        sb.setMatrixAt(i, tempObj.matrix);

        const fx = Math.sin(s.rotY) * 0.24;
        const fz = Math.cos(s.rotY) * 0.24;
        tempObj.position.set(s.x + fx, ELEV.sidewalk + 4.62, s.z + fz);
        tempObj.scale.setScalar(s.isGreenEW ? 0.3 : 1);
        tempObj.updateMatrix();
        sr.setMatrixAt(i, tempObj.matrix);

        tempObj.position.set(s.x + fx, ELEV.sidewalk + 4.18, s.z + fz);
        tempObj.scale.setScalar(s.isGreenEW ? 1 : 0.3);
        tempObj.updateMatrix();
        sg.setMatrixAt(i, tempObj.matrix);
      });
      sp.instanceMatrix.needsUpdate = true;
      sb.instanceMatrix.needsUpdate = true;
      sr.instanceMatrix.needsUpdate = true;
      sg.instanceMatrix.needsUpdate = true;
    }
  }, [instances]);

  // Overhead blue highway gantry signs
  const gantrySigns = useMemo(
    () =>
      JUNCTIONS.filter((j) => j.id !== 'J0').map((j) => ({
        ...j,
        texture: createSignTexture({
          text: j.id,
          subtext: j.label.replace(`${j.id} · `, ''),
          bgColor: '#0c3b6e',
          borderColor: '#7dd3fc',
          textColor: '#f8fafc',
          accentColor: '#bae6fd',
          width: 768,
          height: 192,
          fontSize: 64,
        }),
      })),
    []
  );

  // Bus stop shelters positioned cleanly inside raised sidewalks, facing the street
  const busStops = BUS_STOP_SHELTERS;

  // Track pointer down coords so OrbitControls drags never accidentally select a road crash point
  const downPtRef = useRef<{ x: number; y: number } | null>(null);
  const handleRoadPointerDown = (e: { clientX: number; clientY: number }) => {
    downPtRef.current = { x: e.clientX, y: e.clientY };
  };
  const handleRoadClick = (e: { stopPropagation: () => void; clientX: number; clientY: number; point: THREE.Vector3 }) => {
    if (!downPtRef.current) return;
    if (Math.hypot(e.clientX - downPtRef.current.x, e.clientY - downPtRef.current.y) > 6) return;
    const eStore = useEventStore.getState();
    if (eStore.accident.active) return;
    const snapped = snapWorldClickToRoad(e.point.x, e.point.z);
    if (snapped) {
      e.stopPropagation();
      eStore.setCustomAccidentLocation(snapped);
    }
  };

  return (
    <group name="road-network">
      {/* Main Core Asphalt Base Slab — exact shared textured #2F3B4C material matching flyovers & extensions! */}
      <mesh
        position={[0, ELEV.asphalt, 12]}
        rotation={[-Math.PI / 2, 0, 0]}
        geometry={coreSlabGeo}
        material={shared.asphaltDark}
        receiveShadow
        onPointerDown={handleRoadPointerDown}
        onClick={handleRoadClick}
      />

      {/* Road corridors extended STRICTLY outside core slab bounds ([-226.5, 226.5] × [-180.25, 204.25] — zero Z-fighting!) */}
      {NS_ROADS.map((r) => (
        <React.Fragment key={`ns-ext-${r.coord}`}>
          <mesh position={[r.coord, ELEV.asphalt, -211.75]} rotation={[-Math.PI / 2, 0, 0]} material={shared.asphaltDark} receiveShadow>
            <planeGeometry args={[r.width, 63]} />
          </mesh>
          <mesh position={[r.coord, ELEV.asphalt, 232.25]} rotation={[-Math.PI / 2, 0, 0]} material={shared.asphaltDark} receiveShadow>
            <planeGeometry args={[r.width, 56]} />
          </mesh>
        </React.Fragment>
      ))}
      {EW_ROADS.map((r) => (
        <React.Fragment key={`ew-ext-${r.coord}`}>
          <mesh position={[-252.5, ELEV.asphalt, r.coord]} rotation={[-Math.PI / 2, 0, 0]} material={shared.asphaltDark} receiveShadow>
            <planeGeometry args={[52, r.width]} />
          </mesh>
          <mesh position={[252.5, ELEV.asphalt, r.coord]} rotation={[-Math.PI / 2, 0, 0]} material={shared.asphaltDark} receiveShadow>
            <planeGeometry args={[52, r.width]} />
          </mesh>
        </React.Fragment>
      ))}

      {/* Raised Sidewalks & Concrete Curbs framing all 16 Superblocks */}
      {SUPERBLOCKS.map((b) => (
        <group key={`sb-${b.col}-${b.row}`}>
          <mesh
            position={[b.centerX, ELEV.sidewalk / 2, b.centerZ]}
            material={shared.sidewalk}
            receiveShadow
          >
            <boxGeometry args={[b.width, ELEV.sidewalk, b.depth]} />
          </mesh>
          {/* Crisp perimeter curb lip */}
          <mesh position={[b.centerX, ELEV.sidewalk - 0.04, b.minZ]} material={shared.curb}>
            <boxGeometry args={[b.width + 0.16, 0.09, 0.24]} />
          </mesh>
          <mesh position={[b.centerX, ELEV.sidewalk - 0.04, b.maxZ]} material={shared.curb}>
            <boxGeometry args={[b.width + 0.16, 0.09, 0.24]} />
          </mesh>
          <mesh position={[b.minX, ELEV.sidewalk - 0.04, b.centerZ]} material={shared.curb}>
            <boxGeometry args={[0.24, 0.09, b.depth + 0.16]} />
          </mesh>
          <mesh position={[b.maxX, ELEV.sidewalk - 0.04, b.centerZ]} material={shared.curb}>
            <boxGeometry args={[0.24, 0.09, b.depth + 0.16]} />
          </mesh>
        </group>
      ))}

      {/* Instanced White Road Markings (Dashes, Zebra Crossings, Stop Lines) */}
      <instancedMesh
        ref={whiteMarksRef}
        args={[undefined, undefined, instances.whiteMarks.length]}
        material={shared.markingWhite}
      >
        <boxGeometry args={[1, 1, 1]} />
      </instancedMesh>

      {/* Instanced Double Yellow Centerlines */}
      <instancedMesh
        ref={yellowMarksRef}
        args={[undefined, undefined, instances.yellowMarks.length]}
        material={shared.markingYellow}
      >
        <boxGeometry args={[1, 1, 1]} />
      </instancedMesh>

      {/* Instanced Streetlight Poles */}
      <instancedMesh
        ref={poleRef}
        args={[undefined, undefined, instances.lamps.length]}
        material={shared.steelDark}
      >
        <cylinderGeometry args={[0.09, 0.13, 6.2, 6]} />
      </instancedMesh>
      {/* Instanced Streetlight Arms */}
      <instancedMesh
        ref={armRef}
        args={[undefined, undefined, instances.lamps.length]}
        material={shared.steelDark}
      >
        <boxGeometry args={[0.12, 0.12, 2.2]} />
      </instancedMesh>
      {/* Instanced Streetlight Shielded Top Hoods (aim light strictly downward onto road!) */}
      <instancedMesh
        ref={lampCapRef}
        args={[undefined, undefined, instances.lamps.length]}
        material={shared.steelDark}
      >
        <boxGeometry args={[0.62, 0.11, 0.88]} />
      </instancedMesh>
      {/* Instanced Streetlight Downward-Facing Glowing Lenses */}
      <instancedMesh
        ref={lampHeadRef}
        args={[undefined, undefined, instances.lamps.length]}
        material={shared.lampWarm}
      >
        <boxGeometry args={[0.48, 0.06, 0.72]} />
      </instancedMesh>
      {/* Instanced Soft Warm Ground Light Pools */}
      <instancedMesh ref={lightPoolRef} args={[undefined, undefined, instances.lamps.length]}>
        <planeGeometry args={[13, 13]} />
        <meshBasicMaterial
          ref={lightPoolMatRef}
          map={lightPoolTex}
          transparent
          opacity={0}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </instancedMesh>

      {/* Instanced Traffic Signal Poles */}
      <instancedMesh
        ref={sigPoleRef}
        args={[undefined, undefined, instances.signals.length]}
        material={shared.steelDark}
      >
        <cylinderGeometry args={[0.08, 0.1, 4.6, 6]} />
      </instancedMesh>
      <instancedMesh
        ref={sigBoxRef}
        args={[undefined, undefined, instances.signals.length]}
        material={shared.concreteDark}
      >
        <boxGeometry args={[0.38, 1.05, 0.38]} />
      </instancedMesh>
      <instancedMesh
        ref={sigRedRef}
        args={[undefined, undefined, instances.signals.length]}
        material={shared.redGlow}
      >
        <sphereGeometry args={[0.14, 8, 8]} />
      </instancedMesh>
      <instancedMesh
        ref={sigGreenRef}
        args={[undefined, undefined, instances.signals.length]}
        material={shared.greenGlow}
      >
        <sphereGeometry args={[0.14, 8, 8]} />
      </instancedMesh>

      {/* Blue Overhead Highway Gantry Signs at J1, J2, J3, J4 */}
      {gantrySigns.map((g) => (
        <group key={`gantry-${g.id}`} position={[g.x, 0, g.z + (g.z < 0 ? 11.5 : -11.5)]}>
          <mesh position={[-8.2, 4.2, 0]} material={shared.steelDark} castShadow>
            <cylinderGeometry args={[0.22, 0.28, 8.4, 8]} />
          </mesh>
          <mesh position={[8.2, 4.2, 0]} material={shared.steelDark} castShadow>
            <cylinderGeometry args={[0.22, 0.28, 8.4, 8]} />
          </mesh>
          <mesh position={[0, 7.6, 0]} material={shared.steelLight} castShadow>
            <boxGeometry args={[17.2, 0.45, 0.45]} />
          </mesh>
          <mesh position={[0, 7.8, 0.32]}>
            <boxGeometry args={[8.8, 2.2, 0.14]} />
            <meshStandardMaterial
              map={g.texture}
              emissiveMap={g.texture}
              emissive="#ffffff"
              emissiveIntensity={0.42}
              roughness={0.38}
            />
          </mesh>
          <mesh position={[0, 7.8, -0.32]} rotation={[0, Math.PI, 0]}>
            <boxGeometry args={[8.8, 2.2, 0.14]} />
            <meshStandardMaterial
              map={g.texture}
              emissiveMap={g.texture}
              emissive="#ffffff"
              emissiveIntensity={0.42}
              roughness={0.38}
            />
          </mesh>
        </group>
      ))}

      {/* Backlit Bus Stop Shelters */}
      {busStops.map((bs, idx) => (
        <group key={`bus-${idx}`} position={[bs.x, ELEV.sidewalk, bs.z]} rotation={[0, bs.rotY, 0]}>
          <mesh position={[0, 2.5, 0]} material={shared.steelDark} castShadow>
            <boxGeometry args={[5.4, 0.18, 1.9]} />
          </mesh>
          <mesh position={[-2.5, 1.25, -0.8]} material={shared.steelDark}>
            <boxGeometry args={[0.14, 2.5, 0.14]} />
          </mesh>
          <mesh position={[2.5, 1.25, -0.8]} material={shared.steelDark}>
            <boxGeometry args={[0.14, 2.5, 0.14]} />
          </mesh>
          <mesh position={[0, 1.25, -0.8]} material={shared.glassCyan}>
            <boxGeometry args={[4.8, 2.1, 0.08]} />
          </mesh>
          {/* Illuminated route strip */}
          <mesh position={[0, 2.38, 0.78]} material={shared.cyanGlow}>
            <boxGeometry args={[4.8, 0.09, 0.08]} />
          </mesh>
          {/* Bench */}
          <mesh position={[0, 0.52, -0.25]} material={shared.concreteLight}>
            <boxGeometry args={[3.4, 0.12, 0.5]} />
          </mesh>
        </group>
      ))}

      {/* Reference-Matched Embedded Inductive Sensor Loops behind Stop Bars (J1–J4) */}
      {JUNCTIONS.filter((j) => j.id !== 'J0').map((j) => (
        <group key={`sens-${j.id}`} position={[j.x, ELEV.roadMarking + 0.004, j.z]}>
          {/* N/S approach sensor loops */}
          {[-12.2, 12.2].map((dz) =>
            [-3.5, 3.5].map((dx) => (
              <mesh key={`ns-${dz}-${dx}`} position={[dx, 0, dz]}>
                <boxGeometry args={[2.1, 0.02, 1.15]} />
                <meshStandardMaterial color="#0f1d33" roughness={0.6} />
              </mesh>
            ))
          )}
          {/* E/W approach sensor loops */}
          {[-12.2, 12.2].map((dx) =>
            [-3.5, 3.5].map((dz) => (
              <mesh key={`ew-${dx}-${dz}`} position={[dx, 0, dz]}>
                <boxGeometry args={[1.15, 0.02, 2.1]} />
                <meshStandardMaterial color="#0f1d33" roughness={0.6} />
              </mesh>
            ))
          )}
          {/* Dual 4-Lane Directional Arrows aligned to India Left-Hand Traffic (matches LaneGraph.ts!) */}
          {[
            // North approach (z=-15.8): Southbound (+Z) uses EAST/left side (x>0)
            { x: 1.9, z: -15.8, rotY: Math.PI },
            { x: 5.1, z: -15.8, rotY: Math.PI },
            // South approach (z=+15.8): Northbound (-Z) uses WEST/left side (x<0)
            { x: -1.9, z: 15.8, rotY: 0 },
            { x: -5.1, z: 15.8, rotY: 0 },
            // West approach (x=-15.8): Eastbound (+X) uses NORTH/left side (z<0)
            { x: -15.8, z: -1.9, rotY: -Math.PI / 2 },
            { x: -15.8, z: -5.1, rotY: -Math.PI / 2 },
            // East approach (x=+15.8): Westbound (-X) uses SOUTH/left side (z>0)
            { x: 15.8, z: 1.9, rotY: Math.PI / 2 },
            { x: 15.8, z: 5.1, rotY: Math.PI / 2 },
          ].map((ar, ai) => (
            <group key={`arr-${ai}`} position={[ar.x, 0.008, ar.z]} rotation={[0, ar.rotY, 0]}>
              <mesh material={shared.markingWhite}>
                <boxGeometry args={[0.26, 0.015, 2.2]} />
              </mesh>
              <mesh position={[0, 0, -1.2]} rotation={[0, Math.PI / 4, 0]} material={shared.markingWhite}>
                <boxGeometry args={[0.88, 0.015, 0.88]} />
              </mesh>
            </group>
          ))}
        </group>
      ))}

      {/* Reference-Matched Dark-Glass Corner Kiosk / Control Booth at J1 */}
      <group name="j1-corner-kiosk" position={[74.8, ELEV.sidewalk, -53.2]}>
        <mesh position={[0, 1.45, 0]} castShadow receiveShadow>
          <boxGeometry args={[3.4, 2.9, 2.6]} />
          <meshStandardMaterial color="#384b63" roughness={0.38} metalness={0.32} />
        </mesh>
        <mesh position={[0, 2.98, 0]} castShadow>
          <boxGeometry args={[3.8, 0.22, 3.0]} />
          <meshStandardMaterial color="#64748b" roughness={0.55} />
        </mesh>
      </group>

      {/* Reference-Matched Low Green Rectangular Planter Hedges framing key avenues */}
      {[
        { x: 52.5, z: -48, rotY: Math.PI / 2 },
        { x: 52.5, z: -28, rotY: Math.PI / 2 },
        { x: 75.5, z: -44, rotY: Math.PI / 2 },
        { x: 52.5, z: 46, rotY: Math.PI / 2 },
        { x: 52.5, z: 82, rotY: Math.PI / 2 },
        { x: 75.5, z: 82, rotY: Math.PI / 2 },
        { x: -52.5, z: -44, rotY: Math.PI / 2 },
        { x: -75.5, z: -44, rotY: Math.PI / 2 },
      ].map((h, hi) => (
        <group key={`hedge-${hi}`} position={[h.x, ELEV.sidewalk, h.z]} rotation={[0, h.rotY, 0]}>
          <mesh position={[0, 0.42, 0]} castShadow receiveShadow>
            <boxGeometry args={[7.2, 0.84, 1.25]} />
            <meshStandardMaterial color="#2e7d52" roughness={0.88} />
          </mesh>
        </group>
      ))}
    </group>
  );
};
