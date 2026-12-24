import * as THREE from 'three';
import { createSeededRandom } from '../utils/seededRandom';

/**
 * Procedural Canvas Texture Generator
 * Generates crisp, zero-dependency textures for:
 * - Facades (diffuse + emissive window illumination + roughness)
 * - Wet nighttime asphalt road & roughness
 * - Concrete / sidewalk pavers
 * - Grass turf
 * - High-contrast illuminated signage
 * - Soft radial light pool decals
 */

export interface FacadeTextureSet {
  map: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

const textureCache = new Map<string, THREE.Texture>();
const facadeCache = new Map<string, FacadeTextureSet>();

function configureTexture(
  canvas: HTMLCanvasElement,
  repeatX = 1,
  repeatY = 1,
  isColor = true
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 4;
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export type FacadeStyle =
  | 'glass-cyan'
  | 'glass-blue'
  | 'glass-silver'
  | 'corporate-warm'
  | 'residential-warm'
  | 'residential-cool'
  | 'tech-ribbon'
  | 'hospital-clinical'
  | 'warehouse-metal'
  | 'civic-stone';

export function getFacadeTextures(style: FacadeStyle, seed = 101): FacadeTextureSet {
  const key = `${style}_${seed}`;
  const cached = facadeCache.get(key);
  if (cached) return cached;

  const size = 512;
  const rng = createSeededRandom(seed);

  const diffCanvas = document.createElement('canvas');
  diffCanvas.width = size;
  diffCanvas.height = size;
  const dCtx = diffCanvas.getContext('2d')!;

  const emisCanvas = document.createElement('canvas');
  emisCanvas.width = size;
  emisCanvas.height = size;
  const eCtx = emisCanvas.getContext('2d')!;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d')!;

  // Base backgrounds (realistic sunlit PBR daylight diffuse palettes!)
  const palette: Record<
    FacadeStyle,
    {
      frame: string;
      glass: string;
      cols: number;
      rows: number;
      litChance: number;
      roughGlass: string;
      roughFrame: string;
      windowHues: string[];
      lobbyBright: boolean;
      spandrelRatio: number;
    }
  > = {
    'glass-cyan': {
      frame: '#a3b3c4',
      glass: '#476582',
      cols: 10,
      rows: 18,
      litChance: 0.44,
      roughGlass: '#323232',
      roughFrame: '#b0b8c0',
      windowHues: ['#ffdc94', '#ffe8b5', '#ffd070', '#fff0ce', '#f7d894'],
      lobbyBright: true,
      spandrelRatio: 0.24,
    },
    'glass-blue': {
      frame: '#99aac0',
      glass: '#3f5b78',
      cols: 10,
      rows: 16,
      litChance: 0.42,
      roughGlass: '#2e2e2e',
      roughFrame: '#aab4be',
      windowHues: ['#ffd98f', '#ffeec2', '#ffcb6e', '#ffe6b3', '#f5d79c'],
      lobbyBright: true,
      spandrelRatio: 0.26,
    },
    'glass-silver': {
      frame: '#b8c4d1',
      glass: '#526f8c',
      cols: 12,
      rows: 20,
      litChance: 0.38,
      roughGlass: '#303030',
      roughFrame: '#a8b2bc',
      windowHues: ['#fff1cf', '#ffe19e', '#ffd27a', '#ffebc0'],
      lobbyBright: true,
      spandrelRatio: 0.24,
    },
    'corporate-warm': {
      frame: '#c4cdd6',
      glass: '#4a6580',
      cols: 10,
      rows: 14,
      litChance: 0.45,
      roughGlass: '#363636',
      roughFrame: '#bcc4cc',
      windowHues: ['#ffd685', '#ffe9bd', '#fff2d8', '#ffc863'],
      lobbyBright: true,
      spandrelRatio: 0.32,
    },
    'residential-warm': {
      frame: '#e8edf2',
      glass: '#2c3d54',
      cols: 5,
      rows: 5,
      litChance: 0.48,
      roughGlass: '#383838',
      roughFrame: '#d8dee6',
      windowHues: ['#ffd57a', '#ffc759', '#ffe3a3', '#fff0ca', '#ffbc52'],
      lobbyBright: true,
      spandrelRatio: 0.4,
    },
    'residential-cool': {
      frame: '#e2e8f0',
      glass: '#2a3a50',
      cols: 5,
      rows: 5,
      litChance: 0.44,
      roughGlass: '#343434',
      roughFrame: '#d2dae2',
      windowHues: ['#ffde9c', '#ffefc9', '#ffcf72', '#ffe0a8'],
      lobbyBright: true,
      spandrelRatio: 0.38,
    },
    'tech-ribbon': {
      frame: '#8fa2b8',
      glass: '#3b536e',
      cols: 10,
      rows: 10,
      litChance: 0.48,
      roughGlass: '#2e2e2e',
      roughFrame: '#9aaab8',
      windowHues: ['#ffe5b0', '#ffd485', '#fff1cf', '#d6ecff'],
      lobbyBright: true,
      spandrelRatio: 0.44,
    },
    'hospital-clinical': {
      frame: '#f1f5f9',
      glass: '#3d638c',
      cols: 10,
      rows: 8,
      litChance: 0.56,
      roughGlass: '#303030',
      roughFrame: '#cfd8e3',
      windowHues: ['#e0f2fe', '#f0f9ff', '#bae6fd', '#fff6e5'],
      lobbyBright: true,
      spandrelRatio: 0.46,
    },
    'warehouse-metal': {
      frame: '#adb6c0',
      glass: '#4d6b87',
      cols: 12,
      rows: 4,
      litChance: 0.28,
      roughGlass: '#585858',
      roughFrame: '#b2b2b2',
      windowHues: ['#ffd894', '#ffe9c4', '#cce6ff'],
      lobbyBright: false,
      spandrelRatio: 0.65,
    },
    'civic-stone': {
      frame: '#d4ccc0',
      glass: '#5a7ea0',
      cols: 10,
      rows: 8,
      litChance: 0.48,
      roughGlass: '#3a3a3a',
      roughFrame: '#d0d0d0',
      windowHues: ['#ffe3ad', '#fff1d1', '#d6ebff'],
      lobbyBright: true,
      spandrelRatio: 0.44,
    },
  };

  const cfg = palette[style];

  dCtx.fillStyle = cfg.frame;
  dCtx.fillRect(0, 0, size, size);

  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, size, size);

  rCtx.fillStyle = cfg.roughFrame;
  rCtx.fillRect(0, 0, size, size);

  // Subtle architectural panel grain
  if (style === 'warehouse-metal') {
    for (let x = 0; x < size; x += 8) {
      dCtx.fillStyle = x % 16 === 0 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.09)';
      dCtx.fillRect(x, 0, 4, size);
    }
  } else {
    for (let i = 0; i < 600; i++) {
      const gx = rng() * size;
      const gy = rng() * size;
      dCtx.fillStyle = rng() > 0.5 ? 'rgba(255,255,255,0.025)' : 'rgba(0,0,0,0.04)';
      dCtx.fillRect(gx, gy, 24, 3);
    }
  }

  const cellW = size / cfg.cols;
  const cellH = size / cfg.rows;
  const padX = style === 'tech-ribbon' ? 1 : Math.max(2.5, cellW * 0.14);
  const padTop = cellH * cfg.spandrelRatio * 0.55;
  const padBot = cellH * cfg.spandrelRatio * 0.45;

  for (let r = 0; r < cfg.rows; r++) {
    // Floor-level lighting correlation (office floors tend to light in clusters)
    const floorBias = rng();
    const isBottomLobby = cfg.lobbyBright && r === cfg.rows - 1;
    const isMechanicalFloor =
      (style === 'glass-cyan' || style === 'glass-blue' || style === 'glass-silver') &&
      r > 2 &&
      r < cfg.rows - 3 &&
      r % 9 === 0;

    // Horizontal architectural spandrel accent
    if (style === 'hospital-clinical' && r % 3 === 0) {
      dCtx.fillStyle = '#3b82f6';
      dCtx.fillRect(0, r * cellH, size, 4);
    }
    if (style === 'tech-ribbon' && r % 2 === 0) {
      eCtx.fillStyle = 'rgba(34, 211, 238, 0.25)';
      eCtx.fillRect(0, r * cellH, size, 2);
    }

    if (isMechanicalFloor) {
      dCtx.fillStyle = '#738191';
      dCtx.fillRect(0, r * cellH + 2, size, cellH - 4);
      // Louver slats
      dCtx.fillStyle = 'rgba(255,255,255,0.12)';
      for (let ly = r * cellH + 4; ly < (r + 1) * cellH - 3; ly += 3) {
        dCtx.fillRect(0, ly, size, 1);
      }
      continue;
    }

    for (let c = 0; c < cfg.cols; c++) {
      const wx = c * cellW + padX;
      const wy = r * cellH + padTop;
      const ww = cellW - padX * 2;
      const wh = cellH - padTop - padBot;

      // Glass pane base
      dCtx.fillStyle = cfg.glass;
      dCtx.fillRect(wx, wy, ww, wh);
      rCtx.fillStyle = cfg.roughGlass;
      rCtx.fillRect(wx, wy, ww, wh);

      // Subtle vertical reflection gradient inside glass
      const grad = dCtx.createLinearGradient(wx, wy, wx, wy + wh);
      grad.addColorStop(0, 'rgba(148, 200, 255, 0.14)');
      grad.addColorStop(0.5, 'rgba(20, 40, 70, 0.02)');
      grad.addColorStop(1, 'rgba(0, 0, 0, 0.25)');
      dCtx.fillStyle = grad;
      dCtx.fillRect(wx, wy, ww, wh);

      // Determine window illumination
      const localChance = isBottomLobby
        ? 0.92
        : style === 'warehouse-metal'
          ? r === 1
            ? cfg.litChance
            : 0.04
          : cfg.litChance * (0.45 + floorBias * 1.15);

      if (rng() < localChance) {
        const hue = isBottomLobby
          ? style === 'hospital-clinical'
            ? '#dff4ff'
            : '#ffdf9e'
          : cfg.windowHues[Math.floor(rng() * cfg.windowHues.length)];
        const intensity = isBottomLobby ? 0.85 + rng() * 0.15 : 0.35 + rng() * 0.62;

        // Slight blind/interior detail inside lit windows (EMISSIVE ONLY — never baked bright yellow into day diffuse!)
        eCtx.save();
        eCtx.globalAlpha = intensity;
        eCtx.fillStyle = hue;
        eCtx.fillRect(wx + 1, wy + 1, ww - 2, wh - 2);

        // Dark interior furniture/mullion silhouette
        if (!isBottomLobby && rng() > 0.55) {
          eCtx.fillStyle = 'rgba(0,0,0,0.45)';
          const blindH = (0.15 + rng() * 0.4) * wh;
          eCtx.fillRect(wx + 1, wy + 1, ww - 2, blindH);
        }
        eCtx.restore();

        // Subtle daytime sky-reflection glint on selected glass panes
        dCtx.save();
        dCtx.globalAlpha = 0.14 + intensity * 0.14;
        dCtx.fillStyle = '#cfe5fa';
        dCtx.fillRect(wx + 1, wy + 1, ww - 2, wh - 2);
        dCtx.restore();
      }
    }
  }

  // Subtle horizontal shadow under each floor slab
  dCtx.fillStyle = 'rgba(0,0,0,0.22)';
  for (let r = 0; r < cfg.rows; r++) {
    dCtx.fillRect(0, r * cellH, size, 2);
  }

  const set: FacadeTextureSet = {
    map: configureTexture(diffCanvas, 1, 1, true),
    emissiveMap: configureTexture(emisCanvas, 1, 1, true),
    roughnessMap: configureTexture(roughCanvas, 1, 1, false),
  };

  facadeCache.set(key, set);
  return set;
}

// ============================================================================
// WET NIGHTTIME ASPHALT TEXTURES
// ============================================================================
export function getAsphaltTextures(): {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} {
  const mKey = 'asphalt_map';
  const rKey = 'asphalt_rough';
  if (textureCache.has(mKey) && textureCache.has(rKey)) {
    return {
      map: textureCache.get(mKey) as THREE.CanvasTexture,
      roughnessMap: textureCache.get(rKey) as THREE.CanvasTexture,
    };
  }

  const size = 512;
  const rng = createSeededRandom(4242);

  const cDiff = document.createElement('canvas');
  cDiff.width = size;
  cDiff.height = size;
  const dCtx = cDiff.getContext('2d')!;

  const cRough = document.createElement('canvas');
  cRough.width = size;
  cRough.height = size;
  const rCtx = cRough.getContext('2d')!;

  // Neutral high-key mineral aggregate base so material.color (#2F3B4C day / #1f2836 night)
  // controls true asphalt shade uniformly across ground roads AND flyover decks (no double-darkening!)
  dCtx.fillStyle = '#e2e6eb';
  dCtx.fillRect(0, 0, size, size);

  rCtx.fillStyle = '#e4e4e4';
  rCtx.fillRect(0, 0, size, size);

  // Uniform subtle mineral aggregate grain
  for (let i = 0; i < 11000; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const v = 212 + Math.floor(rng() * 32);
    dCtx.fillStyle = `rgb(${v},${v + 2},${v + 4})`;
    dCtx.fillRect(x, y, 2, 2);
  }

  // Very subtle tonal weathering variation (no dark holes or black spots!)
  for (let i = 0; i < 14; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const rad = 26 + rng() * 54;
    const g = rCtx.createRadialGradient(x, y, rad * 0.1, x, y, rad);
    g.addColorStop(0, 'rgba(195, 195, 195, 0.30)');
    g.addColorStop(1, 'rgba(228, 228, 228, 0)');
    rCtx.fillStyle = g;
    rCtx.beginPath();
    rCtx.arc(x, y, rad, 0, Math.PI * 2);
    rCtx.fill();

    const dg = dCtx.createRadialGradient(x, y, rad * 0.1, x, y, rad);
    dg.addColorStop(0, 'rgba(204, 210, 218, 0.16)');
    dg.addColorStop(1, 'rgba(226, 230, 235, 0)');
    dCtx.fillStyle = dg;
    dCtx.beginPath();
    dCtx.arc(x, y, rad, 0, Math.PI * 2);
    dCtx.fill();
  }

  const map = configureTexture(cDiff, 1, 1, true);
  const roughnessMap = configureTexture(cRough, 1, 1, false);
  textureCache.set(mKey, map);
  textureCache.set(rKey, roughnessMap);
  return { map, roughnessMap };
}

// ============================================================================
// SIDEWALK PAVER TEXTURE
// ============================================================================
export function getSidewalkTexture(): THREE.CanvasTexture {
  const key = 'sidewalk_paver';
  if (textureCache.has(key)) return textureCache.get(key) as THREE.CanvasTexture;

  const size = 256;
  const rng = createSeededRandom(777);
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#c4cbd2';
  ctx.fillRect(0, 0, size, size);

  const step = 32;
  for (let y = 0; y < size; y += step) {
    for (let x = 0; x < size; x += step) {
      const shade = 182 + Math.floor(rng() * 18);
      ctx.fillStyle = `rgb(${shade}, ${shade + 3}, ${shade + 6})`;
      ctx.fillRect(x + 1, y + 1, step - 2, step - 2);
    }
  }

  ctx.strokeStyle = 'rgba(110, 120, 132, 0.45)';
  ctx.lineWidth = 2;
  for (let i = 0; i <= size; i += step) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(size, i);
    ctx.stroke();
  }

  const tex = configureTexture(canvas, 6, 6, true);
  textureCache.set(key, tex);
  return tex;
}

// ============================================================================
// PARK GRASS TEXTURE
// ============================================================================
export function getGrassTexture(): THREE.CanvasTexture {
  const key = 'park_grass';
  if (textureCache.has(key)) return textureCache.get(key) as THREE.CanvasTexture;

  const size = 256;
  const rng = createSeededRandom(909);
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#4e8a47';
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 6500; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const g = 118 + Math.floor(rng() * 44);
    const r = Math.floor(g * 0.56);
    const b = Math.floor(g * 0.46);
    ctx.fillStyle = `rgb(${r},${g},${b})`;
    ctx.fillRect(x, y, 2, 3);
  }

  const tex = configureTexture(canvas, 4, 4, true);
  textureCache.set(key, tex);
  return tex;
}

// ============================================================================
// SOFT RADIAL STREETLIGHT POOL DECAL (supports warm-white street & cool-white flyover tones!)
// ============================================================================
export function getLightPoolTexture(variant: 'warm' | 'cool' | string = 'warm'): THREE.CanvasTexture {
  const key = `light_pool_${variant}`;
  if (textureCache.has(key)) return textureCache.get(key) as THREE.CanvasTexture;

  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const isCool = variant === 'cool' || variant.includes('220') || variant.includes('235');
  // Smooth inverse-square exponential falloff (no flat hard circles!)
  const g = ctx.createRadialGradient(size / 2, size / 2, 1, size / 2, size / 2, size / 2);
  if (isCool) {
    g.addColorStop(0.0, 'rgba(224, 242, 255, 0.36)');
    g.addColorStop(0.22, 'rgba(186, 224, 255, 0.17)');
    g.addColorStop(0.48, 'rgba(148, 200, 250, 0.06)');
    g.addColorStop(0.75, 'rgba(120, 178, 240, 0.015)');
    g.addColorStop(1.0, 'rgba(0,0,0,0)');
  } else {
    g.addColorStop(0.0, 'rgba(255, 226, 172, 0.36)');
    g.addColorStop(0.22, 'rgba(255, 208, 134, 0.17)');
    g.addColorStop(0.48, 'rgba(255, 190, 108, 0.06)');
    g.addColorStop(0.75, 'rgba(255, 174, 88, 0.015)');
    g.addColorStop(1.0, 'rgba(0,0,0,0)');
  }
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  textureCache.set(key, tex);
  return tex;
}

// ============================================================================
// SOFT FORWARD VEHICLE HEADLIGHT BEAM TEXTURE (projects strictly along +Z ahead!)
// ============================================================================
export function getHeadlightBeamTexture(): THREE.CanvasTexture {
  const key = 'vehicle_headlight_beam_v1';
  if (textureCache.has(key)) return textureCache.get(key) as THREE.CanvasTexture;

  const w = 128;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.clearRect(0, 0, w, h);
  // Two soft forward-spreading headlight beams starting at bottom center (vehicle front) -> projecting up (+Z)
  const drawCone = (ox: number) => {
    const g = ctx.createLinearGradient(ox, h, ox, 0);
    g.addColorStop(0.0, 'rgba(255, 250, 232, 0.56)');
    g.addColorStop(0.18, 'rgba(244, 248, 255, 0.34)');
    g.addColorStop(0.55, 'rgba(220, 236, 255, 0.11)');
    g.addColorStop(1.0, 'rgba(200, 226, 255, 0.0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(ox - 10, h);
    ctx.lineTo(ox + 10, h);
    ctx.lineTo(ox + 44, 0);
    ctx.lineTo(ox - 44, 0);
    ctx.closePath();
    ctx.fill();
  };
  drawCone(w * 0.34);
  drawCone(w * 0.66);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  textureCache.set(key, tex);
  return tex;
}

// ============================================================================
// HIGH-CONTRAST ILLUMINATED SIGN TEXTURE
// ============================================================================
export interface SignTextureOptions {
  text: string;
  subtext?: string;
  bgColor: string;
  borderColor?: string;
  textColor: string;
  accentColor?: string;
  width?: number;
  height?: number;
  fontSize?: number;
  showCross?: boolean;
}

export function createSignTexture(opts: SignTextureOptions): THREE.CanvasTexture {
  const key = `sign_${opts.text}_${opts.subtext ?? ''}_${opts.bgColor}_${opts.textColor}`;
  if (textureCache.has(key)) return textureCache.get(key) as THREE.CanvasTexture;

  const w = opts.width ?? 1024;
  const h = opts.height ?? 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = opts.bgColor;
  ctx.fillRect(0, 0, w, h);

  if (opts.borderColor) {
    ctx.strokeStyle = opts.borderColor;
    ctx.lineWidth = 10;
    ctx.strokeRect(10, 10, w - 20, h - 20);
  }

  let textCenterX = w / 2;
  if (opts.showCross) {
    const cx = h * 0.56;
    const cy = h / 2;
    const arm = h * 0.28;
    const thick = h * 0.14;
    ctx.fillStyle = '#ef4444';
    ctx.fillRect(cx - thick / 2, cy - arm, thick, arm * 2);
    ctx.fillRect(cx - arm, cy - thick / 2, arm * 2, thick);
    textCenterX = w * 0.56;
  }

  ctx.fillStyle = opts.textColor;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const mainSize = opts.fontSize ?? Math.floor(h * (opts.subtext ? 0.34 : 0.44));
  ctx.font = `700 ${mainSize}px Inter, system-ui, sans-serif`;
  ctx.fillText(opts.text, textCenterX, opts.subtext ? h * 0.41 : h * 0.52);

  if (opts.subtext) {
    ctx.fillStyle = opts.accentColor ?? '#bae6fd';
    ctx.font = `600 ${Math.floor(mainSize * 0.46)}px Inter, system-ui, sans-serif`;
    ctx.fillText(opts.subtext, textCenterX, h * 0.72);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.anisotropy = 4;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  textureCache.set(key, tex);
  return tex;
}

// ============================================================================
// SKY DOME TEXTURE (Deep Navy Gradient + Subtle Stars)
// ============================================================================
export function getNightSkyTexture(): THREE.CanvasTexture {
  const key = 'night_sky_dome';
  if (textureCache.has(key)) return textureCache.get(key) as THREE.CanvasTexture;

  const w = 1024;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0.0, '#02050f');
  grad.addColorStop(0.32, '#060f24');
  grad.addColorStop(0.49, '#0f2042');
  grad.addColorStop(0.54, '#14284f');
  grad.addColorStop(0.62, '#070e1d');
  grad.addColorStop(1.0, '#03060f');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Subtle ambient city glow along the horizon
  const hGlow = ctx.createRadialGradient(w * 0.52, h * 0.52, 20, w * 0.52, h * 0.52, w * 0.35);
  hGlow.addColorStop(0, 'rgba(34, 102, 180, 0.28)');
  hGlow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = hGlow;
  ctx.fillRect(0, 0, w, h);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  textureCache.set(key, tex);
  return tex;
}
