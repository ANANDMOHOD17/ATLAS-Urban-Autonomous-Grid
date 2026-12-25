import React, { useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { JUNCTION_COORDS } from '../../sim/traffic/LaneGraph';
import { BUILDING_COLLIDERS } from '../CityConfig';
import { ATLAS_ZONES, CCTVBox, useAtlasStore } from '../../store/atlasStore';
import { useEnvironmentStore } from '../../store/environmentStore';
import { computeDayNightState } from '../../environment/dayNight/dayNightCycle';
import { cctvBridge } from './cctvBridge';

const MINI_PHYS_W = 480;
const HD_PHYS_W = 960;

const CATEGORY_LABEL_MAP: Record<string, string> = {
  sedan: 'SEDAN',
  suv: 'SUV',
  hatchback: 'HATCHBACK',
  taxi: 'TAXI',
  motorbike: 'BIKE',
  van: 'VAN',
  truck: 'TRUCK',
  bus: 'BUS',
  ambulance: 'AMBULANCE',
  police: 'POLICE',
  fire: 'FIRE TRUCK',
};

const FALLBACK_LABEL_MAP: Record<string, string> = {
  SEDAN: 'SEDAN',
  SUV: 'SUV',
  TRUCK: 'TRUCK',
  BUS: 'BUS',
  EMG: 'EMERGENCY',
  VEH: 'VEHICLE',
  PED: 'PED',
};

/** Fixed roadside corner-mounted CCTV pole positions (strictly inside curb apron, clear of buildings & gantries) */
const JUNCTION_POLE_VIEWS: Record<string, { pos: [number, number, number]; look: [number, number, number] }> = {
  J1: { pos: [64 - 9.6, 10.6, -64 - 9.6], look: [65.5, 0.8, -62.5] }, // NW corner -> avoids South gantry & SE kiosk/tower
  J2: { pos: [-64 + 9.6, 10.6, -64 - 9.6], look: [-65.5, 0.8, -62.5] }, // NE corner -> frames J2 + Greenview Park
  J3: { pos: [64 + 9.6, 10.6, 64 + 9.6], look: [62.5, 0.8, 62.5] }, // SE corner -> avoids North gantry
  J4: { pos: [-64 - 9.6, 10.6, 64 + 9.6], look: [-62.5, 0.8, 62.5] }, // SW corner -> frames J4 + Hospital
};

// Configured 3D city viewpoints for every seeded camera across Zones A, B, C, and D
const SIM_CAM_VIEWPOINTS: Record<string, { pos: [number, number, number]; look: [number, number, number] }> = {
  // Primary Zone Cameras (matching junction poles — single source of truth)
  'CAM-A01': JUNCTION_POLE_VIEWS.J1,
  'CAM-B02': JUNCTION_POLE_VIEWS.J2,
  'CAM-C03': JUNCTION_POLE_VIEWS.J3,
  'CAM-D04': JUNCTION_POLE_VIEWS.J4,
  // Zone A – Downtown Hub
  'DEMO-A01': JUNCTION_POLE_VIEWS.J1,
  'DEMO-A02': { pos: [-20, 19, 20], look: [0, 8.0, 0] },
  'DEMO-A03': { pos: [74, 11.5, -54], look: [64, 1.2, -64] },
  // Zone B – Greenview Residential
  'DEMO-B02': JUNCTION_POLE_VIEWS.J2,
  'DEMO-B03': { pos: [-14, 15, -14], look: [-32, 2.0, -32] },
  'DEMO-B04': { pos: [-80, 17, -78], look: [-96, 2.0, -96] },
  // Zone C – Tech & Logistics
  'DEMO-C03': JUNCTION_POLE_VIEWS.J3,
  'DEMO-C04': { pos: [14, 18, 112], look: [32, 4.0, 96] },
  'DEMO-C05': { pos: [76, 16, 16], look: [96, 3.0, 32] },
  // Zone D – Medical & Civic
  'DEMO-D04': JUNCTION_POLE_VIEWS.J4,
  'DEMO-D05': { pos: [-72, 16, 56], look: [-96, 5.0, 32] },
  'DEMO-D06': { pos: [34, 16, 178], look: [0, 4.0, 152] },
};

/** Fast 3D segment-vs-AABB occlusion test so CCTV never draws boxes on vehicles hidden behind buildings */
function isOccludedByBuilding(camPos: THREE.Vector3, target: THREE.Vector3): boolean {
  const dx = target.x - camPos.x;
  const dy = target.y - camPos.y;
  const dz = target.z - camPos.z;
  for (let i = 0; i < BUILDING_COLLIDERS.length; i++) {
    const b = BUILDING_COLLIDERS[i];
    if (b.maxY < 2.8) continue;
    let tmin = 0.02;
    let tmax = 0.96;

    // X slab
    if (Math.abs(dx) < 1e-6) {
      if (camPos.x < b.minX || camPos.x > b.maxX) continue;
    } else {
      const o = 1 / dx;
      let t1 = (b.minX - camPos.x) * o;
      let t2 = (b.maxX - camPos.x) * o;
      if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
      tmin = Math.max(tmin, t1);
      tmax = Math.min(tmax, t2);
      if (tmin > tmax) continue;
    }

    // Z slab
    if (Math.abs(dz) < 1e-6) {
      if (camPos.z < b.minZ || camPos.z > b.maxZ) continue;
    } else {
      const o = 1 / dz;
      let t1 = (b.minZ - camPos.z) * o;
      let t2 = (b.maxZ - camPos.z) * o;
      if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
      tmin = Math.max(tmin, t1);
      tmax = Math.min(tmax, t2);
      if (tmin > tmax) continue;
    }

    // Y slab (0..maxY)
    if (Math.abs(dy) < 1e-6) {
      if (camPos.y < 0 || camPos.y > b.maxY) continue;
    } else {
      const o = 1 / dy;
      let t1 = (0 - camPos.y) * o;
      let t2 = (b.maxY - camPos.y) * o;
      if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
      tmin = Math.max(tmin, t1);
      tmax = Math.min(tmax, t2);
      if (tmin > tmax) continue;
    }

    return true;
  }
  return false;
}

function resolveViewpoint(camId: string, zoneId?: string | null): { pos: [number, number, number]; look: [number, number, number] } {
  const exact = SIM_CAM_VIEWPOINTS[camId.toUpperCase()];
  if (exact) return exact;
  const z = (zoneId || 'A').toUpperCase();
  if (z === 'B') return SIM_CAM_VIEWPOINTS['DEMO-B02'];
  if (z === 'C') return SIM_CAM_VIEWPOINTS['DEMO-C03'];
  if (z === 'D') return SIM_CAM_VIEWPOINTS['DEMO-D04'];
  return SIM_CAM_VIEWPOINTS['DEMO-A01'];
}

function pseudoConfidence(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0;
  return 93 + (Math.abs(h) % 7);
}

/**
 * High-Performance Multi-Zone Secondary 3D CCTV Camera Renderer
 * - Renders directly into a scissored bottom-left corner of the default framebuffer BEFORE R3F's main pass
 *   and copies via GPU-accelerated 2D `drawImage(gl.domElement, ...)` — ZERO `readRenderTargetPixels` stalls,
 *   ZERO JS pixel flip/gamma loops, automatic ACES Filmic tone mapping + sRGB, and reused shadow maps!
 */
export const CCTVFeedRenderer: React.FC = () => {
  const { gl, scene } = useThree();

  // Extended far plane (1050m) so the 760m sky dome renders crisply in Day CCTV instead of clipping black!
  const cctvCam = useMemo(() => new THREE.PerspectiveCamera(54, 16 / 9, 0.8, 1050), []);

  const lastRenderRef = useRef(0);
  const lastMultiRef = useRef(0);
  const multiCursorRef = useRef(0);
  const tmpProj = useMemo(() => new THREE.Vector3(), []);
  const prevClearColor = useMemo(() => new THREE.Color(), []);
  const drawSize = useMemo(() => new THREE.Vector2(), []);
  const prevViewport = useMemo(() => new THREE.Vector4(), []);
  const prevScissor = useMemo(() => new THREE.Vector4(), []);

  const captureToCanvases = (
    pos: [number, number, number],
    look: [number, number, number],
    useHd: boolean,
    targets: HTMLCanvasElement[],
    fogColor: THREE.Color
  ) => {
    gl.getDrawingBufferSize(drawSize);
    if (drawSize.x < 32 || drawSize.y < 18) return;

    const pr = gl.getPixelRatio() || 1;
    const desiredPhysW = Math.min(drawSize.x, useHd ? HD_PHYS_W : MINI_PHYS_W);
    const desiredPhysH = Math.min(drawSize.y, Math.round((desiredPhysW * 9) / 16));
    const finalPhysW = Math.max(16, Math.round((desiredPhysH * 16) / 9));
    const finalPhysH = Math.max(9, desiredPhysH);
    const cssW = finalPhysW / pr;
    const cssH = finalPhysH / pr;

    cctvCam.aspect = 16 / 9;
    cctvCam.position.set(pos[0], pos[1], pos[2]);
    cctvCam.lookAt(look[0], look[1], look[2]);
    cctvCam.updateMatrixWorld();

    const prevTarget = gl.getRenderTarget();
    gl.getClearColor(prevClearColor);
    const prevAlpha = gl.getClearAlpha();
    const prevShadowAuto = gl.shadowMap.autoUpdate;
    const prevScissorTest = gl.getScissorTest();
    gl.getViewport(prevViewport);
    gl.getScissor(prevScissor);

    try {
      gl.setRenderTarget(null);
      gl.shadowMap.autoUpdate = false; // Reuse main pass shadow map (eliminates double shadow rasterization!)
      gl.setScissorTest(true);
      gl.setViewport(0, 0, cssW, cssH);
      gl.setScissor(0, 0, cssW, cssH);
      gl.setClearColor(fogColor, 1);
      gl.clear(true, true, false);
      gl.render(scene, cctvCam);

      const srcY = drawSize.y - finalPhysH;
      for (const dest of targets) {
        const dCtx = dest.getContext('2d');
        if (!dCtx) continue;
        dCtx.imageSmoothingEnabled = true;
        dCtx.imageSmoothingQuality = useHd ? 'high' : 'medium';
        dCtx.drawImage(gl.domElement, 0, srcY, finalPhysW, finalPhysH, 0, 0, dest.width, dest.height);
      }
    } finally {
      gl.shadowMap.autoUpdate = prevShadowAuto;
      gl.setViewport(prevViewport.x / pr, prevViewport.y / pr, prevViewport.z / pr, prevViewport.w / pr);
      gl.setScissor(prevScissor.x / pr, prevScissor.y / pr, prevScissor.z / pr, prevScissor.w / pr);
      gl.setScissorTest(prevScissorTest);
      gl.setClearColor(prevClearColor, prevAlpha);
      gl.setRenderTarget(prevTarget);
    }
  };

  useFrame(({ clock }) => {
    if (typeof document !== 'undefined' && document.hidden) return;

    const now = clock.getElapsedTime();
    const env = useEnvironmentStore.getState();
    const dn = computeDayNightState(env.cityTimeHours);
    const q = env.resolvedQuality;
    const atlasState = useAtlasStore.getState();

    // 1. Primary left-panel / Theater View camera (skip when left panel collapsed & Theater closed!)
    const small = atlasState.leftPanelOpen ? cctvBridge.smallCanvas : null;
    const large = cctvBridge.largeCanvas;
    const primaryInterval = large
      ? q === 'low'
        ? 0.38
        : 0.22
      : q === 'low'
        ? 0.95
        : q === 'medium'
          ? 0.52
          : 0.28;
    if ((small || large) && now - lastRenderRef.current >= primaryInterval) {
      lastRenderRef.current = now;
      const t0 = performance.now();
      const meta = ATLAS_ZONES[atlasState.selectedZone];
      const jCoord = JUNCTION_COORDS[meta.junctionId];
      const vp = JUNCTION_POLE_VIEWS[meta.junctionId] ?? {
        pos: [jCoord.x - 9.6, 10.6, jCoord.z - 9.6] as [number, number, number],
        look: [jCoord.x + 1.5, 0.8, jCoord.z + 1.5] as [number, number, number],
      };
      const dests = [small, large].filter((c): c is HTMLCanvasElement => Boolean(c));

      captureToCanvases(vp.pos, vp.look, Boolean(large) && q !== 'low', dests, dn.fogColor);

      const boxes: CCTVBox[] = [];
      for (let i = 0; i < cctvBridge.vehicles.length; i++) {
        const obj = cctvBridge.vehicles[i];
        const dist = obj.position.distanceTo(cctvCam.position);
        if (dist > 64 || dist < 4.5) continue;
        tmpProj.copy(obj.position);
        tmpProj.y += 1.25;
        // Skip vehicles hidden behind any building wall/roof
        if (isOccludedByBuilding(cctvCam.position, tmpProj)) continue;
        tmpProj.project(cctvCam);
        if (tmpProj.z < -1 || tmpProj.z > 1) continue;
        const sx = (tmpProj.x + 1) * 0.5;
        const sy = (1 - tmpProj.y) * 0.5;
        if (sx < 0.05 || sx > 0.95 || sy < 0.08 || sy > 0.92) continue;
        const scale = Math.max(0.45, Math.min(1.5, 32 / dist));
        const bw = 0.082 * scale;
        const bh = 0.092 * scale;
        const baseLbl =
          (obj.category ? CATEGORY_LABEL_MAP[obj.category] : undefined) ??
          FALLBACK_LABEL_MAP[obj.label] ??
          'VEHICLE';
        boxes.push({
          id: obj.id,
          label: `${baseLbl} ${pseudoConfidence(obj.id)}%`,
          x: Math.max(0, sx - bw / 2),
          y: Math.max(0, sy - bh / 2),
          w: bw,
          h: bh,
        });
        if (boxes.length >= 8) break;
      }
      const latencyMs = Math.max(0.8, Number((performance.now() - t0).toFixed(1)));
      atlasState.setCctvTelemetry(latencyMs, boxes);
    }

    // 2. Concurrent Multi-Zone Camera Feeds (1 camera per tick)
    const multiInterval = q === 'low' ? 1.1 : q === 'medium' ? 0.55 : 0.32;
    if (cctvBridge.multiCanvases.size > 0 && now - lastMultiRef.current >= multiInterval) {
      lastMultiRef.current = now;
      const entries = Array.from(cctvBridge.multiCanvases.entries());
      const idx = multiCursorRef.current % entries.length;
      const [camId, reg] = entries[idx];
      const vp = resolveViewpoint(camId, reg.zoneId);
      captureToCanvases(vp.pos, vp.look, false, [reg.canvas], dn.fogColor);
      multiCursorRef.current = (idx + 1) % entries.length;
    }
  });

  return null;
};
