import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { ELEV, registerBuildingCollider } from '../city/CityConfig';
import { getSharedMaterials } from '../city/materials';
import { createSignTexture } from '../city/textures';
import { useEnvironmentStore } from '../store/environmentStore';
import { computeDayNightState } from '../environment/dayNight/dayNightCycle';

// ============================================================================
// STATION GEOMETRY CONSTANTS (strictly self-contained, zero external coupling)
// ============================================================================
const CORRIDOR_MIN_X = -260;
const CORRIDOR_MAX_X = 260;
const TRACK_LEN = CORRIDOR_MAX_X - CORRIDOR_MIN_X; // 520m so trains vanish cleanly out of view
const TRACK_GAUGE = 1.55;
const TRACK_1_Z = 162.65;
const TRACK_2_Z = 166.95;
const TRACK_ZS = [TRACK_1_Z, TRACK_2_Z] as const;
const CONTACT_WIRE_Y = 5.3;
const MESSENGER_WIRE_Y = 6.0;

const BUILDING_CENTER_Z = 148.0;
const BUILDING_W = 74;
const BUILDING_D = 14;
const PF_LEN = 112; // x ∈ [-56, +56]
const PF_DEPTH = 6.0;
const PF_TOP_Y = 1.16;
const PF_1_Z = 158.0; // z ∈ [155.0, 161.0] (flush with building south wall)
const PF_2_Z = 171.6; // z ∈ [168.6, 174.6]
const FOB_X = 12;

const TRAIN_COACHES = 5; // 1 electric locomotive + 4 connected coaches
const CAR_LEN = 11.4;
const COUPLER_GAP = 0.56;
const CAR_STEP = CAR_LEN + COUPLER_GAP;
const BODY_W = 2.64;
const WHEEL_R = 0.36;

// Train motion profile (westbound -X, silent loop, resets strictly out of view)
const TRAIN_ENTRY_X = 250;
const TRAIN_EXIT_X = -250;
const TRAIN_STOP_X = 0;
const TRAIN_MAX_SPEED = 22;
const TRAIN_DWELL_SEC = 10.0;
const TRAIN_ACCEL = 2.8;
const TRAIN_BRAKE_DECEL = 2.75;

const tempObj = new THREE.Object3D();

type SimpleTrainPhase = 'approaching' | 'stopped' | 'departing';

/**
 * Simple, Realistic Articulated Train (1 electric locomotive + 4 coaches)
 * - Accordion vestibule gangways & couplers (zero air gap)
 * - Dual bogies with rotating flanged steel wheels resting flush on rail tops
 * - Diamond pantograph contacting the overhead wire at y = 5.30m
 * - Completely silent, zero wobbling/jumping/clipping
 */
const SimpleStationTrain: React.FC<{
  trainGroupRef: React.MutableRefObject<THREE.Group | null>;
  speedRef: React.MutableRefObject<number>;
  winMat: THREE.MeshStandardMaterial;
  headMat: THREE.MeshStandardMaterial;
  tailMat: THREE.MeshStandardMaterial;
}> = ({ trainGroupRef, speedRef, winMat, headMat, tailMat }) => {
  const shared = useMemo(() => getSharedMaterials(), []);
  const wheelRefs = useRef<(THREE.Object3D | null)[]>([]);
  let wheelIdx = 0;

  const bodyMat = useMemo(
    () => new THREE.MeshStandardMaterial({ color: '#c9d4e0', roughness: 0.36, metalness: 0.32 }),
    []
  );
  const locoBodyMat = useMemo(
    () => new THREE.MeshStandardMaterial({ color: '#e5ebf2', roughness: 0.34, metalness: 0.3 }),
    []
  );
  const accentMat = useMemo(
    () => new THREE.MeshStandardMaterial({ color: '#1e40af', roughness: 0.35, metalness: 0.2 }),
    []
  );
  const roofMat = useMemo(
    () => new THREE.MeshStandardMaterial({ color: '#64748b', roughness: 0.62, metalness: 0.18 }),
    []
  );
  const pantoRedMat = useMemo(
    () => new THREE.MeshStandardMaterial({ color: '#991b1b', roughness: 0.48, metalness: 0.35 }),
    []
  );

  // Rotate flanged wheelsets proportionally to track speed (rolling toward -X = +rotZ)
  useFrame((_, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const v = speedRef.current;
    if (v > 0.01) {
      const dRot = (v * dt) / WHEEL_R;
      for (let i = 0; i < wheelRefs.current.length; i++) {
        const w = wheelRefs.current[i];
        if (w) w.rotation.z += dRot;
      }
    }
  });

  const pantographTargetLocalY = CONTACT_WIRE_Y - ELEV.railTop; // 5.02m
  const pantoRoofLocalY = 3.56;
  const pantoRise = pantographTargetLocalY - pantoRoofLocalY; // 1.46m
  const halfRise = pantoRise * 0.5;
  const armLen = Math.hypot(halfRise, 0.52);
  const armAngle = Math.atan2(0.52, halfRise);

  const totalSpan = (TRAIN_COACHES - 1) * CAR_STEP;

  return (
    <group
      ref={(el) => {
        trainGroupRef.current = el;
      }}
      position={[110, ELEV.railTop, TRACK_1_Z]}
      name="station-demo-train"
    >
      {Array.from({ length: TRAIN_COACHES }).map((_, i) => {
        // i = 0 is the west-facing lead locomotive (-X direction)
        const cx = -totalSpan * 0.5 + i * CAR_STEP;
        const isLoco = i === 0;
        const isTail = i === TRAIN_COACHES - 1;

        return (
          <group key={i} position={[cx, 0, 0]}>
            {/* Dual Bogies + Rotating Flanged Steel Wheelsets resting EXACTLY on rail top (local y=0) */}
            {[-3.55, 3.55].map((bx) => (
              <group key={bx} position={[bx, WHEEL_R, 0]}>
                {[-0.86, 0.86].map((zOff) => (
                  <mesh key={zOff} position={[0, 0.08, zOff]} material={shared.steelDark}>
                    <boxGeometry args={[2.3, 0.22, 0.14]} />
                  </mesh>
                ))}
                <mesh position={[0, 0.14, 0]} material={shared.steelDark}>
                  <boxGeometry args={[0.7, 0.2, 1.84]} />
                </mesh>
                {[-0.8, 0.8].map((ax) => {
                  const idx = wheelIdx++;
                  return (
                    <group
                      key={ax}
                      ref={(el) => {
                        wheelRefs.current[idx] = el;
                      }}
                      position={[ax, 0, 0]}
                    >
                      <mesh rotation={[Math.PI / 2, 0, 0]} material={shared.steelDark}>
                        <cylinderGeometry args={[0.075, 0.075, 1.8, 6]} />
                      </mesh>
                      {[-TRACK_GAUGE / 2, TRACK_GAUGE / 2].map((wz) => (
                        <mesh
                          key={wz}
                          position={[0, 0, wz]}
                          rotation={[Math.PI / 2, 0, 0]}
                          material={shared.railSteel}
                        >
                          <cylinderGeometry args={[WHEEL_R, WHEEL_R, 0.12, 12]} />
                        </mesh>
                      ))}
                    </group>
                  );
                })}
              </group>
            ))}

            {/* Underframe equipment box */}
            <mesh position={[0, 0.72, 0]} material={shared.steelDark}>
              <boxGeometry args={[4.4, 0.36, 1.9]} />
            </mesh>

            {/* Main body shell */}
            <mesh position={[0, 2.08, 0]} material={isLoco ? locoBodyMat : bodyMat} castShadow receiveShadow>
              <boxGeometry args={[CAR_LEN, 2.48, BODY_W]} />
            </mesh>

            {/* Lower trim & livery stripe */}
            <mesh position={[0, 1.12, 0]} material={accentMat}>
              <boxGeometry args={[CAR_LEN + 0.02, 0.34, BODY_W + 0.03]} />
            </mesh>
            <mesh position={[0, 1.5, 0]} material={shared.markingYellow}>
              <boxGeometry args={[CAR_LEN + 0.03, 0.12, BODY_W + 0.04]} />
            </mesh>

            {/* Roof cap & HVAC units */}
            <mesh position={[0, 3.42, 0]} material={roofMat} castShadow>
              <boxGeometry args={[CAR_LEN - 0.1, 0.28, BODY_W - 0.14]} />
            </mesh>
            {[-2.8, 2.8].map((ax) => (
              <mesh key={ax} position={[ax, 3.63, 0]} material={shared.concreteDark}>
                <boxGeometry args={[2.0, 0.16, 1.5]} />
              </mesh>
            ))}

            {/* Accordion vestibule gangway + steel coupler (zero gap between coaches) */}
            {!isTail && (
              <group position={[CAR_LEN / 2 + COUPLER_GAP / 2, 0, 0]}>
                <mesh position={[0, 2.0, 0]} material={shared.steelDark}>
                  <boxGeometry args={[COUPLER_GAP + 0.16, 2.1, 1.44]} />
                </mesh>
                <mesh position={[0, 0.78, 0]} material={shared.steelDark}>
                  <boxGeometry args={[COUPLER_GAP + 0.26, 0.24, 0.34]} />
                </mesh>
              </group>
            )}

            {/* Locomotive front nose (-X), windshield, headlights, cowcatcher & diamond pantograph */}
            {isLoco ? (
              <group>
                <group position={[-CAR_LEN / 2 - 0.04, 0, 0]}>
                  <mesh position={[-0.46, 1.72, 0]} rotation={[0, 0, 0.22]} material={locoBodyMat} castShadow>
                    <boxGeometry args={[1.15, 1.68, BODY_W - 0.08]} />
                  </mesh>
                  <mesh position={[-0.88, 0.62, 0]} rotation={[0, 0, -0.35]} material={shared.hazardYellow}>
                    <boxGeometry args={[0.38, 0.68, BODY_W - 0.3]} />
                  </mesh>
                  <mesh position={[-0.92, 1.38, 0]} material={accentMat}>
                    <boxGeometry args={[0.16, 0.26, BODY_W - 0.14]} />
                  </mesh>
                  {/* Windshield glass */}
                  <mesh position={[-0.58, 2.48, 0]} rotation={[0, 0, -0.18]} material={winMat}>
                    <boxGeometry args={[0.08, 0.84, BODY_W - 0.56]} />
                  </mesh>
                  {/* Forward-facing twin LED headlights + top marker */}
                  {[-0.72, 0.72].map((hz) => (
                    <mesh key={hz} position={[-0.96, 1.24, hz]} rotation={[0, 0, Math.PI / 2]} material={headMat}>
                      <cylinderGeometry args={[0.14, 0.14, 0.1, 10]} />
                    </mesh>
                  ))}
                  <mesh position={[-0.46, 3.12, 0]} material={headMat}>
                    <boxGeometry args={[0.12, 0.2, 0.42]} />
                  </mesh>
                </group>

                {/* Locomotive side windows */}
                {[-3.4, 3.4].map((wx) => (
                  <React.Fragment key={wx}>
                    <mesh position={[wx, 2.42, BODY_W / 2 + 0.015]} material={winMat}>
                      <boxGeometry args={[1.55, 0.7, 0.04]} />
                    </mesh>
                    <mesh position={[wx, 2.42, -BODY_W / 2 - 0.015]} material={winMat}>
                      <boxGeometry args={[1.55, 0.7, 0.04]} />
                    </mesh>
                  </React.Fragment>
                ))}

                {/* Diamond Pantograph contacting overhead wire cleanly at y = 5.30m */}
                <group position={[1.2, pantoRoofLocalY, 0]}>
                  <mesh position={[0, 0.1, 0]} material={shared.steelDark}>
                    <boxGeometry args={[1.0, 0.08, 0.8]} />
                  </mesh>
                  <mesh
                    position={[-0.25, 0.14 + halfRise * 0.5, 0]}
                    rotation={[0, 0, -armAngle]}
                    material={pantoRedMat}
                  >
                    <boxGeometry args={[0.055, armLen, 0.055]} />
                  </mesh>
                  <mesh
                    position={[-0.25, 0.14 + halfRise * 1.45, 0]}
                    rotation={[0, 0, armAngle]}
                    material={shared.steelLight}
                  >
                    <boxGeometry args={[0.05, armLen, 0.05]} />
                  </mesh>
                  <mesh position={[0, pantoRise - 0.02, 0]} material={shared.steelDark}>
                    <boxGeometry args={[0.14, 0.05, 1.45]} />
                  </mesh>
                </group>
              </group>
            ) : (
              /* Coach passenger windows */
              <group>
                {[-3.8, -1.9, 0, 1.9, 3.8].map((wx) => (
                  <React.Fragment key={wx}>
                    <mesh position={[wx, 2.26, BODY_W / 2 + 0.015]} material={winMat}>
                      <boxGeometry args={[1.38, 0.88, 0.04]} />
                    </mesh>
                    <mesh position={[wx, 2.26, -BODY_W / 2 - 0.015]} material={winMat}>
                      <boxGeometry args={[1.38, 0.88, 0.04]} />
                    </mesh>
                  </React.Fragment>
                ))}
              </group>
            )}

            {/* End-of-train red tail markers */}
            {isTail && (
              <>
                <mesh position={[CAR_LEN / 2 + 0.04, 1.48, 0.84]} material={tailMat}>
                  <sphereGeometry args={[0.14, 8, 8]} />
                </mesh>
                <mesh position={[CAR_LEN / 2 + 0.04, 1.48, -0.84]} material={tailMat}>
                  <sphereGeometry args={[0.14, 8, 8]} />
                </mesh>
              </>
            )}
          </group>
        );
      })}
    </group>
  );
};

/**
 * Simple, Realistic 3D Railway Station Exterior Demo
 * - Building exterior with arched entrance, framed windows, barrel roof & name sign
 * - Two platforms with split roof shelters, pillars, benches, lamps, yellow safety lines & FOB
 * - Two continuous tracks: steel rails, instanced sleepers, gravel ballast & overhead wires
 * - Single silent articulated train with rotating wheels (arrives → stops 10s → departs → repeats)
 * - ZERO interior, menus, buttons, audio, passengers, clocks, or boards
 */
export const CentralRailwayStation: React.FC = () => {
  const shared = useMemo(() => getSharedMaterials(), []);
  const sleepersRef = useRef<THREE.InstancedMesh>(null);
  const droppersRef = useRef<THREE.InstancedMesh>(null);
  const trainGroupRef = useRef<THREE.Group | null>(null);
  const trainSpeedRef = useRef(TRAIN_MAX_SPEED);
  const trainStateRef = useRef<{ x: number; speed: number; phase: SimpleTrainPhase; waitTimer: number }>({
    x: 110,
    speed: TRAIN_MAX_SPEED,
    phase: 'approaching',
    waitTimer: 0,
  });

  // Shared day/night adaptive materials (subtle realistic glow only after dusk)
  const windowMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: '#324a63',
        emissive: '#ffd58a',
        emissiveIntensity: 0.0,
        roughness: 0.22,
        metalness: 0.4,
      }),
    []
  );
  const lampMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: '#e2e8f0',
        emissive: '#ffdf9e',
        emissiveIntensity: 0.0,
        roughness: 0.28,
      }),
    []
  );
  const trainHeadMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: '#f8fafc',
        emissive: '#fff4d6',
        emissiveIntensity: 0.65,
        roughness: 0.14,
      }),
    []
  );
  const trainTailMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: '#dc2626',
        emissive: '#ef4444',
        emissiveIntensity: 0.4,
        roughness: 0.22,
      }),
    []
  );
  const signMat = useMemo(() => {
    const tex = createSignTexture({
      text: 'CENTRAL RAILWAY STATION',
      subtext: 'ATLAS CITY TERMINAL',
      bgColor: '#0c1d36',
      borderColor: '#60a5fa',
      textColor: '#f8fafc',
      accentColor: '#93c5fd',
      width: 1280,
      height: 220,
      fontSize: 64,
    });
    return new THREE.MeshStandardMaterial({
      map: tex,
      emissiveMap: tex,
      emissive: '#ffffff',
      emissiveIntensity: 0.12,
      roughness: 0.4,
    });
  }, []);
  const wallMat = useMemo(
    () => new THREE.MeshStandardMaterial({ color: '#d2d8e0', roughness: 0.84, metalness: 0.04 }),
    []
  );
  const plinthMat = useMemo(
    () => new THREE.MeshStandardMaterial({ color: '#7d8794', roughness: 0.9, metalness: 0.04 }),
    []
  );

  // Register solid exterior collider so OrbitControls stays outside the station building
  useMemo(() => {
    registerBuildingCollider({
      id: 'central-railway-station-main',
      minX: -BUILDING_W / 2 - 1.5,
      maxX: BUILDING_W / 2 + 1.5,
      minZ: BUILDING_CENTER_Z - BUILDING_D / 2 - 1.5,
      maxZ: BUILDING_CENTER_Z + BUILDING_D / 2 + 1.5,
      maxY: 17,
    });
  }, []);

  // Instanced sleepers & OHE droppers
  const sleeperSpacing = 1.9;
  const sleepersPerTrack = Math.floor(TRACK_LEN / sleeperSpacing);
  const totalSleepers = sleepersPerTrack * TRACK_ZS.length;

  useEffect(() => {
    const sr = sleepersRef.current;
    if (!sr) return;
    let idx = 0;
    TRACK_ZS.forEach((tz) => {
      for (let i = 0; i < sleepersPerTrack; i++) {
        tempObj.position.set(CORRIDOR_MIN_X + i * sleeperSpacing + 0.8, ELEV.railSleeper, tz);
        tempObj.rotation.set(0, 0, 0);
        tempObj.scale.set(1, 1, 1);
        tempObj.updateMatrix();
        sr.setMatrixAt(idx++, tempObj.matrix);
      }
    });
    sr.instanceMatrix.needsUpdate = true;
  }, [sleepersPerTrack]);

  const dropperXs = useMemo(() => {
    const list: number[] = [];
    for (let x = -240; x <= 240; x += 20) list.push(x);
    return list;
  }, []);
  const totalDroppers = dropperXs.length * TRACK_ZS.length;

  useEffect(() => {
    const dr = droppersRef.current;
    if (!dr) return;
    let idx = 0;
    TRACK_ZS.forEach((tz) => {
      dropperXs.forEach((dx) => {
        tempObj.position.set(dx, (CONTACT_WIRE_Y + MESSENGER_WIRE_Y) * 0.5, tz);
        tempObj.rotation.set(0, 0, 0);
        tempObj.scale.set(1, 1, 1);
        tempObj.updateMatrix();
        dr.setMatrixAt(idx++, tempObj.matrix);
      });
    });
    dr.instanceMatrix.needsUpdate = true;
  }, [dropperXs]);

  const portalXs = useMemo(() => [-216, -180, -144, -108, -72, -36, 36, 72, 108, 144, 180, 216], []);

  // Main silent animation & day/night lighting loop
  useFrame((_, rawDelta) => {
    const env = useEnvironmentStore.getState();
    const dn = computeDayNightState(env.cityTimeHours);
    const nightW = Math.max(0, Math.min(1, (dn.nightFactor - 0.14) / 0.58));

    windowMat.emissiveIntensity = nightW * 0.72;
    lampMat.emissiveIntensity = nightW * 1.6;
    signMat.emissiveIntensity = 0.12 + nightW * 0.85;
    trainHeadMat.emissiveIntensity = 0.5 + nightW * 1.6;
    trainTailMat.emissiveIntensity = 0.35 + nightW * 1.3;

    if (!env.isPlaying) return;
    const dt = Math.min(rawDelta, 0.05) * env.simulationSpeed;
    const st = trainStateRef.current;

    if (st.phase === 'approaching') {
      const dist = st.x - TRAIN_STOP_X;
      if (dist <= 0.15) {
        st.x = TRAIN_STOP_X;
        st.speed = 0;
        st.phase = 'stopped';
        st.waitTimer = TRAIN_DWELL_SEC;
      } else {
        const brakeTarget = Math.sqrt(2 * TRAIN_BRAKE_DECEL * dist);
        const targetSpeed = Math.min(TRAIN_MAX_SPEED, brakeTarget);
        st.speed = THREE.MathUtils.lerp(st.speed, targetSpeed, Math.min(1, dt * 6));
        st.x -= st.speed * dt;
        if (st.x < TRAIN_STOP_X) {
          st.x = TRAIN_STOP_X;
          st.speed = 0;
          st.phase = 'stopped';
          st.waitTimer = TRAIN_DWELL_SEC;
        }
      }
    } else if (st.phase === 'stopped') {
      st.speed = 0;
      st.waitTimer -= dt;
      if (st.waitTimer <= 0) {
        st.phase = 'departing';
      }
    } else {
      st.speed = Math.min(TRAIN_MAX_SPEED + 2, st.speed + TRAIN_ACCEL * dt);
      st.x -= st.speed * dt;
      // Reset strictly after the full train is well out of view past the western horizon
      if (st.x < TRAIN_EXIT_X) {
        st.x = TRAIN_ENTRY_X;
        st.speed = TRAIN_MAX_SPEED;
        st.phase = 'approaching';
      }
    }

    trainSpeedRef.current = st.speed;
    if (trainGroupRef.current) {
      trainGroupRef.current.position.x = st.x;
    }
  });

  // Helper to render arched central entrance + framed multi-bay windows on North & South facades
  const renderFacade = (zOff: number, outwardDir: 1 | -1) => (
    <group position={[0, 0, zOff]}>
      {/* Grand Arched Central Entrance */}
      <group position={[0, 0, outwardDir * 0.08]}>
        {/* Recessed dark arch glass */}
        <mesh position={[0, 2.35, 0]}>
          <boxGeometry args={[6.4, 4.3, 0.14]} />
          <meshStandardMaterial color="#16263d" roughness={0.28} metalness={0.45} />
        </mesh>
        <mesh position={[0, 4.5, outwardDir * 0.01]} rotation={[0, outwardDir === 1 ? 0 : Math.PI, 0]}>
          <circleGeometry args={[3.2, 24, 0, Math.PI]} />
          <meshStandardMaterial color="#16263d" roughness={0.28} metalness={0.45} side={THREE.DoubleSide} />
        </mesh>
        {/* Solid masonry arch ring */}
        <mesh position={[0, 4.5, outwardDir * 0.12]}>
          <torusGeometry args={[3.45, 0.34, 10, 28, Math.PI]} />
          <meshStandardMaterial color="#9aa4b2" roughness={0.78} />
        </mesh>
        {/* Flanking entrance stone pillars */}
        {[-3.45, 3.45].map((px) => (
          <mesh key={px} position={[px, 2.35, outwardDir * 0.12]} material={plinthMat} castShadow>
            <boxGeometry args={[0.72, 4.5, 0.56]} />
          </mesh>
        ))}
        {/* Protective entrance canopy lip */}
        <mesh position={[0, 4.2, outwardDir * 1.1]} material={shared.steelDark} castShadow>
          <boxGeometry args={[9.2, 0.24, 2.1]} />
        </mesh>
      </group>

      {/* Framed Architectural Window Bays (flanking arched entrance symmetrically) */}
      {[-28, -21, -14, -7.8, 7.8, 14, 21, 28].map((wx) => (
        <group key={`win-${wx}`} position={[wx, 5.4, outwardDir * 0.08]}>
          <mesh material={windowMat}>
            <boxGeometry args={[4.4, 3.8, 0.08]} />
          </mesh>
          <mesh position={[0, 0.3, outwardDir * 0.05]} material={shared.steelDark}>
            <boxGeometry args={[4.5, 0.12, 0.06]} />
          </mesh>
          <mesh position={[0, 0, outwardDir * 0.05]} material={shared.steelDark}>
            <boxGeometry args={[0.12, 3.85, 0.06]} />
          </mesh>
        </group>
      ))}

      {/* Upper horizontal concrete cornice band */}
      <mesh position={[0, 8.2, outwardDir * 0.08]} material={shared.concreteLight}>
        <boxGeometry args={[BUILDING_W + 0.3, 0.58, 0.3]} />
      </mesh>
    </group>
  );

  // FOB dimensions (deck bottom = 6.34m clears 6.00m messenger & 5.30m contact wire cleanly!)
  const fobMidZ = (PF_1_Z + PF_2_Z) / 2;
  const fobSpanZ = PF_2_Z - PF_1_Z + 2.2;
  const fobTopY = 6.6;
  const fobThick = 0.26;
  const stairRunX = 11.0;
  const stairDropY = fobTopY - PF_TOP_Y;
  const stairHyp = Math.hypot(stairRunX, stairDropY);
  const stairPitch = Math.atan2(stairDropY, stairRunX);

  const renderFobStairs = (centerZ: number, keyPrefix: string) => (
    <group position={[1.7, 0, centerZ]}>
      {[-0.95, 0.95].map((sz) => (
        <React.Fragment key={`${keyPrefix}-s-${sz}`}>
          <mesh
            position={[stairRunX / 2, PF_TOP_Y + stairDropY / 2 - 0.12, sz]}
            rotation={[0, 0, -stairPitch]}
            material={shared.steelDark}
            castShadow
          >
            <boxGeometry args={[stairHyp, 0.22, 0.14]} />
          </mesh>
          <mesh
            position={[stairRunX / 2, PF_TOP_Y + stairDropY / 2 + 0.85, sz]}
            rotation={[0, 0, -stairPitch]}
            material={shared.steelLight}
          >
            <boxGeometry args={[stairHyp, 0.07, 0.07]} />
          </mesh>
          <mesh
            position={[stairRunX * 0.52, PF_TOP_Y + stairDropY * 0.23, sz]}
            material={shared.steelDark}
            castShadow
          >
            <boxGeometry args={[0.18, stairDropY * 0.46, 0.18]} />
          </mesh>
        </React.Fragment>
      ))}
      {Array.from({ length: 16 }).map((_, i) => {
        const t = (i + 0.5) / 16;
        return (
          <mesh
            key={`${keyPrefix}-t-${i}`}
            position={[t * stairRunX, fobTopY - t * stairDropY - 0.08, 0]}
            material={shared.concrete}
            receiveShadow
          >
            <boxGeometry args={[stairRunX / 16 + 0.12, 0.14, 1.88]} />
          </mesh>
        );
      })}
      <mesh position={[stairRunX + 0.15, PF_TOP_Y + 0.07, 0]} material={shared.concreteDark}>
        <boxGeometry args={[0.85, 0.14, 2.1]} />
      </mesh>
    </group>
  );

  return (
    <group name="central-railway-station">
      {/* 1. Paved Ground Apron connecting Station Boulevard to Building */}
      <mesh position={[0, ELEV.sidewalk / 2, 145.1]} material={shared.sidewalk} receiveShadow>
        <boxGeometry args={[116, ELEV.sidewalk, 19.8]} />
      </mesh>

      {/* 2. Solid Station Exterior Building (no enterable interior) */}
      <group position={[0, 0, BUILDING_CENTER_Z]}>
        {/* Main concrete body */}
        <mesh position={[0, 5.2, 0]} material={wallMat} castShadow receiveShadow>
          <boxGeometry args={[BUILDING_W, 10.0, BUILDING_D]} />
        </mesh>
        {/* Lower stone plinth */}
        <mesh position={[0, 1.0, 0]} material={plinthMat} receiveShadow>
          <boxGeometry args={[BUILDING_W + 0.25, 1.6, BUILDING_D + 0.18]} />
        </mesh>

        {/* North & South facades (arched entrances + framed windows) */}
        {renderFacade(-BUILDING_D / 2, -1)}
        {renderFacade(BUILDING_D / 2, 1)}

        {/* East & West side windows */}
        {[-BUILDING_W / 2 - 0.06, BUILDING_W / 2 + 0.06].map((ex, idx) => (
          <group key={`side-${idx}`} position={[ex, 0, 0]}>
            {[-3.8, 0, 3.8].map((sz) => (
              <mesh key={sz} position={[0, 5.6, sz]} material={windowMat}>
                <boxGeometry args={[0.08, 3.4, 2.4]} />
              </mesh>
            ))}
            <mesh position={[0, 8.2, 0]} material={shared.concreteLight}>
              <boxGeometry args={[0.24, 0.58, BUILDING_D]} />
            </mesh>
          </group>
        ))}

        {/* Matched Vaulted Glass & Steel Roof + Grounded Rib Pilasters */}
        <group position={[0, 10.2, 0]} scale={[1, 0.55, 0.8]}>
          <mesh rotation={[0, 0, Math.PI / 2]} material={shared.glassCyan} castShadow>
            <cylinderGeometry args={[9.4, 9.4, BUILDING_W + 3, 28, 1, false, 0, Math.PI]} />
          </mesh>
          {[-32, -20, -8, 8, 20, 32].map((rx) => (
            <mesh key={`rib-${rx}`} position={[rx, 0, 0]} rotation={[0, Math.PI / 2, 0]} material={shared.steelLight}>
              <torusGeometry args={[9.48, 0.24, 8, 28, Math.PI]} />
            </mesh>
          ))}
          {[-BUILDING_W / 2 - 1.45, BUILDING_W / 2 + 1.45].map((gx) => (
            <mesh key={`gable-${gx}`} position={[gx, 0, 0]} rotation={[0, Math.PI / 2, 0]} material={plinthMat}>
              <circleGeometry args={[9.4, 24, 0, Math.PI]} />
            </mesh>
          ))}
        </group>

        {/* Continuous Eave Fascia Beams & Vertical Pilasters grounding every rib */}
        {[-7.52, 7.52].map((ez) => (
          <mesh key={`eave-${ez}`} position={[0, 10.2, ez]} material={shared.steelDark} castShadow>
            <boxGeometry args={[BUILDING_W + 3.4, 0.38, 0.42]} />
          </mesh>
        ))}
        {[-32, -20, -8, 8, 20, 32].map((rx) => (
          <React.Fragment key={`pil-${rx}`}>
            <mesh position={[rx, 5.2, -7.25]} material={plinthMat} castShadow>
              <boxGeometry args={[0.48, 10.0, 0.52]} />
            </mesh>
            <mesh position={[rx, 5.2, 7.25]} material={plinthMat} castShadow>
              <boxGeometry args={[0.48, 10.0, 0.52]} />
            </mesh>
          </React.Fragment>
        ))}

        {/* Station Name Sign (North & South, anchored solidly down onto roof beam) */}
        {[
          { z: -6.8, rotY: Math.PI, faceZ: -0.34 },
          { z: 6.8, rotY: 0, faceZ: 0.34 },
        ].map((s, idx) => (
          <group key={`sign-${idx}`} position={[0, 15.6, s.z]}>
            <mesh position={[-12, -2.8, 0]} material={shared.steelDark}>
              <boxGeometry args={[0.4, 5.4, 0.4]} />
            </mesh>
            <mesh position={[12, -2.8, 0]} material={shared.steelDark}>
              <boxGeometry args={[0.4, 5.4, 0.4]} />
            </mesh>
            <mesh material={shared.steelDark} castShadow>
              <boxGeometry args={[36.4, 5.4, 0.56]} />
            </mesh>
            <mesh position={[0, 0, s.faceZ]} rotation={[0, s.rotY, 0]} material={signMat}>
              <planeGeometry args={[35.0, 4.8]} />
            </mesh>
          </group>
        ))}
      </group>

      {/* 3. Two Clean Platforms with Split Roof Shelters, Pillars, Benches, Lamps & Yellow Safety Lines */}
      {[
        { z: PF_1_Z, isNorth: true },
        { z: PF_2_Z, isNorth: false },
      ].map((pf, idx) => (
        <group key={`pf-${idx}`} position={[0, 0, pf.z]}>
          {/* Platform slab */}
          <mesh position={[0, PF_TOP_Y / 2, 0]} material={shared.sidewalk} receiveShadow castShadow>
            <boxGeometry args={[PF_LEN, PF_TOP_Y, PF_DEPTH]} />
          </mesh>
          {/* Side coping skirts */}
          <mesh position={[0, 0.52, PF_DEPTH / 2 + 0.01]} material={shared.concreteDark}>
            <boxGeometry args={[PF_LEN, 1.04, 0.06]} />
          </mesh>
          <mesh position={[0, 0.52, -PF_DEPTH / 2 - 0.01]} material={shared.concreteDark}>
            <boxGeometry args={[PF_LEN, 1.04, 0.06]} />
          </mesh>
          {/* Yellow safety line strictly on track-facing edge */}
          <mesh
            position={[0, PF_TOP_Y + 0.015, pf.isNorth ? PF_DEPTH / 2 - 0.34 : -PF_DEPTH / 2 + 0.34]}
            material={shared.markingYellow}
          >
            <boxGeometry args={[PF_LEN, 0.03, 0.24]} />
          </mesh>

          {/* Split roof shelters leaving clean gap for Foot Overbridge stairs (x ∈ [9.0, 26.0]) */}
          {[
            { x: -21.5, len: 61.0, cols: [-46, -32, -18, -4, 6] },
            { x: 39.0, len: 26.0, cols: [30, 46] },
          ].map((wing, wi) => (
            <group key={`wing-${wi}`} position={[0, 0, pf.isNorth ? 0.2 : -0.2]}>
              <mesh position={[wing.x, 5.2, 0]} material={shared.steelDark} castShadow receiveShadow>
                <boxGeometry args={[wing.len, 0.22, 5.1]} />
              </mesh>
              <mesh position={[wing.x, 5.05, 0]} material={lampMat}>
                <boxGeometry args={[wing.len - 4, 0.06, 0.28]} />
              </mesh>
              {wing.cols.map((cx) => (
                <mesh key={`pcol-${cx}`} position={[cx, 3.18, 0]} material={shared.steelLight} castShadow>
                  <cylinderGeometry args={[0.15, 0.19, 4.02, 8]} />
                </mesh>
              ))}
            </group>
          ))}

          {/* Wooden & Steel Benches */}
          {[-40, -25, -10, 2, 34, 46].map((bx) => (
            <group key={`b-${bx}`} position={[bx, PF_TOP_Y, pf.isNorth ? -1.45 : 1.45]}>
              <mesh position={[0, 0.38, 0]} material={shared.bark} castShadow>
                <boxGeometry args={[2.3, 0.14, 0.62]} />
              </mesh>
              <mesh position={[0, 0.64, pf.isNorth ? -0.25 : 0.25]} material={shared.steelDark}>
                <boxGeometry args={[2.3, 0.3, 0.08]} />
              </mesh>
            </group>
          ))}
        </group>
      ))}

      {/* 4. Foot Overbridge connecting PF-1 ↔ PF-2 (zero wire clipping, zero pillars on tracks) */}
      <group position={[FOB_X, 0, 0]} name="foot-overbridge">
        <mesh position={[0, fobTopY - fobThick / 2, fobMidZ]} material={shared.concrete} castShadow receiveShadow>
          <boxGeometry args={[3.4, fobThick, fobSpanZ]} />
        </mesh>
        {[-1.62, 1.62].map((sx) => (
          <group key={`frail-${sx}`} position={[sx, fobTopY, fobMidZ]}>
            <mesh position={[0, 1.05, 0]} material={shared.steelDark}>
              <boxGeometry args={[0.12, 0.12, fobSpanZ]} />
            </mesh>
            <mesh position={[0, 2.35, 0]} material={shared.steelDark}>
              <boxGeometry args={[0.14, 0.14, fobSpanZ]} />
            </mesh>
            {[-6.2, -3.1, 0, 3.1, 6.2].map((vz) => (
              <mesh key={vz} position={[0, 1.2, vz]} material={shared.steelLight}>
                <boxGeometry args={[0.12, 2.4, 0.12]} />
              </mesh>
            ))}
          </group>
        ))}
        {/* Covered roof */}
        <mesh position={[0, fobTopY + 2.48, fobMidZ]} material={shared.steelDark} castShadow>
          <boxGeometry args={[4.0, 0.16, fobSpanZ + 0.4]} />
        </mesh>
        {/* Support columns strictly on PF-1 and PF-2 slabs */}
        {[PF_1_Z - 1.2, PF_1_Z + 1.0, PF_2_Z - 1.0, PF_2_Z + 1.2].map((pz) => (
          <React.Fragment key={`fc-${pz}`}>
            <mesh
              position={[-1.45, PF_TOP_Y + (fobTopY - fobThick - PF_TOP_Y) / 2, pz]}
              material={shared.steelDark}
              castShadow
            >
              <boxGeometry args={[0.26, fobTopY - fobThick - PF_TOP_Y, 0.26]} />
            </mesh>
            <mesh
              position={[1.45, PF_TOP_Y + (fobTopY - fobThick - PF_TOP_Y) / 2, pz]}
              material={shared.steelDark}
              castShadow
            >
              <boxGeometry args={[0.26, fobTopY - fobThick - PF_TOP_Y, 0.26]} />
            </mesh>
          </React.Fragment>
        ))}
        {renderFobStairs(PF_1_Z - 0.55, 'pf1')}
        {renderFobStairs(PF_2_Z + 0.1, 'pf2')}
      </group>

      {/* 5. Continuous Gravel Ballast Bed, Instanced Sleepers & Twin Steel Rails (2 tracks) */}
      <mesh position={[0, ELEV.railBallast, (TRACK_1_Z + TRACK_2_Z) / 2]} material={shared.ballast} receiveShadow>
        <boxGeometry args={[TRACK_LEN, 0.14, 7.6]} />
      </mesh>
      <instancedMesh ref={sleepersRef} args={[undefined, undefined, totalSleepers]} material={shared.sleeper}>
        <boxGeometry args={[0.38, 0.14, 2.35]} />
      </instancedMesh>
      {TRACK_ZS.map((tz) => (
        <React.Fragment key={`rails-${tz}`}>
          <mesh position={[0, ELEV.railTop - 0.06, tz - TRACK_GAUGE / 2]} material={shared.railSteel} receiveShadow>
            <boxGeometry args={[TRACK_LEN, 0.14, 0.12]} />
          </mesh>
          <mesh position={[0, ELEV.railTop - 0.06, tz + TRACK_GAUGE / 2]} material={shared.railSteel} receiveShadow>
            <boxGeometry args={[TRACK_LEN, 0.14, 0.12]} />
          </mesh>
        </React.Fragment>
      ))}

      {/* 6. Overhead Electrification Wires, Instanced Droppers & Portal Masts */}
      {portalXs.map((px) => {
        const nearPlatform = Math.abs(px) <= 56;
        const nZ = nearPlatform ? 155.3 : 160.5;
        const sZ = nearPlatform ? 175.0 : 169.1;
        const spanZ = sZ - nZ;
        return (
          <group key={`ohe-${px}`} position={[px, 0, 0]}>
            <mesh position={[0, 4.1, nZ]} material={shared.steelDark} castShadow>
              <boxGeometry args={[0.3, 8.2, 0.3]} />
            </mesh>
            <mesh position={[0, 4.1, sZ]} material={shared.steelDark} castShadow>
              <boxGeometry args={[0.3, 8.2, 0.3]} />
            </mesh>
            <mesh position={[0, 7.9, (nZ + sZ) / 2]} material={shared.steelLight}>
              <boxGeometry args={[0.26, 0.28, spanZ + 0.35]} />
            </mesh>
            {TRACK_ZS.map((tz) => (
              <mesh key={`h-${tz}`} position={[0, 6.95, tz]} material={shared.steelDark}>
                <boxGeometry args={[0.05, 1.9, 0.05]} />
              </mesh>
            ))}
          </group>
        );
      })}
      {TRACK_ZS.map((tz) => (
        <React.Fragment key={`wire-${tz}`}>
          <mesh position={[0, CONTACT_WIRE_Y, tz]} material={shared.steelDark}>
            <boxGeometry args={[TRACK_LEN, 0.04, 0.04]} />
          </mesh>
          <mesh position={[0, MESSENGER_WIRE_Y, tz]} material={shared.steelDark}>
            <boxGeometry args={[TRACK_LEN, 0.03, 0.03]} />
          </mesh>
        </React.Fragment>
      ))}
      <instancedMesh ref={droppersRef} args={[undefined, undefined, totalDroppers]} material={shared.steelDark}>
        <boxGeometry args={[0.025, MESSENGER_WIRE_Y - CONTACT_WIRE_Y, 0.025]} />
      </instancedMesh>

      {/* 7. Simple, Detailed, Completely Silent Looping Train */}
      <SimpleStationTrain
        trainGroupRef={trainGroupRef}
        speedRef={trainSpeedRef}
        winMat={windowMat}
        headMat={trainHeadMat}
        tailMat={trainTailMat}
      />
    </group>
  );
};
