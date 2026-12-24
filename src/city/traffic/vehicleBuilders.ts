import * as THREE from 'three';

export const SHARED_VEH_MATS = {
  glass: new THREE.MeshPhysicalMaterial({
    color: '#112540',
    roughness: 0.1,
    metalness: 0.25,
    clearcoat: 0.92,
    clearcoatRoughness: 0.08,
  }),
  darkTrim: new THREE.MeshStandardMaterial({
    color: '#1a2029',
    roughness: 0.62,
    metalness: 0.18,
  }),
  chrome: new THREE.MeshStandardMaterial({
    color: '#dce5f0',
    roughness: 0.18,
    metalness: 0.9,
  }),
  wheelWell: new THREE.MeshStandardMaterial({
    color: '#0e1319',
    roughness: 0.94,
    metalness: 0.05,
  }),
  tyre: new THREE.MeshStandardMaterial({
    color: '#1c2026',
    roughness: 0.84,
    metalness: 0.05,
  }),
  alloy: new THREE.MeshStandardMaterial({
    color: '#d4dce6',
    roughness: 0.22,
    metalness: 0.82,
  }),
  alloyDarkInner: new THREE.MeshStandardMaterial({
    color: '#252c36',
    roughness: 0.52,
    metalness: 0.5,
  }),
  plate: new THREE.MeshStandardMaterial({
    color: '#eef2f6',
    roughness: 0.45,
    metalness: 0.05,
  }),
  seam: new THREE.MeshStandardMaterial({
    color: '#2b3646',
    roughness: 0.65,
    transparent: true,
    opacity: 0.4,
  }),
  reflector: new THREE.MeshStandardMaterial({
    color: '#dc2626',
    emissive: '#991b1b',
    emissiveIntensity: 0.3,
    roughness: 0.28,
  }),
  autoGreen: new THREE.MeshPhysicalMaterial({
    color: '#147a43',
    roughness: 0.3,
    metalness: 0.1,
    clearcoat: 0.65,
  }),
  autoYellow: new THREE.MeshPhysicalMaterial({
    color: '#eab308',
    roughness: 0.34,
    metalness: 0.06,
    clearcoat: 0.55,
  }),
  taxiYellow: new THREE.MeshPhysicalMaterial({
    color: '#f5b800',
    roughness: 0.26,
    metalness: 0.12,
    clearcoat: 0.72,
  }),
  busBlue: new THREE.MeshPhysicalMaterial({
    color: '#2563eb',
    roughness: 0.28,
    metalness: 0.18,
    clearcoat: 0.68,
  }),
  schoolYellow: new THREE.MeshPhysicalMaterial({
    color: '#f59e0b',
    roughness: 0.32,
    metalness: 0.12,
    clearcoat: 0.62,
  }),
  cargoBlue: new THREE.MeshStandardMaterial({
    color: '#1d4f91',
    roughness: 0.48,
    metalness: 0.28,
  }),
  pureWhite: new THREE.MeshPhysicalMaterial({
    color: '#f1f5f9',
    roughness: 0.26,
    metalness: 0.08,
    clearcoat: 0.7,
  }),
  policeDark: new THREE.MeshPhysicalMaterial({
    color: '#111827',
    roughness: 0.22,
    metalness: 0.38,
    clearcoat: 0.85,
  }),
  fireRed: new THREE.MeshPhysicalMaterial({
    color: '#dc2626',
    roughness: 0.25,
    metalness: 0.16,
    clearcoat: 0.78,
  }),
  emRedStripe: new THREE.MeshStandardMaterial({
    color: '#ef4444',
    roughness: 0.35,
  }),
  motoBlue: new THREE.MeshPhysicalMaterial({
    color: '#1d4ed8',
    roughness: 0.22,
    metalness: 0.45,
    clearcoat: 0.88,
  }),
  rollerShutter: new THREE.MeshStandardMaterial({
    color: '#cbd5e1',
    roughness: 0.42,
    metalness: 0.65,
  }),
  seatDark: new THREE.MeshStandardMaterial({
    color: '#1e242c',
    roughness: 0.88,
    metalness: 0.05,
  }),
  ladderSilver: new THREE.MeshStandardMaterial({
    color: '#e2e8f0',
    roughness: 0.3,
    metalness: 0.85,
  }),
};

/**
 * Extrudes a 2D side silhouette (x_2d = Z forward, y_2d = Y up) symmetrically along X.
 */
export function extrudeSideProfile(
  shape: THREE.Shape,
  width: number,
  bevelSize = 0.05,
  bevelThickness = 0.06,
  bevelSegments = 4
): THREE.BufferGeometry {
  const depth = Math.max(0.05, width - bevelThickness * 2);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness,
    bevelSize,
    bevelSegments,
    curveSegments: 20,
  });
  geo.translate(0, 0, -depth / 2);
  geo.rotateY(-Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

const shadowTexCache = new Map<string, THREE.CanvasTexture | null>();
export function getSoftShadowTex(key = 'default'): THREE.CanvasTexture | null {
  if (shadowTexCache.has(key)) return shadowTexCache.get(key) ?? null;
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 256;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  const g = ctx.createRadialGradient(64, 128, 12, 64, 128, 62);
  g.addColorStop(0, 'rgba(2, 8, 20, 0.62)');
  g.addColorStop(0.55, 'rgba(2, 8, 20, 0.28)');
  g.addColorStop(1, 'rgba(2, 8, 20, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;
  shadowTexCache.set(key, tex);
  return tex;
}

function makeCanvasDecal(
  w: number,
  h: number,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void
): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  draw(ctx, w, h);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

let cachedDecals: {
  taxiSign: THREE.CanvasTexture | null;
  taxiChecker: THREE.CanvasTexture | null;
  policeText: THREE.CanvasTexture | null;
  ambulanceCross: THREE.CanvasTexture | null;
} | null = null;

export function getVehicleDecals() {
  if (cachedDecals) return cachedDecals;
  cachedDecals = {
    taxiSign: makeCanvasDecal(256, 64, (ctx, w, h) => {
      ctx.fillStyle = '#facc15';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = '#111827';
      ctx.lineWidth = 6;
      ctx.strokeRect(3, 3, w - 6, h - 6);
      ctx.fillStyle = '#111827';
      ctx.font = 'bold 40px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('TAXI', w / 2, h / 2 + 2);
    }),
    taxiChecker: makeCanvasDecal(256, 32, (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);
      const cell = 16;
      for (let x = 0; x < w; x += cell) {
        for (let y = 0; y < h; y += cell) {
          if (((x / cell) + (y / cell)) % 2 === 0) {
            ctx.fillStyle = '#111827';
            ctx.fillRect(x, y, cell, cell);
          }
        }
      }
    }),
    policeText: makeCanvasDecal(256, 64, (ctx, w, h) => {
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#0f172a';
      ctx.font = 'bold 40px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('POLICE', w / 2, h / 2 + 2);
    }),
    ambulanceCross: makeCanvasDecal(128, 128, (ctx, w, h) => {
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#dc2626';
      ctx.fillRect(46, 16, 36, 96);
      ctx.fillRect(16, 46, 96, 36);
    }),
  };
  return cachedDecals;
}

export interface SharedCarPack {
  tyre: THREE.BufferGeometry;
  rimOuter: THREE.BufferGeometry;
  rimSpoke: THREE.BufferGeometry;
  rimHub: THREE.BufferGeometry;
  wheelWell: THREE.BufferGeometry;
  sedanBody: THREE.BufferGeometry;
  sedanRoof: THREE.BufferGeometry;
  sedanGlass: THREE.BufferGeometry;
  sedanPillar: THREE.BufferGeometry;
  hatchBody: THREE.BufferGeometry;
  hatchRoof: THREE.BufferGeometry;
  hatchGlass: THREE.BufferGeometry;
  suvBody: THREE.BufferGeometry;
  suvRoof: THREE.BufferGeometry;
  suvGlass: THREE.BufferGeometry;
  vanBody: THREE.BufferGeometry;
  vanGlass: THREE.BufferGeometry;
  busBody: THREE.BufferGeometry;
  schoolBusBody: THREE.BufferGeometry;
  autoLower: THREE.BufferGeometry;
  autoRoof: THREE.BufferGeometry;
  grille: THREE.BufferGeometry;
  plate: THREE.BufferGeometry;
  mirrorArm: THREE.BufferGeometry;
  mirrorCap: THREE.BufferGeometry;
  doorHandle: THREE.BufferGeometry;
  shadowPlane: THREE.BufferGeometry;
}

let cachedSharedPack: SharedCarPack | null = null;

export function getSharedCarPack(): SharedCarPack {
  if (cachedSharedPack) return cachedSharedPack;

  const archR = 0.39;
  const tyre = new THREE.CylinderGeometry(0.34, 0.34, 0.22, 24);
  tyre.rotateZ(Math.PI / 2);
  const rimOuter = new THREE.CylinderGeometry(0.225, 0.225, 0.232, 20);
  rimOuter.rotateZ(Math.PI / 2);
  const rimSpoke = new THREE.BoxGeometry(0.024, 0.36, 0.052);
  const rimHub = new THREE.CylinderGeometry(0.058, 0.058, 0.242, 14);
  rimHub.rotateZ(Math.PI / 2);
  const wheelWell = new THREE.CylinderGeometry(archR - 0.01, archR - 0.01, 0.28, 20);
  wheelWell.rotateZ(Math.PI / 2);

  // 1. SEDAN / TAXI / POLICE silhouette (z = -2.13..+2.13 + 0.055 bevel)
  const sShape = new THREE.Shape();
  sShape.moveTo(1.96, 0.28);
  sShape.quadraticCurveTo(2.13, 0.34, 2.13, 0.54);
  sShape.quadraticCurveTo(2.11, 0.72, 1.90, 0.77);
  sShape.quadraticCurveTo(1.44, 0.85, 0.96, 0.875);
  sShape.lineTo(-1.34, 0.91);
  sShape.quadraticCurveTo(-1.76, 0.91, -2.02, 0.87);
  sShape.quadraticCurveTo(-2.12, 0.82, -2.13, 0.58);
  sShape.quadraticCurveTo(-2.12, 0.34, -1.98, 0.27);
  sShape.lineTo(-1.30 - archR, 0.26);
  sShape.absarc(-1.30, 0.34, archR, Math.PI * 1.04, -0.04, true);
  sShape.lineTo(1.34 - archR, 0.24);
  sShape.absarc(1.34, 0.34, archR, Math.PI * 1.04, -0.04, true);
  sShape.closePath();
  const sedanBody = extrudeSideProfile(sShape, 1.76, 0.055, 0.07, 4);

  const sGlass = new THREE.Shape();
  sGlass.moveTo(0.98, 0.89);
  sGlass.bezierCurveTo(0.72, 1.15, 0.45, 1.36, 0.05, 1.38);
  sGlass.bezierCurveTo(-0.35, 1.39, -0.78, 1.28, -1.36, 0.95);
  sGlass.lineTo(-1.36, 0.88);
  sGlass.lineTo(0.98, 0.88);
  sGlass.closePath();
  const sedanGlass = extrudeSideProfile(sGlass, 1.50, 0.015, 0.035, 3);

  const sRoof = new THREE.Shape();
  sRoof.moveTo(0.42, 1.355);
  sRoof.bezierCurveTo(0.18, 1.425, -0.18, 1.425, -0.58, 1.34);
  sRoof.quadraticCurveTo(-0.74, 1.30, -0.82, 1.255);
  sRoof.lineTo(-0.82, 1.23);
  sRoof.quadraticCurveTo(-0.12, 1.34, 0.42, 1.33);
  sRoof.closePath();
  const sedanRoof = extrudeSideProfile(sRoof, 1.38, 0.02, 0.03, 3);

  const sPillar = new THREE.Shape();
  sPillar.moveTo(0.98, 0.90);
  sPillar.bezierCurveTo(0.72, 1.17, 0.44, 1.39, 0.05, 1.41);
  sPillar.bezierCurveTo(-0.35, 1.42, -0.80, 1.30, -1.38, 0.95);
  sPillar.lineTo(-1.30, 0.95);
  sPillar.bezierCurveTo(-0.76, 1.26, -0.34, 1.37, 0.05, 1.36);
  sPillar.bezierCurveTo(0.41, 1.34, 0.67, 1.15, 0.90, 0.90);
  sPillar.closePath();
  const sedanPillar = extrudeSideProfile(sPillar, 1.54, 0.012, 0.018, 2);

  // 2. HATCHBACK (shorter compact rear hatch)
  const hShape = new THREE.Shape();
  hShape.moveTo(1.74, 0.27);
  hShape.quadraticCurveTo(1.88, 0.34, 1.88, 0.56);
  hShape.quadraticCurveTo(1.85, 0.72, 1.66, 0.78);
  hShape.quadraticCurveTo(1.24, 0.87, 0.82, 0.90);
  hShape.lineTo(-1.58, 0.93);
  hShape.quadraticCurveTo(-1.78, 0.88, -1.82, 0.62);
  hShape.quadraticCurveTo(-1.82, 0.36, -1.68, 0.27);
  hShape.lineTo(-1.18 - archR, 0.26);
  hShape.absarc(-1.18, 0.34, archR, Math.PI * 1.04, -0.04, true);
  hShape.lineTo(1.18 - archR, 0.25);
  hShape.absarc(1.18, 0.34, archR, Math.PI * 1.04, -0.04, true);
  hShape.closePath();
  const hatchBody = extrudeSideProfile(hShape, 1.72, 0.05, 0.065, 4);

  const hGlass = new THREE.Shape();
  hGlass.moveTo(0.84, 0.91);
  hGlass.bezierCurveTo(0.62, 1.22, 0.38, 1.40, -0.08, 1.42);
  hGlass.lineTo(-1.05, 1.40);
  hGlass.quadraticCurveTo(-1.38, 1.32, -1.62, 0.95);
  hGlass.lineTo(-1.62, 0.88);
  hGlass.lineTo(0.84, 0.88);
  hGlass.closePath();
  const hatchGlass = extrudeSideProfile(hGlass, 1.48, 0.015, 0.03, 3);

  const hRoof = new THREE.Shape();
  hRoof.moveTo(0.32, 1.38);
  hRoof.lineTo(-1.08, 1.39);
  hRoof.lineTo(-1.26, 1.44); // sporty rear hatch spoiler lip
  hRoof.lineTo(-1.22, 1.33);
  hRoof.lineTo(0.32, 1.34);
  hRoof.closePath();
  const hatchRoof = extrudeSideProfile(hRoof, 1.40, 0.02, 0.03, 3);

  // 3. SUV (taller stance, bold hood, upright rear tailgate)
  const suvArch = 0.44;
  const uShape = new THREE.Shape();
  uShape.moveTo(2.06, 0.34);
  uShape.quadraticCurveTo(2.22, 0.42, 2.22, 0.68);
  uShape.quadraticCurveTo(2.18, 0.94, 1.98, 1.00);
  uShape.lineTo(0.95, 1.06);
  uShape.lineTo(-1.92, 1.08);
  uShape.quadraticCurveTo(-2.14, 1.02, -2.18, 0.72);
  uShape.quadraticCurveTo(-2.18, 0.44, -2.02, 0.34);
  uShape.lineTo(-1.36 - suvArch, 0.32);
  uShape.absarc(-1.36, 0.40, suvArch, Math.PI * 1.04, -0.04, true);
  uShape.lineTo(1.38 - suvArch, 0.32);
  uShape.absarc(1.38, 0.40, suvArch, Math.PI * 1.04, -0.04, true);
  uShape.closePath();
  const suvBody = extrudeSideProfile(uShape, 1.90, 0.06, 0.075, 4);

  const uGlass = new THREE.Shape();
  uGlass.moveTo(0.96, 1.05);
  uGlass.lineTo(0.45, 1.62);
  uGlass.lineTo(-1.66, 1.62);
  uGlass.lineTo(-1.98, 1.07);
  uGlass.closePath();
  const suvGlass = extrudeSideProfile(uGlass, 1.66, 0.015, 0.035, 3);

  const uRoof = new THREE.Shape();
  uRoof.moveTo(0.48, 1.60);
  uRoof.lineTo(-1.72, 1.60);
  uRoof.lineTo(-1.76, 1.68);
  uRoof.lineTo(0.42, 1.68);
  uRoof.closePath();
  const suvRoof = extrudeSideProfile(uRoof, 1.62, 0.025, 0.035, 3);

  // 4. DELIVERY VAN / AMBULANCE body
  const vShape = new THREE.Shape();
  vShape.moveTo(2.38, 0.32);
  vShape.quadraticCurveTo(2.55, 0.42, 2.55, 0.85);
  vShape.lineTo(2.32, 1.15);
  vShape.lineTo(1.48, 1.98);
  vShape.lineTo(1.12, 2.26);
  vShape.lineTo(-2.44, 2.28);
  vShape.quadraticCurveTo(-2.58, 2.20, -2.58, 1.95);
  vShape.lineTo(-2.58, 0.42);
  vShape.quadraticCurveTo(-2.54, 0.32, -2.35, 0.32);
  vShape.lineTo(-1.62 - archR, 0.32);
  vShape.absarc(-1.62, 0.38, archR, Math.PI * 1.04, -0.04, true);
  vShape.lineTo(1.62 - archR, 0.32);
  vShape.absarc(1.62, 0.38, archR, Math.PI * 1.04, -0.04, true);
  vShape.closePath();
  const vanBody = extrudeSideProfile(vShape, 2.02, 0.055, 0.07, 4);

  const vGlass = new THREE.Shape();
  vGlass.moveTo(2.26, 1.18);
  vGlass.lineTo(1.46, 1.94);
  vGlass.lineTo(0.84, 1.94);
  vGlass.lineTo(0.84, 1.18);
  vGlass.closePath();
  const vanGlass = extrudeSideProfile(vGlass, 2.06, 0.01, 0.02, 2);

  // 5. CITY BUS body (long sleek low-floor transit bus)
  const bShape = new THREE.Shape();
  bShape.moveTo(4.78, 0.36);
  bShape.lineTo(4.95, 0.56);
  bShape.lineTo(4.95, 2.68);
  bShape.quadraticCurveTo(4.92, 2.86, 4.65, 2.88);
  bShape.lineTo(-4.72, 2.88);
  bShape.quadraticCurveTo(-4.95, 2.84, -4.95, 2.62);
  bShape.lineTo(-4.95, 0.45);
  bShape.quadraticCurveTo(-4.88, 0.36, -4.65, 0.36);
  bShape.closePath();
  const busBody = extrudeSideProfile(bShape, 2.42, 0.06, 0.07, 3);

  // 6. SCHOOL BUS body (protruding front hood nose)
  const sbShape = new THREE.Shape();
  sbShape.moveTo(4.25, 0.42);
  sbShape.lineTo(4.42, 0.62);
  sbShape.lineTo(4.40, 1.38);
  sbShape.lineTo(3.48, 1.48);
  sbShape.lineTo(3.15, 2.74);
  sbShape.quadraticCurveTo(3.05, 2.86, 2.85, 2.86);
  sbShape.lineTo(-4.15, 2.86);
  sbShape.quadraticCurveTo(-4.35, 2.80, -4.35, 2.58);
  sbShape.lineTo(-4.35, 0.52);
  sbShape.quadraticCurveTo(-4.28, 0.42, -4.08, 0.42);
  sbShape.closePath();
  const schoolBusBody = extrudeSideProfile(sbShape, 2.34, 0.05, 0.06, 3);

  // 7. AUTO-RICKSHAW green lower shell + yellow rounded canopy roof
  const arLow = new THREE.Shape();
  arLow.moveTo(1.12, 0.28);
  arLow.quadraticCurveTo(1.30, 0.42, 1.28, 0.78);
  arLow.lineTo(1.06, 1.05);
  arLow.lineTo(0.45, 0.96);
  arLow.lineTo(-0.08, 0.52);
  arLow.lineTo(-0.48, 0.52);
  arLow.lineTo(-0.56, 0.96);
  arLow.lineTo(-1.18, 0.96);
  arLow.lineTo(-1.26, 0.44);
  arLow.lineTo(-1.14, 0.28);
  arLow.closePath();
  const autoLower = extrudeSideProfile(arLow, 1.26, 0.04, 0.05, 3);

  const arTop = new THREE.Shape();
  arTop.moveTo(1.02, 1.04);
  arTop.lineTo(0.76, 1.62);
  arTop.quadraticCurveTo(0.62, 1.78, 0.32, 1.78);
  arTop.lineTo(-0.92, 1.76);
  arTop.quadraticCurveTo(-1.20, 1.70, -1.24, 1.42);
  arTop.lineTo(-1.18, 0.95);
  arTop.lineTo(0.65, 0.95);
  arTop.lineTo(1.02, 1.04);
  arTop.closePath();
  const autoRoof = extrudeSideProfile(arTop, 1.28, 0.045, 0.055, 3);

  const grilleShape = new THREE.Shape();
  grilleShape.moveTo(-0.44, 0.13);
  grilleShape.lineTo(0.44, 0.13);
  grilleShape.lineTo(0.35, -0.13);
  grilleShape.lineTo(-0.35, -0.13);
  grilleShape.closePath();
  const grille = new THREE.ExtrudeGeometry(grilleShape, {
    depth: 0.08,
    bevelEnabled: true,
    bevelSize: 0.015,
    bevelThickness: 0.015,
    bevelSegments: 2,
  });
  grille.translate(0, 0, -0.04);

  const plate = new THREE.BoxGeometry(0.38, 0.095, 0.03);
  const mirrorArm = new THREE.BoxGeometry(0.12, 0.036, 0.05);
  const mirrorCap = new THREE.BoxGeometry(0.13, 0.085, 0.11);
  const doorHandle = new THREE.BoxGeometry(0.04, 0.03, 0.15);
  const shadowPlane = new THREE.PlaneGeometry(1, 1);
  shadowPlane.rotateX(-Math.PI / 2);

  cachedSharedPack = {
    tyre,
    rimOuter,
    rimSpoke,
    rimHub,
    wheelWell,
    sedanBody,
    sedanRoof,
    sedanGlass,
    sedanPillar,
    hatchBody,
    hatchRoof,
    hatchGlass,
    suvBody,
    suvRoof,
    suvGlass,
    vanBody,
    vanGlass,
    busBody,
    schoolBusBody,
    autoLower,
    autoRoof,
    grille,
    plate,
    mirrorArm,
    mirrorCap,
    doorHandle,
    shadowPlane,
  };
  return cachedSharedPack;
}
