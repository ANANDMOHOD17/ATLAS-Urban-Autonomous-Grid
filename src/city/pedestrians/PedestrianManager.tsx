import React, { Suspense, useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { ELEV, getBlock } from '../CityConfig';
import { BUS_STOP_SHELTERS } from '../roads/RoadNetwork';
import { JunctionId, SignalAxis } from '../../sim/traffic/TrafficTypes';
import { useTrafficStore } from '../../store/trafficStore';
import { useEnvironmentStore } from '../../store/environmentStore';
import { createSeededRandom } from '../../utils/seededRandom';
import { cctvBridge } from '../cctv/cctvBridge';
import { computePedestrianAvoidance } from '../../sim/physics/CollisionWorld';
import {
  collectGroundMeshes,
  getDeterministicGroundY,
  raycastGroundHeight,
} from '../../vegetation/groundPlacement';
import {
  HUMAN_VARIANTS,
  HumanCharacter,
  type HumanAnimationState,
  type HumanVariantId,
} from './HumanCharacter';

interface PedestrianPath {
  id: string;
  points: [number, number][];
  closed: boolean;
  isJogPath?: boolean;
  isStatic?: boolean;
  staticHeading?: number;
  crossing?: {
    junctionId: JunctionId;
    axis: SignalAxis;
  };
}

interface PedestrianAgent {
  id: string;
  path: PedestrianPath;
  curve: THREE.CatmullRomCurve3 | null;
  length: number;
  t: number;
  dir: 1 | -1;
  baseSpeed: number;
  speed: number;
  variant: HumanVariantId;
  scale: number;
  phaseOffset: number;
  isJogger: boolean;
  staticPos?: [number, number];
  staticHeading?: number;
  latOffset: number;
  animRef: { current: HumanAnimationState };
  speedRatioRef: { current: number };
}

/**
 * Realistic Rigged 3D Pedestrian Simulation
 * Uses shared `/models/atlas_human.glb` skeletal rig with cloned skeletons & outfit variations.
 * Covers Parks, Bus Stops, Residential Sidewalks, Commercial Plazas, Hospital/Civic Forecourt,
 * Tech Courtyard, Railway Station, and J1–J4 Crossings with exact ground-surface tracking,
 * pedestrian spacing, and traffic signal + vehicle clearance awareness.
 */
export const PedestrianManager: React.FC = () => {
  const scene = useThree((s) => s.scene);
  const pedRefs = useRef<(THREE.Group | null)[]>([]);
  const groundMeshesRef = useRef<THREE.Mesh[]>([]);
  const groundGridCacheRef = useRef<Map<string, number>>(new Map());
  const groundCacheRef = useRef<number[]>([]);
  const setPedestrianCount = useTrafficStore((s) => s.setPedestrianCount);

  const agents = useMemo<PedestrianAgent[]>(() => {
    const rng = createSeededRandom(4421);
    const park = getBlock(1, 1);
    const b00 = getBlock(0, 0);
    const hosp = getBlock(0, 2);
    const b13 = getBlock(1, 3);
    const b21 = getBlock(2, 1);
    const b22 = getBlock(2, 2);

    const paths: PedestrianPath[] = [
      // Greenview Central Park plaza loop (clear of r=5.7 fountain and r=8.4 benches)
      {
        id: 'park-ring',
        closed: true,
        points: [
          [park.centerX - 7.0, park.centerZ],
          [park.centerX - 4.95, park.centerZ - 4.95],
          [park.centerX, park.centerZ - 7.0],
          [park.centerX + 4.95, park.centerZ - 4.95],
          [park.centerX + 7.0, park.centerZ],
          [park.centerX + 4.95, park.centerZ + 4.95],
          [park.centerX, park.centerZ + 7.0],
          [park.centerX - 4.95, park.centerZ + 4.95],
        ],
      },
      // Park NW-to-SE diagonal curving smoothly around fountain & flower beds
      {
        id: 'park-diag-a',
        closed: false,
        points: [
          [park.minX + 3, park.minZ + 3],
          [park.centerX - 15.6, park.centerZ - 11.5],
          [park.centerX - 11.5, park.centerZ - 8.6],
          [park.centerX - 5.0, park.centerZ - 5.0],
          [park.centerX - 7.0, park.centerZ],
          [park.centerX - 5.0, park.centerZ + 5.0],
          [park.centerX, park.centerZ + 7.0],
          [park.centerX + 5.0, park.centerZ + 5.0],
          [park.centerX + 11.5, park.centerZ + 8.6],
          [park.centerX + 15.6, park.centerZ + 11.5],
          [park.maxX - 3, park.maxZ - 3],
        ],
      },
      // Park outer perimeter jogging track (strictly clear of flowerbeds, hedges & bus shelter)
      {
        id: 'park-jog-loop',
        closed: true,
        isJogPath: true,
        points: [
          [park.minX + 2.6, park.minZ + 2.6],
          [park.maxX - 2.6, park.minZ + 2.6],
          [park.maxX - 2.6, park.maxZ - 2.6],
          [park.minX + 2.6, park.maxZ - 2.6],
        ],
      },
      // Zone B Residential Sidewalk Promenade (Block 0,0 south edge)
      {
        id: 'residential-walk',
        closed: false,
        points: [
          [b00.minX + 4, b00.maxZ - 1.8],
          [b00.centerX, b00.maxZ - 1.8],
          [b00.maxX - 4, b00.maxZ - 1.8],
        ],
      },
      // Central Railway Station Forecourt
      {
        id: 'rail-forecourt',
        closed: false,
        points: [
          [-38, 138.5],
          [-16, 138.5],
          [0, 138.5],
          [16, 138.5],
          [38, 138.5],
        ],
      },
      // Hospital South Sidewalk & Entrance Approach (Zone D)
      {
        id: 'hospital-walk',
        closed: false,
        points: [
          [hosp.minX + 4, hosp.maxZ - 1.4],
          [hosp.centerX, hosp.maxZ - 1.4],
          [hosp.maxX - 4, hosp.maxZ - 1.4],
        ],
      },
      // Civic Hall Colonnade Forecourt (Zone D)
      {
        id: 'civic-plaza-walk',
        closed: false,
        points: [
          [b13.centerX - 13, b13.minZ + 26.5],
          [b13.centerX, b13.minZ + 26.5],
          [b13.centerX + 13, b13.minZ + 26.5],
        ],
      },
      // Commercial Downtown Sidewalk & Plaza Promenade (Zone A)
      {
        id: 'downtown-walk',
        closed: false,
        points: [
          [14, -52.5],
          [34, -52.5],
          [52, -52.5],
        ],
      },
      {
        id: 'downtown-plaza-south',
        closed: false,
        points: [
          [b21.minX + 4, b21.maxZ - 2.2],
          [b21.centerX, b21.maxZ - 2.2],
          [b21.maxX - 4, b21.maxZ - 2.2],
        ],
      },
      // Tech Innovation Courtyard West Sidewalk (Zone C, clear of construction block 2,3)
      {
        id: 'tech-walk',
        closed: false,
        points: [
          [b22.minX + 2.2, b22.minZ + 5],
          [b22.minX + 2.2, b22.centerZ],
          [b22.minX + 2.2, b22.maxZ - 5],
        ],
      },
      // Controlled Pedestrian Crossings at J1, J2, J3, J4 (EW crosswalks cross N-S road, so walk parallel to EW_GREEN!)
      {
        id: 'cross-j1-ew',
        closed: false,
        crossing: { junctionId: 'J1', axis: 'ew' },
        points: [
          [54.2, -55.2],
          [64, -55.2],
          [73.8, -55.2],
        ],
      },
      {
        id: 'cross-j2-ew',
        closed: false,
        crossing: { junctionId: 'J2', axis: 'ew' },
        points: [
          [-72.5, -55.2],
          [-64, -55.2],
          [-55.5, -55.2],
        ],
      },
      {
        id: 'cross-j3-ew',
        closed: false,
        crossing: { junctionId: 'J3', axis: 'ew' },
        points: [
          [55.5, 55.2],
          [64, 55.2],
          [72.5, 55.2],
        ],
      },
      {
        id: 'cross-j4-ew',
        closed: false,
        crossing: { junctionId: 'J4', axis: 'ew' },
        points: [
          [-72.5, 55.2],
          [-64, 55.2],
          [-55.5, 55.2],
        ],
      },
    ];

    const list: PedestrianAgent[] = [];
    const variantIds = HUMAN_VARIANTS.map((v) => v.id);

    paths.forEach((path, pIdx) => {
      const curve = new THREE.CatmullRomCurve3(
        path.points.map(([px, pz]) => new THREE.Vector3(px, ELEV.sidewalk, pz)),
        path.closed,
        'catmullrom',
        0.2
      );
      const length = curve.getLength();
      const count =
        path.id === 'park-ring'
          ? 5
          : path.isJogPath
          ? 2
          : path.crossing
          ? 2
          : 2;

      for (let i = 0; i < count; i++) {
        const isJogger = Boolean(path.isJogPath);
        const baseSpeed = isJogger ? 2.6 + rng() * 0.45 : 1.3 + rng() * 0.35;
        // Include reference character cleanly on primary visible park/downtown paths!
        const variant =
          (pIdx === 0 && i === 0) || (pIdx === 7 && i === 0)
            ? 'reference'
            : variantIds[Math.floor(rng() * variantIds.length)];

        list.push({
          id: `ped-${pIdx}-${i}`,
          path,
          curve,
          length,
          t: (i + rng() * 0.45) / count,
          dir: i % 2 === 0 ? 1 : -1,
          baseSpeed,
          speed: baseSpeed,
          variant,
          scale: 0.94 + rng() * 0.10,
          phaseOffset: rng() * Math.PI * 2,
          isJogger,
          latOffset: 0,
          animRef: { current: isJogger ? 'Run' : 'Walk' },
          speedRatioRef: { current: 1 },
        });
      }
    });

    // Waiting passengers standing neatly inside bus stop shelters (Idle animation)
    BUS_STOP_SHELTERS.slice(0, 4).forEach((bs, idx) => {
      const waitZ = bs.z + (bs.rotY === 0 ? 0.55 : -0.55);
      const waitX = bs.x + (idx % 2 === 0 ? 1.1 : -1.1);
      const staticPath: PedestrianPath = {
        id: `bus-stop-${idx}`,
        points: [[waitX, waitZ]],
        closed: false,
        isStatic: true,
      };
      list.push({
        id: `ped-bus-${idx}`,
        path: staticPath,
        curve: null,
        length: 1,
        t: 0,
        dir: 1,
        baseSpeed: 0,
        speed: 0,
        variant: idx === 0 ? 'reference' : variantIds[(idx + 1) % variantIds.length],
        scale: 0.96 + (idx % 2) * 0.04,
        phaseOffset: idx * 0.9,
        isJogger: false,
        staticPos: [waitX, waitZ],
        staticHeading: bs.rotY,
        latOffset: 0,
        animRef: { current: 'Idle' },
        speedRatioRef: { current: 1 },
      });
    });

    return list;
  }, []);

  useEffect(() => {
    setPedestrianCount(agents.length);
  }, [agents.length, setPedestrianCount]);

  // Refresh scene ground meshes so pedestrians track exact terrain/sidewalk/plaza elevation
  useEffect(() => {
    const refreshGround = () => {
      groundMeshesRef.current = collectGroundMeshes(scene);
      groundGridCacheRef.current.clear();
      groundCacheRef.current = [];
    };
    refreshGround();
    const timer = window.setTimeout(refreshGround, 300);
    return () => window.clearTimeout(timer);
  }, [scene]);

  const getCachedGroundY = (x: number, z: number) => {
    const key = `${Math.round(x * 2)},${Math.round(z * 2)}`;
    const cached = groundGridCacheRef.current.get(key);
    if (cached !== undefined) return cached;
    const y = raycastGroundHeight(x, z, groundMeshesRef.current, getDeterministicGroundY(x, z));
    groundGridCacheRef.current.set(key, y);
    return y;
  };

  const tmpPos = useMemo(() => new THREE.Vector3(), []);
  const tmpTan = useMemo(() => new THREE.Vector3(), []);
  const tmpNextTan = useMemo(() => new THREE.Vector3(), []);
  const tmpLook = useMemo(() => new THREE.Vector3(), []);
  const pedSnapRef = useRef<{ x: number; z: number }[]>([]);

  useFrame((_, rawDelta) => {
    const env = useEnvironmentStore.getState();
    const { junctions } = useTrafficStore.getState();
    const delta = env.isPlaying ? Math.min(rawDelta, 0.05) * env.simulationSpeed : 0;
    const trackedPeds: { id: string; label: 'PED'; position: THREE.Vector3 }[] = [];

    // Pre-sample world positions for global opposite-direction & cross-path avoidance
    const pedSnap = pedSnapRef.current;
    pedSnap.length = agents.length;
    for (let i = 0; i < agents.length; i++) {
      const a = agents[i];
      if (a.path.isStatic && a.staticPos) {
        pedSnap[i] = { x: a.staticPos[0], z: a.staticPos[1] };
      } else {
        a.curve!.getPointAt(THREE.MathUtils.clamp(a.t, 0, 1), tmpPos);
        a.curve!.getTangentAt(THREE.MathUtils.clamp(a.t, 0, 1), tmpTan);
        if (a.dir === -1) tmpTan.negate();
        const rightX = -tmpTan.z;
        const rightZ = tmpTan.x;
        pedSnap[i] = { x: tmpPos.x + rightX * a.latOffset, z: tmpPos.z + rightZ * a.latOffset };
      }
    }

    for (let i = 0; i < agents.length; i++) {
      const a = agents[i];
      const grp = pedRefs.current[i];
      if (!grp) continue;

      // Static bus stop passenger: exact grounded placement + Idle pose
      if (a.path.isStatic && a.staticPos) {
        const [sx, sz] = a.staticPos;
        if (groundCacheRef.current[i] === undefined) {
          groundCacheRef.current[i] = raycastGroundHeight(
            sx,
            sz,
            groundMeshesRef.current,
            getDeterministicGroundY(sx, sz)
          );
        }
        grp.position.set(sx, groundCacheRef.current[i], sz);
        grp.rotation.set(0, a.staticHeading ?? 0, 0);
        a.animRef.current = 'Idle';
        trackedPeds.push({ id: a.id, label: 'PED', position: grp.position.clone() });
        continue;
      }

      const curve = a.curve!;
      let holdWait = false;

      curve.getPointAt(THREE.MathUtils.clamp(a.t, 0, 1), tmpPos);
      curve.getTangentAt(THREE.MathUtils.clamp(a.t, 0, 1), tmpTan);
      if (a.dir === -1) tmpTan.negate();
      const tLen = Math.hypot(tmpTan.x, tmpTan.z) || 1;
      const fx = tmpTan.x / tLen;
      const fz = tmpTan.z / tLen;

      // 1. Signal & active-vehicle clearance check at crosswalks J1–J4
      if (a.path.crossing) {
        const j = junctions[a.path.crossing.junctionId];
        const walkOk = a.path.crossing.axis === 'ns' ? j?.pedWalkNS : j?.pedWalkEW;
        const nearCurb = (a.dir === 1 && a.t < 0.22) || (a.dir === -1 && a.t > 0.78);
        if (!walkOk && nearCurb) {
          holdWait = true;
        } else {
          const vehicleClose = cctvBridge.vehicles.some(
            (v) => Math.hypot(v.position.x - tmpPos.x, v.position.z - tmpPos.z) < 6.2
          );
          if (vehicleClose && nearCurb) holdWait = true;
        }
      }

      // 2. Global world-space pedestrian separation & lateral steering (handles opposite dir & crossing paths!)
      const avoid = computePedestrianAvoidance(i, pedSnap[i].x, pedSnap[i].z, fx, fz, pedSnap);
      if (avoid.shouldStop) holdWait = true;
      const targetLat = avoid.lateralPush;
      if (delta > 0) {
        a.latOffset = THREE.MathUtils.lerp(a.latOffset, targetLat, Math.min(1, delta * 3.8));
      }

      // Integrate speed smoothly
      const speedMult = avoid.shouldSlow ? 0.62 : 1.0;
      const targetSpeed = !env.isPlaying || holdWait ? 0 : a.baseSpeed * speedMult;
      if (delta > 0) {
        if (a.speed < targetSpeed) {
          a.speed = Math.min(targetSpeed, a.speed + 4.5 * delta);
        } else {
          a.speed = Math.max(targetSpeed, a.speed - 6.0 * delta);
        }

        a.t += (a.speed * delta * a.dir) / a.length;
        if (a.path.closed) {
          if (a.t >= 1) a.t -= 1;
          if (a.t < 0) a.t += 1;
        } else {
          if (a.t >= 1) {
            a.t = 1;
            a.dir = -1;
          } else if (a.t <= 0) {
            a.t = 0;
            a.dir = 1;
          }
        }
      }

      curve.getPointAt(THREE.MathUtils.clamp(a.t, 0, 1), tmpPos);
      curve.getTangentAt(THREE.MathUtils.clamp(a.t, 0, 1), tmpTan);
      if (a.dir === -1) tmpTan.negate();
      const rightX = -tmpTan.z;
      const rightZ = tmpTan.x;
      const px = tmpPos.x + rightX * a.latOffset;
      const pz = tmpPos.z + rightZ * a.latOffset;

      // Ground-surface elevation lookup (O(1) 0.5m grid-cached raycast) so soles sit flush at surface Y
      const surfaceY = getCachedGroundY(px, pz);

      grp.position.set(px, surfaceY, pz);
      tmpLook.set(px + tmpTan.x, surfaceY, pz + tmpTan.z);
      grp.lookAt(tmpLook);
      trackedPeds.push({ id: a.id, label: 'PED', position: grp.position.clone() });

      // Detect upcoming corner turn & pick skeletal animation state
      const lookStep = (1.6 / a.length) * a.dir;
      let nextT = a.t + lookStep;
      if (a.path.closed) nextT = ((nextT % 1) + 1) % 1;
      else nextT = THREE.MathUtils.clamp(nextT, 0, 1);
      curve.getTangentAt(nextT, tmpNextTan);
      if (a.dir === -1) tmpNextTan.negate();
      const crossY = tmpTan.x * tmpNextTan.z - tmpTan.z * tmpNextTan.x;

      if (!env.isPlaying || a.speed < 0.12) {
        a.animRef.current = holdWait && a.speed > 0.02 ? 'Stop' : 'Idle';
      } else if (a.isJogger) {
        a.animRef.current = 'Run';
        a.speedRatioRef.current = a.speed / 2.6;
      } else if (Math.abs(crossY) > 0.22) {
        a.animRef.current = crossY > 0 ? 'TurnLeft' : 'TurnRight';
        a.speedRatioRef.current = a.speed / 1.35;
      } else {
        a.animRef.current = 'Walk';
        a.speedRatioRef.current = a.speed / 1.4;
      }
    }

    cctvBridge.pedestrians = trackedPeds;
  });

  return (
    <group name="city-pedestrians" userData={{ nonGround: true }}>
      <Suspense fallback={null}>
        {agents.map((a, i) => (
          <group
            key={a.id}
            ref={(el) => {
              pedRefs.current[i] = el;
            }}
          >
            <HumanCharacter
              variant={a.variant}
              animationRef={a.animRef}
              speedRatioRef={a.speedRatioRef}
              scale={a.scale}
              phaseOffset={a.phaseOffset}
              showShadow
              lodDistance={115}
            />
          </group>
        ))}
      </Suspense>
    </group>
  );
};
