import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import * as THREE from 'three';
import {
  BUILDING_COLLIDERS,
  CAMERA_PRESETS,
  getBlock,
} from '../city/CityConfig';
import { useCityStore } from '../store/useCityStore';
import { clamp } from '../utils/seededRandom';
import { useEventStore } from '../store/eventStore';
import { ambulanceWorldPos } from '../city/events/Step5EventsLayer';
import { accidentBridge } from '../sim/accident/accidentBridge';

const CAMERA_RADIUS = 0.72;
const WORLD_MIN_X = -240;
const WORLD_MAX_X = 240;
const WORLD_MIN_Z = -230;
const WORLD_MAX_Z = 235;

/**
 * Resolves solid building & landmark collisions smoothly along X and Z independently
 * so the camera stays outside buildings and the Greenview fountain rim.
 */
function resolveHorizontalCollisions(
  pos: THREE.Vector3,
  prevX: number,
  prevZ: number
): void {
  const park = getBlock(1, 1);

  // 1. Central Fountain Rim in Greenview Park (radius 5.7 + buffer)
  const fdx = pos.x - park.centerX;
  const fdz = pos.z - park.centerZ;
  const fDist = Math.hypot(fdx, fdz);
  const fMinR = 6.15;
  if (pos.y < 6.5 && fDist < fMinR) {
    if (fDist > 0.001) {
      pos.x = park.centerX + (fdx / fDist) * fMinR;
      pos.z = park.centerZ + (fdz / fDist) * fMinR;
    } else {
      pos.x = park.centerX + fMinR;
    }
  }

  // 2. Building AABB Colliders (sliding axis-separated pushout)
  for (let i = 0; i < BUILDING_COLLIDERS.length; i++) {
    const c = BUILDING_COLLIDERS[i];
    if (c.maxY <= 0.1 || pos.y >= c.maxY + 0.35) continue;

    const minX = c.minX - CAMERA_RADIUS;
    const maxX = c.maxX + CAMERA_RADIUS;
    const minZ = c.minZ - CAMERA_RADIUS;
    const maxZ = c.maxZ + CAMERA_RADIUS;

    if (pos.x > minX && pos.x < maxX && pos.z > minZ && pos.z < maxZ) {
      const wasOutsideX = prevX <= minX || prevX >= maxX;
      const wasOutsideZ = prevZ <= minZ || prevZ >= maxZ;

      const dLeft = Math.abs(pos.x - minX);
      const dRight = Math.abs(maxX - pos.x);
      const dFront = Math.abs(pos.z - minZ);
      const dBack = Math.abs(maxZ - pos.z);

      if (wasOutsideX && !wasOutsideZ) {
        pos.x = dLeft < dRight ? minX - 0.02 : maxX + 0.02;
      } else if (wasOutsideZ && !wasOutsideX) {
        pos.z = dFront < dBack ? minZ - 0.02 : maxZ + 0.02;
      } else {
        const m = Math.min(dLeft, dRight, dFront, dBack);
        if (m === dLeft) pos.x = minX - 0.02;
        else if (m === dRight) pos.x = maxX + 0.02;
        else if (m === dFront) pos.z = minZ - 0.02;
        else pos.z = maxZ + 0.02;
      }
    }
  }

  pos.x = clamp(pos.x, WORLD_MIN_X, WORLD_MAX_X);
  pos.z = clamp(pos.z, WORLD_MIN_Z, WORLD_MAX_Z);
}

export const CameraController: React.FC = () => {
  const { camera } = useThree();
  const controlsRef = useRef<OrbitControlsImpl>(null);

  const activePreset = useCityStore((s) => s.activePreset);
  const transitionTrigger = useCityStore((s) => s.transitionTrigger);
  const cameraMode = useCityStore((s) => s.cameraMode);
  const cinematicActive = useCityStore((s) => s.cinematicActive);
  const resetCameraToOverview = useCityStore((s) => s.resetCameraToOverview);
  const followAmbulance = useEventStore((s) => s.ambulance.active && s.ambulance.followCamera);
  const toggleFollowAmbulance = useEventStore((s) => s.toggleFollowAmbulance);
  const followAccident = useEventStore((s) => s.accident.active && s.accident.followCamera);
  const setAccidentFollowCamera = useEventStore((s) => s.setAccidentFollowCamera);
  const selectedObject = useEventStore((s) => s.selectedObject);

  const transitioningRef = useRef(false);
  const initialFramedRef = useRef(false);
  const lastSelectedIdRef = useRef<string | null>(null);
  const goalPos = useRef(new THREE.Vector3(...CAMERA_PRESETS[0].position));
  const goalTarget = useRef(new THREE.Vector3(...CAMERA_PRESETS[0].target));
  const flyProgressRef = useRef(0);

  // Cinematic auto-flythrough splines
  const { posCurve, lookCurve } = useMemo(() => {
    const posPoints = [
      new THREE.Vector3(-168, 128, 204),
      new THREE.Vector3(-108, 44, 52),
      new THREE.Vector3(-42, 22, 24),
      new THREE.Vector3(38, 28, 28),
      new THREE.Vector3(64, 48, -14),
      new THREE.Vector3(12, 42, -32),
      new THREE.Vector3(-8, 36, -6),
      new THREE.Vector3(-48, 30, 8),
      new THREE.Vector3(-46, 26, 76),
      new THREE.Vector3(-2, 30, 118),
      new THREE.Vector3(44, 28, 148),
      new THREE.Vector3(82, 34, 198),
      new THREE.Vector3(18, 52, 228),
    ];

    const lookPoints = [
      new THREE.Vector3(8, 10, 10),
      new THREE.Vector3(-6, 12, 0),
      new THREE.Vector3(4, 12, 0),
      new THREE.Vector3(56, 26, -48),
      new THREE.Vector3(64, 28, -64),
      new THREE.Vector3(42, 30, -52),
      new THREE.Vector3(-32, 4, -32),
      new THREE.Vector3(-36, 4, -24),
      new THREE.Vector3(-96, 11, 32),
      new THREE.Vector3(32, 10, 96),
      new THREE.Vector3(24, 9, 104),
      new THREE.Vector3(0, 7, 154),
      new THREE.Vector3(0, 12, 80),
    ];

    return {
      posCurve: new THREE.CatmullRomCurve3(posPoints, true, 'catmullrom', 0.45),
      lookCurve: new THREE.CatmullRomCurve3(lookPoints, true, 'catmullrom', 0.45),
    };
  }, []);

  // Sync camera pose when user switches preset (snap immediately on very first mount)
  useEffect(() => {
    if (cameraMode === 'flythrough' || cinematicActive) {
      transitioningRef.current = false;
      return;
    }
    const preset = CAMERA_PRESETS.find((p) => p.id === activePreset) ?? CAMERA_PRESETS[0];
    goalPos.current.set(...preset.position);
    goalTarget.current.set(...preset.target);
    if (!initialFramedRef.current) {
      initialFramedRef.current = true;
      camera.position.copy(goalPos.current);
      if (controlsRef.current) {
        controlsRef.current.target.copy(goalTarget.current);
        controlsRef.current.update();
      } else {
        camera.lookAt(goalTarget.current);
      }
      transitioningRef.current = false;
      return;
    }
    transitioningRef.current = true;
  }, [activePreset, transitionTrigger, cameraMode, cinematicActive, camera]);

  // Smoothly fly camera to any clicked place (park, hospital, building, junction)
  useEffect(() => {
    if (!selectedObject) {
      lastSelectedIdRef.current = null;
      return;
    }
    if (selectedObject.id === lastSelectedIdRef.current || cinematicActive) return;
    lastSelectedIdRef.current = selectedObject.id;
    const [sx, sy, sz] = selectedObject.position;
    const focusY = Math.max(2.5, (selectedObject.height ?? sy) * 0.45);
    const dist = Math.max(30, Math.min(58, (selectedObject.height ?? 16) * 1.45 + 20));
    goalTarget.current.set(sx, focusY, sz);
    goalPos.current.set(sx - dist * 0.55, focusY + dist * 0.58, sz + dist * 0.78);
    transitioningRef.current = true;
  }, [selectedObject, cinematicActive]);

  // R shortcut resets camera back to the default City Overview
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key.toLowerCase() === 'r' && !e.ctrlKey && !e.metaKey) {
        resetCameraToOverview();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [resetCameraToOverview]);

  useEffect(() => {
    const ctrl = controlsRef.current;
    if (!ctrl) return;
    const onStart = () => {
      transitioningRef.current = false;
      if (useEventStore.getState().ambulance.followCamera) {
        toggleFollowAmbulance();
      }
      if (useEventStore.getState().accident.followCamera) {
        setAccidentFollowCamera(false);
      }
    };
    ctrl.addEventListener('start', onStart);
    return () => ctrl.removeEventListener('start', onStart);
  }, [toggleFollowAmbulance, setAccidentFollowCamera]);

  const tmpPos = useMemo(() => new THREE.Vector3(), []);
  const tmpLook = useMemo(() => new THREE.Vector3(), []);

  useFrame((_, rawDelta) => {
    const delta = Math.min(rawDelta, 0.05);
    const ctrl = controlsRef.current;

    if (followAmbulance && ctrl) {
      tmpPos.set(ambulanceWorldPos.x - 20, 18, ambulanceWorldPos.z + 24);
      camera.position.lerp(tmpPos, 1 - Math.exp(-delta * 4.0));
      ctrl.target.lerp(ambulanceWorldPos, 1 - Math.exp(-delta * 5.0));
      ctrl.update();
      return;
    }

    if (followAccident && ctrl) {
      tmpPos.copy(accidentBridge.cameraFocusPos).add(accidentBridge.cameraOffset);
      camera.position.lerp(tmpPos, 1 - Math.exp(-delta * 3.6));
      ctrl.target.lerp(accidentBridge.cameraFocusPos, 1 - Math.exp(-delta * 4.6));
      ctrl.update();
      return;
    }

    if (cameraMode === 'flythrough' || cinematicActive) {
      flyProgressRef.current = (flyProgressRef.current + delta * 0.0185) % 1;
      const t = flyProgressRef.current;
      posCurve.getPointAt(t, tmpPos);
      lookCurve.getPointAt(t, tmpLook);
      camera.position.lerp(tmpPos, 1 - Math.exp(-delta * 4.5));
      if (ctrl) {
        ctrl.target.lerp(tmpLook, 1 - Math.exp(-delta * 4.5));
        ctrl.update();
      } else {
        camera.lookAt(tmpLook);
      }
      return;
    }

    if (transitioningRef.current && ctrl) {
      const k = 1 - Math.exp(-delta * 4.5);
      camera.position.lerp(goalPos.current, k);
      ctrl.target.lerp(goalTarget.current, k);
      ctrl.update();
      if (
        camera.position.distanceTo(goalPos.current) < 0.35 &&
        ctrl.target.distanceTo(goalTarget.current) < 0.25
      ) {
        camera.position.copy(goalPos.current);
        ctrl.target.copy(goalTarget.current);
        ctrl.update();
        transitioningRef.current = false;
      }
    }

    if (camera.position.y < 1.5) camera.position.y = 1.5;
    camera.position.x = clamp(camera.position.x, WORLD_MIN_X, WORLD_MAX_X);
    camera.position.z = clamp(camera.position.z, WORLD_MIN_Z, WORLD_MAX_Z);
    resolveHorizontalCollisions(camera.position, camera.position.x, camera.position.z);
  });

  return (
    <OrbitControls
      ref={controlsRef}
      makeDefault
      enableDamping
      dampingFactor={0.055}
      enablePan
      enableZoom
      enableRotate
      enabled={cameraMode === 'free' && !cinematicActive}
      minDistance={2.5}
      maxDistance={320}
      minPolarAngle={0.05}
      maxPolarAngle={Math.PI / 2 - 0.04}
      target={CAMERA_PRESETS[0].target}
    />
  );
};
