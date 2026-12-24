import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import * as THREE from 'three';
import {
  BUILDING_COLLIDERS,
  CAMERA_PRESETS,
  EW_ROADS,
  NS_ROADS,
  getBlock,
} from '../city/CityConfig';
import {
  explorationJoystickInput,
  useCityStore,
} from '../store/useCityStore';
import { clamp } from '../utils/seededRandom';
import { useEventStore } from '../store/eventStore';
import { ambulanceWorldPos } from '../city/events/Step5EventsLayer';
import { getDeterministicGroundY } from '../vegetation/groundPlacement';
import { getCityLaneRoutes, type LaneRoute } from '../sim/traffic/LaneGraph';

const EYE_HEIGHT = 1.78;
const CAMERA_RADIUS = 0.72;
const WORLD_MIN_X = -240;
const WORLD_MAX_X = 240;
const WORLD_MIN_Z = -230;
const WORLD_MAX_Z = 235;

/**
 * Resolves solid building & landmark collisions smoothly along X and Z independently
 * so the user slides cleanly along walls, pillars, and the Greenview fountain rim.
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
      // Check which axis penetrated from previous frame for jitter-free wall sliding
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

/**
 * Find closest point + progress `t` along a LaneRoute
 */
function findNearestRouteMatch(
  pos: THREE.Vector3,
  routes: LaneRoute[]
): { route: LaneRoute; t: number; dist: number } {
  let bestRoute = routes[0];
  let bestT = 0;
  let bestDist = Infinity;
  const p = new THREE.Vector3();

  for (const r of routes) {
    const samples = 80;
    for (let i = 0; i < samples; i++) {
      const t = i / samples;
      r.curve.getPointAt(t, p);
      const d = Math.hypot(p.x - pos.x, p.z - pos.z) + Math.abs(p.y - (pos.y - 2.2)) * 0.35;
      if (d < bestDist) {
        bestDist = d;
        bestRoute = r;
        bestT = t;
      }
    }
  }
  return { route: bestRoute, t: bestT, dist: bestDist };
}

/**
 * Identify human-readable current road/district name for street & follow-road HUD
 */
function describeLocation(x: number, z: number): string {
  for (const r of NS_ROADS) {
    if (Math.abs(x - r.coord) <= r.width / 2 + r.sidewalk) return r.name;
  }
  for (const r of EW_ROADS) {
    if (Math.abs(z - r.coord) <= r.width / 2 + r.sidewalk) return r.name;
  }
  const park = getBlock(1, 1);
  if (x >= park.minX && x <= park.maxX && z >= park.minZ && z <= park.maxZ) {
    return 'Greenview Central Park';
  }
  if (z >= 136 && z <= 188 && Math.abs(x) <= 75) return 'Central Railway Station';
  if (x >= 0 && z < 0) return 'Zone A · Downtown Hub';
  if (x < 0 && z < 0) return 'Zone B · Greenview Residential';
  if (x >= 0 && z >= 0) return 'Zone C · Tech & Logistics';
  return 'Zone D · Medical & Civic';
}

export const CameraController: React.FC = () => {
  const { camera, gl } = useThree();
  const controlsRef = useRef<OrbitControlsImpl>(null);

  const activePreset = useCityStore((s) => s.activePreset);
  const transitionTrigger = useCityStore((s) => s.transitionTrigger);
  const cameraMode = useCityStore((s) => s.cameraMode);
  const explorationMode = useCityStore((s) => s.explorationMode);
  const cinematicActive = useCityStore((s) => s.cinematicActive);
  const cycleExplorationMode = useCityStore((s) => s.cycleExplorationMode);
  const resetCameraToOverview = useCityStore((s) => s.resetCameraToOverview);
  const setCurrentRoadLabel = useCityStore((s) => s.setCurrentRoadLabel);
  const followAmbulance = useEventStore((s) => s.ambulance.active && s.ambulance.followCamera);
  const toggleFollowAmbulance = useEventStore((s) => s.toggleFollowAmbulance);

  const transitioningRef = useRef(false);
  const prevModeRef = useRef(explorationMode);
  const initialFramedRef = useRef(false);
  const goalPos = useRef(new THREE.Vector3(...CAMERA_PRESETS[0].position));
  const goalTarget = useRef(new THREE.Vector3(...CAMERA_PRESETS[0].target));
  const flyProgressRef = useRef(0);

  // Free-Roam / Street-Level / Follow-Road persistent camera state
  const keysRef = useRef<Set<string>>(new Set());
  const yawRef = useRef(0);
  const pitchRef = useRef(-0.08);
  const dragLookingRef = useRef(false);
  const lastPointerRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const followStateRef = useRef<{ route: LaneRoute | null; t: number; switchCooldown: number }>({
    route: null,
    t: 0,
    switchCooldown: 0,
  });
  const lastLabelUpdateRef = useRef(0);

  const routes = useMemo(() => getCityLaneRoutes(), []);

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

  // Sync camera pose when user switches preset (snap immediately on very first mount — zero wrong startup frame!)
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

  // Initialize yaw/pitch & safe ground placement whenever switching exploration modes
  useEffect(() => {
    transitioningRef.current = false;
    const dir = new THREE.Vector3();
    camera.getWorldDirection(dir);
    yawRef.current = Math.atan2(-dir.x, -dir.z);
    pitchRef.current = THREE.MathUtils.clamp(Math.asin(THREE.MathUtils.clamp(dir.y, -0.95, 0.95)), -1.1, 0.95);

    if (explorationMode === 'street') {
      // Bring camera down smoothly to street level if coming from high aerial view
      if (camera.position.y > 22) {
        camera.position.set(64, EYE_HEIGHT + getDeterministicGroundY(64, -42), -42);
        yawRef.current = 0; // Look north down Downtown J1 avenue
        pitchRef.current = 0.02;
      } else {
        const gy = getDeterministicGroundY(camera.position.x, camera.position.z);
        camera.position.y = gy + EYE_HEIGHT;
      }
      resolveHorizontalCollisions(camera.position, camera.position.x, camera.position.z);
    } else if (explorationMode === 'freeroam') {
      if (camera.position.y > 85) {
        camera.position.set(36, 14, 24);
        pitchRef.current = -0.15;
      }
      resolveHorizontalCollisions(camera.position, camera.position.x, camera.position.z);
    } else if (explorationMode === 'follow-road') {
      const match = findNearestRouteMatch(camera.position, routes);
      followStateRef.current.route = match.route;
      followStateRef.current.t = match.t;
      const pt = match.route.curve.getPointAt(match.t);
      const tan = match.route.curve.getTangentAt(match.t);
      camera.position.set(pt.x, pt.y + 2.35, pt.z);
      yawRef.current = Math.atan2(-tan.x, -tan.z);
      pitchRef.current = -0.05;
      setCurrentRoadLabel(match.route.label);
    } else if (explorationMode === 'overview' && prevModeRef.current !== 'overview' && controlsRef.current) {
      // Only compute look-ahead target when returning FROM freeroam/street/follow-road — NEVER on initial page mount!
      const target = camera.position.clone().addScaledVector(dir, Math.min(48, Math.max(18, camera.position.y * 0.9)));
      target.y = Math.max(0.5, Math.min(target.y, 24));
      controlsRef.current.target.copy(target);
      controlsRef.current.update();
    }
    prevModeRef.current = explorationMode;
  }, [explorationMode, camera, routes, setCurrentRoadLabel]);

  // Global keyboard & pointer listeners for WASD + Arrows + Drag Look + Wheel + Shortcuts (C / R)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      const k = e.key.toLowerCase();
      keysRef.current.add(k);

      if (k === 'c' && !e.ctrlKey && !e.metaKey) {
        cycleExplorationMode();
      } else if (k === 'r' && !e.ctrlKey && !e.metaKey) {
        resetCameraToOverview();
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      keysRef.current.delete(e.key.toLowerCase());
    };

    const clearKeys = () => keysRef.current.clear();

    const dom = gl.domElement;

    const onPointerDown = (e: PointerEvent) => {
      const mode = useCityStore.getState().explorationMode;
      if (mode === 'overview') return;
      dragLookingRef.current = true;
      lastPointerRef.current = { x: e.clientX, y: e.clientY };
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!dragLookingRef.current) return;
      const dx = e.clientX - lastPointerRef.current.x;
      const dy = e.clientY - lastPointerRef.current.y;
      lastPointerRef.current = { x: e.clientX, y: e.clientY };
      const sensitivity = 0.0042;
      yawRef.current -= dx * sensitivity;
      pitchRef.current = THREE.MathUtils.clamp(pitchRef.current - dy * sensitivity, -1.2, 1.05);
    };

    const onPointerUp = () => {
      dragLookingRef.current = false;
    };

    const onWheel = (e: WheelEvent) => {
      const state = useCityStore.getState();
      if (state.explorationMode === 'overview' || state.cinematicActive || state.cameraMode !== 'free') return;
      const step = -Math.sign(e.deltaY) * 2.4;
      if (state.explorationMode === 'follow-road' && followStateRef.current.route) {
        const r = followStateRef.current.route;
        followStateRef.current.t = ((followStateRef.current.t + step / r.length) % 1 + 1) % 1;
        return;
      }
      const fwd = new THREE.Vector3();
      camera.getWorldDirection(fwd);
      if (state.explorationMode === 'street') fwd.y = 0;
      fwd.normalize();
      const prevX = camera.position.x;
      const prevZ = camera.position.z;
      camera.position.addScaledVector(fwd, step);
      resolveHorizontalCollisions(camera.position, prevX, prevZ);
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', clearKeys);
    dom.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    dom.addEventListener('wheel', onWheel, { passive: true });

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', clearKeys);
      dom.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      dom.removeEventListener('wheel', onWheel);
    };
  }, [gl, camera, cycleExplorationMode, resetCameraToOverview]);

  useEffect(() => {
    const ctrl = controlsRef.current;
    if (!ctrl) return;
    const onStart = () => {
      transitioningRef.current = false;
      if (useEventStore.getState().ambulance.followCamera) {
        toggleFollowAmbulance();
      }
    };
    ctrl.addEventListener('start', onStart);
    return () => ctrl.removeEventListener('start', onStart);
  }, [toggleFollowAmbulance]);

  const tmpPos = useMemo(() => new THREE.Vector3(), []);
  const tmpLook = useMemo(() => new THREE.Vector3(), []);
  const tmpEuler = useMemo(() => new THREE.Euler(0, 0, 0, 'YXZ'), []);
  const fwdVec = useMemo(() => new THREE.Vector3(), []);
  const rightVec = useMemo(() => new THREE.Vector3(), []);

  useFrame(({ clock }, rawDelta) => {
    const delta = Math.min(rawDelta, 0.05);
    const ctrl = controlsRef.current;
    const keys = keysRef.current;

    if (followAmbulance && ctrl) {
      tmpPos.set(ambulanceWorldPos.x - 20, 18, ambulanceWorldPos.z + 24);
      camera.position.lerp(tmpPos, 1 - Math.exp(-delta * 4.0));
      ctrl.target.lerp(ambulanceWorldPos, 1 - Math.exp(-delta * 5.0));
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

    // Gather unified keyboard + mobile joystick inputs
    const keyFwd =
      (keys.has('w') || keys.has('arrowup') ? 1 : 0) -
      (keys.has('s') || keys.has('arrowdown') ? 1 : 0);
    const keyRight =
      (keys.has('d') || keys.has('arrowright') ? 1 : 0) -
      (keys.has('a') || keys.has('arrowleft') ? 1 : 0);
    const keyUp =
      (keys.has(' ') || keys.has('e') ? 1 : 0) -
      (keys.has('q') || keys.has('control') ? 1 : 0);

    const moveFwd = clamp(keyFwd + explorationJoystickInput.moveY, -1, 1);
    const moveRight = clamp(keyRight + explorationJoystickInput.moveX, -1, 1);
    const moveUp = clamp(keyUp + explorationJoystickInput.vertical, -1, 1);
    const sprint = keys.has('shift') ? 2.15 : 1.0;

    // ------------------------------------------------------------------------
    // MODE 1: CITY OVERVIEW (OrbitControls + smooth WASD ground panning)
    // ------------------------------------------------------------------------
    if (explorationMode === 'overview') {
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
      } else if (ctrl && (Math.abs(moveFwd) > 0.05 || Math.abs(moveRight) > 0.05 || Math.abs(moveUp) > 0.05)) {
        transitioningRef.current = false;
        const speed = 38 * sprint * delta;
        camera.getWorldDirection(fwdVec);
        fwdVec.y = 0;
        fwdVec.normalize();
        rightVec.crossVectors(fwdVec, camera.up).normalize();
        const prevX = camera.position.x;
        const prevZ = camera.position.z;
        tmpPos
          .set(0, 0, 0)
          .addScaledVector(fwdVec, moveFwd * speed)
          .addScaledVector(rightVec, moveRight * speed);
        camera.position.add(tmpPos);
        camera.position.y = clamp(camera.position.y + moveUp * speed * 0.75, 1.5, 220);
        ctrl.target.add(tmpPos);
        resolveHorizontalCollisions(camera.position, prevX, prevZ);
        ctrl.update();
      }

      if (camera.position.y < 1.5) camera.position.y = 1.5;
      camera.position.x = clamp(camera.position.x, WORLD_MIN_X, WORLD_MAX_X);
      camera.position.z = clamp(camera.position.z, WORLD_MIN_Z, WORLD_MAX_Z);
      resolveHorizontalCollisions(camera.position, camera.position.x, camera.position.z);
      return;
    }

    // ------------------------------------------------------------------------
    // MODE 2 & 3: FREE-ROAM & STREET-LEVEL EXPLORATION
    // ------------------------------------------------------------------------
    if (explorationMode === 'freeroam' || explorationMode === 'street') {
      tmpEuler.set(pitchRef.current, yawRef.current, 0, 'YXZ');
      camera.quaternion.setFromEuler(tmpEuler);

      // Compute movement basis along yaw direction
      fwdVec.set(-Math.sin(yawRef.current), 0, -Math.cos(yawRef.current)).normalize();
      rightVec.set(Math.cos(yawRef.current), 0, -Math.sin(yawRef.current)).normalize();

      const baseSpeed = explorationMode === 'street' ? 11.5 : 24.0;
      const spd = baseSpeed * sprint * delta;

      const prevX = camera.position.x;
      const prevZ = camera.position.z;

      if (Math.abs(moveFwd) > 0.03) {
        if (explorationMode === 'freeroam') {
          // Include subtle pitch contribution when flying upward/downward
          const fullFwd = new THREE.Vector3(0, 0, -1).applyEuler(tmpEuler);
          camera.position.addScaledVector(fullFwd, moveFwd * spd);
        } else {
          camera.position.addScaledVector(fwdVec, moveFwd * spd);
        }
      }
      if (Math.abs(moveRight) > 0.03) {
        camera.position.addScaledVector(rightVec, moveRight * spd);
      }

      resolveHorizontalCollisions(camera.position, prevX, prevZ);

      const groundY = getDeterministicGroundY(camera.position.x, camera.position.z);
      if (explorationMode === 'street') {
        const targetY = groundY + EYE_HEIGHT;
        camera.position.y = THREE.MathUtils.lerp(camera.position.y, targetY, 1 - Math.exp(-delta * 14));
      } else {
        camera.position.y = clamp(
          camera.position.y + moveUp * spd * 0.85,
          groundY + 1.05,
          185
        );
      }

      if (clock.getElapsedTime() - lastLabelUpdateRef.current > 0.35) {
        lastLabelUpdateRef.current = clock.getElapsedTime();
        setCurrentRoadLabel(describeLocation(camera.position.x, camera.position.z));
      }
      return;
    }

    // ------------------------------------------------------------------------
    // MODE 4: FOLLOW-ROAD (Drive/glide along connected routes & switch at turns!)
    // ------------------------------------------------------------------------
    if (explorationMode === 'follow-road') {
      const fs = followStateRef.current;
      if (!fs.route) {
        const m = findNearestRouteMatch(camera.position, routes);
        fs.route = m.route;
        fs.t = m.t;
      }
      const route = fs.route;

      if (fs.switchCooldown > 0) fs.switchCooldown -= delta;

      // Advance along road spine with W/S or Up/Down (or gentle cruise if idle and joystick unused)
      const driveDir = Math.abs(moveFwd) > 0.04 ? moveFwd : 0;
      const roadSpeed = 20 * sprint;
      if (driveDir !== 0) {
        const dt = (driveDir * roadSpeed * delta) / route.length;
        if (route.closed) {
          fs.t = ((fs.t + dt) % 1 + 1) % 1;
        } else {
          fs.t = clamp(fs.t + dt, 0.01, 0.99);
        }
      }

      // Allow Left/Right (A/D or Arrow) to smoothly switch onto an intersecting road/loop/flyover!
      if (Math.abs(moveRight) > 0.45 && fs.switchCooldown <= 0) {
        route.curve.getPointAt(fs.t, tmpPos);
        route.curve.getTangentAt(fs.t, fwdVec);
        let bestAlt: LaneRoute | null = null;
        let bestAltT = 0;
        let bestScore = Infinity;

        for (const cand of routes) {
          if (cand.id === route.id) continue;
          const samples = 64;
          for (let i = 0; i < samples; i++) {
            const ct = i / samples;
            cand.curve.getPointAt(ct, tmpLook);
            const dist = Math.hypot(tmpLook.x - tmpPos.x, tmpLook.z - tmpPos.z);
            if (dist < 14) {
              const candTan = cand.curve.getTangentAt(ct);
              // Prefer route heading in the requested left/right direction
              const crossY = fwdVec.x * candTan.z - fwdVec.z * candTan.x;
              const matchesTurn = moveRight > 0 ? crossY > 0.15 : crossY < -0.15;
              const score = dist + (matchesTurn ? 0 : 10) + Math.abs(tmpLook.y - tmpPos.y) * 0.5;
              if (score < bestScore) {
                bestScore = score;
                bestAlt = cand;
                bestAltT = ct;
              }
            }
          }
        }

        if (bestAlt && bestScore < 18) {
          fs.route = bestAlt;
          fs.t = bestAltT;
          fs.switchCooldown = 0.75;
          setCurrentRoadLabel(bestAlt.label);
        } else {
          // Allow small yaw glance left/right if not at a junction
          yawRef.current -= moveRight * 1.4 * delta;
        }
      }

      // Position camera cleanly above active road surface & orient forward along tangent + user glance
      const activeR = fs.route;
      activeR.curve.getPointAt(fs.t, tmpPos);
      activeR.curve.getTangentAt(fs.t, fwdVec);
      const targetCamPos = tmpPos.clone().add(new THREE.Vector3(0, 2.35, 0));
      camera.position.lerp(targetCamPos, 1 - Math.exp(-delta * 10));

      const roadYaw = Math.atan2(-fwdVec.x, -fwdVec.z);
      if (!dragLookingRef.current && Math.abs(moveRight) <= 0.1) {
        // Gently align view toward road direction while preserving manual look offset
        const diff = Math.atan2(Math.sin(roadYaw - yawRef.current), Math.cos(roadYaw - yawRef.current));
        yawRef.current += diff * Math.min(1, delta * 3.5);
      }

      tmpEuler.set(pitchRef.current, yawRef.current, 0, 'YXZ');
      camera.quaternion.setFromEuler(tmpEuler);

      if (clock.getElapsedTime() - lastLabelUpdateRef.current > 0.35) {
        lastLabelUpdateRef.current = clock.getElapsedTime();
        setCurrentRoadLabel(activeR.label);
      }
    }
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
      enabled={cameraMode === 'free' && explorationMode === 'overview' && !cinematicActive}
      minDistance={2.5}
      maxDistance={320}
      minPolarAngle={0.05}
      maxPolarAngle={Math.PI / 2 - 0.04}
      target={CAMERA_PRESETS[0].target}
    />
  );
};
