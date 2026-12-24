import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { ELEV, RAILWAY_CONFIG, registerBuildingCollider } from '../city/CityConfig';
import { getSharedMaterials } from '../city/materials';
import { createSignTexture } from '../city/textures';
import { useEnvironmentStore } from '../store/environmentStore';
import { useTrafficStore } from '../store/trafficStore';
import { TrainStatus } from '../sim/traffic/TrafficTypes';
import { RailwayCompound } from './RailwayCompound';

const tempObj = new THREE.Object3D();

/**
 * Reusable Static Modern Passenger Train Assembly
 */
const ModernTrain: React.FC<{
  startX: number;
  trackZ: number;
  cars: number;
  direction?: 1 | -1;
  accentColor: string;
  bodyColor: string;
}> = ({ startX, trackZ, cars, direction = 1, accentColor, bodyColor }) => {
  const shared = useMemo(() => getSharedMaterials(), []);
  const carLen = 11.4;
  const gap = 0.55;
  const step = carLen + gap;
  const railY = ELEV.railTop;

  const accentMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: accentColor,
        emissive: accentColor,
        emissiveIntensity: 1.5,
        toneMapped: false,
      }),
    [accentColor]
  );

  return (
    <group position={[startX, railY, trackZ]} name={`train-${trackZ}`}>
      {Array.from({ length: cars }).map((_, i) => {
        const cx = i * step * direction;
        const isLead = i === 0;
        const isTail = i === cars - 1;
        return (
          <group key={i} position={[cx, 0, 0]}>
            {/* Bogies resting on rail top */}
            {[-3.4, 3.4].map((bx) => (
              <mesh key={bx} position={[bx, 0.42, 0]} material={shared.steelDark}>
                <boxGeometry args={[2.2, 0.65, 1.9]} />
              </mesh>
            ))}
            {/* Car Body */}
            <mesh position={[0, 1.95, 0]} castShadow receiveShadow>
              <boxGeometry args={[carLen, 2.55, 2.55]} />
              <meshStandardMaterial color={bodyColor} roughness={0.32} metalness={0.55} />
            </mesh>
            {/* Glowing Accent Livery Stripe */}
            <mesh position={[0, 1.28, 1.3]} material={accentMat}>
              <boxGeometry args={[carLen - 0.1, 0.18, 0.06]} />
            </mesh>
            <mesh position={[0, 1.28, -1.3]} material={accentMat}>
              <boxGeometry args={[carLen - 0.1, 0.18, 0.06]} />
            </mesh>
            {/* Illuminated Passenger Cabin Windows */}
            {[-3.8, -1.9, 0, 1.9, 3.8].map((wx) => (
              <React.Fragment key={wx}>
                <mesh position={[wx, 2.25, 1.3]}>
                  <boxGeometry args={[1.45, 0.85, 0.05]} />
                  <meshStandardMaterial color="#fef3c7" emissive="#fde68a" emissiveIntensity={1.25} />
                </mesh>
                <mesh position={[wx, 2.25, -1.3]}>
                  <boxGeometry args={[1.45, 0.85, 0.05]} />
                  <meshStandardMaterial color="#fef3c7" emissive="#fde68a" emissiveIntensity={1.25} />
                </mesh>
              </React.Fragment>
            ))}
            {/* Aerodynamic Lead Nose */}
            {isLead && (
              <group position={[(carLen / 2 + 1.1) * direction, 1.65, 0]}>
                <mesh rotation={[0, direction === 1 ? 0 : Math.PI, 0]} castShadow>
                  <boxGeometry args={[2.3, 1.95, 2.42]} />
                  <meshStandardMaterial color={bodyColor} roughness={0.28} metalness={0.6} />
                </mesh>
                {/* Headlights */}
                <mesh position={[1.18 * direction, -0.35, 0.72]} material={shared.lampCool}>
                  <sphereGeometry args={[0.2, 8, 8]} />
                </mesh>
                <mesh position={[1.18 * direction, -0.35, -0.72]} material={shared.lampCool}>
                  <sphereGeometry args={[0.2, 8, 8]} />
                </mesh>
              </group>
            )}
            {/* Tail Red Lights */}
            {isTail && (
              <>
                <mesh position={[(-carLen / 2 - 0.06) * direction, 1.5, 0.78]} material={shared.redGlow}>
                  <sphereGeometry args={[0.16, 8, 8]} />
                </mesh>
                <mesh position={[(-carLen / 2 - 0.06) * direction, 1.5, -0.78]} material={shared.redGlow}>
                  <sphereGeometry args={[0.16, 8, 8]} />
                </mesh>
              </>
            )}
            {/* Pantograph touching overhead catenary wire on car 1 */}
            {i === 1 && (
              <group position={[0, 3.25, 0]}>
                <mesh position={[-0.6, 0.8, 0]} rotation={[0, 0, -0.65]} material={shared.steelLight}>
                  <boxGeometry args={[0.1, 1.9, 0.1]} />
                </mesh>
                <mesh position={[0.6, 0.8, 0]} rotation={[0, 0, 0.65]} material={shared.steelLight}>
                  <boxGeometry args={[0.1, 1.9, 0.1]} />
                </mesh>
                <mesh position={[0, 1.55, 0]} material={shared.steelLight}>
                  <boxGeometry args={[0.18, 0.12, 1.55]} />
                </mesh>
              </group>
            )}
          </group>
        );
      })}
    </group>
  );
};

/**
 * CENTRAL RAILWAY STATION & MULTI-TRACK TRANSIT CORRIDOR
 */
export const CentralRailwayStation: React.FC = () => {
  const shared = useMemo(() => getSharedMaterials(), []);
  const sleepersRef = useRef<THREE.InstancedMesh>(null);
  const expressRef = useRef<THREE.Group>(null);
  const commuterRef = useRef<THREE.Group>(null);

  // Train cycle state machine: Approaching -> Boarding (dwell 7s) -> Departing -> En Route -> Loop
  const expressStateRef = useRef({ x: 34, phase: 'Boarding' as TrainStatus, timer: 5.5, lastPublished: '' });
  const commuterStateRef = useRef({ x: -165, phase: 'Approaching' as TrainStatus, timer: 0 });

  useFrame((_, rawDelta) => {
    const env = useEnvironmentStore.getState();
    const tStore = useTrafficStore.getState();
    if (!env.isPlaying) return;
    const delta = Math.min(rawDelta, 0.05) * env.simulationSpeed;

    // 1. Primary 6-Car Express Train (Westbound along Track 1, stops cleanly at X=34)
    const ex = expressStateRef.current;
    const stopX = 34;
    if (ex.phase === 'Approaching') {
      const dist = ex.x - stopX;
      const spd = THREE.MathUtils.clamp(dist * 0.45, 3.0, 26);
      ex.x -= spd * delta;
      if (ex.x <= stopX) {
        ex.x = stopX;
        ex.phase = 'Boarding';
        ex.timer = 7.0;
      }
    } else if (ex.phase === 'Boarding') {
      ex.timer -= delta;
      if (ex.timer <= 0) {
        ex.phase = 'Departing';
      }
    } else if (ex.phase === 'Departing') {
      const distOut = stopX - ex.x;
      const spd = THREE.MathUtils.clamp(3.0 + distOut * 0.35, 3.0, 28);
      ex.x -= spd * delta;
      if (ex.x < -115) {
        ex.phase = 'En Route';
      }
    } else {
      ex.x -= 30 * delta;
      if (ex.x < -210) {
        ex.x = 225;
        ex.phase = 'Approaching';
      }
    }
    if (expressRef.current) expressRef.current.position.x = ex.x;
    if (ex.phase !== ex.lastPublished) {
      ex.lastPublished = ex.phase;
      tStore.setTrainStatus(ex.phase);
    }

    // 2. Secondary 4-Car Commuter Train (Eastbound along Track 3)
    const cm = commuterStateRef.current;
    if (cm.phase === 'Approaching') {
      const dist = -44 - cm.x;
      const spd = THREE.MathUtils.clamp(dist * 0.4, 2.8, 22);
      cm.x += spd * delta;
      if (cm.x >= -44) {
        cm.x = -44;
        cm.phase = 'Boarding';
        cm.timer = 6.0;
      }
    } else if (cm.phase === 'Boarding') {
      cm.timer -= delta;
      if (cm.timer <= 0) cm.phase = 'Departing';
    } else {
      const spd = THREE.MathUtils.clamp(3.0 + Math.abs(cm.x + 44) * 0.3, 3.0, 24);
      cm.x += spd * delta;
      if (cm.x > 215) {
        cm.x = -225;
        cm.phase = 'Approaching';
      }
    }
    if (commuterRef.current) commuterRef.current.position.x = cm.x;
  });

  const stationSignTex = useMemo(
    () =>
      createSignTexture({
        text: 'CENTRAL RAILWAY STATION',
        subtext: 'ATLAS METROPOLITAN TRANSIT HUB',
        bgColor: '#091930',
        borderColor: '#38bdf8',
        textColor: '#f8fafc',
        accentColor: '#7dd3fc',
        width: 1280,
        height: 224,
        fontSize: 66,
      }),
    []
  );

  // Register station building collider
  useMemo(() => {
    registerBuildingCollider({
      id: 'central-railway-station-main',
      minX: -41,
      maxX: 41,
      minZ: 138,
      maxZ: 158,
      maxY: 20,
    });
  }, []);

  const totalLen = RAILWAY_CONFIG.corridorMaxX - RAILWAY_CONFIG.corridorMinX;
  const sleeperSpacing = 1.9;
  const sleepersPerTrack = Math.floor(totalLen / sleeperSpacing);
  const totalSleepers = sleepersPerTrack * RAILWAY_CONFIG.trackZs.length;

  // Populate instanced sleepers across all 4 parallel tracks
  useEffect(() => {
    const sr = sleepersRef.current;
    if (!sr) return;
    let idx = 0;
    RAILWAY_CONFIG.trackZs.forEach((tz) => {
      for (let i = 0; i < sleepersPerTrack; i++) {
        const sx = RAILWAY_CONFIG.corridorMinX + i * sleeperSpacing;
        tempObj.position.set(sx, ELEV.railSleeper, tz);
        tempObj.rotation.set(0, 0, 0);
        tempObj.scale.set(1, 1, 1);
        tempObj.updateMatrix();
        sr.setMatrixAt(idx++, tempObj.matrix);
      }
    });
    sr.instanceMatrix.needsUpdate = true;
  }, [sleepersPerTrack]);

  // Overhead catenary portal positions
  const gantryXs = useMemo(() => {
    const arr: number[] = [];
    for (let x = -180; x <= 180; x += 36) arr.push(x);
    return arr;
  }, []);

  return (
    <group name="central-railway-station">
      {/* Forecourt Plaza connecting Z=128 South Ring Road to Station Entrance */}
      <mesh position={[0, ELEV.sidewalk / 2, 141]} material={shared.sidewalk} receiveShadow>
        <boxGeometry args={[144, ELEV.sidewalk, 12]} />
      </mesh>

      {/* Main Grand Station Concourse Building */}
      <group position={RAILWAY_CONFIG.stationCenter}>
        {/* Main illuminated lobby body */}
        <mesh position={[0, 5.2, 0]} material={shared.concrete} castShadow receiveShadow>
          <boxGeometry args={[RAILWAY_CONFIG.stationWidth, 10.4, RAILWAY_CONFIG.stationDepth]} />
        </mesh>
        {/* Warm interior glazed facade bands facing North (city) & South (platforms) */}
        <mesh position={[0, 4.4, RAILWAY_CONFIG.stationDepth / 2 + 0.08]}>
          <boxGeometry args={[RAILWAY_CONFIG.stationWidth - 6, 6.2, 0.14]} />
          <meshStandardMaterial color="#fef0c7" emissive="#ffd180" emissiveIntensity={0.9} roughness={0.25} />
        </mesh>
        <mesh position={[0, 4.4, -RAILWAY_CONFIG.stationDepth / 2 - 0.08]}>
          <boxGeometry args={[RAILWAY_CONFIG.stationWidth - 6, 6.2, 0.14]} />
          <meshStandardMaterial color="#fef0c7" emissive="#ffd180" emissiveIntensity={0.95} roughness={0.25} />
        </mesh>

        {/* Signature Vaulted Steel & Glass Roof */}
        <mesh position={[0, 10.5, 0]} rotation={[0, 0, Math.PI / 2]} scale={[0.55, 1, 1.15]} material={shared.glassCyan} castShadow>
          <cylinderGeometry args={[9.4, 9.4, RAILWAY_CONFIG.stationWidth + 4, 24, 1, false, 0, Math.PI]} />
        </mesh>
        {/* Vault structural steel ribs */}
        {[-32, -20, -8, 8, 20, 32].map((rx) => (
          <mesh
            key={`rib-${rx}`}
            position={[rx, 10.5, 0]}
            rotation={[0, Math.PI / 2, 0]}
            material={shared.steelLight}
          >
            <torusGeometry args={[9.8, 0.28, 8, 24, Math.PI]} />
          </mesh>
        ))}

        {/* Monumental Illuminated CENTRAL RAILWAY STATION Sign (both sides) */}
        <group position={[0, 13.8, -RAILWAY_CONFIG.stationDepth / 2 - 0.5]}>
          <mesh material={shared.steelDark}>
            <boxGeometry args={[38, 6.2, 0.7]} />
          </mesh>
          <mesh position={[0, 0, -0.4]} rotation={[0, Math.PI, 0]}>
            <planeGeometry args={[36.8, 5.4]} />
            <meshStandardMaterial
              map={stationSignTex}
              emissiveMap={stationSignTex}
              emissive="#ffffff"
              emissiveIntensity={1.15}
              toneMapped={false}
            />
          </mesh>
        </group>
        <group position={[0, 13.8, RAILWAY_CONFIG.stationDepth / 2 + 0.5]}>
          <mesh material={shared.steelDark}>
            <boxGeometry args={[38, 6.2, 0.7]} />
          </mesh>
          <mesh position={[0, 0, 0.4]}>
            <planeGeometry args={[36.8, 5.4]} />
            <meshStandardMaterial
              map={stationSignTex}
              emissiveMap={stationSignTex}
              emissive="#ffffff"
              emissiveIntensity={1.15}
              toneMapped={false}
            />
          </mesh>
        </group>

        {/* Landmark Entrance Point Light */}
        <pointLight position={[0, 6.5, -12]} color="#ffdba1" intensity={24} distance={36} decay={2} />
      </group>

      {/* Platforms 1 & 2 with Cantilevered Steel/Glass Roofs & Linear Strip Lights */}
      {RAILWAY_CONFIG.platforms.map((p) => (
        <group key={p.id} position={[0, 0, p.z]}>
          {/* Raised Concrete Platform Slab */}
          <mesh position={[0, 0.58, 0]} material={shared.sidewalk} receiveShadow>
            <boxGeometry args={[p.width, 1.16, p.depth]} />
          </mesh>
          {/* Yellow Safety Tactile Edges */}
          <mesh position={[0, 1.18, p.depth / 2 - 0.35]} material={shared.markingYellow}>
            <boxGeometry args={[p.width, 0.04, 0.25]} />
          </mesh>
          <mesh position={[0, 1.18, -p.depth / 2 + 0.35]} material={shared.markingYellow}>
            <boxGeometry args={[p.width, 0.04, 0.25]} />
          </mesh>
          {/* Canopy Roof */}
          <mesh position={[0, 5.4, 0]} material={shared.steelDark} castShadow>
            <boxGeometry args={[p.width - 14, 0.28, p.depth - 0.4]} />
          </mesh>
          {/* Glowing Linear Platform Lights */}
          <mesh position={[0, 5.22, 0]} material={shared.lampWarm}>
            <boxGeometry args={[p.width - 18, 0.08, 0.35]} />
          </mesh>
          {/* Canopy Support Columns */}
          {[-48, -32, -16, 0, 16, 32, 48].map((px) => (
            <mesh key={`pcol-${px}`} position={[px, 3.3, 0]} material={shared.steelLight}>
              <cylinderGeometry args={[0.18, 0.22, 4.2, 8]} />
            </mesh>
          ))}
          {/* Passenger Waiting Benches & Info Totems */}
          {[-38, -22, -6, 10, 26, 42].map((bx) => (
            <group key={`pbench-${bx}`} position={[bx, 1.18, 0]}>
              <mesh position={[0, 0.34, 0]} material={shared.bark} castShadow>
                <boxGeometry args={[2.2, 0.14, 0.65]} />
              </mesh>
              <mesh position={[0, 0.6, 0]} material={shared.steelDark}>
                <boxGeometry args={[2.2, 0.32, 0.08]} />
              </mesh>
            </group>
          ))}
          {[-24, 24].map((tx) => (
            <group key={`ptotem-${tx}`} position={[tx, 1.18, 0]}>
              <mesh position={[0, 1.35, 0]} material={shared.steelDark}>
                <boxGeometry args={[0.32, 2.7, 1.15]} />
              </mesh>
              <mesh position={[0.18, 1.65, 0]} material={shared.cyanGlow}>
                <boxGeometry args={[0.04, 0.85, 0.92]} />
              </mesh>
            </group>
          ))}
        </group>
      ))}

      {/* Continuous Crushed Ballast Track Bed */}
      <mesh position={[0, ELEV.railBallast, 172]} material={shared.ballast} receiveShadow>
        <boxGeometry args={[totalLen, 0.14, 24]} />
      </mesh>

      {/* Instanced Wooden Sleepers across all 4 Tracks */}
      <instancedMesh ref={sleepersRef} args={[undefined, undefined, totalSleepers]} material={shared.sleeper}>
        <boxGeometry args={[0.38, 0.14, 2.35]} />
      </instancedMesh>

      {/* Continuous Shiny Steel Parallel Rails */}
      {RAILWAY_CONFIG.trackZs.map((tz) => (
        <React.Fragment key={`rails-${tz}`}>
          <mesh position={[0, ELEV.railTop - 0.06, tz - RAILWAY_CONFIG.trackGauge / 2]} material={shared.railSteel}>
            <boxGeometry args={[totalLen, 0.14, 0.12]} />
          </mesh>
          <mesh position={[0, ELEV.railTop - 0.06, tz + RAILWAY_CONFIG.trackGauge / 2]} material={shared.railSteel}>
            <boxGeometry args={[totalLen, 0.14, 0.12]} />
          </mesh>
        </React.Fragment>
      ))}

      {/* Overhead Catenary Portals & Electrified Power Lines */}
      {gantryXs.map((gx) => (
        <group key={`cat-${gx}`} position={[gx, 0, 172]}>
          <mesh position={[0, 4.4, -11.4]} material={shared.steelDark}>
            <boxGeometry args={[0.38, 8.8, 0.38]} />
          </mesh>
          <mesh position={[0, 4.4, 11.4]} material={shared.steelDark}>
            <boxGeometry args={[0.38, 8.8, 0.38]} />
          </mesh>
          <mesh position={[0, 8.2, 0]} material={shared.steelLight}>
            <boxGeometry args={[0.34, 0.36, 23.2]} />
          </mesh>
        </group>
      ))}
      {RAILWAY_CONFIG.trackZs.map((tz) => (
        <mesh key={`wire-${tz}`} position={[0, 5.1, tz]} material={shared.steelDark}>
          <boxGeometry args={[totalLen, 0.04, 0.04]} />
        </mesh>
      ))}

      {/* Railway Signal Gantries with Glowing Green/Red Indicators */}
      {[-74, 74].map((sx, idx) => (
        <group key={`rsig-${sx}`} position={[sx, 0, 165.4]}>
          <mesh position={[0, 3.2, 0]} material={shared.steelDark}>
            <cylinderGeometry args={[0.14, 0.18, 6.4, 6]} />
          </mesh>
          <mesh position={[0, 5.8, 0]} material={shared.concreteDark}>
            <boxGeometry args={[0.5, 1.35, 0.5]} />
          </mesh>
          <mesh position={[0.28, 6.1, 0]} material={idx === 0 ? shared.greenGlow : shared.redGlow}>
            <sphereGeometry args={[0.18, 8, 8]} />
          </mesh>
          <mesh position={[0.28, 5.5, 0]} material={shared.amberGlow}>
            <sphereGeometry args={[0.15, 8, 8]} />
          </mesh>
        </group>
      ))}

      {/* Modern 6-Car Express Train (animated approach / stop / dwell / departure loop) */}
      <group ref={expressRef} position={[34, 0, 0]}>
        <ModernTrain
          startX={0}
          trackZ={RAILWAY_CONFIG.expressTrainTrackZ}
          cars={6}
          direction={-1}
          accentColor="#22d3ee"
          bodyColor="#d5dfeb"
        />
      </group>

      {/* Secondary 4-Car Commuter Train on Track 3 (eastbound loop) */}
      <group ref={commuterRef} position={[-165, 0, 0]}>
        <ModernTrain
          startX={0}
          trackZ={RAILWAY_CONFIG.commuterTrainTrackZ}
          cars={4}
          direction={1}
          accentColor="#3b82f6"
          bodyColor="#b9c7d9"
        />
      </group>
      {/* Modern Indian Railway Boundary Walls, Fencing, Entrance Gate, Clocks & Signage */}
      <RailwayCompound />
    </group>
  );
};
