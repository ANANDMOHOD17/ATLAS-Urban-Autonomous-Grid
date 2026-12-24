import React, { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { getSharedMaterials } from '../materials';
import { getLightPoolTexture } from '../textures';
import { useEnvironmentStore } from '../../store/environmentStore';
import { computeDayNightState } from '../../environment/dayNight/dayNightCycle';

function smoothstepLoop(e0: number, e1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}
import {
  CIRCULAR_LOOP_DECK_WIDTH,
  CIRCULAR_LOOP_RAMPS,
  RAILWAY_SIDE_RAMPS,
} from '../CityConfig';
import {
  getCircularLoopMasterCurve,
  getLoopRampCurve,
  getSignedCurvatureAt,
} from '../../sim/traffic/LaneGraph';

/**
 * Generates a continuous spline-swept ribbon mesh with optional superelevation banking
 * and sub-range `[tStart, tEnd]` support for seamless barrier/guardrail splits at ramp mouths.
 * Uses arc-length parameterized getPointAt(u) / getTangentAt(u) for even spacing.
 */
function buildLoopRibbonGeometry(
  curve: THREE.CatmullRomCurve3,
  width: number,
  thickness: number,
  segments: number,
  yOffset = 0,
  xOffset = 0,
  applyBanking = false,
  tStart = 0,
  tEnd = 1,
  fadeBankByHeight = false,
  maxBankRad = 0.049
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const up = new THREE.Vector3(0, 1, 0);
  const segCount = Math.max(2, segments);

  for (let i = 0; i <= segCount; i++) {
    const localT = i / segCount;
    const rawT = tStart + localT * (tEnd - tStart);
    const u = curve.closed ? ((rawT % 1) + 1) % 1 : THREE.MathUtils.clamp(rawT, 0, 1);
    const pt = curve.getPointAt(u);
    const tangent = curve.getTangentAt(u).normalize();
    const right = new THREE.Vector3().crossVectors(tangent, up).normalize();

    // Subtle real-world highway superelevation banking around curves, 0° on straights & ground touchdowns
    let bankAngle = 0;
    if (applyBanking) {
      const k = getSignedCurvatureAt(curve, u);
      const fade = fadeBankByHeight ? THREE.MathUtils.clamp((pt.y - 0.6) / 2.2, 0, 1) : 1;
      bankAngle = THREE.MathUtils.clamp(k * 1.45, -maxBankRad, maxBankRad) * fade;
    }
    const localUp = up.clone().applyAxisAngle(tangent, bankAngle);
    const localRight = right.clone().applyAxisAngle(tangent, bankAngle);

    const halfW = width / 2;
    const c = pt.clone().addScaledVector(localRight, xOffset).addScaledVector(localUp, yOffset);

    const tl = c.clone().addScaledVector(localRight, -halfW);
    const tr = c.clone().addScaledVector(localRight, halfW);
    const br = tr.clone().addScaledVector(localUp, -thickness);
    const bl = tl.clone().addScaledVector(localUp, -thickness);

    positions.push(
      tl.x, tl.y, tl.z,
      tr.x, tr.y, tr.z,
      br.x, br.y, br.z,
      bl.x, bl.y, bl.z
    );

    const vCoord = rawT * (curve.closed ? 48 : 16);
    uvs.push(0, vCoord, 1, vCoord, 1, vCoord + 0.1, 0, vCoord + 0.1);
  }

  for (let i = 0; i < segCount; i++) {
    const a = i * 4;
    const b = (i + 1) * 4;
    // True OUTWARD CCW winding (top: +Y, right: +right, bottom: -Y, left: -right)
    // Fixes inside-out normals that previously darkened the loop & ramps and broke shadows!
    indices.push(a + 0, b + 1, b + 0, a + 0, a + 1, b + 1);
    indices.push(a + 1, b + 2, b + 1, a + 1, a + 2, b + 2);
    indices.push(a + 2, b + 3, b + 2, a + 2, a + 3, b + 3);
    indices.push(a + 3, b + 0, b + 3, a + 3, a + 0, b + 0);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Returns contiguous `[tStart, tEnd]` parameter intervals where `isBlocked(t)` is false.
 * Handles both open curves and closed loops (without creating a visible seam at t=0/1).
 */
function computeClearRanges(samples: number, isBlocked: (t: number) => boolean): [number, number][] {
  const ranges: [number, number][] = [];
  let start: number | null = null;
  for (let i = 0; i <= samples; i++) {
    const t = i / samples;
    const blocked = i < samples ? isBlocked(t) : true;
    if (!blocked && start === null) {
      start = t;
    } else if (blocked && start !== null) {
      if (t - start > 0.004) ranges.push([start, t]);
      start = null;
    }
  }
  return ranges;
}

function minDistToPolylineXZ(px: number, pz: number, poly: THREE.Vector3[]): { dist: number; y: number } {
  let bestSq = Infinity;
  let bestY = 0;
  for (let i = 0; i < poly.length; i++) {
    const dx = px - poly[i].x;
    const dz = pz - poly[i].z;
    const dSq = dx * dx + dz * dz;
    if (dSq < bestSq) {
      bestSq = dSq;
      bestY = poly[i].y;
    }
  }
  return { dist: Math.sqrt(bestSq), y: bestY };
}

/**
 * Reference-Inspired Elevated Circular Loop Skyway
 * Wraps cleanly around the 4-zone core directly above the outer perimeter ring road (±128)
 * with smooth curved corners, concrete barriers, lane markings, tapered piers,
 * overhead lamps, and ground-level entry/exit transition ramps.
 * Passes cleanly above the existing E–W Flyover outer ramps at x = ±128, z = 0 (~4.75m clearance).
 */
export const CircularLoopSkyway: React.FC = () => {
  const shared = useMemo(() => getSharedMaterials(), []);
  const coolPoolTex = useMemo(() => getLightPoolTexture('cool'), []);
  const deckPoolMat = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        map: coolPoolTex,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    [coolPoolTex]
  );
  const deckThickness = 0.85;
  const width = CIRCULAR_LOOP_DECK_WIDTH;
  const segments = 256;
  const ledRefs = useRef<(THREE.Mesh | null)[]>([]);

  useFrame(() => {
    const { cityTimeHours, weatherMode } = useEnvironmentStore.getState();
    const dn = computeDayNightState(cityTimeHours);
    const weatherNeed = weatherMode === 'thunderstorm' ? 0.65 : weatherMode === 'fog' ? 0.45 : weatherMode === 'rain' ? 0.32 : 0.0;
    const nightW = smoothstepLoop(0.14, 0.72, Math.max(dn.nightFactor, weatherNeed));
    const showNight = nightW > 0.02;
    ledRefs.current.forEach((m) => {
      if (m) m.visible = showNight;
    });
    deckPoolMat.opacity = nightW * 0.4;
    deckPoolMat.visible = showNight;
  });

  // Consume the SINGLE master centripetal spline shared with LaneGraph vehicle routes!
  const loopCurve = useMemo(() => getCircularLoopMasterCurve(), []);

  // Pre-sampled centerlines for ALL 4 curved two-way 8.4m ramps (SE, SW, NE, NW) & master loop
  // so outer barriers, guardrails, LED strips & edge lines split cleanly at exact gore openings
  const railRampData = useMemo(() => {
    const up = new THREE.Vector3(0, 1, 0);
    const loopPoly = loopCurve.getSpacedPoints(1000);

    const allRampDefs = [
      ...RAILWAY_SIDE_RAMPS.map((r) => ({ ...r, zSign: 1 as const })),
      ...CIRCULAR_LOOP_RAMPS.map((r) => ({ ...r, zSign: -1 as const })),
    ];

    const railDefs = allRampDefs.map((r) => {
      const curve = getLoopRampCurve(r.id);
      const poly = curve.getSpacedPoints(320);
      return { def: r, curve, poly };
    });

    // Clear arcs along CircularLoopSkyway's OUTER (-right) edge (skip all 4 ramp mouth openings!)
    // Ends butt cleanly at |x| = 84 where each ramp's continuous outer barrier begins.
    const loopOuterClearRanges = computeClearRanges(640, (t) => {
      const pt = loopCurve.getPointAt(t);
      const tan = loopCurve.getTangentAt(t).normalize();
      const right = new THREE.Vector3().crossVectors(tan, up).normalize();
      const outerPt = pt.clone().addScaledVector(right, -width / 2 + 0.19);
      if (Math.abs(outerPt.x) < 84.0) return false;
      return railDefs.some(({ def, poly }) => {
        const hit = minDistToPolylineXZ(outerPt.x, outerPt.z, poly);
        return hit.dist < def.width / 2 + 0.45 && Math.abs(outerPt.y - hit.y) < 1.3;
      });
    });

    const buildSplitRibbons = (
      curve: THREE.CatmullRomCurve3,
      ranges: [number, number][],
      w: number,
      th: number,
      totalSegs: number,
      yOff: number,
      xOff: number,
      bank: boolean,
      fadeBank = false,
      maxBank = 0.049
    ) =>
      ranges.map(([a, b]) =>
        buildLoopRibbonGeometry(
          curve,
          w,
          th,
          Math.max(4, Math.round(totalSegs * (b - a))),
          yOff,
          xOff,
          bank,
          a,
          b,
          fadeBank,
          maxBank
        )
      );

    // Build all 4 full-width 8.4m two-way curved ramp assemblies matching CircularLoopSkyway 1:1
    const builtRamps = railDefs.map(({ def, curve }) => {
      const segs = 76;
      const rw = def.width;
      const outerSide: 1 | -1 = def.side * def.zSign === 1 ? 1 : -1;

      // Helper: test whether a lateral edge point lies inside CircularLoopSkyway's deck footprint
      const isEdgeInsideLoop = (t: number, latOffset: number): boolean => {
        const pt = curve.getPointAt(t);
        const tan = curve.getTangentAt(t).normalize();
        const right = new THREE.Vector3().crossVectors(tan, up).normalize();
        const edgePt = pt.clone().addScaledVector(right, latOffset);
        const hit = minDistToPolylineXZ(edgePt.x, edgePt.z, loopPoly);
        return hit.dist < width / 2 + 0.55 && Math.abs(edgePt.y - hit.y) < 1.35;
      };

      // Outer barrier runs continuously from t=0 meeting CircularLoopSkyway's outer barrier at |x|=84;
      // Inner barrier starts strictly after the gore vertex (t ≈ 0.197) so zero barrier crosses a lane!
      const leftClear: [number, number][] =
        outerSide === -1 ? [[0, 1]] : computeClearRanges(320, (t) => isEdgeInsideLoop(t, -rw / 2 + 0.19));
      const rightClear: [number, number][] =
        outerSide === 1 ? [[0, 1]] : computeClearRanges(320, (t) => isEdgeInsideLoop(t, rw / 2 - 0.19));
      const centerClear = computeClearRanges(240, (t) => {
        const pt = curve.getPointAt(t);
        const hit = minDistToPolylineXZ(pt.x, pt.z, loopPoly);
        return hit.dist < 1.35 && Math.abs(pt.y - hit.y) < 1.25;
      });
      const girderRanges = computeClearRanges(160, (t) => curve.getPointAt(t).y < 2.25);

      // Dashed white lane dividers matching CircularLoopSkyway spacing along banked ramp spline
      const dashes: { pos: [number, number, number]; rot: [number, number, number] }[] = [];
      const totalLen = curve.getLength();
      const period = 6.2;
      const dashCount = Math.floor(totalLen / period);
      for (let i = 1; i < dashCount; i++) {
        const u = i / dashCount;
        const pt = curve.getPointAt(u);
        const hit = minDistToPolylineXZ(pt.x, pt.z, loopPoly);
        if (hit.dist < width / 2 + 0.65) continue;
        const tan = curve.getTangentAt(u).normalize();
        const right = new THREE.Vector3().crossVectors(tan, up).normalize();
        const k = getSignedCurvatureAt(curve, u);
        const fade = THREE.MathUtils.clamp((pt.y - 0.6) / 2.2, 0, 1);
        const bank = THREE.MathUtils.clamp(k * 1.45, -0.032, 0.032) * fade;
        const localUp = up.clone().applyAxisAngle(tan, bank);
        const localRight = right.clone().applyAxisAngle(tan, bank);
        const rotY = Math.atan2(tan.x, tan.z);
        const pitch = -Math.asin(THREE.MathUtils.clamp(tan.y, -0.5, 0.5));
        [-rw * 0.25, rw * 0.25].forEach((off) => {
          const p = pt.clone().addScaledVector(localRight, off).addScaledVector(localUp, 0.025);
          dashes.push({ pos: [p.x, p.y, p.z], rot: [pitch, rotY, -bank] });
        });
      }

      // Highway overhead lamps along outer side of each ramp
      const rLamps: { pos: [number, number, number]; rotY: number; side: number }[] = [];
      for (const u of [0.3, 0.45, 0.6, 0.74]) {
        const pt = curve.getPointAt(u);
        if (pt.y < 1.2) continue;
        const hit = minDistToPolylineXZ(pt.x, pt.z, loopPoly);
        if (hit.dist < width / 2 + 1.0) continue;
        const tan = curve.getTangentAt(u).normalize();
        const right = new THREE.Vector3().crossVectors(tan, up).normalize();
        const lp = pt.clone().addScaledVector(right, outerSide * (rw / 2 - 0.22));
        rLamps.push({ pos: [lp.x, lp.y + 0.8, lp.z], rotY: Math.atan2(tan.x, tan.z), side: outerSide });
      }

      // Support piers strictly aligned with CollisionWorld.ts, clear of Ring Expressways (x=±128, z=±128)
      const rPiers: { x: number; z: number; shaftH: number; capY: number; angleY: number; hasGirder: boolean }[] = [];
      for (const t of [0.24, 0.44, 0.62, 0.78]) {
        const pt = curve.getPointAt(t);
        if (pt.y < 2.2) continue;
        if (Math.abs(Math.abs(pt.x) - 128) < 9.5) continue;
        if (Math.abs(Math.abs(pt.z) - 128) < 7.5) continue;
        const tan = curve.getTangentAt(t).normalize();
        const hasGirder = pt.y >= 2.25;
        const shaftH = Math.max(0.45, hasGirder ? pt.y - 2.35 : pt.y - 1.35);
        const capY = hasGirder ? pt.y - 2.35 : pt.y - 1.15;
        rPiers.push({ x: pt.x, z: pt.z, shaftH, capY, angleY: Math.atan2(tan.x, tan.z), hasGirder });
      }

      // Flat painted gore chevron V-stripes sampled directly on the ramp surface (ZERO floating!)
      const innerSide = -outerSide;
      const goreChevrons: { pos: [number, number, number]; width: number; rot: [number, number, number] }[] = [];
      [
        { u: 0.165, w: 0.85 },
        { u: 0.185, w: 1.35 },
        { u: 0.205, w: 1.85 },
      ].forEach(({ u, w }) => {
        const pt = curve.getPointAt(u);
        const tan = curve.getTangentAt(u).normalize();
        const right = new THREE.Vector3().crossVectors(tan, up).normalize();
        const p = pt.clone().addScaledVector(right, innerSide * (rw / 2 - 0.55));
        const pitch = -Math.asin(THREE.MathUtils.clamp(tan.y, -0.5, 0.5));
        goreChevrons.push({
          pos: [p.x, p.y + 0.03, p.z],
          width: w,
          rot: [pitch, Math.atan2(tan.x, tan.z), 0],
        });
      });

      return {
        id: def.id,
        side: def.side,
        zSign: def.zSign,
        width: rw,
        deck: buildLoopRibbonGeometry(curve, rw, deckThickness, segs, -0.006, 0, true, 0, 1, true, 0.032),
        girders: buildSplitRibbons(curve, girderRanges, rw * 0.46, 1.05, segs, -deckThickness, 0, true, true, 0.032),
        barriersL: buildSplitRibbons(curve, leftClear, 0.38, 1.05, segs, 0.85, -rw / 2 + 0.19, true, true, 0.032),
        barriersR: buildSplitRibbons(curve, rightClear, 0.38, 1.05, segs, 0.85, rw / 2 - 0.19, true, true, 0.032),
        railsL: buildSplitRibbons(curve, leftClear, 0.12, 0.08, segs, 1.03, -rw / 2 + 0.19, true, true, 0.032),
        railsR: buildSplitRibbons(curve, rightClear, 0.12, 0.08, segs, 1.03, rw / 2 - 0.19, true, true, 0.032),
        ledsL: buildSplitRibbons(curve, leftClear, 0.1, 0.14, segs, 0.62, -rw / 2 - 0.08, true, true, 0.032),
        ledsR: buildSplitRibbons(curve, rightClear, 0.1, 0.14, segs, 0.62, rw / 2 + 0.08, true, true, 0.032),
        edgeLinesL: buildSplitRibbons(curve, leftClear, 0.14, 0.025, segs, 0.025, -rw / 2 + 0.56, true, true, 0.032),
        edgeLinesR: buildSplitRibbons(curve, rightClear, 0.14, 0.025, segs, 0.025, rw / 2 - 0.56, true, true, 0.032),
        yellowA: buildSplitRibbons(curve, centerClear, 0.14, 0.025, segs, 0.025, -0.2, true, true, 0.032),
        yellowB: buildSplitRibbons(curve, centerClear, 0.14, 0.025, segs, 0.025, 0.2, true, true, 0.032),
        dashes,
        lamps: rLamps,
        piers: rPiers,
        goreChevrons,
      };
    });

    return {
      loopOuterClearRanges,
      loopOuterBarriers: buildSplitRibbons(loopCurve, loopOuterClearRanges, 0.38, 1.05, segments, 0.78, -width / 2 + 0.19, true),
      loopOuterRails: buildSplitRibbons(loopCurve, loopOuterClearRanges, 0.12, 0.08, segments, 0.96, -width / 2 + 0.19, true),
      loopOuterLeds: buildSplitRibbons(loopCurve, loopOuterClearRanges, 0.1, 0.14, segments, 0.55, -width / 2 - 0.08, true),
      loopOuterEdges: buildSplitRibbons(loopCurve, loopOuterClearRanges, 0.14, 0.025, segments, -0.045, -width / 2 + 0.56, true),
      builtRamps,
    };
  }, [loopCurve, width]);

  const deckGeo = useMemo(
    () => buildLoopRibbonGeometry(loopCurve, width, deckThickness, segments, -0.07, 0, true),
    [loopCurve, width]
  );

  // Underside concrete box-girder spine supporting the deck slab cleanly between piers
  const girderGeo = useMemo(
    () => buildLoopRibbonGeometry(loopCurve, width * 0.46, 1.05, segments, -0.07 - deckThickness, 0, true),
    [loopCurve, width]
  );

  const rightBarrierGeo = useMemo(
    () => buildLoopRibbonGeometry(loopCurve, 0.38, 1.05, segments, 0.78, width / 2 - 0.19, true),
    [loopCurve, width]
  );

  // Continuous inner steel top guardrail seated cleanly ABOVE barrier top (zero coplanar overlap!)
  const rightRailGeo = useMemo(
    () => buildLoopRibbonGeometry(loopCurve, 0.12, 0.08, segments, 0.96, width / 2 - 0.19, true),
    [loopCurve, width]
  );
  const rightLedGeo = useMemo(
    () => buildLoopRibbonGeometry(loopCurve, 0.1, 0.14, segments, 0.55, width / 2 + 0.08, true),
    [loopCurve, width]
  );

  const yellowCenterA = useMemo(
    () => buildLoopRibbonGeometry(loopCurve, 0.14, 0.025, segments, -0.045, -0.2, true),
    [loopCurve]
  );
  const yellowCenterB = useMemo(
    () => buildLoopRibbonGeometry(loopCurve, 0.14, 0.025, segments, -0.045, 0.2, true),
    [loopCurve]
  );
  const edgeLineR = useMemo(
    () => buildLoopRibbonGeometry(loopCurve, 0.14, 0.025, segments, -0.045, width / 2 - 0.56, true),
    [loopCurve, width]
  );

  // Tapered concrete support piers seated STRICTLY BELOW the deck & box-girder underside
  // (Prevents ANY round white pillar top from poking through flat, banked, or sloped asphalt!)
  const piers = useMemo(() => {
    const list: { x: number; z: number; shaftH: number; capY: number; angleY: number }[] = [];
    const count = 36;
    for (let i = 0; i < count; i++) {
      const t = i / count;
      const pt = loopCurve.getPointAt(t);
      // Skip piers directly on top of the E-W Flyover ramp corridor (z near 0 at x ≈ ±128)
      if (Math.abs(pt.z) < 16 && Math.abs(pt.x) > 105) continue;
      // Skip piers blocking the south railway station forecourt entry
      if (pt.z > 120 && Math.abs(pt.x) < 18) continue;
      const tan = loopCurve.getTangentAt(t).normalize();
      // Deck top = pt.y - 0.07, deck bottom = pt.y - 0.92, girder bottom = pt.y - 1.97
      const shaftH = Math.max(0.5, pt.y - 2.35);
      const capY = pt.y - 2.35; // cap height 0.85 -> top at pt.y - 1.925 (nested cleanly into girder!)
      list.push({
        x: pt.x,
        z: pt.z,
        shaftH,
        capY,
        angleY: Math.atan2(tan.x, tan.z),
      });
    }
    return list;
  }, [loopCurve]);

  // White dashed lane dividers generated from the SAME banked master spline (equal length & spacing!)
  const loopDashes = useMemo(() => {
    const up = new THREE.Vector3(0, 1, 0);
    const out: { pos: [number, number, number]; rot: [number, number, number] }[] = [];
    const dashLen = 2.6;
    const period = 6.2;
    const totalLen = loopCurve.getLength();
    const count = Math.floor(totalLen / period);
    for (let i = 0; i < count; i++) {
      const u = i / count;
      const pt = loopCurve.getPointAt(u);
      const tan = loopCurve.getTangentAt(u).normalize();
      const right = new THREE.Vector3().crossVectors(tan, up).normalize();
      const k = getSignedCurvatureAt(loopCurve, u);
      const bank = THREE.MathUtils.clamp(k * 1.45, -0.049, 0.049);
      const localUp = up.clone().applyAxisAngle(tan, bank);
      const localRight = right.clone().applyAxisAngle(tan, bank);
      const rotY = Math.atan2(tan.x, tan.z);
      [-width * 0.25, width * 0.25].forEach((off) => {
        const p = pt.clone().addScaledVector(localRight, off).addScaledVector(localUp, -0.05);
        out.push({ pos: [p.x, p.y, p.z], rot: [0, rotY, -bank] });
      });
    }
    void dashLen;
    return out;
  }, [loopCurve, width]);

  // Overhead highway lights mounted on alternating barriers
  const lamps = useMemo(() => {
    const up = new THREE.Vector3(0, 1, 0);
    const arr: { pos: [number, number, number]; rotY: number; side: number }[] = [];
    const count = 32;
    for (let i = 0; i < count; i++) {
      const t = i / count;
      const pt = loopCurve.getPointAt(t);
      const tan = loopCurve.getTangentAt(t).normalize();
      const right = new THREE.Vector3().crossVectors(tan, up).normalize();
      const side = i % 2 === 0 ? 1 : -1;
      const lp = pt.clone().addScaledVector(right, side * (width / 2 - 0.22));
      arr.push({ pos: [lp.x, lp.y + 0.8, lp.z], rotY: Math.atan2(tan.x, tan.z), side });
    }
    return arr;
  }, [loopCurve, width]);

  // Legacy narrow north ramp array removed — all 4 corners (SE, SW, NE, NW) are now built
  // by the unified 8.4m two-way centripetal `railRampData.builtRamps` pipeline above!

  let ledCursor = 0;

  return (
    <group name="circular-loop-skyway">
      {/* Main Elevated Loop Deck, Underside Box-Girder, Barriers, Guardrails, LED Strips & Markings */}
      <mesh geometry={deckGeo} material={shared.asphaltDark} castShadow receiveShadow />
      <mesh geometry={girderGeo} material={shared.concrete} castShadow receiveShadow />
      {railRampData.loopOuterBarriers.map((g, i) => (
        <mesh key={`lob-${i}`} geometry={g} material={shared.concreteLight} castShadow receiveShadow />
      ))}
      <mesh geometry={rightBarrierGeo} material={shared.concreteLight} castShadow receiveShadow />
      {railRampData.loopOuterRails.map((g, i) => (
        <mesh key={`lor-${i}`} geometry={g} material={shared.steelLight} />
      ))}
      <mesh geometry={rightRailGeo} material={shared.steelLight} />
      {railRampData.loopOuterLeds.map((g, i) => {
        const idx = ledCursor++;
        return <mesh key={`lol-${i}`} ref={(el) => { ledRefs.current[idx] = el; }} geometry={g} material={shared.cyanGlow} />;
      })}
      {(() => {
        const idx = ledCursor++;
        return <mesh ref={(el) => { ledRefs.current[idx] = el; }} geometry={rightLedGeo} material={shared.cyanGlow} />;
      })()}
      <mesh geometry={yellowCenterA} material={shared.markingYellow} />
      <mesh geometry={yellowCenterB} material={shared.markingYellow} />
      {railRampData.loopOuterEdges.map((g, i) => (
        <mesh key={`loe-${i}`} geometry={g} material={shared.markingWhite} />
      ))}
      <mesh geometry={edgeLineR} material={shared.markingWhite} />
      {loopDashes.map((d, i) => (
        <mesh key={`ldash-${i}`} position={d.pos} rotation={d.rot} material={shared.markingWhite}>
          <boxGeometry args={[0.13, 0.02, 2.6]} />
        </mesh>
      ))}

      {/* Reinforced-Concrete Support Piers seated strictly BELOW girder & deck underside */}
      {piers.map((p, i) => (
        <group key={`lpier-${i}`} position={[p.x, 0, p.z]} rotation={[0, p.angleY, 0]}>
          <mesh position={[0, 0.42, 0]} material={shared.concreteDark} receiveShadow>
            <boxGeometry args={[3.0, 0.84, 3.0]} />
          </mesh>
          <mesh position={[0, p.shaftH / 2, 0]} material={shared.concreteLight} castShadow receiveShadow>
            <cylinderGeometry args={[0.98, 0.78, p.shaftH, 10]} />
          </mesh>
          <mesh position={[0, p.capY, 0]} material={shared.concrete} castShadow>
            <boxGeometry args={[width * 0.9, 0.85, 2.15]} />
          </mesh>
        </group>
      ))}

      {/* Highway Overhead Lamps — arms & downward lenses point strictly INWARD over loop lanes! */}
      {lamps.map((l, i) => (
        <React.Fragment key={`llamp-${i}`}>
          <group position={l.pos} rotation={[0, l.rotY, 0]}>
            <mesh position={[0, 2.1, 0]} material={shared.steelDark}>
              <cylinderGeometry args={[0.06, 0.09, 4.2, 6]} />
            </mesh>
            {/* +l.side in local X maps to -l.side * right (strictly inward over asphalt!) */}
            <mesh position={[l.side * 0.68, 4.18, 0]} material={shared.steelDark}>
              <boxGeometry args={[1.38, 0.09, 0.09]} />
            </mesh>
            {/* Dark metal top luminaire hood */}
            <mesh position={[l.side * 1.32, 4.12, 0]} material={shared.steelDark}>
              <boxGeometry args={[0.64, 0.09, 0.32]} />
            </mesh>
            {/* Downward-facing LED lens tucked underneath hood */}
            <mesh position={[l.side * 1.32, 4.05, 0]} material={shared.lampCool}>
              <boxGeometry args={[0.52, 0.055, 0.22]} />
            </mesh>
            {/* Soft cool-white deck illumination pool projected strictly onto deck underneath fixture */}
            <mesh position={[l.side * 1.32, -0.76, 0]} rotation={[-Math.PI / 2, 0, 0]} material={deckPoolMat}>
              <planeGeometry args={[9.5, 9.5]} />
            </mesh>
          </group>
        </React.Fragment>
      ))}

      {/* Railway Station-Side Curved Descending Ramp Extensions (SE & SW, full 8.4m width) */}
      {railRampData.builtRamps.map((rm) => (
        <group key={rm.id} name={rm.id}>
          <mesh geometry={rm.deck} material={shared.asphaltDark} castShadow receiveShadow />
          {rm.girders.map((g, i) => (
            <mesh key={`${rm.id}-gir-${i}`} geometry={g} material={shared.concrete} castShadow receiveShadow />
          ))}
          {rm.barriersL.map((g, i) => (
            <mesh key={`${rm.id}-bl-${i}`} geometry={g} material={shared.concreteLight} castShadow receiveShadow />
          ))}
          {rm.barriersR.map((g, i) => (
            <mesh key={`${rm.id}-br-${i}`} geometry={g} material={shared.concreteLight} castShadow receiveShadow />
          ))}
          {rm.railsL.map((g, i) => (
            <mesh key={`${rm.id}-rl-${i}`} geometry={g} material={shared.steelLight} />
          ))}
          {rm.railsR.map((g, i) => (
            <mesh key={`${rm.id}-rr-${i}`} geometry={g} material={shared.steelLight} />
          ))}
          {rm.ledsL.map((g, i) => {
            const idx = ledCursor++;
            return <mesh key={`${rm.id}-ll-${i}`} ref={(el) => { ledRefs.current[idx] = el; }} geometry={g} material={shared.cyanGlow} />;
          })}
          {rm.ledsR.map((g, i) => {
            const idx = ledCursor++;
            return <mesh key={`${rm.id}-lr-${i}`} ref={(el) => { ledRefs.current[idx] = el; }} geometry={g} material={shared.cyanGlow} />;
          })}
          {rm.edgeLinesL.map((g, i) => (
            <mesh key={`${rm.id}-el-${i}`} geometry={g} material={shared.markingWhite} />
          ))}
          {rm.edgeLinesR.map((g, i) => (
            <mesh key={`${rm.id}-er-${i}`} geometry={g} material={shared.markingWhite} />
          ))}
          {rm.yellowA.map((g, i) => (
            <mesh key={`${rm.id}-ya-${i}`} geometry={g} material={shared.markingYellow} />
          ))}
          {rm.yellowB.map((g, i) => (
            <mesh key={`${rm.id}-yb-${i}`} geometry={g} material={shared.markingYellow} />
          ))}
          {rm.dashes.map((d, i) => (
            <mesh key={`${rm.id}-d-${i}`} position={d.pos} rotation={d.rot} material={shared.markingWhite}>
              <boxGeometry args={[0.13, 0.02, 2.6]} />
            </mesh>
          ))}
          {rm.goreChevrons.map((g, i) => (
            <mesh key={`${rm.id}-gore-${i}`} position={g.pos} rotation={g.rot} material={shared.markingWhite}>
              <boxGeometry args={[g.width, 0.02, 0.18]} />
            </mesh>
          ))}
          {rm.piers.map((p, idx) => (
            <group key={`${rm.id}-p-${idx}`} position={[p.x, 0, p.z]} rotation={[0, p.angleY, 0]}>
              <mesh position={[0, 0.38, 0]} material={shared.concreteDark} receiveShadow>
                <boxGeometry args={[2.0, 0.76, 2.0]} />
              </mesh>
              <mesh position={[0, p.shaftH / 2, 0]} material={shared.concreteLight} castShadow receiveShadow>
                <cylinderGeometry args={[0.92, 0.74, p.shaftH, 10]} />
              </mesh>
              <mesh position={[0, p.capY, 0]} material={shared.concrete} castShadow>
                <boxGeometry args={[rm.width * 0.88, 0.78, 2.0]} />
              </mesh>
            </group>
          ))}
          {rm.lamps.map((l, i) => (
            <group key={`${rm.id}-lmp-${i}`} position={l.pos} rotation={[0, l.rotY, 0]}>
              <mesh position={[0, 2.1, 0]} material={shared.steelDark}>
                <cylinderGeometry args={[0.06, 0.09, 4.2, 6]} />
              </mesh>
              <mesh position={[l.side * 0.68, 4.18, 0]} material={shared.steelDark}>
                <boxGeometry args={[1.38, 0.09, 0.09]} />
              </mesh>
              <mesh position={[l.side * 1.32, 4.12, 0]} material={shared.steelDark}>
                <boxGeometry args={[0.64, 0.09, 0.32]} />
              </mesh>
              <mesh position={[l.side * 1.32, 4.05, 0]} material={shared.lampCool}>
                <boxGeometry args={[0.52, 0.055, 0.22]} />
              </mesh>
              <mesh position={[l.side * 1.32, -0.76, 0]} rotation={[-Math.PI / 2, 0, 0]} material={deckPoolMat}>
                <planeGeometry args={[9.2, 9.2]} />
              </mesh>
            </group>
          ))}
          {/* Flush ground-level transition apron tying ramp seamlessly into North Ring / Station Blvd */}
          <mesh
            position={[rm.side * 225.5, 0.046, rm.zSign * 128]}
            rotation={[0, 0, -rm.side * 0.0085]}
            material={shared.asphaltDark}
            receiveShadow
          >
            <boxGeometry args={[8.4, 0.09, rm.width]} />
          </mesh>
          <mesh position={[rm.side * 225.5, 0.092, rm.zSign * 128 - 0.2]} material={shared.markingYellow}>
            <boxGeometry args={[8.2, 0.02, 0.14]} />
          </mesh>
          <mesh position={[rm.side * 225.5, 0.092, rm.zSign * 128 + 0.2]} material={shared.markingYellow}>
            <boxGeometry args={[8.2, 0.02, 0.14]} />
          </mesh>
          <mesh position={[rm.side * 225.5, 0.092, rm.zSign * 128 - rm.width / 2 + 0.56]} material={shared.markingWhite}>
            <boxGeometry args={[8.2, 0.02, 0.14]} />
          </mesh>
          <mesh position={[rm.side * 225.5, 0.092, rm.zSign * 128 + rm.width / 2 - 0.56]} material={shared.markingWhite}>
            <boxGeometry args={[8.2, 0.02, 0.14]} />
          </mesh>
        </group>
      ))}
    </group>
  );
};
