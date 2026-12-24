/**
 * Procedural Binary GLB Generator for ATLAS – Urban Autonomous Grid
 * Generates a realistic, UV-mapped, multi-material, 21-bone SkinnedMesh human character
 * (inspired by the light-grey hoodie, blue denim jeans, white sneakers reference)
 * with embedded PNG PBR textures and 6 glTF skeletal animation clips:
 *   Idle, Walk, Run, TurnLeft, TurnRight, Stop
 *
 * Output: public/models/atlas_human.glb
 */

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const OUT_DIR = path.join(ROOT, 'public', 'models');
const OUT_FILE = path.join(OUT_DIR, 'atlas_human.glb');

// ============================================================================
// 1. Minimal Pure-Node RGBA PNG Encoder (for embedded glTF baseColor textures)
// ============================================================================
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodeRGBAtoPNG(width, height, rgba) {
  const stride = width * 4 + 1;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const rowOff = y * stride;
    raw[rowOff] = 0; // filter None
    rgba.copy(raw, rowOff + 1, y * width * 4, (y + 1) * width * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const idat = zlib.deflateSync(raw, { level: 6 });
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function makePixelBuffer(w, h, r, g, b, a = 255) {
  const buf = Buffer.alloc(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    buf[i * 4] = r;
    buf[i * 4 + 1] = g;
    buf[i * 4 + 2] = b;
    buf[i * 4 + 3] = a;
  }
  return buf;
}

function blendPixel(buf, w, h, x, y, r, g, b, alpha) {
  const ix = Math.round(x);
  const iy = Math.round(y);
  if (ix < 0 || ix >= w || iy < 0 || iy >= h) return;
  const idx = (iy * w + ix) * 4;
  const a = Math.max(0, Math.min(1, alpha));
  buf[idx] = Math.round(buf[idx] * (1 - a) + r * a);
  buf[idx + 1] = Math.round(buf[idx + 1] * (1 - a) + g * a);
  buf[idx + 2] = Math.round(buf[idx + 2] * (1 - a) + b * a);
}

function fillEllipse(buf, w, h, cx, cy, rx, ry, r, g, b, alpha = 1, feather = 0.25) {
  const x0 = Math.max(0, Math.floor(cx - rx - 2));
  const x1 = Math.min(w - 1, Math.ceil(cx + rx + 2));
  const y0 = Math.max(0, Math.floor(cy - ry - 2));
  const y1 = Math.min(h - 1, Math.ceil(cy + ry + 2));
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const dx = (x - cx) / rx;
      const dy = (y - cy) / ry;
      const d = Math.hypot(dx, dy);
      if (d <= 1) {
        const edge = d > 1 - feather ? Math.max(0, (1 - d) / feather) : 1;
        blendPixel(buf, w, h, x, y, r, g, b, alpha * edge);
      }
    }
  }
}

function drawCapsule(buf, w, h, x0, y0, x1, y1, radius, r, g, b, alpha = 1) {
  const steps = Math.max(4, Math.ceil(Math.hypot(x1 - x0, y1 - y0)));
  for (let s = 0; s <= steps; s++) {
    const t = s / steps;
    fillEllipse(
      buf,
      w,
      h,
      x0 + (x1 - x0) * t,
      y0 + (y1 - y0) * t,
      radius,
      radius,
      r,
      g,
      b,
      alpha,
      0.35
    );
  }
}

function hash2(x, y) {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return n - Math.floor(n);
}

// Generate all 5 character textures matching reference aesthetic
function buildTextures() {
  // 1. Skin + realistic facial features (512x512, UV: u=0.5 front center, v=0 top of head -> 1 chin/neck)
  const fw = 512,
    fh = 512;
  const face = makePixelBuffer(fw, fh, 218, 165, 134);
  for (let y = 0; y < fh; y++) {
    for (let x = 0; x < fw; x++) {
      const n = (hash2(x, y) - 0.5) * 6;
      const u = x / fw;
      const v = y / fh;
      // Subtle warm blush on cheeks & natural skin subsurface variance
      const distCenter = Math.abs(u - 0.5);
      const backShade = Math.min(1, distCenter * 2.2) * 14;
      const idx = (y * fw + x) * 4;
      face[idx] = Math.max(0, Math.min(255, face[idx] + n - backShade));
      face[idx + 1] = Math.max(0, Math.min(255, face[idx + 1] + n * 0.8 - backShade * 0.9));
      face[idx + 2] = Math.max(0, Math.min(255, face[idx + 2] + n * 0.7 - backShade * 0.8));
      // Ear shadow hints around u ~ 0.25 and 0.75
      if (v > 0.42 && v < 0.64 && (Math.abs(u - 0.24) < 0.035 || Math.abs(u - 0.76) < 0.035)) {
        face[idx] -= 18;
        face[idx + 1] -= 20;
        face[idx + 2] -= 18;
      }
    }
  }
  // Subtle forehead crease & eye-socket warm shadow
  fillEllipse(face, fw, fh, 226, 222, 22, 14, 166, 114, 90, 0.52, 0.65);
  fillEllipse(face, fw, fh, 286, 222, 22, 14, 166, 114, 90, 0.52, 0.65);
  // Subtle warm cheeks & facial shading
  fillEllipse(face, fw, fh, 204, 266, 28, 18, 210, 124, 108, 0.25, 0.8);
  fillEllipse(face, fw, fh, 308, 266, 28, 18, 210, 124, 108, 0.25, 0.8);
  // Clean trimmed jawline stubble (soft, natural along lower jaw)
  fillEllipse(face, fw, fh, 256, 362, 54, 42, 86, 64, 52, 0.32, 0.75);
  fillEllipse(face, fw, fh, 256, 314, 24, 7, 86, 64, 52, 0.28, 0.65);
  // Nose bridge highlight + tip + nostrils
  drawCapsule(face, fw, fh, 256, 216, 256, 284, 5.5, 240, 194, 164, 0.45);
  fillEllipse(face, fw, fh, 256, 294, 14, 6, 146, 98, 78, 0.48, 0.55);
  fillEllipse(face, fw, fh, 248, 292, 4.5, 3.2, 86, 52, 42, 0.68, 0.35);
  fillEllipse(face, fw, fh, 264, 292, 4.5, 3.2, 86, 52, 42, 0.68, 0.35);
  // Expressive natural eyebrows
  drawCapsule(face, fw, fh, 206, 203, 242, 206, 4.5, 28, 22, 20, 0.94);
  drawCapsule(face, fw, fh, 270, 206, 306, 203, 4.5, 28, 22, 20, 0.94);
  // Crisp almond eyes (larger readability at close-up & mid distance)
  for (const ex of [226, 286]) {
    fillEllipse(face, fw, fh, ex, 224, 15, 7.2, 245, 247, 250, 0.98, 0.22);
    fillEllipse(face, fw, fh, ex, 224, 7.2, 6.8, 46, 31, 22, 0.98, 0.18);
    fillEllipse(face, fw, fh, ex, 224, 3.6, 3.6, 12, 10, 10, 1, 0.18);
    fillEllipse(face, fw, fh, ex + 2.4, 221.5, 1.8, 1.8, 255, 255, 255, 0.95, 0.15);
    drawCapsule(face, fw, fh, ex - 14, 218, ex + 14, 218, 2.0, 28, 20, 18, 0.92);
  }
  // Natural lips
  fillEllipse(face, fw, fh, 256, 326, 18, 4.4, 162, 94, 86, 0.78, 0.42);
  fillEllipse(face, fw, fh, 256, 333, 16, 4.8, 182, 108, 98, 0.70, 0.45);
  drawCapsule(face, fw, fh, 239, 329.5, 273, 329.5, 1.3, 106, 56, 52, 0.76);
  // Chin & neck shadow
  fillEllipse(face, fw, fh, 256, 425, 95, 50, 165, 114, 90, 0.50, 0.7);

  // 2. Light Grey Cotton Fleece Hoodie (512x512)
  const hw = 512,
    hh = 512;
  const hoodie = makePixelBuffer(hw, hh, 208, 213, 220);
  for (let y = 0; y < hh; y++) {
    for (let x = 0; x < hw; x++) {
      const n = (hash2(x * 0.8, y * 0.8) - 0.5) * 14;
      const fold = Math.sin((y / hh) * Math.PI * 12 + Math.sin((x / hw) * 8) * 1.4) * 5;
      // Ribbed bottom hem & cuffs
      const isHem = y > hh * 0.88;
      const rib = isHem ? Math.sin(x * 0.8) * 7 - 8 : 0;
      const idx = (y * hw + x) * 4;
      const v = Math.max(120, Math.min(242, 209 + n + fold + rib));
      hoodie[idx] = v;
      hoodie[idx + 1] = Math.min(244, v + 3);
      hoodie[idx + 2] = Math.min(248, v + 7);
    }
  }
  // Subtle front pocket seam lines (centered at u ~ 0.5)
  drawCapsule(hoodie, hw, hh, 196, 320, 316, 320, 1.5, 165, 171, 180, 0.75);
  drawCapsule(hoodie, hw, hh, 180, 415, 196, 320, 1.5, 165, 171, 180, 0.75);
  drawCapsule(hoodie, hw, hh, 332, 415, 316, 320, 1.5, 165, 171, 180, 0.75);

  // 3. Blue Denim Jeans (512x512)
  const jw = 512,
    jh = 512;
  const jeans = makePixelBuffer(jw, jh, 48, 84, 132);
  for (let y = 0; y < jh; y++) {
    for (let x = 0; x < jw; x++) {
      // Twill weave + subtle thigh wash highlight
      const twill = ((x + y) % 4 === 0 ? 7 : -3) + (hash2(x, y) - 0.5) * 12;
      const vFrac = y / jh;
      const kneeFade = Math.exp(-Math.pow((vFrac - 0.52) / 0.16, 2)) * 24;
      const sideSeam = Math.abs((x % 128) - 64) < 1.5 ? -18 : 0;
      const idx = (y * jw + x) * 4;
      jeans[idx] = Math.max(20, Math.min(210, 46 + twill + kneeFade + sideSeam));
      jeans[idx + 1] = Math.max(35, Math.min(220, 82 + twill + kneeFade + sideSeam));
      jeans[idx + 2] = Math.max(60, Math.min(240, 130 + twill + kneeFade + sideSeam));
    }
  }
  // Topstitch back pocket hints near top waistband (v ~ 0.08..0.22)
  drawCapsule(jeans, jw, jh, 40, 45, 92, 45, 1.5, 178, 134, 72, 0.65);
  drawCapsule(jeans, jw, jh, 40, 96, 92, 96, 1.5, 178, 134, 72, 0.65);

  // 4. White Sneakers (256x256)
  const sw = 256,
    sh = 256;
  const sneaker = makePixelBuffer(sw, sh, 240, 243, 247);
  for (let y = 0; y < sh; y++) {
    for (let x = 0; x < sw; x++) {
      const idx = (y * sw + x) * 4;
      const n = (hash2(x, y) - 0.5) * 6;
      const isSole = y > sh * 0.72;
      const base = isSole ? 248 : 234;
      sneaker[idx] = Math.min(255, base + n);
      sneaker[idx + 1] = Math.min(255, base + 2 + n);
      sneaker[idx + 2] = Math.min(255, base + 5 + n);
      if (Math.abs(y - sh * 0.72) < 2) {
        sneaker[idx] = 205;
        sneaker[idx + 1] = 210;
        sneaker[idx + 2] = 216;
      }
    }
  }
  // Subtle sneaker lace strips
  for (let row = 0; row < 4; row++) {
    drawCapsule(sneaker, sw, sh, 108, 72 + row * 18, 148, 72 + row * 18, 2.2, 255, 255, 255, 0.9);
    drawCapsule(sneaker, sw, sh, 108, 75 + row * 18, 148, 75 + row * 18, 1.2, 190, 196, 206, 0.55);
  }

  // 5. Dark Natural Hair (256x256)
  const hw2 = 256,
    hh2 = 256;
  const hair = makePixelBuffer(hw2, hh2, 30, 27, 29);
  for (let y = 0; y < hh2; y++) {
    for (let x = 0; x < hw2; x++) {
      const strand = Math.sin(x * 1.4 + Math.sin(y * 0.12) * 3) * 7 + (hash2(x, y) - 0.5) * 9;
      const idx = (y * hw2 + x) * 4;
      const v = Math.max(14, Math.min(68, 30 + strand));
      hair[idx] = v;
      hair[idx + 1] = Math.max(12, v - 2);
      hair[idx + 2] = v;
    }
  }

  return [
    { name: 'skin_face', png: encodeRGBAtoPNG(fw, fh, face), roughness: 0.62, metalness: 0.02 },
    { name: 'hoodie_fleece', png: encodeRGBAtoPNG(hw, hh, hoodie), roughness: 0.88, metalness: 0.02 },
    { name: 'jeans_denim', png: encodeRGBAtoPNG(jw, jh, jeans), roughness: 0.86, metalness: 0.03 },
    { name: 'sneaker_white', png: encodeRGBAtoPNG(sw, sh, sneaker), roughness: 0.52, metalness: 0.04 },
    { name: 'hair_dark', png: encodeRGBAtoPNG(hw2, hh2, hair), roughness: 0.68, metalness: 0.08 },
  ];
}

// ============================================================================
// 2. 21-Bone Human Skeleton Definition (+Z Forward, +Y Up, soles at y = 0)
// ============================================================================
const BONES = [
  { name: 'Hips', parent: -1, pos: [0, 0.94, 0] },           // 0
  { name: 'Spine', parent: 0, pos: [0, 0.14, 0] },           // 1 (world y=1.08)
  { name: 'Chest', parent: 1, pos: [0, 0.18, 0] },           // 2 (world y=1.26)
  { name: 'Neck', parent: 2, pos: [0, 0.21, 0] },            // 3 (world y=1.47)
  { name: 'Head', parent: 3, pos: [0, 0.09, 0.01] },         // 4 (world y=1.56, z=0.01)

  { name: 'ShoulderL', parent: 2, pos: [0.06, 0.16, -0.01] }, // 5 (world 0.06, 1.42)
  { name: 'UpperArmL', parent: 5, pos: [0.145, -0.01, 0] },   // 6 (world 0.205, 1.41)
  { name: 'ForearmL', parent: 6, pos: [0.03, -0.27, 0] },     // 7 (world 0.235, 1.14)
  { name: 'HandL', parent: 7, pos: [0.025, -0.24, 0.01] },    // 8 (world 0.26, 0.90)

  { name: 'ShoulderR', parent: 2, pos: [-0.06, 0.16, -0.01] },// 9
  { name: 'UpperArmR', parent: 9, pos: [-0.145, -0.01, 0] },  // 10
  { name: 'ForearmR', parent: 10, pos: [-0.03, -0.27, 0] },   // 11
  { name: 'HandR', parent: 11, pos: [-0.025, -0.24, 0.01] },  // 12

  { name: 'ThighL', parent: 0, pos: [0.098, -0.04, 0] },      // 13 (world 0.098, 0.90)
  { name: 'ShinL', parent: 13, pos: [0, -0.40, 0.005] },      // 14 (world 0.098, 0.50)
  { name: 'FootL', parent: 14, pos: [0, -0.415, -0.01] },     // 15 (world 0.098, 0.085)
  { name: 'ToeL', parent: 15, pos: [0, -0.055, 0.11] },       // 16 (world 0.098, 0.03)

  { name: 'ThighR', parent: 0, pos: [-0.098, -0.04, 0] },     // 17
  { name: 'ShinR', parent: 17, pos: [0, -0.40, 0.005] },      // 18
  { name: 'FootR', parent: 18, pos: [0, -0.415, -0.01] },     // 19
  { name: 'ToeR', parent: 19, pos: [0, -0.055, 0.11] },       // 20
];

// Compute world rest positions -> Inverse Bind Matrices (col-major mat4x4)
const BONE_WORLD = BONES.map(() => [0, 0, 0]);
for (let i = 0; i < BONES.length; i++) {
  const b = BONES[i];
  if (b.parent < 0) BONE_WORLD[i] = [...b.pos];
  else {
    const p = BONE_WORLD[b.parent];
    BONE_WORLD[i] = [p[0] + b.pos[0], p[1] + b.pos[1], p[2] + b.pos[2]];
  }
}

// ============================================================================
// 3. Sculpted Multi-Material Anatomical Lofted Primitives Builder
// ============================================================================
const MAT = { SKIN: 0, HOODIE: 1, JEANS: 2, SNEAKER: 3, HAIR: 4 };

class PrimitiveBucket {
  constructor() {
    this.positions = [];
    this.normals = [];
    this.uvs = [];
    this.joints = [];
    this.weights = [];
    this.indices = [];
  }

  addVertex(x, y, z, u, v, jwPairs) {
    const idx = this.positions.length / 3;
    this.positions.push(x, y, z);
    this.normals.push(0, 1, 0); // smoothed later
    this.uvs.push(u, v);

    // Sort top 4 weights & normalize cleanly to 1.0
    const sorted = jwPairs
      .filter((p) => p[1] > 0.0001)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4);
    while (sorted.length < 4) sorted.push([0, 0]);
    const sum = sorted.reduce((acc, p) => acc + p[1], 0) || 1;
    this.joints.push(sorted[0][0], sorted[1][0], sorted[2][0], sorted[3][0]);
    this.weights.push(
      sorted[0][1] / sum,
      sorted[1][1] / sum,
      sorted[2][1] / sum,
      sorted[3][1] / sum
    );
    return idx;
  }

  addTri(a, b, c) {
    this.indices.push(a, b, c);
  }

  computeSmoothNormals() {
    const n = new Float32Array(this.positions.length);
    for (let i = 0; i < this.indices.length; i += 3) {
      const ia = this.indices[i] * 3;
      const ib = this.indices[i + 1] * 3;
      const ic = this.indices[i + 2] * 3;
      const ax = this.positions[ia], ay = this.positions[ia + 1], az = this.positions[ia + 2];
      const bx = this.positions[ib], by = this.positions[ib + 1], bz = this.positions[ib + 2];
      const cx = this.positions[ic], cy = this.positions[ic + 1], cz = this.positions[ic + 2];
      const ux = bx - ax, uy = by - ay, uz = bz - az;
      const vx = cx - ax, vy = cy - ay, vz = cz - az;
      const nx = uy * vz - uz * vy;
      const ny = uz * vx - ux * vz;
      const nz = ux * vy - uy * vx;
      n[ia] += nx; n[ia + 1] += ny; n[ia + 2] += nz;
      n[ib] += nx; n[ib + 1] += ny; n[ib + 2] += nz;
      n[ic] += nx; n[ic + 1] += ny; n[ic + 2] += nz;
    }
    for (let i = 0; i < n.length; i += 3) {
      const len = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1;
      this.normals[i] = n[i] / len;
      this.normals[i + 1] = n[i + 1] / len;
      this.normals[i + 2] = n[i + 2] / len;
    }
  }
}

const buckets = [
  new PrimitiveBucket(), // SKIN
  new PrimitiveBucket(), // HOODIE
  new PrimitiveBucket(), // JEANS
  new PrimitiveBucket(), // SNEAKER
  new PrimitiveBucket(), // HAIR
];

/**
 * Helper to loft smooth anatomical cross-section rings into connected meshes.
 * @param {PrimitiveBucket} bucket
 * @param {Array<{y:number, rx:number, rz:number, cx?:number, cz?:number, v:number, jw:Array<[number,number]>, shapeFn?:Function}>} rings
 * @param {number} radSegs
 * @param {boolean} capBottom
 * @param {boolean} capTop
 */
function loftRings(bucket, rings, radSegs = 20, capBottom = false, capTop = false) {
  const ringVerts = [];
  for (let r = 0; r < rings.length; r++) {
    const ring = rings[r];
    const row = [];
    for (let s = 0; s <= radSegs; s++) {
      const frac = s / radSegs;
      // theta=0 faces +Z (front center u=0.5), wrapping smoothly around
      const theta = (frac - 0.5) * Math.PI * 2;
      let px = Math.sin(theta) * ring.rx;
      let py = ring.y;
      let pz = Math.cos(theta) * ring.rz;
      if (ring.shapeFn) {
        const res = ring.shapeFn(theta, px, py, pz, r / Math.max(1, rings.length - 1));
        px = res[0];
        py = res[1];
        pz = res[2];
      }
      px += ring.cx || 0;
      pz += ring.cz || 0;
      row.push(bucket.addVertex(px, py, pz, frac, ring.v, ring.jw));
    }
    ringVerts.push(row);
  }

  for (let r = 0; r < rings.length - 1; r++) {
    for (let s = 0; s < radSegs; s++) {
      const a = ringVerts[r][s];
      const b = ringVerts[r][s + 1];
      const c = ringVerts[r + 1][s + 1];
      const d = ringVerts[r + 1][s];
      bucket.addTri(a, b, c);
      bucket.addTri(a, c, d);
    }
  }

  if (capBottom && rings.length > 0) {
    const r0 = rings[0];
    const cIdx = bucket.addVertex(r0.cx || 0, r0.y, r0.cz || 0, 0.5, r0.v, r0.jw);
    for (let s = 0; s < radSegs; s++) {
      bucket.addTri(cIdx, ringVerts[0][s + 1], ringVerts[0][s]);
    }
  }
  if (capTop && rings.length > 0) {
    const rLast = rings[rings.length - 1];
    const cIdx = bucket.addVertex(rLast.cx || 0, rLast.y, rLast.cz || 0, 0.5, rLast.v, rLast.jw);
    const lastRow = ringVerts[rings.length - 1];
    for (let s = 0; s < radSegs; s++) {
      bucket.addTri(cIdx, lastRow[s], lastRow[s + 1]);
    }
  }
}

function loftLimbPath(bucket, stations, radSegs = 16, capBottom = true, capTop = true) {
  const ringVerts = [];
  for (let r = 0; r < stations.length; r++) {
    const st = stations[r];
    const row = [];
    for (let s = 0; s <= radSegs; s++) {
      const frac = s / radSegs;
      const theta = (frac - 0.5) * Math.PI * 2;
      let lx = Math.sin(theta) * st.rx;
      let lz = Math.cos(theta) * st.rz;
      let ly = 0;
      if (st.tiltZ) {
        ly = -lx * Math.sin(st.tiltZ);
        lx = lx * Math.cos(st.tiltZ);
      }
      row.push(
        bucket.addVertex(st.cx + lx, st.cy + ly, st.cz + lz, frac, st.v, st.jw)
      );
    }
    ringVerts.push(row);
  }
  for (let r = 0; r < stations.length - 1; r++) {
    for (let s = 0; s < radSegs; s++) {
      const a = ringVerts[r][s];
      const b = ringVerts[r][s + 1];
      const c = ringVerts[r + 1][s + 1];
      const d = ringVerts[r + 1][s];
      bucket.addTri(a, b, c);
      bucket.addTri(a, c, d);
    }
  }
  if (capBottom && stations.length > 0) {
    const st = stations[0];
    const c = bucket.addVertex(st.cx, st.cy, st.cz, 0.5, st.v, st.jw);
    for (let s = 0; s < radSegs; s++) bucket.addTri(c, ringVerts[0][s + 1], ringVerts[0][s]);
  }
  if (capTop && stations.length > 0) {
    const st = stations[stations.length - 1];
    const c = bucket.addVertex(st.cx, st.cy, st.cz, 0.5, st.v, st.jw);
    const last = ringVerts[stations.length - 1];
    for (let s = 0; s < radSegs; s++) bucket.addTri(c, last[s], last[s + 1]);
  }
}

function buildHumanGeometry() {
  // --- A. HEAD & NECK (SKIN) ---
  // Face UV mapped cleanly so front (+Z) sits at u=0.5, crown at v=0.08, neck base at v=0.92
  const headSculpt = (theta, px, py, pz) => {
    const front = Math.max(0, Math.cos(theta));
    const side = Math.abs(Math.sin(theta));
    const back = Math.max(0, -Math.cos(theta));
    let x = px, y = py, z = pz;
    // Nose bridge & tip around y = 1.60..1.655
    if (py > 1.59 && py < 1.665 && front > 0.85) {
      const noseFactor = Math.sin(((py - 1.59) / 0.075) * Math.PI) * Math.pow((front - 0.85) / 0.15, 1.4);
      z += 0.018 * noseFactor;
    }
    // Slight brow ridge around y = 1.66..1.685
    if (py >= 1.655 && py <= 1.69 && front > 0.65) {
      z += 0.007 * front;
    }
    // Subtle eye socket recess around y = 1.635..1.655, |theta| ~ 0.25..0.55
    if (py >= 1.63 && py <= 1.658 && front > 0.7 && side > 0.18 && side < 0.55) {
      z -= 0.006;
    }
    // Jaw & chin definition
    if (py >= 1.55 && py <= 1.60 && front > 0.6) {
      z += 0.006 * front;
    }
    // Ears on left & right sides (y = 1.60..1.66)
    if (py >= 1.605 && py <= 1.658 && side > 0.94 && back < 0.35) {
      x += Math.sign(Math.sin(theta)) * 0.014;
    }
    return [x, y, z];
  };

  loftRings(
    buckets[MAT.SKIN],
    [
      { y: 1.43, rx: 0.068, rz: 0.068, cz: 0.0, v: 0.94, jw: [[2, 0.5], [3, 0.5]] }, // neck collar base
      { y: 1.48, rx: 0.056, rz: 0.058, cz: 0.004, v: 0.86, jw: [[3, 0.75], [4, 0.25]] }, // mid neck
      { y: 1.525, rx: 0.054, rz: 0.060, cz: 0.008, v: 0.78, jw: [[3, 0.25], [4, 0.75]] }, // upper neck
      { y: 1.555, rx: 0.062, rz: 0.080, cz: 0.016, v: 0.70, jw: [[4, 1.0]], shapeFn: headSculpt }, // chin / jaw bottom
      { y: 1.585, rx: 0.072, rz: 0.090, cz: 0.014, v: 0.62, jw: [[4, 1.0]], shapeFn: headSculpt }, // mouth / jaw
      { y: 1.622, rx: 0.078, rz: 0.095, cz: 0.012, v: 0.54, jw: [[4, 1.0]], shapeFn: headSculpt }, // cheeks / nose base
      { y: 1.650, rx: 0.079, rz: 0.096, cz: 0.010, v: 0.44, jw: [[4, 1.0]], shapeFn: headSculpt }, // eyes
      { y: 1.682, rx: 0.077, rz: 0.095, cz: 0.006, v: 0.34, jw: [[4, 1.0]], shapeFn: headSculpt }, // brow / forehead
      { y: 1.718, rx: 0.070, rz: 0.089, cz: 0.0, v: 0.22, jw: [[4, 1.0]] }, // upper cranium
      { y: 1.744, rx: 0.044, rz: 0.058, cz: -0.004, v: 0.12, jw: [[4, 1.0]] }, // crown
    ],
    28,
    true,
    true
  );

  // --- B. SCULPTED NATURAL HAIR CAP (HAIR) ---
  const hairSculpt = (theta, px, py, pz, t) => {
    const front = Math.max(0, Math.cos(theta));
    const back = Math.max(0, -Math.cos(theta));
    // Hairline rises cleanly on forehead in front while tapering down nape of neck at back
    let y = py;
    let z = pz;
    if (t < 0.25 && front > 0.35) {
      y += 0.036 * front; // keep forehead open!
    }
    if (t < 0.2 && back > 0.4) {
      y -= 0.038 * back; // clean back hairline down nape
    }
    // Swept front hair volume above forehead
    if (t >= 0.35 && t <= 0.8 && front > 0.4) {
      y += 0.014 * front;
      z += 0.008 * front;
    }
    return [px, y, z];
  };

  loftRings(
    buckets[MAT.HAIR],
    [
      { y: 1.655, rx: 0.082, rz: 0.098, cz: 0.004, v: 0.88, jw: [[4, 1.0]], shapeFn: hairSculpt },
      { y: 1.688, rx: 0.085, rz: 0.102, cz: 0.005, v: 0.68, jw: [[4, 1.0]], shapeFn: hairSculpt },
      { y: 1.718, rx: 0.083, rz: 0.099, cz: 0.002, v: 0.48, jw: [[4, 1.0]], shapeFn: hairSculpt },
      { y: 1.746, rx: 0.068, rz: 0.084, cz: -0.002, v: 0.28, jw: [[4, 1.0]], shapeFn: hairSculpt },
      { y: 1.766, rx: 0.038, rz: 0.048, cz: -0.004, v: 0.10, jw: [[4, 1.0]] },
    ],
    24,
    false,
    true
  );

  // --- C. LIGHT GREY HOODIE TORSO + COLLAR + BACK HOOD + DRAWSTRINGS ---
  const torsoSculpt = (theta, px, py, pz) => {
    const front = Math.max(0, Math.cos(theta));
    const back = Math.max(0, -Math.cos(theta));
    let z = pz;
    // Front kangaroo pocket subtle volume between y = 0.96..1.12
    if (py >= 0.95 && py <= 1.12 && front > 0.52) {
      z += 0.015 * Math.pow((front - 0.52) / 0.48, 0.8);
    }
    // Pectoral / upper chest fullness
    if (py >= 1.24 && py <= 1.38 && front > 0.4) {
      z += 0.010 * front;
    }
    // Upper back shoulder blade contour
    if (py >= 1.24 && py <= 1.40 && back > 0.4) {
      z -= 0.008 * back;
    }
    return [px, py, z];
  };

  loftRings(
    buckets[MAT.HOODIE],
    [
      { y: 0.855, rx: 0.174, rz: 0.120, cz: 0.0, v: 0.98, jw: [[0, 0.95], [1, 0.05]] }, // ribbed hem bottom overlaps jeans cleanly
      { y: 0.915, rx: 0.178, rz: 0.124, cz: 0.0, v: 0.88, jw: [[0, 0.72], [1, 0.28]] }, // ribbed hem top
      { y: 1.01, rx: 0.174, rz: 0.124, cz: 0.004, v: 0.72, jw: [[0, 0.25], [1, 0.75]], shapeFn: torsoSculpt }, // waist / kangaroo pocket
      { y: 1.12, rx: 0.180, rz: 0.128, cz: 0.006, v: 0.56, jw: [[1, 0.78], [2, 0.22]], shapeFn: torsoSculpt }, // mid torso
      { y: 1.24, rx: 0.194, rz: 0.132, cz: 0.006, v: 0.40, jw: [[1, 0.2], [2, 0.8]], shapeFn: torsoSculpt },  // lower chest
      { y: 1.355, rx: 0.208, rz: 0.126, cz: 0.0, v: 0.24, jw: [[2, 0.85], [5, 0.075], [9, 0.075]], shapeFn: torsoSculpt }, // upper chest/shoulders
      { y: 1.425, rx: 0.158, rz: 0.104, cz: -0.004, v: 0.12, jw: [[2, 0.6], [3, 0.3], [5, 0.05], [9, 0.05]] }, // sloped trapezius / collar
      { y: 1.465, rx: 0.092, rz: 0.086, cz: -0.004, v: 0.05, jw: [[2, 0.4], [3, 0.6]] }, // hoodie neck opening
    ],
    26,
    true,
    false
  );

  // Draped 3D Hood around collar & upper back (matches Back/Side/Front reference views!)
  const hoodRingSculpt = (theta, px, py, pz, t) => {
    const back = Math.max(0, -Math.cos(theta));
    const front = Math.max(0, Math.cos(theta));
    let y = py - back * 0.058 * (1 - t * 0.5);
    let z = pz - back * 0.068;
    // Open front slightly under chin
    if (front > 0.75) {
      y -= 0.025 * front;
      z += 0.015 * front;
    }
    return [px, y, z];
  };
  loftRings(
    buckets[MAT.HOODIE],
    [
      { y: 1.45, rx: 0.105, rz: 0.100, cz: -0.015, v: 0.18, jw: [[2, 0.65], [3, 0.35]], shapeFn: hoodRingSculpt },
      { y: 1.49, rx: 0.118, rz: 0.112, cz: -0.022, v: 0.12, jw: [[2, 0.45], [3, 0.55]], shapeFn: hoodRingSculpt },
      { y: 1.515, rx: 0.102, rz: 0.098, cz: -0.020, v: 0.08, jw: [[2, 0.35], [3, 0.65]], shapeFn: hoodRingSculpt },
      { y: 1.48, rx: 0.085, rz: 0.082, cz: -0.012, v: 0.06, jw: [[2, 0.4], [3, 0.6]], shapeFn: hoodRingSculpt },
    ],
    20,
    true,
    false
  );

  // Two subtle hoodie drawstrings hanging on front chest
  for (const sx of [-0.032, 0.032]) {
    loftLimbPath(
      buckets[MAT.HOODIE],
      [
        { cx: sx, cy: 1.24, cz: 0.140, rx: 0.0055, rz: 0.0055, v: 0.35, jw: [[2, 1.0]] },
        { cx: sx * 1.06, cy: 1.33, cz: 0.138, rx: 0.005, rz: 0.005, v: 0.25, jw: [[2, 1.0]] },
        { cx: sx * 1.15, cy: 1.43, cz: 0.098, rx: 0.005, rz: 0.005, v: 0.15, jw: [[2, 0.7], [3, 0.3]] },
      ],
      8,
      true,
      true
    );
  }

  // --- D. HOODIE SLEEVES + HANDS & FINGERS (LEFT & RIGHT) ---
  for (const side of [1, -1]) {
    const shIdx = side > 0 ? 5 : 9;
    const uaIdx = side > 0 ? 6 : 10;
    const faIdx = side > 0 ? 7 : 11;
    const hIdx = side > 0 ? 8 : 12;

    // Seamless arm sleeve tucked into torso shoulder slope down to ribbed wrist cuff
    loftLimbPath(
      buckets[MAT.HOODIE],
      [
        { cx: side * 0.254, cy: 0.905, cz: 0.010, rx: 0.041, rz: 0.041, v: 0.92, jw: [[faIdx, 0.8], [hIdx, 0.2]] }, // cuff bottom
        { cx: side * 0.250, cy: 0.945, cz: 0.008, rx: 0.045, rz: 0.045, v: 0.84, jw: [[faIdx, 0.95], [hIdx, 0.05]] }, // cuff top
        { cx: side * 0.240, cy: 1.05, cz: 0.004, rx: 0.052, rz: 0.052, v: 0.65, jw: [[faIdx, 0.95], [uaIdx, 0.05]] }, // forearm
        { cx: side * 0.230, cy: 1.14, cz: -0.002, rx: 0.056, rz: 0.056, v: 0.50, jw: [[uaIdx, 0.5], [faIdx, 0.5]] }, // elbow
        { cx: side * 0.214, cy: 1.26, cz: -0.004, rx: 0.062, rz: 0.062, v: 0.30, jw: [[uaIdx, 0.95], [shIdx, 0.05]] }, // bicep
        { cx: side * 0.190, cy: 1.355, cz: -0.004, rx: 0.064, rz: 0.068, v: 0.14, jw: [[shIdx, 0.55], [uaIdx, 0.45]], tiltZ: side * -0.45 }, // deltoid smoothly seated into upper chest
        { cx: side * 0.145, cy: 1.388, cz: -0.004, rx: 0.056, rz: 0.066, v: 0.08, jw: [[2, 0.65], [shIdx, 0.35]], tiltZ: side * -0.82 }, // embedded inside shoulder slope (zero step!)
      ],
      14,
      true,
      true
    );

    // Sculpted Hand (wrist -> palm -> fingers -> thumb) in SKIN
    loftLimbPath(
      buckets[MAT.SKIN],
      [
        { cx: side * 0.260, cy: 0.755, cz: 0.014, rx: 0.018, rz: 0.028, v: 0.85, jw: [[hIdx, 1.0]] }, // fingertips
        { cx: side * 0.262, cy: 0.805, cz: 0.014, rx: 0.020, rz: 0.038, v: 0.72, jw: [[hIdx, 1.0]] }, // knuckles
        { cx: side * 0.262, cy: 0.865, cz: 0.012, rx: 0.022, rz: 0.036, v: 0.58, jw: [[hIdx, 0.95], [faIdx, 0.05]] }, // mid palm
        { cx: side * 0.260, cy: 0.910, cz: 0.010, rx: 0.026, rz: 0.030, v: 0.48, jw: [[faIdx, 0.4], [hIdx, 0.6]] }, // wrist inside cuff
      ],
      12,
      true,
      true
    );
    // Distinct Thumb silhouette on forward inner side of hand
    loftLimbPath(
      buckets[MAT.SKIN],
      [
        { cx: side * 0.246, cy: 0.818, cz: 0.052, rx: 0.010, rz: 0.011, v: 0.70, jw: [[hIdx, 1.0]] },
        { cx: side * 0.252, cy: 0.858, cz: 0.038, rx: 0.013, rz: 0.014, v: 0.60, jw: [[hIdx, 1.0]] },
      ],
      8,
      true,
      true
    );
  }

  // --- E. BLUE DENIM JEANS (PELVIS SEAT + BOTH LEGS DOWN TO ANKLE HEMS) ---
  loftRings(
    buckets[MAT.JEANS],
    [
      { y: 0.755, rx: 0.162, rz: 0.112, cz: -0.002, v: 0.26, jw: [[0, 0.65], [13, 0.175], [17, 0.175]] }, // lower pelvis/seat
      { y: 0.84, rx: 0.166, rz: 0.116, cz: -0.002, v: 0.16, jw: [[0, 0.92], [13, 0.04], [17, 0.04]] },    // hip / back pockets
      { y: 0.905, rx: 0.158, rz: 0.110, cz: 0.0, v: 0.06, jw: [[0, 0.95], [1, 0.05]] },                    // waistband tucked inside hoodie hem
    ],
    24,
    true,
    true
  );

  for (const side of [1, -1]) {
    const thIdx = side > 0 ? 13 : 17;
    const shIdx = side > 0 ? 14 : 18;
    const ftIdx = side > 0 ? 15 : 19;

    loftLimbPath(
      buckets[MAT.JEANS],
      [
        { cx: side * 0.098, cy: 0.095, cz: -0.004, rx: 0.058, rz: 0.060, v: 0.96, jw: [[shIdx, 0.8], [ftIdx, 0.2]] }, // jeans hem above sneaker
        { cx: side * 0.098, cy: 0.18, cz: -0.004, rx: 0.059, rz: 0.062, v: 0.84, jw: [[shIdx, 0.95], [ftIdx, 0.05]] },  // lower shin
        { cx: side * 0.098, cy: 0.34, cz: -0.004, rx: 0.068, rz: 0.072, v: 0.68, jw: [[shIdx, 1.0]] },                  // calf muscle
        { cx: side * 0.098, cy: 0.50, cz: 0.004, rx: 0.069, rz: 0.072, v: 0.52, jw: [[thIdx, 0.5], [shIdx, 0.5]] },     // knee
        { cx: side * 0.098, cy: 0.68, cz: 0.002, rx: 0.084, rz: 0.088, v: 0.34, jw: [[thIdx, 0.95], [0, 0.05]] },      // mid thigh
        { cx: side * 0.096, cy: 0.84, cz: 0.0, rx: 0.095, rz: 0.098, v: 0.18, jw: [[0, 0.35], [thIdx, 0.65]] },         // upper thigh / hip socket
      ],
      16,
      true,
      true
    );

    // --- F. WHITE SNEAKERS (FLAT GROUNDED SOLE AT Y = 0.000 + CONTOURED UPPER) ---
    const toeIdx = side > 0 ? 16 : 20;
    loftRings(
      buckets[MAT.SNEAKER],
      [
        {
          y: 0.000,
          rx: 0.055,
          rz: 0.132,
          cx: side * 0.098,
          cz: 0.044,
          v: 0.94,
          jw: [[ftIdx, 0.55], [toeIdx, 0.45]],
        }, // flat outsole bottom DEAD ON y = 0.000
        {
          y: 0.026,
          rx: 0.057,
          rz: 0.135,
          cx: side * 0.098,
          cz: 0.044,
          v: 0.74,
          jw: [[ftIdx, 0.55], [toeIdx, 0.45]],
        }, // midsole edge
        {
          y: 0.056,
          rx: 0.054,
          rz: 0.122,
          cx: side * 0.098,
          cz: 0.036,
          v: 0.52,
          jw: [[ftIdx, 0.65], [toeIdx, 0.35]],
        }, // toe box & upper
        {
          y: 0.088,
          rx: 0.052,
          rz: 0.072,
          cx: side * 0.098,
          cz: -0.002,
          v: 0.28,
          jw: [[ftIdx, 0.9], [shIdx, 0.1]],
        }, // padded tongue & collar
        {
          y: 0.112,
          rx: 0.049,
          rz: 0.056,
          cx: side * 0.098,
          cz: -0.005,
          v: 0.14,
          jw: [[ftIdx, 0.75], [shIdx, 0.25]],
        }, // ankle rim tucked neatly inside jeans hem
      ],
      16,
      true,
      true
    );
  }

  buckets.forEach((b) => b.computeSmoothNormals());
}

// ============================================================================
// 4. Quaternion & Animation Track Generators (6 Real Skeletal Clips)
// ============================================================================
function eulerToQuat(rx, ry, rz) {
  const cx = Math.cos(rx * 0.5), sx = Math.sin(rx * 0.5);
  const cy = Math.cos(ry * 0.5), sy = Math.sin(ry * 0.5);
  const cz = Math.cos(rz * 0.5), sz = Math.sin(rz * 0.5);
  // XYZ Euler order
  return [
    sx * cy * cz + cx * sy * sz,
    cx * sy * cz - sx * cy * sz,
    cx * cy * sz + sx * sy * cz,
    cx * cy * cz - sx * sy * sz,
  ];
}

function buildAnimationClips() {
  const clips = [];

  // Helper to sample N frames over duration [0..duration] and loop cleanly (frame[N-1] == frame[0] if loop)
  function sampleClip(name, duration, numFrames, boneSampler) {
    const times = [];
    for (let f = 0; f < numFrames; f++) times.push((f / (numFrames - 1)) * duration);

    const channels = [];
    for (let bIdx = 0; bIdx < BONES.length; bIdx++) {
      const rotValues = [];
      const posValues = [];
      let hasRot = false;
      let hasPos = false;

      for (let f = 0; f < numFrames; f++) {
        const phase = f / (numFrames - 1);
        const res = boneSampler(bIdx, phase, times[f]);
        if (res?.rot) {
          hasRot = true;
          rotValues.push(...eulerToQuat(res.rot[0], res.rot[1], res.rot[2]));
        } else {
          rotValues.push(0, 0, 0, 1);
        }
        if (res?.pos) {
          hasPos = true;
          posValues.push(
            BONES[bIdx].pos[0] + res.pos[0],
            BONES[bIdx].pos[1] + res.pos[1],
            BONES[bIdx].pos[2] + res.pos[2]
          );
        } else {
          posValues.push(...BONES[bIdx].pos);
        }
      }

      if (hasRot) channels.push({ node: bIdx, path: 'rotation', values: rotValues });
      if (hasPos) channels.push({ node: bIdx, path: 'translation', values: posValues });
    }
    clips.push({ name, times, channels });
  }

  // 1. IDLE (3.0s natural breathing, subtle weight shift & head look)
  sampleClip('Idle', 3.0, 19, (b, p) => {
    const a = p * Math.PI * 2;
    const breath = Math.sin(a);
    const sway = Math.sin(a * 0.5 * 2);
    if (b === 0) return { pos: [sway * 0.008, breath * 0.003, 0], rot: [0, sway * 0.015, 0] };
    if (b === 1) return { rot: [breath * 0.015, 0, 0] };
    if (b === 2) return { rot: [breath * 0.02, -sway * 0.012, 0] };
    if (b === 4) return { rot: [breath * -0.012, Math.sin(a) * 0.04, 0] };
    if (b === 6) return { rot: [0.04 + breath * 0.015, 0, -0.04] };
    if (b === 10) return { rot: [0.04 + breath * 0.015, 0, 0.04] };
    if (b === 7) return { rot: [-0.14, 0, 0] };
    if (b === 11) return { rot: [-0.14, 0, 0] };
    return null;
  });

  // 2. WALK (1.0s realistic bipedal gait, zero foot sliding or vertical floating)
  sampleClip('Walk', 1.0, 21, (b, p) => {
    const a = p * Math.PI * 2;
    const s = Math.sin(a);
    const c = Math.cos(a);
    const legSwing = 0.42;
    const armSwing = 0.34;
    if (b === 0) {
      // Hips: double-frequency small vertical drop during double-support keeps stance foot planted on y = 0
      return {
        pos: [0, -0.018 + Math.abs(c) * 0.014, 0],
        rot: [0.02, -s * 0.065, s * 0.032],
      };
    }
    if (b === 1) return { rot: [0.03, s * 0.03, -s * 0.02] };
    if (b === 2) return { rot: [0.02, s * 0.055, -s * 0.015] };
    if (b === 4) return { rot: [-0.03, -s * 0.02, 0] };

    // Left Leg (ThighL=13, ShinL=14, FootL=15, ToeL=16)
    if (b === 13) return { rot: [-s * legSwing, 0, 0] };
    if (b === 14) {
      // Knee bends naturally during swing (when c > 0 -> pulling leg forward) & slight cushion on heel strike
      const knee = Math.max(0.06, 0.54 * Math.max(0, c) + 0.14 * Math.max(0, -s));
      return { rot: [knee, 0, 0] };
    }
    if (b === 15) return { rot: [s * 0.18 - Math.max(0, c) * 0.15, 0, 0] };
    if (b === 16) return { rot: [Math.max(0, -s) * 0.24, 0, 0] };

    // Right Leg (opposite phase a + PI -> negate s and c)
    if (b === 17) return { rot: [s * legSwing, 0, 0] };
    if (b === 18) {
      const kneeR = Math.max(0.06, 0.54 * Math.max(0, -c) + 0.14 * Math.max(0, s));
      return { rot: [kneeR, 0, 0] };
    }
    if (b === 19) return { rot: [-s * 0.18 - Math.max(0, -c) * 0.15, 0, 0] };
    if (b === 20) return { rot: [Math.max(0, s) * 0.24, 0, 0] };

    // Arms counter-swing (Left Arm swings forward when Right Leg swings forward -> -s -> +s)
    if (b === 6) return { rot: [s * armSwing, 0, -0.05] };
    if (b === 7) return { rot: [-0.26 - Math.max(0, -s) * 0.22, 0, 0] };
    if (b === 10) return { rot: [-s * armSwing, 0, 0.05] };
    if (b === 11) return { rot: [-0.26 - Math.max(0, s) * 0.22, 0, 0] };
    return null;
  });

  // 3. RUN (0.62s athletic forward lean + energetic leg & bent-elbow pump)
  sampleClip('Run', 0.62, 17, (b, p) => {
    const a = p * Math.PI * 2;
    const s = Math.sin(a);
    const c = Math.cos(a);
    if (b === 0) return { pos: [0, -0.025 + Math.abs(c) * 0.032, 0], rot: [0.06, -s * 0.1, s * 0.045] };
    if (b === 1) return { rot: [0.10, s * 0.06, 0] };
    if (b === 2) return { rot: [0.08, s * 0.09, 0] };
    if (b === 4) return { rot: [-0.12, -s * 0.03, 0] };

    if (b === 13) return { rot: [-s * 0.68 - 0.08, 0, 0] };
    if (b === 14) return { rot: [Math.max(0.12, 1.05 * Math.max(0, c) + 0.22), 0, 0] };
    if (b === 15) return { rot: [s * 0.26, 0, 0] };

    if (b === 17) return { rot: [s * 0.68 - 0.08, 0, 0] };
    if (b === 18) return { rot: [Math.max(0.12, 1.05 * Math.max(0, -c) + 0.22), 0, 0] };
    if (b === 19) return { rot: [-s * 0.26, 0, 0] };

    if (b === 6) return { rot: [s * 0.58 + 0.06, 0, -0.08] };
    if (b === 7) return { rot: [-0.95, 0, 0] };
    if (b === 10) return { rot: [-s * 0.58 + 0.06, 0, 0.08] };
    if (b === 11) return { rot: [-0.95, 0, 0] };
    return null;
  });

  // 4. TURN LEFT & 5. TURN RIGHT (0.8s smooth cornering step & head/torso lead)
  for (const [clipName, dir] of [['TurnLeft', 1], ['TurnRight', -1]]) {
    sampleClip(clipName, 0.8, 17, (b, p) => {
      const a = p * Math.PI * 2;
      const s = Math.sin(a);
      const c = Math.cos(a);
      if (b === 0) return { pos: [0, -0.015 + Math.abs(c) * 0.012, 0], rot: [0.02, dir * 0.14 - s * 0.05, dir * 0.04] };
      if (b === 2) return { rot: [0.02, dir * 0.16, 0] };
      if (b === 4) return { rot: [0, dir * 0.26, 0] };
      if (b === 13) return { rot: [-s * 0.34, 0, 0] };
      if (b === 14) return { rot: [Math.max(0.05, 0.44 * Math.max(0, c)), 0, 0] };
      if (b === 17) return { rot: [s * 0.34, 0, 0] };
      if (b === 18) return { rot: [Math.max(0.05, 0.44 * Math.max(0, -c)), 0, 0] };
      if (b === 6) return { rot: [s * 0.26, 0, -0.05] };
      if (b === 7) return { rot: [-0.22, 0, 0] };
      if (b === 10) return { rot: [-s * 0.26, 0, 0.05] };
      if (b === 11) return { rot: [-0.22, 0, 0] };
      return null;
    });
  }

  // 6. STOP (0.6s deceleration settle into calm standing)
  sampleClip('Stop', 0.6, 13, (b, p) => {
    const settle = Math.sin(p * Math.PI);
    if (b === 0) return { pos: [0, -0.012 * settle, 0], rot: [0.03 * settle, 0, 0] };
    if (b === 1) return { rot: [0.05 * settle, 0, 0] };
    if (b === 13) return { rot: [-0.08 * settle, 0, 0] };
    if (b === 14) return { rot: [0.14 * settle, 0, 0] };
    if (b === 17) return { rot: [0.06 * settle, 0, 0] };
    if (b === 6) return { rot: [0.12 * settle, 0, -0.04] };
    if (b === 10) return { rot: [-0.10 * settle, 0, 0.04] };
    return null;
  });

  return clips;
}

// ============================================================================
// 5. Pack Everything into a Spec-Compliant Binary glTF 2.0 (.glb) File
// ============================================================================
function packGLB() {
  buildHumanGeometry();
  const textures = buildTextures();
  const animations = buildAnimationClips();

  const binParts = [];
  let byteOffset = 0;
  function appendBuffer(buf) {
    const pad = (4 - (buf.length % 4)) % 4;
    const padded = pad ? Buffer.concat([buf, Buffer.alloc(pad)]) : buf;
    const off = byteOffset;
    binParts.push(padded);
    byteOffset += padded.length;
    return { byteOffset: off, byteLength: buf.length };
  }

  const bufferViews = [];
  const accessors = [];

  function pushAccessor(typedArr, type, componentType, includeMinMax = false, normalized = false) {
    const raw = Buffer.from(typedArr.buffer, typedArr.byteOffset, typedArr.byteLength);
    const { byteOffset: off, byteLength } = appendBuffer(raw);
    const bvIdx = bufferViews.length;
    bufferViews.push({ buffer: 0, byteOffset: off, byteLength });
    const acc = {
      bufferView: bvIdx,
      componentType,
      count:
        type === 'SCALAR'
          ? typedArr.length
          : type === 'VEC2'
          ? typedArr.length / 2
          : type === 'VEC3'
          ? typedArr.length / 3
          : type === 'VEC4'
          ? typedArr.length / 4
          : typedArr.length / 16,
      type,
    };
    if (normalized) acc.normalized = true;
    if (includeMinMax && type === 'VEC3') {
      const min = [Infinity, Infinity, Infinity];
      const max = [-Infinity, -Infinity, -Infinity];
      for (let i = 0; i < typedArr.length; i += 3) {
        for (let k = 0; k < 3; k++) {
          if (typedArr[i + k] < min[k]) min[k] = typedArr[i + k];
          if (typedArr[i + k] > max[k]) max[k] = typedArr[i + k];
        }
      }
      acc.min = min;
      acc.max = max;
    } else if (includeMinMax && type === 'SCALAR') {
      let min = Infinity, max = -Infinity;
      for (let i = 0; i < typedArr.length; i++) {
        if (typedArr[i] < min) min = typedArr[i];
        if (typedArr[i] > max) max = typedArr[i];
      }
      acc.min = [min];
      acc.max = [max];
    }
    const idx = accessors.length;
    accessors.push(acc);
    return idx;
  }

  // Embed PNG images
  const images = [];
  const gltfTextures = [];
  const materials = [];
  textures.forEach((tex, i) => {
    const { byteOffset: off, byteLength } = appendBuffer(tex.png);
    const bvIdx = bufferViews.length;
    bufferViews.push({ buffer: 0, byteOffset: off, byteLength });
    images.push({ bufferView: bvIdx, mimeType: 'image/png', name: tex.name });
    gltfTextures.push({ sampler: 0, source: i });
    materials.push({
      name: tex.name,
      pbrMetallicRoughness: {
        baseColorTexture: { index: i },
        metallicFactor: tex.metalness,
        roughnessFactor: tex.roughness,
      },
    });
  });

  // Pack mesh primitives (one per material group, all weighted to the same 21-bone skeleton)
  const primitives = [];
  buckets.forEach((b, matIdx) => {
    const posAcc = pushAccessor(new Float32Array(b.positions), 'VEC3', 5126, true);
    const nrmAcc = pushAccessor(new Float32Array(b.normals), 'VEC3', 5126);
    const uvAcc = pushAccessor(new Float32Array(b.uvs), 'VEC2', 5126);
    const jntAcc = pushAccessor(new Uint16Array(b.joints), 'VEC4', 5123);
    const wgtAcc = pushAccessor(new Float32Array(b.weights), 'VEC4', 5126);
    const idxAcc = pushAccessor(new Uint16Array(b.indices), 'SCALAR', 5123);
    primitives.push({
      attributes: {
        POSITION: posAcc,
        NORMAL: nrmAcc,
        TEXCOORD_0: uvAcc,
        JOINTS_0: jntAcc,
        WEIGHTS_0: wgtAcc,
      },
      indices: idxAcc,
      material: matIdx,
    });
  });

  // Inverse Bind Matrices (column-major 4x4 identity with -worldPos translation)
  const ibmArr = new Float32Array(BONES.length * 16);
  for (let i = 0; i < BONES.length; i++) {
    const o = i * 16;
    ibmArr[o + 0] = 1;
    ibmArr[o + 5] = 1;
    ibmArr[o + 10] = 1;
    ibmArr[o + 15] = 1;
    ibmArr[o + 12] = -BONE_WORLD[i][0];
    ibmArr[o + 13] = -BONE_WORLD[i][1];
    ibmArr[o + 14] = -BONE_WORLD[i][2];
  }
  const ibmAcc = pushAccessor(ibmArr, 'MAT4', 5126);

  // Build glTF Nodes (0..20 = Bones, 21 = Character Skinned Mesh, 22 = Root Group)
  const nodes = BONES.map((b, idx) => {
    const children = [];
    BONES.forEach((child, cIdx) => {
      if (child.parent === idx) children.push(cIdx);
    });
    const node = { name: b.name, translation: b.pos };
    if (children.length > 0) node.children = children;
    return node;
  });

  const meshNodeIdx = nodes.length; // 21
  nodes.push({ name: 'AtlasHumanBody', mesh: 0, skin: 0 });
  const rootNodeIdx = nodes.length; // 22
  nodes.push({ name: 'AtlasHumanRoot', children: [0, meshNodeIdx] });

  // Build glTF Animation structures
  const gltfAnimations = animations.map((clip) => {
    const timeAcc = pushAccessor(new Float32Array(clip.times), 'SCALAR', 5126, true);
    const samplers = [];
    const gltfChannels = [];
    clip.channels.forEach((ch) => {
      const valAcc = pushAccessor(
        new Float32Array(ch.values),
        ch.path === 'rotation' ? 'VEC4' : 'VEC3',
        5126
      );
      const sIdx = samplers.length;
      samplers.push({ input: timeAcc, interpolation: 'LINEAR', output: valAcc });
      gltfChannels.push({
        sampler: sIdx,
        target: { node: ch.node, path: ch.path },
      });
    });
    return { name: clip.name, samplers, channels: gltfChannels };
  });

  const gltfJson = {
    asset: {
      version: '2.0',
      generator: 'ATLAS Procedural Human Rig Builder',
    },
    scene: 0,
    scenes: [{ name: 'AtlasHumanScene', nodes: [rootNodeIdx] }],
    nodes,
    meshes: [{ name: 'AtlasHumanMesh', primitives }],
    skins: [
      {
        name: 'AtlasHumanSkeleton',
        inverseBindMatrices: ibmAcc,
        skeleton: 0,
        joints: BONES.map((_, i) => i),
      },
    ],
    samplers: [{ magFilter: 9729, minFilter: 9987, wrapS: 10497, wrapT: 10497 }],
    images,
    textures: gltfTextures,
    materials,
    animations: gltfAnimations,
    bufferViews,
    accessors,
    buffers: [{ byteLength: byteOffset }],
  };

  let jsonBuf = Buffer.from(JSON.stringify(gltfJson), 'utf8');
  const jsonPad = (4 - (jsonBuf.length % 4)) % 4;
  if (jsonPad) jsonBuf = Buffer.concat([jsonBuf, Buffer.alloc(jsonPad, 0x20)]);

  const binBuf = Buffer.concat(binParts);
  const totalLen = 12 + 8 + jsonBuf.length + 8 + binBuf.length;

  const header = Buffer.alloc(12);
  header.write('glTF', 0, 4, 'ascii');
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(totalLen, 8);

  const jsonChunkHdr = Buffer.alloc(8);
  jsonChunkHdr.writeUInt32LE(jsonBuf.length, 0);
  jsonChunkHdr.writeUInt32LE(0x4e4f534a, 4); // JSON

  const binChunkHdr = Buffer.alloc(8);
  binChunkHdr.writeUInt32LE(binBuf.length, 0);
  binChunkHdr.writeUInt32LE(0x004e4942, 4); // BIN

  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.writeFileSync(OUT_FILE, Buffer.concat([header, jsonChunkHdr, jsonBuf, binChunkHdr, binBuf]));

  const totalVerts = buckets.reduce((a, b) => a + b.positions.length / 3, 0);
  const totalTris = buckets.reduce((a, b) => a + b.indices.length / 3, 0);
  console.log(
    `Generated ${OUT_FILE} (${(totalLen / 1024).toFixed(1)} KB, ${totalVerts} verts, ${totalTris} tris, ${BONES.length} bones, ${gltfAnimations.length} animations)`
  );
}

packGLB();
