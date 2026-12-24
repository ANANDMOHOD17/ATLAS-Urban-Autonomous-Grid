import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import {
  SHARED_VEH_MATS,
  getSharedCarPack,
  getSoftShadowTex,
  getVehicleDecals,
} from './vehicleBuilders';
import { getHeadlightBeamTexture } from '../textures';

export type VehicleType =
  | 'sedan'
  | 'hatchback'
  | 'suv'
  | 'taxi'
  | 'auto-rickshaw'
  | 'motorcycle'
  | 'scooter'
  | 'city-bus'
  | 'school-bus'
  | 'delivery-van'
  | 'truck'
  | 'ambulance'
  | 'police'
  | 'fire';

export type CarColourName =
  | 'white'
  | 'black'
  | 'silver'
  | 'red'
  | 'blue'
  | 'grey'
  | 'yellow';

export const CAR_COLOUR_PALETTE: Record<CarColourName, string> = {
  white: '#f4f7fb',
  black: '#1f242c',
  silver: '#c8d1dc',
  red: '#d9363e',
  blue: '#2968c8',
  grey: '#6e7885',
  yellow: '#eab308',
};

export interface VehicleLightRefs {
  brakeLeft: THREE.Mesh | null;
  brakeRight: THREE.Mesh | null;
  headLeft: THREE.Mesh | null;
  headRight: THREE.Mesh | null;
  headBeam?: THREE.Mesh | null;
  blinkerLeft: THREE.Mesh | null;
  blinkerRight: THREE.Mesh | null;
  emergencyBarA: THREE.Mesh | null;
  emergencyBarB: THREE.Mesh | null;
}

export interface VehicleProps {
  type?: VehicleType | string;
  colour?: CarColourName | string;
  position?: [number, number, number];
  heading?: number;
  speed?: number;
  selected?: boolean;
  onClick?: (e: ThreeEvent<MouseEvent>) => void;
  lightRefsOut?: React.MutableRefObject<VehicleLightRefs>;
  onLightsRef?: (refs: VehicleLightRefs) => void;
  speedRef?: React.MutableRefObject<number>;
  showShadow?: boolean;
}

function normalizeVehicleType(raw?: string): VehicleType {
  const k = (raw || 'sedan').toLowerCase().replace(/_/g, '-');
  if (k === 'motorbike') return 'motorcycle';
  if (k === 'van') return 'delivery-van';
  if (k === 'bus') return 'city-bus';
  const valid: VehicleType[] = [
    'sedan', 'hatchback', 'suv', 'taxi', 'auto-rickshaw', 'motorcycle',
    'scooter', 'city-bus', 'school-bus', 'delivery-van', 'truck',
    'ambulance', 'police', 'fire',
  ];
  return (valid.includes(k as VehicleType) ? k : 'sedan') as VehicleType;
}

export function resolveVehicleColour(colour?: string): string {
  if (!colour) return CAR_COLOUR_PALETTE.white;
  const key = colour.toLowerCase() as CarColourName;
  if (key in CAR_COLOUR_PALETTE) return CAR_COLOUR_PALETTE[key];
  return colour;
}

const SPOKE_ANGLES = [0, (Math.PI * 2) / 5, (Math.PI * 4) / 5, (Math.PI * 6) / 5, (Math.PI * 8) / 5];

interface AlloyWheelProps {
  x: number;
  y: number;
  z: number;
  scale?: number;
  side?: 1 | -1;
  noWell?: boolean;
  wheelRef: (el: THREE.Group | null) => void;
}

const AlloyWheel: React.FC<AlloyWheelProps> = ({
  x,
  y,
  z,
  scale = 1,
  side = 1,
  noWell = false,
  wheelRef,
}) => {
  const pack = useMemo(() => getSharedCarPack(), []);
  return (
    <group position={[x, y, z]} scale={[scale, scale, scale]}>
      {!noWell && (
        <mesh
          geometry={pack.wheelWell}
          material={SHARED_VEH_MATS.wheelWell}
          position={[-side * 0.06, 0.02, 0]}
        />
      )}
      <group ref={wheelRef}>
        <mesh geometry={pack.tyre} material={SHARED_VEH_MATS.tyre} castShadow />
        <mesh geometry={pack.rimOuter} material={SHARED_VEH_MATS.alloyDarkInner} />
        <group position={[side * 0.114, 0, 0]}>
          {SPOKE_ANGLES.map((a, idx) => (
            <mesh key={idx} geometry={pack.rimSpoke} material={SHARED_VEH_MATS.alloy} rotation={[a, 0, 0]} />
          ))}
        </group>
        <group position={[-side * 0.114, 0, 0]}>
          {SPOKE_ANGLES.map((a, idx) => (
            <mesh key={idx} geometry={pack.rimSpoke} material={SHARED_VEH_MATS.alloy} rotation={[a, 0, 0]} />
          ))}
        </group>
        <mesh geometry={pack.rimHub} material={SHARED_VEH_MATS.alloy} />
      </group>
    </group>
  );
};

export const Vehicle: React.FC<VehicleProps> = ({
  type = 'sedan',
  colour = 'white',
  position = [0, 0, 0],
  heading = 0,
  speed = 0,
  selected = false,
  onClick,
  lightRefsOut,
  onLightsRef,
  speedRef,
  showShadow = true,
}) => {
  const vType = normalizeVehicleType(type);
  const pack = useMemo(() => getSharedCarPack(), []);
  const decals = useMemo(() => getVehicleDecals(), []);
  const shadowTex = useMemo(() => getSoftShadowTex('default'), []);
  const wheelRefs = useRef<(THREE.Group | null)[]>([]);
  const wheelIdxRef = useRef(0);
  wheelIdxRef.current = 0;

  const regWheel = (el: THREE.Group | null) => {
    const idx = wheelIdxRef.current++;
    wheelRefs.current[idx] = el;
  };

  const internalLightRefs = useRef<VehicleLightRefs>({
    brakeLeft: null,
    brakeRight: null,
    headLeft: null,
    headRight: null,
    headBeam: null,
    blinkerLeft: null,
    blinkerRight: null,
    emergencyBarA: null,
    emergencyBarB: null,
  });
  const headBeamTex = useMemo(() => getHeadlightBeamTexture(), []);

  useEffect(() => {
    const active = lightRefsOut ? lightRefsOut.current : internalLightRefs.current;
    if (lightRefsOut && active !== internalLightRefs.current) {
      Object.assign(active, internalLightRefs.current);
    }
    onLightsRef?.(active);
  }, [lightRefsOut, onLightsRef, vType]);

  const resolvedHex = resolveVehicleColour(colour);
  const isMetallic = colour === 'silver' || colour === 'black' || colour === 'grey';

  const bodyMat = useMemo(
    () =>
      new THREE.MeshPhysicalMaterial({
        color: resolvedHex,
        roughness: isMetallic ? 0.22 : 0.26,
        metalness: isMetallic ? 0.36 : 0.08,
        clearcoat: 0.78,
        clearcoatRoughness: 0.14,
      }),
    [resolvedHex, isMetallic]
  );

  const headMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: '#dce4ee',
        emissive: '#e0f2fe',
        emissiveIntensity: 0.0,
        roughness: 0.14,
        metalness: 0.1,
      }),
    []
  );

  const tailMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: '#9e2a2a',
        emissive: '#dc2626',
        emissiveIntensity: 0.0,
        roughness: 0.2,
      }),
    []
  );

  const emergAMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: '#ef4444',
        emissive: '#ef4444',
        emissiveIntensity: 2.6,
        toneMapped: false,
      }),
    []
  );

  const emergBMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: '#3b82f6',
        emissive: '#3b82f6',
        emissiveIntensity: 2.6,
        toneMapped: false,
      }),
    []
  );

  const taxiSignMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        map: decals.taxiSign,
        emissive: '#facc15',
        emissiveIntensity: 0.45,
        roughness: 0.3,
      }),
    [decals.taxiSign]
  );

  const taxiCheckerMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        map: decals.taxiChecker,
        transparent: true,
        roughness: 0.4,
      }),
    [decals.taxiChecker]
  );

  const policeDecalMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        map: decals.policeText,
        roughness: 0.35,
      }),
    [decals.policeText]
  );

  const crossDecalMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        map: decals.ambulanceCross,
        roughness: 0.35,
      }),
    [decals.ambulanceCross]
  );

  const isEmergency = vType === 'ambulance' || vType === 'police' || vType === 'fire';
  const wheelRadius =
    vType === 'city-bus' || vType === 'school-bus' || vType === 'truck' || vType === 'fire'
      ? 0.48
      : vType === 'suv'
      ? 0.40
      : vType === 'auto-rickshaw' || vType === 'scooter'
      ? 0.25
      : 0.34;

  // Rotate wheels & flash emergency lightbars smoothly inside useFrame
  useFrame(({ clock }, delta) => {
    const dt = Math.min(delta, 0.05);
    const activeSpeed = speedRef ? speedRef.current : speed;
    if (Math.abs(activeSpeed) > 0.01) {
      const dTheta = (activeSpeed * dt) / wheelRadius;
      for (let i = 0; i < wheelRefs.current.length; i++) {
        const w = wheelRefs.current[i];
        if (w) w.rotation.x += dTheta;
      }
    }
    if (isEmergency && !onLightsRef) {
      const flash = Math.sin(clock.getElapsedTime() * 14) > 0;
      emergAMat.emissiveIntensity = flash ? 3.2 : 0.25;
      emergBMat.emissiveIntensity = flash ? 0.25 : 3.2;
    }
  });

  const setHeadL = (m: THREE.Mesh | null) => {
    internalLightRefs.current.headLeft = m;
    if (lightRefsOut) lightRefsOut.current.headLeft = m;
  };
  const setHeadR = (m: THREE.Mesh | null) => {
    internalLightRefs.current.headRight = m;
    if (lightRefsOut) lightRefsOut.current.headRight = m;
  };
  const setHeadBeam = (m: THREE.Mesh | null) => {
    internalLightRefs.current.headBeam = m;
    if (lightRefsOut) lightRefsOut.current.headBeam = m;
  };
  const setBrakeL = (m: THREE.Mesh | null) => {
    internalLightRefs.current.brakeLeft = m;
    if (lightRefsOut) lightRefsOut.current.brakeLeft = m;
  };
  const setBrakeR = (m: THREE.Mesh | null) => {
    internalLightRefs.current.brakeRight = m;
    if (lightRefsOut) lightRefsOut.current.brakeRight = m;
  };
  const setEmA = (m: THREE.Mesh | null) => {
    internalLightRefs.current.emergencyBarA = m;
    if (lightRefsOut) lightRefsOut.current.emergencyBarA = m;
  };
  const setEmB = (m: THREE.Mesh | null) => {
    internalLightRefs.current.emergencyBarB = m;
    if (lightRefsOut) lightRefsOut.current.emergencyBarB = m;
  };

  // Shadow scale matched to vehicle footprint
  const [shW, shL] =
    vType === 'city-bus'
      ? [3.2, 11.0]
      : vType === 'school-bus'
      ? [3.1, 9.8]
      : vType === 'fire' || vType === 'truck'
      ? [3.1, 8.8]
      : vType === 'delivery-van' || vType === 'ambulance'
      ? [2.7, 6.0]
      : vType === 'motorcycle' || vType === 'scooter'
      ? [1.2, 2.5]
      : vType === 'auto-rickshaw'
      ? [1.85, 3.1]
      : [2.45, 5.0];

  const renderEmergencyBar = (y: number, z: number, barW = 1.15) => (
    <group position={[0, y, z]}>
      <mesh material={SHARED_VEH_MATS.darkTrim}>
        <boxGeometry args={[barW, 0.08, 0.24]} />
      </mesh>
      <mesh ref={setEmA} material={emergAMat} position={[-barW * 0.28, 0.08, 0]}>
        <boxGeometry args={[barW * 0.36, 0.1, 0.22]} />
      </mesh>
      <mesh ref={setEmB} material={emergBMat} position={[barW * 0.28, 0.08, 0]}>
        <boxGeometry args={[barW * 0.36, 0.1, 0.22]} />
      </mesh>
    </group>
  );

  return (
    <group
      position={position}
      rotation={[0, heading, 0]}
      onClick={(e) => {
        if (onClick) {
          e.stopPropagation();
          onClick(e);
        }
      }}
    >
      {/* Ground Contact Shadow */}
      {showShadow && shadowTex && (
        <mesh geometry={pack.shadowPlane} position={[0, 0.015, 0]} scale={[shW, 1, shL]}>
          <meshBasicMaterial map={shadowTex} transparent depthWrite={false} opacity={0.82} />
        </mesh>
      )}

      {/* Forward Headlight Road-Projection Beam (+Z forward, strictly OFF in daytime via TrafficManager!) */}
      <mesh
        ref={setHeadBeam}
        position={[0, 0.085, shL * 0.44 + (vType === 'motorcycle' || vType === 'scooter' ? 3.2 : 4.8)]}
        rotation={[-Math.PI / 2, 0, Math.PI]}
        visible={false}
      >
        <planeGeometry args={[shW * 1.45, vType === 'motorcycle' || vType === 'scooter' ? 6.4 : 9.6]} />
        <meshBasicMaterial
          map={headBeamTex}
          transparent
          opacity={0}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </mesh>

      {/* Optional inspection selection ring */}
      {selected && (
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.025, 0]}>
          <ringGeometry args={[shL * 0.52, shL * 0.56, 48]} />
          <meshBasicMaterial color="#38bdf8" transparent opacity={0.85} />
        </mesh>
      )}

      {/* ================================================================ */}
      {/* 1. SEDAN / 4. TAXI / 13. POLICE CAR                               */}
      {/* ================================================================ */}
      {(vType === 'sedan' || vType === 'taxi' || vType === 'police') && (() => {
        const mat =
          vType === 'taxi'
            ? SHARED_VEH_MATS.taxiYellow
            : vType === 'police'
            ? SHARED_VEH_MATS.policeDark
            : bodyMat;
        return (
          <group>
            <mesh geometry={pack.sedanBody} material={mat} castShadow receiveShadow />
            <mesh
              geometry={pack.sedanRoof}
              material={vType === 'police' ? SHARED_VEH_MATS.pureWhite : mat}
              castShadow
            />
            <mesh geometry={pack.sedanGlass} material={SHARED_VEH_MATS.glass} />
            <mesh geometry={pack.sedanPillar} material={mat} scale={[1, 1, 0.96]} />
            <mesh material={SHARED_VEH_MATS.darkTrim} position={[0, 1.13, -0.1]}>
              <boxGeometry args={[1.53, 0.44, 0.07]} />
            </mesh>
            {/* Police white doors & POLICE decals */}
            {vType === 'police' && (
              <>
                <mesh material={SHARED_VEH_MATS.pureWhite} position={[0, 0.62, -0.02]}>
                  <boxGeometry args={[1.775, 0.52, 1.56]} />
                </mesh>
                <mesh material={policeDecalMat} position={[0.895, 0.62, -0.02]} rotation={[0, Math.PI / 2, 0]}>
                  <planeGeometry args={[1.15, 0.28]} />
                </mesh>
                <mesh material={policeDecalMat} position={[-0.895, 0.62, -0.02]} rotation={[0, -Math.PI / 2, 0]}>
                  <planeGeometry args={[1.15, 0.28]} />
                </mesh>
                <mesh material={SHARED_VEH_MATS.darkTrim} position={[0, 0.44, 2.26]}>
                  <boxGeometry args={[0.92, 0.34, 0.14]} />
                </mesh>
                {renderEmergencyBar(1.48, -0.08, 1.18)}
              </>
            )}
            {/* Taxi checkered side stripes & glowing roof TAXI sign */}
            {vType === 'taxi' && (
              <>
                <mesh material={taxiCheckerMat} position={[0.892, 0.62, -0.05]} rotation={[0, Math.PI / 2, 0]}>
                  <planeGeometry args={[1.8, 0.18]} />
                </mesh>
                <mesh material={taxiCheckerMat} position={[-0.892, 0.62, -0.05]} rotation={[0, -Math.PI / 2, 0]}>
                  <planeGeometry args={[1.8, 0.18]} />
                </mesh>
                <mesh material={taxiSignMat} position={[0, 1.50, -0.08]}>
                  <boxGeometry args={[0.62, 0.18, 0.24]} />
                </mesh>
              </>
            )}
            {/* Mirrors & handles */}
            {[1, -1].map((s) => (
              <group key={s}>
                <mesh geometry={pack.mirrorArm} material={SHARED_VEH_MATS.darkTrim} position={[s * 0.85, 0.93, 0.72]} />
                <mesh geometry={pack.mirrorCap} material={mat} position={[s * 0.92, 0.94, 0.70]} />
                <mesh geometry={pack.doorHandle} material={SHARED_VEH_MATS.darkTrim} position={[s * 0.89, 0.76, 0.14]} />
                <mesh geometry={pack.doorHandle} material={SHARED_VEH_MATS.darkTrim} position={[s * 0.89, 0.76, -0.62]} />
              </group>
            ))}
            {/* Proud headlights clearly visible on front bumper corners */}
            <mesh geometry={pack.grille} material={SHARED_VEH_MATS.darkTrim} position={[0, 0.48, 2.18]} />
            <mesh geometry={pack.plate} material={SHARED_VEH_MATS.plate} position={[0, 0.44, 2.23]} />
            <mesh ref={setHeadL} material={headMat} position={[0.64, 0.69, 2.14]} rotation={[0.08, 0.22, -0.05]}>
              <boxGeometry args={[0.34, 0.1, 0.18]} />
            </mesh>
            <mesh ref={setHeadR} material={headMat} position={[-0.64, 0.69, 2.14]} rotation={[0.08, -0.22, 0.05]}>
              <boxGeometry args={[0.34, 0.1, 0.18]} />
            </mesh>
            {/* Rear tail lights & diffuser */}
            <mesh ref={setBrakeL} material={tailMat} position={[0.62, 0.74, -2.14]} rotation={[-0.04, -0.18, 0]}>
              <boxGeometry args={[0.38, 0.1, 0.16]} />
            </mesh>
            <mesh ref={setBrakeR} material={tailMat} position={[-0.62, 0.74, -2.14]} rotation={[-0.04, 0.18, 0]}>
              <boxGeometry args={[0.38, 0.1, 0.16]} />
            </mesh>
            <mesh geometry={pack.plate} material={SHARED_VEH_MATS.plate} position={[0, 0.64, -2.19]} />
            <mesh material={SHARED_VEH_MATS.darkTrim} position={[0, 0.28, -2.15]}>
              <boxGeometry args={[1.38, 0.09, 0.1]} />
            </mesh>
            {/* 4 rotating alloy wheels */}
            <AlloyWheel x={0.78} y={0.34} z={1.34} side={1} wheelRef={regWheel} />
            <AlloyWheel x={-0.78} y={0.34} z={1.34} side={-1} wheelRef={regWheel} />
            <AlloyWheel x={0.78} y={0.34} z={-1.30} side={1} wheelRef={regWheel} />
            <AlloyWheel x={-0.78} y={0.34} z={-1.30} side={-1} wheelRef={regWheel} />
          </group>
        );
      })()}

      {/* ================================================================ */}
      {/* 2. HATCHBACK                                                      */}
      {/* ================================================================ */}
      {vType === 'hatchback' && (
        <group>
          <mesh geometry={pack.hatchBody} material={bodyMat} castShadow receiveShadow />
          <mesh geometry={pack.hatchRoof} material={bodyMat} castShadow />
          <mesh geometry={pack.hatchGlass} material={SHARED_VEH_MATS.glass} />
          <mesh material={SHARED_VEH_MATS.darkTrim} position={[0, 1.15, -0.18]}>
            <boxGeometry args={[1.50, 0.44, 0.07]} />
          </mesh>
          <mesh geometry={pack.grille} material={SHARED_VEH_MATS.darkTrim} position={[0, 0.48, 1.94]} />
          <mesh geometry={pack.plate} material={SHARED_VEH_MATS.plate} position={[0, 0.44, 1.99]} />
          <mesh ref={setHeadL} material={headMat} position={[0.60, 0.69, 1.88]} rotation={[0.08, 0.22, 0]}>
            <boxGeometry args={[0.32, 0.1, 0.18]} />
          </mesh>
          <mesh ref={setHeadR} material={headMat} position={[-0.60, 0.69, 1.88]} rotation={[0.08, -0.22, 0]}>
            <boxGeometry args={[0.32, 0.1, 0.18]} />
          </mesh>
          <mesh ref={setBrakeL} material={tailMat} position={[0.60, 0.80, -1.85]}>
            <boxGeometry args={[0.32, 0.16, 0.14]} />
          </mesh>
          <mesh ref={setBrakeR} material={tailMat} position={[-0.60, 0.80, -1.85]}>
            <boxGeometry args={[0.32, 0.16, 0.14]} />
          </mesh>
          <mesh geometry={pack.plate} material={SHARED_VEH_MATS.plate} position={[0, 0.56, -1.88]} />
          {[1, -1].map((s) => (
            <mesh key={s} geometry={pack.mirrorCap} material={bodyMat} position={[s * 0.90, 0.95, 0.58]} />
          ))}
          <AlloyWheel x={0.76} y={0.34} z={1.18} side={1} wheelRef={regWheel} />
          <AlloyWheel x={-0.76} y={0.34} z={1.18} side={-1} wheelRef={regWheel} />
          <AlloyWheel x={0.76} y={0.34} z={-1.18} side={1} wheelRef={regWheel} />
          <AlloyWheel x={-0.76} y={0.34} z={-1.18} side={-1} wheelRef={regWheel} />
        </group>
      )}

      {/* ================================================================ */}
      {/* 3. SUV                                                            */}
      {/* ================================================================ */}
      {vType === 'suv' && (
        <group>
          <mesh geometry={pack.suvBody} material={bodyMat} castShadow receiveShadow />
          <mesh geometry={pack.suvRoof} material={bodyMat} castShadow />
          <mesh geometry={pack.suvGlass} material={SHARED_VEH_MATS.glass} />
          {/* Black lower cladding + roof rails */}
          <mesh material={SHARED_VEH_MATS.darkTrim} position={[0, 0.36, 0]}>
            <boxGeometry args={[1.92, 0.14, 4.18]} />
          </mesh>
          {[0.68, -0.68].map((rx) => (
            <mesh key={rx} material={SHARED_VEH_MATS.chrome} position={[rx, 1.74, -0.65]}>
              <boxGeometry args={[0.07, 0.06, 2.05]} />
            </mesh>
          ))}
          <mesh geometry={pack.grille} material={SHARED_VEH_MATS.darkTrim} position={[0, 0.68, 2.27]} scale={[1.25, 1.3, 1]} />
          <mesh geometry={pack.plate} material={SHARED_VEH_MATS.plate} position={[0, 0.52, 2.31]} />
          <mesh ref={setHeadL} material={headMat} position={[0.68, 0.86, 2.22]}>
            <boxGeometry args={[0.36, 0.12, 0.18]} />
          </mesh>
          <mesh ref={setHeadR} material={headMat} position={[-0.68, 0.86, 2.22]}>
            <boxGeometry args={[0.36, 0.12, 0.18]} />
          </mesh>
          <mesh ref={setBrakeL} material={tailMat} position={[0.68, 0.94, -2.20]}>
            <boxGeometry args={[0.42, 0.13, 0.14]} />
          </mesh>
          <mesh ref={setBrakeR} material={tailMat} position={[-0.68, 0.94, -2.20]}>
            <boxGeometry args={[0.42, 0.13, 0.14]} />
          </mesh>
          <mesh geometry={pack.plate} material={SHARED_VEH_MATS.plate} position={[0, 0.72, -2.24]} />
          {[1, -1].map((s) => (
            <mesh key={s} geometry={pack.mirrorCap} material={bodyMat} position={[s * 1.0, 1.12, 0.72]} />
          ))}
          <AlloyWheel x={0.86} y={0.40} z={1.38} scale={1.16} side={1} wheelRef={regWheel} />
          <AlloyWheel x={-0.86} y={0.40} z={1.38} scale={1.16} side={-1} wheelRef={regWheel} />
          <AlloyWheel x={0.86} y={0.40} z={-1.36} scale={1.16} side={1} wheelRef={regWheel} />
          <AlloyWheel x={-0.86} y={0.40} z={-1.36} scale={1.16} side={-1} wheelRef={regWheel} />
        </group>
      )}

      {/* ================================================================ */}
      {/* 5. AUTO-RICKSHAW (Indian Green/Yellow 3-Wheeler)                  */}
      {/* ================================================================ */}
      {vType === 'auto-rickshaw' && (
        <group>
          <mesh geometry={pack.autoLower} material={SHARED_VEH_MATS.autoGreen} castShadow receiveShadow />
          <mesh geometry={pack.autoRoof} material={SHARED_VEH_MATS.autoYellow} castShadow />
          {/* Curved front windshield */}
          <mesh material={SHARED_VEH_MATS.glass} position={[0, 1.24, 0.96]} rotation={[-0.36, 0, 0]}>
            <boxGeometry args={[1.08, 0.56, 0.06]} />
          </mesh>
          {/* Interior bench seats */}
          <mesh material={SHARED_VEH_MATS.seatDark} position={[0, 0.58, -0.58]}>
            <boxGeometry args={[1.08, 0.36, 0.52]} />
          </mesh>
          {/* Center handlebar & single round headlight */}
          <mesh material={SHARED_VEH_MATS.darkTrim} position={[0, 0.96, 0.56]}>
            <boxGeometry args={[0.56, 0.05, 0.05]} />
          </mesh>
          <mesh ref={setHeadL} material={headMat} position={[0, 0.68, 1.32]} rotation={[Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[0.11, 0.11, 0.1, 16]} />
          </mesh>
          {/* Rear bumper & twin tail lamps */}
          <mesh ref={setBrakeL} material={tailMat} position={[0.45, 0.56, -1.27]}>
            <boxGeometry args={[0.16, 0.09, 0.08]} />
          </mesh>
          <mesh ref={setBrakeR} material={tailMat} position={[-0.45, 0.56, -1.27]}>
            <boxGeometry args={[0.16, 0.09, 0.08]} />
          </mesh>
          <mesh geometry={pack.plate} material={SHARED_VEH_MATS.plate} position={[0, 0.42, -1.29]} scale={[0.7, 0.85, 1]} />
          {/* 1 front wheel + 2 rear wheels */}
          <AlloyWheel x={0} y={0.25} z={1.06} scale={0.74} side={1} noWell wheelRef={regWheel} />
          <AlloyWheel x={0.56} y={0.25} z={-0.82} scale={0.74} side={1} noWell wheelRef={regWheel} />
          <AlloyWheel x={-0.56} y={0.25} z={-0.82} scale={0.74} side={-1} noWell wheelRef={regWheel} />
        </group>
      )}

      {/* ================================================================ */}
      {/* 6. MOTORCYCLE (Sporty Blue Bike)                                  */}
      {/* ================================================================ */}
      {vType === 'motorcycle' && (
        <group>
          {/* Sculpted fuel tank & front fairing */}
          <mesh material={SHARED_VEH_MATS.motoBlue} position={[0, 0.78, 0.18]} castShadow>
            <boxGeometry args={[0.38, 0.34, 0.68]} />
          </mesh>
          <mesh material={SHARED_VEH_MATS.motoBlue} position={[0, 0.84, 0.62]} rotation={[0.35, 0, 0]} castShadow>
            <boxGeometry args={[0.34, 0.42, 0.42]} />
          </mesh>
          {/* Tinted mini windscreen */}
          <mesh material={SHARED_VEH_MATS.glass} position={[0, 1.06, 0.58]} rotation={[-0.55, 0, 0]}>
            <boxGeometry args={[0.26, 0.24, 0.04]} />
          </mesh>
          {/* Padded dark seat & tail cowl */}
          <mesh material={SHARED_VEH_MATS.seatDark} position={[0, 0.74, -0.32]}>
            <boxGeometry args={[0.26, 0.12, 0.58]} />
          </mesh>
          <mesh material={SHARED_VEH_MATS.motoBlue} position={[0, 0.80, -0.68]} rotation={[-0.18, 0, 0]}>
            <boxGeometry args={[0.24, 0.14, 0.36]} />
          </mesh>
          {/* Engine block, forks & chrome exhaust */}
          <mesh material={SHARED_VEH_MATS.darkTrim} position={[0, 0.48, 0.02]}>
            <boxGeometry args={[0.28, 0.36, 0.56]} />
          </mesh>
          <mesh material={SHARED_VEH_MATS.chrome} position={[0.18, 0.42, -0.45]} rotation={[0.12, 0, 0]}>
            <cylinderGeometry args={[0.04, 0.055, 0.68, 10]} />
          </mesh>
          <mesh material={SHARED_VEH_MATS.chrome} position={[0, 0.66, 0.66]} rotation={[0.32, 0, 0]}>
            <boxGeometry args={[0.18, 0.66, 0.08]} />
          </mesh>
          {/* Clip-on handlebar */}
          <mesh material={SHARED_VEH_MATS.darkTrim} position={[0, 0.96, 0.46]}>
            <boxGeometry args={[0.68, 0.045, 0.05]} />
          </mesh>
          {/* Headlight & Tail light */}
          <mesh ref={setHeadL} material={headMat} position={[0, 0.82, 0.84]}>
            <boxGeometry args={[0.2, 0.1, 0.08]} />
          </mesh>
          <mesh ref={setBrakeL} material={tailMat} position={[0, 0.82, -0.86]}>
            <boxGeometry args={[0.18, 0.07, 0.06]} />
          </mesh>
          <AlloyWheel x={0} y={0.32} z={0.72} scale={0.94} side={1} noWell wheelRef={regWheel} />
          <AlloyWheel x={0} y={0.32} z={-0.70} scale={0.94} side={1} noWell wheelRef={regWheel} />
        </group>
      )}

      {/* ================================================================ */}
      {/* 7. SCOOTER (Pearl-White Step-Through City Scooter)                */}
      {/* ================================================================ */}
      {vType === 'scooter' && (
        <group>
          {/* Front curved leg apron */}
          <mesh material={SHARED_VEH_MATS.pureWhite} position={[0, 0.62, 0.56]} rotation={[-0.22, 0, 0]} castShadow>
            <boxGeometry args={[0.46, 0.72, 0.28]} />
          </mesh>
          {/* Flat dark floorboard */}
          <mesh material={SHARED_VEH_MATS.darkTrim} position={[0, 0.26, 0.08]}>
            <boxGeometry args={[0.42, 0.08, 0.68]} />
          </mesh>
          {/* Rear sculpted body panel */}
          <mesh material={SHARED_VEH_MATS.pureWhite} position={[0, 0.52, -0.44]} castShadow>
            <boxGeometry args={[0.44, 0.42, 0.78]} />
          </mesh>
          {/* Padded seat */}
          <mesh material={SHARED_VEH_MATS.seatDark} position={[0, 0.78, -0.34]}>
            <boxGeometry args={[0.32, 0.14, 0.66]} />
          </mesh>
          {/* Steering column, handlebar & mirrors */}
          <mesh material={SHARED_VEH_MATS.pureWhite} position={[0, 0.98, 0.44]}>
            <boxGeometry args={[0.26, 0.16, 0.18]} />
          </mesh>
          <mesh material={SHARED_VEH_MATS.darkTrim} position={[0, 0.99, 0.40]}>
            <boxGeometry args={[0.64, 0.04, 0.05]} />
          </mesh>
          {[0.24, -0.24].map((mx) => (
            <mesh key={mx} material={SHARED_VEH_MATS.darkTrim} position={[mx, 1.15, 0.42]}>
              <boxGeometry args={[0.10, 0.07, 0.04]} />
            </mesh>
          ))}
          <mesh ref={setHeadL} material={headMat} position={[0, 0.98, 0.54]}>
            <boxGeometry args={[0.18, 0.11, 0.06]} />
          </mesh>
          <mesh ref={setBrakeL} material={tailMat} position={[0, 0.64, -0.84]}>
            <boxGeometry args={[0.24, 0.08, 0.06]} />
          </mesh>
          <AlloyWheel x={0} y={0.25} z={0.62} scale={0.72} side={1} noWell wheelRef={regWheel} />
          <AlloyWheel x={0} y={0.25} z={-0.60} scale={0.72} side={1} noWell wheelRef={regWheel} />
        </group>
      )}

      {/* ================================================================ */}
      {/* 8. CITY BUS (Modern White & Blue Low-Floor Transit Bus)           */}
      {/* ================================================================ */}
      {vType === 'city-bus' && (
        <group>
          <mesh geometry={pack.busBody} material={SHARED_VEH_MATS.pureWhite} castShadow receiveShadow />
          {/* Blue lower livery skirt */}
          <mesh material={SHARED_VEH_MATS.busBlue} position={[0, 0.78, 0]}>
            <boxGeometry args={[2.46, 0.72, 9.88]} />
          </mesh>
          {/* Large panoramic wrap-around dark glass */}
          <mesh material={SHARED_VEH_MATS.glass} position={[0, 1.88, 0]}>
            <boxGeometry args={[2.46, 1.12, 9.48]} />
          </mesh>
          {/* Front destination LED banner */}
          <mesh material={SHARED_VEH_MATS.darkTrim} position={[0, 2.58, 4.98]}>
            <boxGeometry args={[1.65, 0.24, 0.08]} />
          </mesh>
          {/* Roof HVAC pods */}
          <mesh material={SHARED_VEH_MATS.pureWhite} position={[0, 3.04, 1.2]}>
            <boxGeometry args={[1.65, 0.26, 2.2]} />
          </mesh>
          <mesh material={SHARED_VEH_MATS.pureWhite} position={[0, 3.02, -2.0]}>
            <boxGeometry args={[1.45, 0.22, 1.8]} />
          </mesh>
          <mesh ref={setHeadL} material={headMat} position={[0.88, 0.72, 4.98]}>
            <boxGeometry args={[0.38, 0.18, 0.12]} />
          </mesh>
          <mesh ref={setHeadR} material={headMat} position={[-0.88, 0.72, 4.98]}>
            <boxGeometry args={[0.38, 0.18, 0.12]} />
          </mesh>
          <mesh ref={setBrakeL} material={tailMat} position={[0.92, 0.92, -4.98]}>
            <boxGeometry args={[0.32, 0.36, 0.12]} />
          </mesh>
          <mesh ref={setBrakeR} material={tailMat} position={[-0.92, 0.92, -4.98]}>
            <boxGeometry args={[0.32, 0.36, 0.12]} />
          </mesh>
          <AlloyWheel x={1.16} y={0.48} z={3.1} scale={1.38} side={1} noWell wheelRef={regWheel} />
          <AlloyWheel x={-1.16} y={0.48} z={3.1} scale={1.38} side={-1} noWell wheelRef={regWheel} />
          <AlloyWheel x={1.16} y={0.48} z={-2.9} scale={1.38} side={1} noWell wheelRef={regWheel} />
          <AlloyWheel x={-1.16} y={0.48} z={-2.9} scale={1.38} side={-1} noWell wheelRef={regWheel} />
        </group>
      )}

      {/* ================================================================ */}
      {/* 9. SCHOOL BUS (Bright Yellow w/ Classic Nose)                     */}
      {/* ================================================================ */}
      {vType === 'school-bus' && (
        <group>
          <mesh geometry={pack.schoolBusBody} material={SHARED_VEH_MATS.schoolYellow} castShadow receiveShadow />
          {/* Side window band & black rub rails */}
          <mesh material={SHARED_VEH_MATS.glass} position={[0, 2.02, -0.45]}>
            <boxGeometry args={[2.38, 0.78, 7.1]} />
          </mesh>
          <mesh material={SHARED_VEH_MATS.darkTrim} position={[0, 1.32, -0.45]}>
            <boxGeometry args={[2.40, 0.1, 7.5]} />
          </mesh>
          <mesh material={SHARED_VEH_MATS.darkTrim} position={[0, 0.62, 4.46]}>
            <boxGeometry args={[2.32, 0.28, 0.22]} />
          </mesh>
          <mesh material={SHARED_VEH_MATS.darkTrim} position={[0, 1.02, 4.44]}>
            <boxGeometry args={[1.38, 0.56, 0.1]} />
          </mesh>
          {/* Roof amber warning lamps */}
          <mesh material={emergAMat} position={[0.85, 2.86, 3.05]}>
            <sphereGeometry args={[0.1, 10, 10]} />
          </mesh>
          <mesh material={emergAMat} position={[-0.85, 2.86, 3.05]}>
            <sphereGeometry args={[0.1, 10, 10]} />
          </mesh>
          <mesh ref={setHeadL} material={headMat} position={[0.88, 0.96, 4.44]}>
            <boxGeometry args={[0.26, 0.18, 0.1]} />
          </mesh>
          <mesh ref={setHeadR} material={headMat} position={[-0.88, 0.96, 4.44]}>
            <boxGeometry args={[0.26, 0.18, 0.1]} />
          </mesh>
          <mesh ref={setBrakeL} material={tailMat} position={[0.86, 1.05, -4.38]}>
            <boxGeometry args={[0.26, 0.26, 0.1]} />
          </mesh>
          <mesh ref={setBrakeR} material={tailMat} position={[-0.86, 1.05, -4.38]}>
            <boxGeometry args={[0.26, 0.26, 0.1]} />
          </mesh>
          <AlloyWheel x={1.12} y={0.48} z={2.85} scale={1.36} side={1} noWell wheelRef={regWheel} />
          <AlloyWheel x={-1.12} y={0.48} z={2.85} scale={1.36} side={-1} noWell wheelRef={regWheel} />
          <AlloyWheel x={1.12} y={0.48} z={-2.55} scale={1.36} side={1} noWell wheelRef={regWheel} />
          <AlloyWheel x={-1.12} y={0.48} z={-2.55} scale={1.36} side={-1} noWell wheelRef={regWheel} />
        </group>
      )}

      {/* ================================================================ */}
      {/* 10. DELIVERY VAN / 12. AMBULANCE                                  */}
      {/* ================================================================ */}
      {(vType === 'delivery-van' || vType === 'ambulance') && (
        <group>
          <mesh geometry={pack.vanBody} material={SHARED_VEH_MATS.pureWhite} castShadow receiveShadow />
          <mesh geometry={pack.vanGlass} material={SHARED_VEH_MATS.glass} />
          <mesh material={SHARED_VEH_MATS.darkTrim} position={[0, 0.72, 2.58]}>
            <boxGeometry args={[1.45, 0.36, 0.12]} />
          </mesh>
          <mesh material={SHARED_VEH_MATS.darkTrim} position={[0, 0.42, 2.58]}>
            <boxGeometry args={[2.04, 0.22, 0.18]} />
          </mesh>
          {vType === 'ambulance' && (
            <>
              {/* Red emergency stripe & medical cross decals */}
              <mesh material={SHARED_VEH_MATS.emRedStripe} position={[0, 1.12, -0.78]}>
                <boxGeometry args={[2.06, 0.22, 3.4]} />
              </mesh>
              <mesh material={crossDecalMat} position={[1.035, 1.62, -0.82]} rotation={[0, Math.PI / 2, 0]}>
                <planeGeometry args={[0.72, 0.72]} />
              </mesh>
              <mesh material={crossDecalMat} position={[-1.035, 1.62, -0.82]} rotation={[0, -Math.PI / 2, 0]}>
                <planeGeometry args={[0.72, 0.72]} />
              </mesh>
              {renderEmergencyBar(2.38, 0.85, 1.38)}
            </>
          )}
          <mesh ref={setHeadL} material={headMat} position={[0.78, 0.88, 2.56]}>
            <boxGeometry args={[0.32, 0.16, 0.12]} />
          </mesh>
          <mesh ref={setHeadR} material={headMat} position={[-0.78, 0.88, 2.56]}>
            <boxGeometry args={[0.32, 0.16, 0.12]} />
          </mesh>
          <mesh ref={setBrakeL} material={tailMat} position={[0.88, 0.96, -2.60]}>
            <boxGeometry args={[0.20, 0.38, 0.1]} />
          </mesh>
          <mesh ref={setBrakeR} material={tailMat} position={[-0.88, 0.96, -2.60]}>
            <boxGeometry args={[0.20, 0.38, 0.1]} />
          </mesh>
          <AlloyWheel x={0.94} y={0.38} z={1.62} scale={1.1} side={1} wheelRef={regWheel} />
          <AlloyWheel x={-0.94} y={0.38} z={1.62} scale={1.1} side={-1} wheelRef={regWheel} />
          <AlloyWheel x={0.94} y={0.38} z={-1.62} scale={1.1} side={1} wheelRef={regWheel} />
          <AlloyWheel x={-0.94} y={0.38} z={-1.62} scale={1.1} side={-1} wheelRef={regWheel} />
        </group>
      )}

      {/* ================================================================ */}
      {/* 11. TRUCK (White Cab + Blue Corrugated Cargo Container)           */}
      {/* ================================================================ */}
      {vType === 'truck' && (
        <group>
          {/* Steel chassis frame */}
          <mesh material={SHARED_VEH_MATS.darkTrim} position={[0, 0.56, 0]}>
            <boxGeometry args={[2.1, 0.24, 7.6]} />
          </mesh>
          {/* White cab-over tractor */}
          <mesh material={SHARED_VEH_MATS.pureWhite} position={[0, 1.62, 2.75]} castShadow receiveShadow>
            <boxGeometry args={[2.28, 1.98, 2.05]} />
          </mesh>
          <mesh material={SHARED_VEH_MATS.glass} position={[0, 1.98, 3.79]}>
            <boxGeometry args={[2.04, 0.72, 0.08]} />
          </mesh>
          <mesh material={SHARED_VEH_MATS.darkTrim} position={[0, 0.96, 3.80]}>
            <boxGeometry args={[1.48, 0.42, 0.1]} />
          </mesh>
          {/* Blue corrugated cargo container */}
          <mesh material={SHARED_VEH_MATS.cargoBlue} position={[0, 1.95, -1.18]} castShadow receiveShadow>
            <boxGeometry args={[2.38, 2.52, 5.45]} />
          </mesh>
          {[-3.2, -2.2, -1.2, -0.2, 0.8].map((rz) => (
            <mesh key={rz} material={SHARED_VEH_MATS.darkTrim} position={[0, 1.95, rz]}>
              <boxGeometry args={[2.42, 2.46, 0.08]} />
            </mesh>
          ))}
          <mesh ref={setHeadL} material={headMat} position={[0.84, 0.92, 3.82]}>
            <boxGeometry args={[0.32, 0.18, 0.1]} />
          </mesh>
          <mesh ref={setHeadR} material={headMat} position={[-0.84, 0.92, 3.82]}>
            <boxGeometry args={[0.32, 0.18, 0.1]} />
          </mesh>
          <mesh ref={setBrakeL} material={tailMat} position={[0.92, 0.72, -3.88]}>
            <boxGeometry args={[0.32, 0.16, 0.1]} />
          </mesh>
          <mesh ref={setBrakeR} material={tailMat} position={[-0.92, 0.72, -3.88]}>
            <boxGeometry args={[0.32, 0.16, 0.1]} />
          </mesh>
          <AlloyWheel x={1.08} y={0.48} z={2.65} scale={1.38} side={1} noWell wheelRef={regWheel} />
          <AlloyWheel x={-1.08} y={0.48} z={2.65} scale={1.38} side={-1} noWell wheelRef={regWheel} />
          <AlloyWheel x={1.08} y={0.48} z={-1.65} scale={1.38} side={1} noWell wheelRef={regWheel} />
          <AlloyWheel x={-1.08} y={0.48} z={-1.65} scale={1.38} side={-1} noWell wheelRef={regWheel} />
          <AlloyWheel x={1.08} y={0.48} z={-2.85} scale={1.38} side={1} noWell wheelRef={regWheel} />
          <AlloyWheel x={-1.08} y={0.48} z={-2.85} scale={1.38} side={-1} noWell wheelRef={regWheel} />
        </group>
      )}

      {/* ================================================================ */}
      {/* 14. FIRE ENGINE (Red Heavy Rescue Truck w/ Ladder & Shutters)     */}
      {/* ================================================================ */}
      {vType === 'fire' && (
        <group>
          <mesh material={SHARED_VEH_MATS.darkTrim} position={[0, 0.56, 0]}>
            <boxGeometry args={[2.16, 0.24, 7.8]} />
          </mesh>
          {/* Main bright red body & crew cab */}
          <mesh material={SHARED_VEH_MATS.fireRed} position={[0, 1.72, 2.55]} castShadow receiveShadow>
            <boxGeometry args={[2.36, 2.24, 2.55]} />
          </mesh>
          <mesh material={SHARED_VEH_MATS.fireRed} position={[0, 1.80, -1.25]} castShadow receiveShadow>
            <boxGeometry args={[2.38, 2.38, 5.15]} />
          </mesh>
          {/* White horizontal safety stripe */}
          <mesh material={SHARED_VEH_MATS.pureWhite} position={[0, 1.18, 0]}>
            <boxGeometry args={[2.42, 0.22, 7.72]} />
          </mesh>
          {/* Side silver equipment roller-shutter compartments */}
          {[-2.6, -1.1, 0.4].map((sz) => (
            <mesh key={sz} material={SHARED_VEH_MATS.rollerShutter} position={[0, 1.56, sz]}>
              <boxGeometry args={[2.41, 1.05, 1.12]} />
            </mesh>
          ))}
          {/* Windshield & chrome front grille */}
          <mesh material={SHARED_VEH_MATS.glass} position={[0, 2.08, 3.85]}>
            <boxGeometry args={[2.12, 0.78, 0.08]} />
          </mesh>
          <mesh material={SHARED_VEH_MATS.chrome} position={[0, 1.12, 3.86]}>
            <boxGeometry args={[1.56, 0.58, 0.1]} />
          </mesh>
          {/* Roof aluminum extension ladder */}
          <group position={[0, 3.12, -1.0]}>
            <mesh material={SHARED_VEH_MATS.ladderSilver} position={[0.32, 0, 0]}>
              <boxGeometry args={[0.1, 0.14, 5.6]} />
            </mesh>
            <mesh material={SHARED_VEH_MATS.ladderSilver} position={[-0.32, 0, 0]}>
              <boxGeometry args={[0.1, 0.14, 5.6]} />
            </mesh>
            {[-2.4, -1.6, -0.8, 0, 0.8, 1.6, 2.4].map((lz) => (
              <mesh key={lz} material={SHARED_VEH_MATS.ladderSilver} position={[0, 0, lz]}>
                <boxGeometry args={[0.64, 0.08, 0.08]} />
              </mesh>
            ))}
          </group>
          {renderEmergencyBar(2.94, 3.25, 1.55)}
          <mesh ref={setHeadL} material={headMat} position={[0.88, 0.96, 3.88]}>
            <boxGeometry args={[0.32, 0.18, 0.1]} />
          </mesh>
          <mesh ref={setHeadR} material={headMat} position={[-0.88, 0.96, 3.88]}>
            <boxGeometry args={[0.32, 0.18, 0.1]} />
          </mesh>
          <mesh ref={setBrakeL} material={tailMat} position={[0.92, 0.96, -3.86]}>
            <boxGeometry args={[0.32, 0.24, 0.1]} />
          </mesh>
          <mesh ref={setBrakeR} material={tailMat} position={[-0.92, 0.96, -3.86]}>
            <boxGeometry args={[0.32, 0.24, 0.1]} />
          </mesh>
          <AlloyWheel x={1.12} y={0.48} z={2.65} scale={1.38} side={1} noWell wheelRef={regWheel} />
          <AlloyWheel x={-1.12} y={0.48} z={2.65} scale={1.38} side={-1} noWell wheelRef={regWheel} />
          <AlloyWheel x={1.12} y={0.48} z={-1.75} scale={1.38} side={1} noWell wheelRef={regWheel} />
          <AlloyWheel x={-1.12} y={0.48} z={-1.75} scale={1.38} side={-1} noWell wheelRef={regWheel} />
          <AlloyWheel x={1.12} y={0.48} z={-2.95} scale={1.38} side={1} noWell wheelRef={regWheel} />
          <AlloyWheel x={-1.12} y={0.48} z={-2.95} scale={1.38} side={-1} noWell wheelRef={regWheel} />
        </group>
      )}
    </group>
  );
};
