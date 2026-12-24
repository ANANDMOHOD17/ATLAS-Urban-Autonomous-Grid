import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { createSeededRandom } from '../utils/seededRandom';
import { normalizeGeometryBaseToZero } from './groundPlacement';

export type TreeVariety =
  | 'broadleaf-shade'
  | 'roadside-medium'
  | 'evergreen-pine'
  | 'ornamental-red'
  | 'ornamental-blue'
  | 'small-ornamental';

export interface TreeGeometryAsset {
  trunk: THREE.BufferGeometry;
  foliage: THREE.BufferGeometry;
  height: number;
}

export interface VegetationAssetPack {
  trees: Record<TreeVariety, TreeGeometryAsset>;
  shrub: THREE.BufferGeometry;
  soilPit: THREE.BufferGeometry;
  barkMaterial: THREE.MeshStandardMaterial;
  soilMaterial: THREE.MeshStandardMaterial;
  foliageMaterials: Record<'green' | 'pine' | 'red' | 'blue' | 'small', THREE.MeshStandardMaterial>;
  shrubMaterial: THREE.MeshStandardMaterial;
  windUniforms: {
    uWindTime: { value: number };
    uWindAmp: { value: number };
  };
}

let cachedPack: VegetationAssetPack | null = null;

function createBarkTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = '#6b4f3b';
  ctx.fillRect(0, 0, 128, 128);
  const rng = createSeededRandom(9101);
  for (let i = 0; i < 180; i++) {
    const x = rng() * 128;
    const y = rng() * 128;
    const w = 1.5 + rng() * 3.5;
    const h = 14 + rng() * 36;
    ctx.fillStyle = rng() > 0.45 ? 'rgba(54, 37, 25, 0.42)' : 'rgba(134, 104, 80, 0.28)';
    ctx.fillRect(x, y, w, h);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 3);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createLeafDetailTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = '#dcdcdc';
  ctx.fillRect(0, 0, 128, 128);
  const rng = createSeededRandom(4812);
  for (let i = 0; i < 320; i++) {
    const x = rng() * 128;
    const y = rng() * 128;
    const rx = 3 + rng() * 6;
    const ry = 2 + rng() * 4.5;
    const rot = rng() * Math.PI;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    ctx.fillStyle = rng() > 0.4 ? 'rgba(255,255,255,0.22)' : 'rgba(55,65,55,0.24)';
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function prepareNonIndexed(
  geo: THREE.BufferGeometry,
  shadeColor?: { inner: THREE.Color; outer: THREE.Color; center: THREE.Vector3 }
): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  g.computeVertexNormals();
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  if (!g.getAttribute('uv')) {
    const uvs = new Float32Array(pos.count * 2);
    for (let i = 0; i < pos.count; i++) {
      uvs[i * 2] = pos.getX(i) * 0.4 + 0.5;
      uvs[i * 2 + 1] = pos.getY(i) * 0.4 + 0.5;
    }
    g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  }

  if (shadeColor) {
    const colors = new Float32Array(pos.count * 3);
    const v = new THREE.Vector3();
    const c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i);
      // Natural self-occlusion: lower/inner leaf vertices darker, upper sunlit crown brighter
      const dy = THREE.MathUtils.clamp((v.y - shadeColor.center.y) * 0.36 + 0.52, 0.08, 1.0);
      const radial = THREE.MathUtils.clamp(Math.hypot(v.x, v.z) * 0.24, 0.0, 0.35);
      const t = THREE.MathUtils.clamp(dy * 0.78 + radial, 0, 1);
      c.copy(shadeColor.inner).lerp(shadeColor.outer, t);
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  }

  return g;
}

function makeLimbSegment(
  start: THREE.Vector3,
  end: THREE.Vector3,
  rBottom: number,
  rTop: number,
  radialSegments = 7
): THREE.BufferGeometry {
  const dir = new THREE.Vector3().subVectors(end, start);
  const len = dir.length();
  const cyl = new THREE.CylinderGeometry(rTop, rBottom, len, radialSegments, 1);
  // Orient +Y cylinder along dir and place midpoint between start and end
  const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
  const mid = new THREE.Vector3().addVectors(start, end).multiplyScalar(0.5);
  const mat = new THREE.Matrix4().compose(mid, quat, new THREE.Vector3(1, 1, 1));
  cyl.applyMatrix4(mat);
  return prepareNonIndexed(cyl);
}

function makeOrganicLobe(
  center: THREE.Vector3,
  rx: number,
  ry: number,
  rz: number,
  seed: number,
  shade: { inner: THREE.Color; outer: THREE.Color; crownCenter: THREE.Vector3 },
  detail = 2
): THREE.BufferGeometry {
  const rng = createSeededRandom(seed);
  const geo = new THREE.IcosahedronGeometry(1, detail);
  const nonIdx = geo.index ? geo.toNonIndexed() : geo.clone();
  const pos = nonIdx.getAttribute('position') as THREE.BufferAttribute;

  // Deterministic smooth vertex displacement per spatial coordinate (so shared vertices stay welded)
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const ripple =
      1.0 +
      0.13 * Math.sin(x * 3.7 + seed * 0.1) +
      0.11 * Math.cos(z * 4.1 + seed * 0.2) +
      0.08 * Math.sin(y * 3.3 + rng() * 0.05);
    pos.setXYZ(i, x * rx * ripple + center.x, y * ry * ripple + center.y, z * rz * ripple + center.z);
  }
  nonIdx.computeVertexNormals();
  return prepareNonIndexed(nonIdx, {
    inner: shade.inner,
    outer: shade.outer,
    center: shade.crownCenter,
  });
}

function buildTrunkWithRootsAndBranches(
  trunkHeight: number,
  baseR: number,
  midR: number,
  branches: { startY: number; end: THREE.Vector3; rStart: number; rEnd: number }[],
  rootCount = 4
): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];

  // Lower & upper main trunk segments for gentle natural taper
  parts.push(
    makeLimbSegment(
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0.03, trunkHeight * 0.55, -0.02),
      baseR,
      midR,
      8
    )
  );
  parts.push(
    makeLimbSegment(
      new THREE.Vector3(0.03, trunkHeight * 0.52, -0.02),
      new THREE.Vector3(0, trunkHeight, 0),
      midR * 1.02,
      midR * 0.52,
      7
    )
  );

  // Flared root buttresses anchoring the trunk visibly onto ground y = 0
  for (let i = 0; i < rootCount; i++) {
    const ang = (i / rootCount) * Math.PI * 2 + 0.35;
    const rx = Math.cos(ang);
    const rz = Math.sin(ang);
    parts.push(
      makeLimbSegment(
        new THREE.Vector3(rx * baseR * 1.55, 0.0, rz * baseR * 1.55),
        new THREE.Vector3(rx * baseR * 0.45, 0.46, rz * baseR * 0.45),
        baseR * 0.58,
        baseR * 0.34,
        6
      )
    );
  }

  // Primary & secondary limbs reaching directly into foliage clusters
  branches.forEach((b) => {
    const origin = new THREE.Vector3(0.02, b.startY, 0);
    parts.push(makeLimbSegment(origin, b.end, b.rStart, b.rEnd, 6));
  });

  const merged = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  return normalizeGeometryBaseToZero(merged);
}

function buildMultiLobeCanopy(
  lobes: { pos: [number, number, number]; rx: number; ry: number; rz: number }[],
  innerHex: string,
  outerHex: string,
  crownCenterY: number,
  seedBase: number
): THREE.BufferGeometry {
  const shade = {
    inner: new THREE.Color(innerHex),
    outer: new THREE.Color(outerHex),
    crownCenter: new THREE.Vector3(0, crownCenterY, 0),
  };
  const parts = lobes.map((l, idx) =>
    makeOrganicLobe(
      new THREE.Vector3(...l.pos),
      l.rx,
      l.ry,
      l.rz,
      seedBase + idx * 17,
      shade,
      2
    )
  );
  const merged = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  return merged;
}

function buildEvergreenPineAsset(): TreeGeometryAsset {
  const trunk = buildTrunkWithRootsAndBranches(
    4.65,
    0.27,
    0.16,
    [
      { startY: 1.75, end: new THREE.Vector3(0.95, 2.05, 0.4), rStart: 0.08, rEnd: 0.03 },
      { startY: 1.9, end: new THREE.Vector3(-0.85, 2.2, -0.5), rStart: 0.08, rEnd: 0.03 },
      { startY: 2.55, end: new THREE.Vector3(-0.4, 2.8, 0.8), rStart: 0.07, rEnd: 0.025 },
      { startY: 2.75, end: new THREE.Vector3(0.55, 3.05, -0.7), rStart: 0.07, rEnd: 0.025 },
    ],
    4
  );

  // 5 layered scalloped pine bough tiers instead of a flat single cone
  const shade = {
    inner: new THREE.Color('#234c2a'),
    outer: new THREE.Color('#47874b'),
    crownCenter: new THREE.Vector3(0, 3.6, 0),
  };
  const tiers = [
    { y: 1.95, r: 1.62, h: 1.25, lobes: 7 },
    { y: 2.68, r: 1.38, h: 1.15, lobes: 6 },
    { y: 3.36, r: 1.12, h: 1.05, lobes: 6 },
    { y: 4.02, r: 0.84, h: 0.95, lobes: 5 },
    { y: 4.65, r: 0.54, h: 0.88, lobes: 4 },
  ];
  const parts: THREE.BufferGeometry[] = [];
  tiers.forEach((tier, tIdx) => {
    // Central bough skirt
    const skirt = new THREE.ConeGeometry(tier.r * 0.86, tier.h, 8);
    skirt.translate(0, tier.y + tier.h * 0.35, 0);
    parts.push(
      prepareNonIndexed(skirt, {
        inner: shade.inner,
        outer: shade.outer,
        center: shade.crownCenter,
      })
    );
    // Ring of overhanging pine needles/bough clusters around each whorl
    for (let k = 0; k < tier.lobes; k++) {
      const a = (k / tier.lobes) * Math.PI * 2 + tIdx * 0.55;
      const cx = Math.cos(a) * tier.r * 0.56;
      const cz = Math.sin(a) * tier.r * 0.56;
      parts.push(
        makeOrganicLobe(
          new THREE.Vector3(cx, tier.y + 0.18, cz),
          tier.r * 0.5,
          tier.h * 0.36,
          tier.r * 0.48,
          700 + tIdx * 31 + k,
          shade,
          1
        )
      );
    }
  });

  // Top spire crown tip
  parts.push(
    makeOrganicLobe(new THREE.Vector3(0, 5.2, 0), 0.32, 0.52, 0.32, 999, shade, 1)
  );

  const foliage = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  return { trunk, foliage, height: 5.7 };
}

function buildShrubGeometry(): THREE.BufferGeometry {
  const shade = {
    inner: new THREE.Color('#27542d'),
    outer: new THREE.Color('#53944c'),
    crownCenter: new THREE.Vector3(0, 0.45, 0),
  };
  const lobes = [
    { pos: [0, 0.46, 0] as [number, number, number], rx: 0.54, ry: 0.44, rz: 0.52 },
    { pos: [-0.36, 0.34, 0.2] as [number, number, number], rx: 0.38, ry: 0.32, rz: 0.36 },
    { pos: [0.35, 0.35, -0.18] as [number, number, number], rx: 0.39, ry: 0.33, rz: 0.37 },
    { pos: [0.16, 0.32, 0.36] as [number, number, number], rx: 0.35, ry: 0.3, rz: 0.34 },
    { pos: [-0.22, 0.32, -0.34] as [number, number, number], rx: 0.36, ry: 0.3, rz: 0.35 },
  ];
  const parts = lobes.map((l, idx) =>
    makeOrganicLobe(new THREE.Vector3(...l.pos), l.rx, l.ry, l.rz, 500 + idx * 13, shade, 2)
  );
  const merged = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  return normalizeGeometryBaseToZero(merged);
}

function applyCanopyWindShader(
  mat: THREE.MeshStandardMaterial,
  windUniforms: VegetationAssetPack['windUniforms'],
  baseThresholdY: number,
  ampScale = 1.0
) {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = windUniforms.uWindTime;
    shader.uniforms.uWindAmp = windUniforms.uWindAmp;

    shader.vertexShader =
      `uniform float uWindTime;\nuniform float uWindAmp;\n` + shader.vertexShader;

    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      `
      #include <begin_vertex>
      float crownWeight = clamp((position.y - ${baseThresholdY.toFixed(2)}) * 0.30, 0.0, 1.0);
      crownWeight = crownWeight * crownWeight;
      #ifdef USE_INSTANCING
        float wPhase = instanceMatrix[3][0] * 0.37 + instanceMatrix[3][2] * 0.29;
      #else
        float wPhase = 0.0;
      #endif
      float wGust = sin(uWindTime * 1.45 + wPhase) + 0.42 * cos(uWindTime * 2.25 + wPhase * 1.6 + position.x * 1.1);
      transformed.x += wGust * uWindAmp * ${ampScale.toFixed(2)} * crownWeight;
      transformed.z += cos(uWindTime * 1.12 + wPhase * 1.3 + position.z) * uWindAmp * ${(0.72 * ampScale).toFixed(2)} * crownWeight;
      `
    );
  };
  mat.customProgramCacheKey = () => `atlas-canopy-wind-${baseThresholdY}-${ampScale}`;
}

export function getVegetationAssetPack(): VegetationAssetPack {
  if (cachedPack) return cachedPack;

  const barkTex = createBarkTexture();
  const leafTex = createLeafDetailTexture();
  const windUniforms = {
    uWindTime: { value: 0 },
    uWindAmp: { value: 0.055 },
  };

  // 1. Broadleaf Shade Tree (Large Park & Courtyard Oak/Banyan)
  const broadleafTrunk = buildTrunkWithRootsAndBranches(2.95, 0.30, 0.19, [
    { startY: 2.05, end: new THREE.Vector3(1.15, 3.55, 0.55), rStart: 0.12, rEnd: 0.055 },
    { startY: 2.2, end: new THREE.Vector3(-1.1, 3.45, 0.65), rStart: 0.115, rEnd: 0.05 },
    { startY: 2.35, end: new THREE.Vector3(0.25, 3.65, -1.15), rStart: 0.115, rEnd: 0.05 },
    { startY: 2.65, end: new THREE.Vector3(-0.65, 4.15, -0.45), rStart: 0.095, rEnd: 0.045 },
    { startY: 2.75, end: new THREE.Vector3(0.65, 4.25, -0.2), rStart: 0.09, rEnd: 0.045 },
  ]);
  const broadleafFoliage = buildMultiLobeCanopy(
    [
      { pos: [0, 4.45, 0], rx: 1.55, ry: 1.25, rz: 1.52 },
      { pos: [1.18, 3.72, 0.52], rx: 1.15, ry: 0.92, rz: 1.08 },
      { pos: [-1.14, 3.64, 0.62], rx: 1.12, ry: 0.9, rz: 1.1 },
      { pos: [0.22, 3.78, -1.16], rx: 1.14, ry: 0.92, rz: 1.1 },
      { pos: [-0.72, 4.22, -0.52], rx: 1.05, ry: 0.88, rz: 1.02 },
      { pos: [0.68, 4.32, -0.25], rx: 1.02, ry: 0.86, rz: 1.0 },
      { pos: [0.05, 5.1, 0.12], rx: 1.08, ry: 0.84, rz: 1.06 },
      { pos: [-0.25, 3.5, 1.05], rx: 0.95, ry: 0.82, rz: 0.92 },
    ],
    '#2a5c31',
    '#66ab54',
    4.0,
    101
  );

  // 2. Roadside Medium Boulevard Tree (clean 2m trunk clearance, balanced oval crown)
  const roadsideTrunk = buildTrunkWithRootsAndBranches(2.65, 0.23, 0.15, [
    { startY: 2.05, end: new THREE.Vector3(0.75, 3.15, 0.4), rStart: 0.09, rEnd: 0.045 },
    { startY: 2.1, end: new THREE.Vector3(-0.72, 3.12, -0.45), rStart: 0.09, rEnd: 0.045 },
    { startY: 2.25, end: new THREE.Vector3(-0.35, 3.35, 0.65), rStart: 0.08, rEnd: 0.04 },
    { startY: 2.3, end: new THREE.Vector3(0.35, 3.4, -0.62), rStart: 0.08, rEnd: 0.04 },
  ]);
  const roadsideFoliage = buildMultiLobeCanopy(
    [
      { pos: [0, 3.75, 0], rx: 1.25, ry: 1.12, rz: 1.25 },
      { pos: [0.76, 3.28, 0.36], rx: 0.86, ry: 0.78, rz: 0.85 },
      { pos: [-0.74, 3.24, -0.42], rx: 0.85, ry: 0.76, rz: 0.84 },
      { pos: [-0.34, 3.42, 0.64], rx: 0.82, ry: 0.74, rz: 0.82 },
      { pos: [0.34, 3.45, -0.6], rx: 0.82, ry: 0.74, rz: 0.82 },
      { pos: [0, 4.42, 0], rx: 0.84, ry: 0.72, rz: 0.84 },
    ],
    '#2e6436',
    '#61a352',
    3.5,
    202
  );

  // 3. Red Ornamental Tree (spreading maple/blossom canopy)
  const redTrunk = buildTrunkWithRootsAndBranches(2.45, 0.24, 0.15, [
    { startY: 1.55, end: new THREE.Vector3(1.05, 2.85, 0.32), rStart: 0.10, rEnd: 0.045 },
    { startY: 1.68, end: new THREE.Vector3(-0.98, 2.95, 0.45), rStart: 0.10, rEnd: 0.045 },
    { startY: 1.82, end: new THREE.Vector3(0.15, 3.05, -0.95), rStart: 0.095, rEnd: 0.04 },
    { startY: 2.15, end: new THREE.Vector3(-0.35, 3.55, -0.15), rStart: 0.08, rEnd: 0.035 },
  ]);
  const redFoliage = buildMultiLobeCanopy(
    [
      { pos: [0, 3.68, 0], rx: 1.38, ry: 0.92, rz: 1.35 },
      { pos: [1.05, 2.98, 0.34], rx: 1.04, ry: 0.72, rz: 1.02 },
      { pos: [-0.98, 3.04, 0.46], rx: 1.02, ry: 0.72, rz: 0.98 },
      { pos: [0.16, 3.14, -0.96], rx: 1.0, ry: 0.72, rz: 0.98 },
      { pos: [-0.36, 3.75, -0.15], rx: 0.95, ry: 0.68, rz: 0.94 },
      { pos: [0.22, 4.18, 0.16], rx: 0.85, ry: 0.62, rz: 0.85 },
    ],
    '#7c2d25',
    '#d9624c',
    3.3,
    303
  );

  // 4. Blue Ornamental Tree (graceful billowing slate-blue crown)
  const blueTrunk = buildTrunkWithRootsAndBranches(2.6, 0.24, 0.15, [
    { startY: 1.75, end: new THREE.Vector3(0.95, 3.15, -0.35), rStart: 0.095, rEnd: 0.045 },
    { startY: 1.85, end: new THREE.Vector3(-0.88, 3.25, 0.48), rStart: 0.095, rEnd: 0.045 },
    { startY: 2.05, end: new THREE.Vector3(0.28, 3.45, 0.88), rStart: 0.085, rEnd: 0.04 },
    { startY: 2.25, end: new THREE.Vector3(-0.25, 3.75, -0.65), rStart: 0.08, rEnd: 0.035 },
  ]);
  const blueFoliage = buildMultiLobeCanopy(
    [
      { pos: [0, 3.92, 0], rx: 1.32, ry: 1.08, rz: 1.32 },
      { pos: [0.95, 3.28, -0.35], rx: 0.95, ry: 0.82, rz: 0.92 },
      { pos: [-0.88, 3.35, 0.48], rx: 0.94, ry: 0.8, rz: 0.94 },
      { pos: [0.28, 3.55, 0.86], rx: 0.88, ry: 0.78, rz: 0.88 },
      { pos: [-0.25, 3.85, -0.62], rx: 0.88, ry: 0.78, rz: 0.86 },
      { pos: [0.1, 4.55, 0.05], rx: 0.84, ry: 0.72, rz: 0.84 },
    ],
    '#2f526e',
    '#6ba1c9',
    3.6,
    404
  );

  // 5. Small Ornamental Park/Planter Tree
  const smallTrunk = buildTrunkWithRootsAndBranches(1.85, 0.16, 0.10, [
    { startY: 1.15, end: new THREE.Vector3(0.6, 2.05, 0.25), rStart: 0.065, rEnd: 0.03 },
    { startY: 1.22, end: new THREE.Vector3(-0.58, 2.1, -0.28), rStart: 0.065, rEnd: 0.03 },
    { startY: 1.38, end: new THREE.Vector3(0.05, 2.25, -0.55), rStart: 0.06, rEnd: 0.028 },
  ]);
  const smallFoliage = buildMultiLobeCanopy(
    [
      { pos: [0, 2.48, 0], rx: 0.94, ry: 0.78, rz: 0.94 },
      { pos: [0.58, 2.15, 0.24], rx: 0.66, ry: 0.56, rz: 0.65 },
      { pos: [-0.56, 2.18, -0.26], rx: 0.66, ry: 0.56, rz: 0.65 },
      { pos: [0.06, 2.32, -0.52], rx: 0.64, ry: 0.54, rz: 0.64 },
      { pos: [0, 2.95, 0], rx: 0.62, ry: 0.52, rz: 0.62 },
    ],
    '#346b3b',
    '#78b85f',
    2.35,
    505
  );

  const pineAsset = buildEvergreenPineAsset();
  const shrub = buildShrubGeometry();

  // Raised planter collar / tree pit ring for street/plaza trees (base sits cleanly at y = 0)
  const soilPit = normalizeGeometryBaseToZero(new THREE.CylinderGeometry(0.72, 0.78, 0.14, 14));

  const barkMaterial = new THREE.MeshStandardMaterial({
    color: '#80624d',
    map: barkTex,
    roughness: 0.94,
    metalness: 0.0,
  });

  const soilMaterial = new THREE.MeshStandardMaterial({
    color: '#3f3227',
    roughness: 0.97,
    metalness: 0.0,
  });

  const makeFoliageMat = (thresholdY: number, ampScale = 1.0) => {
    const m = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      map: leafTex,
      vertexColors: true,
      roughness: 0.85,
      metalness: 0.0,
    });
    applyCanopyWindShader(m, windUniforms, thresholdY, ampScale);
    return m;
  };

  const shrubMaterial = makeFoliageMat(0.28, 0.45);

  cachedPack = {
    trees: {
      'broadleaf-shade': { trunk: broadleafTrunk, foliage: broadleafFoliage, height: 5.9 },
      'roadside-medium': { trunk: roadsideTrunk, foliage: roadsideFoliage, height: 5.1 },
      'evergreen-pine': pineAsset,
      'ornamental-red': { trunk: redTrunk, foliage: redFoliage, height: 4.8 },
      'ornamental-blue': { trunk: blueTrunk, foliage: blueFoliage, height: 5.2 },
      'small-ornamental': { trunk: smallTrunk, foliage: smallFoliage, height: 3.5 },
    },
    shrub,
    soilPit,
    barkMaterial,
    soilMaterial,
    foliageMaterials: {
      green: makeFoliageMat(1.85, 1.0),
      pine: makeFoliageMat(1.65, 0.85),
      red: makeFoliageMat(1.5, 1.05),
      blue: makeFoliageMat(1.65, 1.0),
      small: makeFoliageMat(1.1, 0.75),
    },
    shrubMaterial,
    windUniforms,
  };

  return cachedPack;
}
