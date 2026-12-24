import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { JUNCTION_COORDS } from '../../sim/traffic/LaneGraph';
import { ATLAS_ZONES, CCTVBox, useAtlasStore } from '../../store/atlasStore';
import { useEnvironmentStore } from '../../store/environmentStore';
import { computeDayNightState } from '../../environment/dayNight/dayNightCycle';
import { cctvBridge } from './cctvBridge';

const MINI_W = 640;
const MINI_H = 360;
const HD_W = 1280;
const HD_H = 720;

const CLASS_LABEL_MAP: Record<string, string> = {
  SEDAN: 'SEDAN',
  SUV: 'SUV',
  TRUCK: 'TRUCK',
  BUS: 'BUS',
  EMG: 'AMBULANCE',
  VEH: 'SEDAN',
  PED: 'PED',
};

// Configured 3D city viewpoints for every seeded camera across Zones A, B, C, and D
const SIM_CAM_VIEWPOINTS: Record<string, { pos: [number, number, number]; look: [number, number, number] }> = {
  // Zone A – Downtown Hub
  'DEMO-A01': { pos: [64 - 18, 17, -64 + 22], look: [64, 1.0, -64] },
  'DEMO-A02': { pos: [-20, 19, 20], look: [0, 8.0, 0] },
  'DEMO-A03': { pos: [96, 16, -42], look: [64, 1.5, -64] },
  // Zone B – Greenview Residential
  'DEMO-B02': { pos: [-64 - 18, 17, -64 + 22], look: [-64, 1.0, -64] },
  'DEMO-B03': { pos: [-14, 15, -14], look: [-32, 2.0, -32] },
  'DEMO-B04': { pos: [-80, 17, -78], look: [-96, 2.0, -96] },
  // Zone C – Tech & Logistics
  'DEMO-C03': { pos: [64 - 18, 17, 64 + 22], look: [64, 1.0, 64] },
  'DEMO-C04': { pos: [14, 18, 112], look: [32, 4.0, 96] },
  'DEMO-C05': { pos: [76, 16, 16], look: [96, 3.0, 32] },
  // Zone D – Medical & Civic
  'DEMO-D04': { pos: [-64 - 18, 17, 64 + 22], look: [-64, 1.0, 64] },
  'DEMO-D05': { pos: [-72, 16, 56], look: [-96, 5.0, 32] },
  'DEMO-D06': { pos: [34, 16, 178], look: [0, 4.0, 152] },
};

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
 * Multi-Zone Live Secondary 3D CCTV Camera Renderer
 * - Renders mini (640x360) & Big Size Theater (1280x720 HD) feeds
 * - Concurrently updates ALL registered multi-zone camera canvases across Zones A, B, C, and D
 */
export const CCTVFeedRenderer: React.FC = () => {
  const { gl, scene } = useThree();

  const miniTarget = useMemo(
    () =>
      new THREE.WebGLRenderTarget(MINI_W, MINI_H, {
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        format: THREE.RGBAFormat,
        samples: 0,
      }),
    []
  );

  const hdTarget = useMemo(
    () =>
      new THREE.WebGLRenderTarget(HD_W, HD_H, {
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        format: THREE.RGBAFormat,
        samples: 0,
      }),
    []
  );

  const cctvCam = useMemo(() => new THREE.PerspectiveCamera(48, HD_W / HD_H, 1, 280), []);
  const miniBuf = useMemo(() => new Uint8Array(MINI_W * MINI_H * 4), []);
  const miniFlip = useMemo(() => new Uint8ClampedArray(MINI_W * MINI_H * 4), []);
  const hdBuf = useMemo(() => new Uint8Array(HD_W * HD_H * 4), []);
  const hdFlip = useMemo(() => new Uint8ClampedArray(HD_W * HD_H * 4), []);

  const miniOffscreen = useMemo(() => {
    const c = document.createElement('canvas');
    c.width = MINI_W;
    c.height = MINI_H;
    return c;
  }, []);

  const hdOffscreen = useMemo(() => {
    const c = document.createElement('canvas');
    c.width = HD_W;
    c.height = HD_H;
    return c;
  }, []);

  const miniImgData = useMemo(() => new ImageData(miniFlip, MINI_W, MINI_H), [miniFlip]);
  const hdImgData = useMemo(() => new ImageData(hdFlip, HD_W, HD_H), [hdFlip]);

  const gammaLutDay = useMemo(() => {
    const lut = new Uint8Array(256);
    for (let i = 0; i < 256; i++) lut[i] = Math.min(255, Math.round(Math.pow(i / 255, 0.52) * 255));
    return lut;
  }, []);
  const gammaLutNight = useMemo(() => {
    const lut = new Uint8Array(256);
    for (let i = 0; i < 256; i++) lut[i] = Math.min(255, Math.round(Math.pow(i / 255, 0.72) * 255));
    return lut;
  }, []);

  const lastRenderRef = useRef(0);
  const lastMultiRef = useRef(0);
  const multiCursorRef = useRef(0);
  const tmpProj = useMemo(() => new THREE.Vector3(), []);
  const prevClearColor = useMemo(() => new THREE.Color(), []);

  useEffect(() => {
    return () => {
      miniTarget.dispose();
      hdTarget.dispose();
    };
  }, [miniTarget, hdTarget]);

  const captureToCanvases = (
    pos: [number, number, number],
    look: [number, number, number],
    useHd: boolean,
    targets: HTMLCanvasElement[],
    fogColor: THREE.Color,
    isDay: boolean
  ) => {
    const w = useHd ? HD_W : MINI_W;
    const h = useHd ? HD_H : MINI_H;
    const rt = useHd ? hdTarget : miniTarget;
    const pixelBuf = useHd ? hdBuf : miniBuf;
    const flipBuf = useHd ? hdFlip : miniFlip;
    const offscreen = useHd ? hdOffscreen : miniOffscreen;

    cctvCam.position.set(pos[0], pos[1], pos[2]);
    cctvCam.lookAt(look[0], look[1], look[2]);
    cctvCam.updateMatrixWorld();

    const prevTarget = gl.getRenderTarget();
    gl.getClearColor(prevClearColor);
    const prevAlpha = gl.getClearAlpha();

    gl.setRenderTarget(rt);
    gl.setClearColor(fogColor, 1);
    gl.clear(true, true, false);
    gl.render(scene, cctvCam);
    gl.readRenderTargetPixels(rt, 0, 0, w, h, pixelBuf);

    gl.setRenderTarget(prevTarget);
    gl.setClearColor(prevClearColor, prevAlpha);

    const lut = isDay ? gammaLutDay : gammaLutNight;
    const rowBytes = w * 4;
    for (let y = 0; y < h; y++) {
      const srcOffset = (h - 1 - y) * rowBytes;
      const dstOffset = y * rowBytes;
      for (let x = 0; x < rowBytes; x += 4) {
        flipBuf[dstOffset + x] = lut[pixelBuf[srcOffset + x]];
        flipBuf[dstOffset + x + 1] = lut[pixelBuf[srcOffset + x + 1]];
        flipBuf[dstOffset + x + 2] = lut[pixelBuf[srcOffset + x + 2]];
        flipBuf[dstOffset + x + 3] = 255;
      }
    }

    const oCtx = offscreen.getContext('2d');
    if (oCtx) oCtx.putImageData(useHd ? hdImgData : miniImgData, 0, 0);

    for (const dest of targets) {
      const dCtx = dest.getContext('2d');
      if (!dCtx) continue;
      dCtx.imageSmoothingEnabled = true;
      dCtx.imageSmoothingQuality = 'high';
      dCtx.drawImage(offscreen, 0, 0, dest.width, dest.height);
    }
  };

  useFrame(({ clock }) => {
    const now = clock.getElapsedTime();
    const env = useEnvironmentStore.getState();
    const dn = computeDayNightState(env.cityTimeHours);
    const q = env.resolvedQuality;
    const atlasState = useAtlasStore.getState();

    // 1. Primary left-panel / Theater View camera (skip when left panel collapsed & Theater closed!)
    const small = atlasState.leftPanelOpen ? cctvBridge.smallCanvas : null;
    const large = cctvBridge.largeCanvas;
    const primaryInterval = large
      ? (q === 'low' ? 0.34 : 0.18)
      : q === 'low'
        ? 0.85
        : q === 'medium'
          ? 0.45
          : 0.25;
    if ((small || large) && now - lastRenderRef.current >= primaryInterval) {
      lastRenderRef.current = now;
      const t0 = performance.now();
      const meta = ATLAS_ZONES[atlasState.selectedZone];
      const jCoord = JUNCTION_COORDS[meta.junctionId];
      const dests = [small, large].filter((c): c is HTMLCanvasElement => Boolean(c));

      captureToCanvases(
        [jCoord.x - 18, 17, jCoord.z + 22],
        [jCoord.x, 1.0, jCoord.z],
        Boolean(large) && q !== 'low',
        dests,
        dn.fogColor,
        dn.isDay
      );

      const boxes: CCTVBox[] = [];
      for (let i = 0; i < cctvBridge.vehicles.length; i++) {
        const obj = cctvBridge.vehicles[i];
        const dist = obj.position.distanceTo(cctvCam.position);
        if (dist > 82 || dist < 4) continue;
        tmpProj.copy(obj.position);
        tmpProj.y += 1.25;
        tmpProj.project(cctvCam);
        if (tmpProj.z < -1 || tmpProj.z > 1) continue;
        const sx = (tmpProj.x + 1) * 0.5;
        const sy = (1 - tmpProj.y) * 0.5;
        if (sx < 0.04 || sx > 0.96 || sy < 0.06 || sy > 0.94) continue;
        const scale = Math.max(0.55, Math.min(1.65, 36 / dist));
        const bw = 0.088 * scale;
        const bh = 0.098 * scale;
        const baseLbl = CLASS_LABEL_MAP[obj.label] ?? 'SEDAN';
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
      const latencyMs = Math.max(3.8, Number((performance.now() - t0).toFixed(1)));
      atlasState.setCctvTelemetry(Math.min(12.4, latencyMs), boxes);
    }

    // 2. Concurrent Multi-Zone Camera Feeds (1 camera per tick, throttled heavily to eliminate GPU stalls!)
    const multiInterval = q === 'low' ? 1.2 : q === 'medium' ? 0.55 : 0.3;
    if (cctvBridge.multiCanvases.size > 0 && now - lastMultiRef.current >= multiInterval) {
      lastMultiRef.current = now;
      const entries = Array.from(cctvBridge.multiCanvases.entries());
      const idx = multiCursorRef.current % entries.length;
      const [camId, reg] = entries[idx];
      const vp = resolveViewpoint(camId, reg.zoneId);
      captureToCanvases(vp.pos, vp.look, false, [reg.canvas], dn.fogColor, dn.isDay);
      multiCursorRef.current = (idx + 1) % entries.length;
    }
  });

  return null;
};
