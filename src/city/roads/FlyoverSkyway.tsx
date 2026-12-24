import React, { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useEnvironmentStore } from '../../store/environmentStore';
import { computeDayNightState } from '../../environment/dayNight/dayNightCycle';
import {
  FLYOVER_BRANCH_POINTS,
  FLYOVER_BRANCH_WIDTH,
  FLYOVER_DECK_WIDTH,
  FLYOVER_MAIN_POINTS,
} from '../CityConfig';
import { getSharedMaterials } from '../materials';
import { getLightPoolTexture } from '../textures';

function smoothstepLight(e0: number, e1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

interface RibDeckProps {
  points: [number, number, number][];
  width: number;
  thickness: number;
  segments: number;
  pierPositionsT: number[];
  hasDoubleYellow?: boolean;
  includeLamps?: boolean;
  splitRightBarrierGap?: [number, number]; // optional [tStart, tEnd] gap on south/right barrier for T-junction mouth!
  barrierStartT?: number; // optional start t for branch ramps so barriers meet curved wing walls cleanly!
  hasRaisedMedian?: boolean; // continuous raised concrete median divider separating opposing directions!
}

/**
 * Generates a continuous smooth spline-swept highway deck, concrete side barriers,
 * lane striping, tapered Y-piers anchored firmly to ground Y = -0.1, and overhead lamps.
 */
function buildRibbonGeometry(
  curve: THREE.CatmullRomCurve3,
  width: number,
  thickness: number,
  segments: number,
  yOffset = 0,
  xOffset = 0,
  tStart = 0,
  tEnd = 1
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const up = new THREE.Vector3(0, 1, 0);

  for (let i = 0; i <= segments; i++) {
    const t = tStart + (i / segments) * (tEnd - tStart);
    const pt = curve.getPointAt(t);
    const tangent = curve.getTangentAt(t).normalize();
    const right = new THREE.Vector3().crossVectors(tangent, up).normalize();

    const halfW = width / 2;
    // 4 vertices per cross-section: top-left, top-right, bottom-right, bottom-left
    const c = pt.clone().addScaledVector(right, xOffset);
    c.y += yOffset;

    const tl = c.clone().addScaledVector(right, -halfW);
    const tr = c.clone().addScaledVector(right, halfW);
    const br = tr.clone();
    br.y -= thickness;
    const bl = tl.clone();
    bl.y -= thickness;

    positions.push(
      tl.x, tl.y, tl.z,
      tr.x, tr.y, tr.z,
      br.x, br.y, br.z,
      bl.x, bl.y, bl.z
    );

    const vCoord = t * 18;
    uvs.push(0, vCoord, 1, vCoord, 1, vCoord + 0.1, 0, vCoord + 0.1);
  }

  for (let i = 0; i < segments; i++) {
    const a = i * 4;
    const b = (i + 1) * 4;
    // True OUTWARD CCW winding (top: +Y, right: +right, bottom: -Y, left: -right)
    // Fixes inside-out normals that previously darkened flyover decks & broke sun shadows!
    // Top face (+Y)
    indices.push(a + 0, b + 1, b + 0, a + 0, a + 1, b + 1);
    // Right wall (+right)
    indices.push(a + 1, b + 2, b + 1, a + 1, a + 2, b + 2);
    // Bottom face (-Y)
    indices.push(a + 2, b + 3, b + 2, a + 2, a + 3, b + 3);
    // Left wall (-right)
    indices.push(a + 3, b + 0, b + 3, a + 3, a + 0, b + 0);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

const ElevatedDeckSpan: React.FC<RibDeckProps> = ({
  points,
  width,
  thickness,
  segments,
  pierPositionsT,
  hasDoubleYellow = true,
  includeLamps = true,
  splitRightBarrierGap,
  barrierStartT = 0,
  hasRaisedMedian = false,
}) => {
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

  useFrame(() => {
    const { cityTimeHours, weatherMode } = useEnvironmentStore.getState();
    const dn = computeDayNightState(cityTimeHours);
    const weatherNeed = weatherMode === 'thunderstorm' ? 0.65 : weatherMode === 'fog' ? 0.45 : weatherMode === 'rain' ? 0.32 : 0.0;
    const nightW = smoothstepLight(0.14, 0.72, Math.max(dn.nightFactor, weatherNeed));
    deckPoolMat.opacity = nightW * 0.42;
    deckPoolMat.visible = nightW > 0.02;
  });

  const curve = useMemo(
    () =>
      new THREE.CatmullRomCurve3(
        points.map(([x, y, z]) => new THREE.Vector3(x, y, z)),
        false,
        'centripetal'
      ),
    [points]
  );

  const deckGeo = useMemo(
    () => buildRibbonGeometry(curve, width, thickness, segments, 0, 0),
    [curve, width, thickness, segments]
  );

  const leftBarrierGeo = useMemo(
    () => buildRibbonGeometry(curve, 0.36, 0.96, segments, 0.82, -width / 2 + 0.18, barrierStartT, 1),
    [curve, width, segments, barrierStartT]
  );

  const rightBarrierGeos = useMemo(() => {
    if (!splitRightBarrierGap) {
      return [buildRibbonGeometry(curve, 0.36, 0.96, segments, 0.82, width / 2 - 0.18, barrierStartT, 1)];
    }
    const [gs, ge] = splitRightBarrierGap;
    const segA = Math.max(8, Math.round(segments * gs));
    const segB = Math.max(8, Math.round(segments * (1 - ge)));
    return [
      buildRibbonGeometry(curve, 0.36, 0.96, segA, 0.82, width / 2 - 0.18, 0, gs),
      buildRibbonGeometry(curve, 0.36, 0.96, segB, 0.82, width / 2 - 0.18, ge, 1),
    ];
  }, [curve, width, segments, splitRightBarrierGap, barrierStartT]);

  // Continuous raised concrete median divider separating opposing traffic directions (split cleanly at Y-junction!)
  const medianGeos = useMemo(() => {
    if (!hasRaisedMedian) return [];
    if (!splitRightBarrierGap) {
      return [buildRibbonGeometry(curve, 0.52, 0.58, segments, 0.58, 0, barrierStartT, 1)];
    }
    const [gs, ge] = splitRightBarrierGap;
    return [
      buildRibbonGeometry(curve, 0.52, 0.58, Math.max(8, Math.round(segments * gs)), 0.58, 0, 0, gs),
      buildRibbonGeometry(curve, 0.52, 0.58, Math.max(8, Math.round(segments * (1 - ge))), 0.58, 0, ge, 1),
    ];
  }, [curve, segments, hasRaisedMedian, splitRightBarrierGap, barrierStartT]);

  const centerLineGeos = useMemo(() => {
    if (!hasDoubleYellow) {
      return [buildRibbonGeometry(curve, 0.22, 0.025, segments, 0.025, 0)];
    }
    const off = hasRaisedMedian ? 0.44 : 0.2;
    return [
      buildRibbonGeometry(curve, 0.15, 0.025, segments, 0.025, -off),
      buildRibbonGeometry(curve, 0.15, 0.025, segments, 0.025, off),
    ];
  }, [curve, segments, hasDoubleYellow, hasRaisedMedian]);

  const edgeLineGeos = useMemo(() => {
    const lines = [buildRibbonGeometry(curve, 0.15, 0.04, segments, 0.06, -width / 2 + 0.65)];
    if (!splitRightBarrierGap) {
      lines.push(buildRibbonGeometry(curve, 0.15, 0.04, segments, 0.06, width / 2 - 0.65));
    } else {
      const [gs, ge] = splitRightBarrierGap;
      lines.push(
        buildRibbonGeometry(curve, 0.15, 0.04, Math.max(8, Math.round(segments * gs)), 0.06, width / 2 - 0.65, 0, gs),
        buildRibbonGeometry(curve, 0.15, 0.04, Math.max(8, Math.round(segments * (1 - ge))), 0.06, width / 2 - 0.65, ge, 1)
      );
    }
    return lines;
  }, [curve, width, segments, splitRightBarrierGap]);

  // Tapered support piers ending STRICTLY BELOW sloped deck underside (ZERO white circle poke-through!)
  const piers = useMemo(() => {
    return pierPositionsT
      .map((t) => {
        const pt = curve.getPointAt(t);
        const tangent = curve.getTangentAt(t).normalize();
        const angleY = Math.atan2(tangent.x, tangent.z);
        const shaftH = pt.y - thickness - 0.72; // guaranteed strictly below even sloped deck underside!
        if (shaftH < 0.6) return null;
        return { x: pt.x, z: pt.z, shaftH, capY: pt.y - thickness - 0.58, angleY, width };
      })
      .filter(Boolean) as { x: number; z: number; shaftH: number; capY: number; angleY: number; width: number }[];
  }, [curve, pierPositionsT, thickness, width]);

  // Curved overhead lamps reaching INWARD over road surface + deck illumination pools
  const lampTransforms = useMemo(() => {
    if (!includeLamps) return [];
    const up = new THREE.Vector3(0, 1, 0);
    const arr: {
      pos: [number, number, number];
      rotY: number;
      side: number;
      poolPos: [number, number, number];
      poolRot: [number, number, number];
    }[] = [];
    const count = width > 10 ? 16 : 8;
    for (let i = 1; i < count; i++) {
      const t = i / count;
      const pt = curve.getPointAt(t);
      const tangent = curve.getTangentAt(t).normalize();
      const right = new THREE.Vector3().crossVectors(tangent, up).normalize();
      const rotY = Math.atan2(tangent.x, tangent.z);
      const pitch = -Math.asin(THREE.MathUtils.clamp(tangent.y, -0.45, 0.45));
      const sides = width > 10 ? [-1, 1] : [i % 2 === 0 ? 1 : -1];
      sides.forEach((side) => {
        const lp = pt.clone().addScaledVector(right, side * (width / 2 - 0.25));
        // Head extends inward by 1.4m (exact local +side * 1.4 -> -side * right!)
        const pp = lp.clone().addScaledVector(right, -side * 1.45);
        arr.push({
          pos: [lp.x, lp.y + 0.85, lp.z],
          rotY,
          side,
          poolPos: [pp.x, pt.y + 0.055, pp.z],
          poolRot: [-Math.PI / 2 + pitch, rotY, 0],
        });
      });
    }
    return arr;
  }, [curve, width, includeLamps]);

  // White dashed lane dividers on main span
  const dashes = useMemo(() => {
    if (!hasDoubleYellow) return [];
    const up = new THREE.Vector3(0, 1, 0);
    const out: { pos: [number, number, number]; rotY: number }[] = [];
    const total = 44;
    for (let i = 2; i < total - 2; i++) {
      const t = i / total;
      const pt = curve.getPointAt(t);
      const tangent = curve.getTangentAt(t).normalize();
      const right = new THREE.Vector3().crossVectors(tangent, up).normalize();
      const rotY = Math.atan2(tangent.x, tangent.z);
      [-width * 0.25, width * 0.25].forEach((off) => {
        const p = pt.clone().addScaledVector(right, off);
        out.push({ pos: [p.x, p.y + 0.05, p.z], rotY });
      });
    }
    return out;
  }, [curve, width, hasDoubleYellow]);

  // Continuous steel top guardrails seated cleanly above concrete Jersey barriers
  const leftRailGeo = useMemo(
    () => buildRibbonGeometry(curve, 0.12, 0.08, segments, 0.99, -width / 2 + 0.18, barrierStartT, 1),
    [curve, width, segments, barrierStartT]
  );
  const rightRailGeos = useMemo(() => {
    if (!splitRightBarrierGap) {
      return [buildRibbonGeometry(curve, 0.12, 0.08, segments, 0.99, width / 2 - 0.18, barrierStartT, 1)];
    }
    const [gs, ge] = splitRightBarrierGap;
    return [
      buildRibbonGeometry(curve, 0.12, 0.08, Math.max(8, Math.round(segments * gs)), 0.99, width / 2 - 0.18, 0, gs),
      buildRibbonGeometry(curve, 0.12, 0.08, Math.max(8, Math.round(segments * (1 - ge))), 0.99, width / 2 - 0.18, ge, 1),
    ];
  }, [curve, width, segments, splitRightBarrierGap, barrierStartT]);

  return (
    <group>
      {/* Asphalt road deck (shared unified textured #2F3B4C asphalt material!) */}
      <mesh geometry={deckGeo} material={shared.asphaltDark} castShadow receiveShadow />
      {/* Side concrete Jersey safety barriers + matching steel top guardrails */}
      <mesh geometry={leftBarrierGeo} material={shared.concreteLight} castShadow receiveShadow />
      <mesh geometry={leftRailGeo} material={shared.steelLight} />
      {rightBarrierGeos.map((g, i) => (
        <mesh key={`rb-${i}`} geometry={g} material={shared.concreteLight} castShadow receiveShadow />
      ))}
      {rightRailGeos.map((g, i) => (
        <mesh key={`rr-${i}`} geometry={g} material={shared.steelLight} />
      ))}
      {/* Double yellow centerline & raised concrete median divider */}
      {medianGeos.map((g, i) => (
        <mesh key={`med-${i}`} geometry={g} material={shared.concreteLight} castShadow receiveShadow />
      ))}
      {centerLineGeos.map((g, i) => (
        <mesh key={`yl-${i}`} geometry={g} material={shared.markingYellow} />
      ))}
      {/* Edge white lines */}
      {edgeLineGeos.map((g, i) => (
        <mesh key={`wl-${i}`} geometry={g} material={shared.markingWhite} />
      ))}
      {/* Lane dashes */}
      {dashes.map((d, i) => (
        <mesh key={`dash-${i}`} position={d.pos} rotation={[0, d.rotY, 0]} material={shared.markingWhite}>
          <boxGeometry args={[0.14, 0.03, 2.5]} />
        </mesh>
      ))}
      {/* Tapered Y-shaped concrete support piers */}
      {piers.map((p, i) => (
        <group key={`pier-${i}`} position={[p.x, 0, p.z]} rotation={[0, p.angleY, 0]}>
          {/* Foundation footing */}
          <mesh position={[0, 0.35, 0]} material={shared.concreteDark} receiveShadow>
            <boxGeometry args={[2.9, 0.7, 2.9]} />
          </mesh>
          {/* Tapered pier shaft ending strictly below cap beam & sloped deck underside */}
          <mesh position={[0, p.shaftH / 2, 0]} material={shared.concreteLight} castShadow receiveShadow>
            <cylinderGeometry args={[1.05, 0.78, p.shaftH, 8]} />
          </mesh>
          {/* Cross-head cap beam seated strictly BELOW deck underside (zero poke-through!) */}
          <mesh position={[0, p.capY, 0]} material={shared.concrete} castShadow>
            <boxGeometry args={[p.width * 0.88, 0.88, 2.1]} />
          </mesh>
          {/* Subtle architectural cyan ring accent near pier cap */}
          <mesh position={[0, p.capY - 0.58, 0]} material={shared.cyanGlow}>
            <boxGeometry args={[p.width * 0.42, 0.09, 1.65]} />
          </mesh>
        </group>
      ))}
      {/* Overhead highway lamps — arm & downward lens point strictly INWARD over driving lanes! */}
      {lampTransforms.map((l, i) => (
        <React.Fragment key={`flamp-${i}`}>
          <group position={l.pos} rotation={[0, l.rotY, 0]}>
            <mesh position={[0, 2.4, 0]} material={shared.steelDark}>
              <cylinderGeometry args={[0.07, 0.1, 4.8, 6]} />
            </mesh>
            {/* Arm reaches inward (+l.side in local X == -l.side * right!) */}
            <mesh position={[l.side * 0.75, 4.78, 0]} material={shared.steelDark}>
              <boxGeometry args={[1.55, 0.1, 0.1]} />
            </mesh>
            {/* Dark metal top luminaire hood (prevents light pointing into sky!) */}
            <mesh position={[l.side * 1.45, 4.72, 0]} material={shared.steelDark}>
              <boxGeometry args={[0.74, 0.1, 0.36]} />
            </mesh>
            {/* Downward-facing LED lens tucked strictly beneath top hood */}
            <mesh position={[l.side * 1.45, 4.64, 0]} material={shared.lampCool}>
              <boxGeometry args={[0.62, 0.06, 0.26]} />
            </mesh>
          </group>
          {/* Soft cool-white downward road illumination pool on flyover deck (night only!) */}
          <mesh position={l.poolPos} rotation={l.poolRot} material={deckPoolMat}>
            <planeGeometry args={[10.5, 10.5]} />
          </mesh>
        </React.Fragment>
      ))}
    </group>
  );
};

/**
 * ATLAS Signature Elevated Flyover Skyway
 * - Sweeping curved main east-west express viaduct
 * - Gradual entry/exit ramps grounded cleanly into the road surface
 * - Iconic twin illuminated steel arches centered at (0, 0) with vertical suspender cables
 * - Smooth south-bound curved connector ramp along X = 0 median
 */
export const FlyoverSkyway: React.FC = () => {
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

  useFrame(() => {
    const { cityTimeHours, weatherMode } = useEnvironmentStore.getState();
    const dn = computeDayNightState(cityTimeHours);
    const weatherNeed = weatherMode === 'thunderstorm' ? 0.65 : weatherMode === 'fog' ? 0.45 : weatherMode === 'rain' ? 0.32 : 0.0;
    const nightW = smoothstepLight(0.14, 0.72, Math.max(dn.nightFactor, weatherNeed));
    deckPoolMat.opacity = nightW * 0.42;
    deckPoolMat.visible = nightW > 0.02;
  });
  const cyanRefs = useRef<(THREE.Mesh | null)[]>([]);
  useFrame(() => {
    const isDay = computeDayNightState(useEnvironmentStore.getState().cityTimeHours).isDay;
    cyanRefs.current.forEach((m) => {
      if (m) m.visible = !isDay;
    });
  });

  // Signature twin arches spanning the central interchange
  const archGeometry = useMemo(() => {
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 32; i++) {
      const t = i / 32;
      const x = -34 + t * 68;
      const y = 13.0 + Math.sin(t * Math.PI) * 18.5;
      pts.push(new THREE.Vector3(x, y, 0));
    }
    const curve = new THREE.CatmullRomCurve3(pts);
    return new THREE.TubeGeometry(curve, 48, 0.56, 10, false);
  }, []);

  // Vertical suspender cables tying the twin arches cleanly down to the deck edge
  const cables = useMemo(() => {
    const list: { x: number; midY: number; len: number }[] = [];
    for (let i = 2; i <= 14; i++) {
      const t = i / 16;
      const x = -34 + t * 68;
      const archY = 13.0 + Math.sin(t * Math.PI) * 18.5;
      const deckY = 12.6 + Math.sin(t * Math.PI) * 1.2;
      const len = archY - deckY;
      list.push({ x, midY: deckY + len / 2, len });
    }
    return list;
  }, []);

  // Exact single-source-of-truth centripetal curves for the Y-junction apron & outer barriers!
  // Endpoints match FLYOVER_MAIN (at splitRightBarrierGap [0.45, 0.55] -> x = ±19.6)
  // and FLYOVER_BRANCH (at z = 14.2 -> x = ±2.5) with ZERO overhang, ZERO gap, and EVEN 1.05m thickness.
  const yJunction = useMemo(() => {
    const mainCurve = new THREE.CatmullRomCurve3(
      FLYOVER_MAIN_POINTS.map(([x, y, z]) => new THREE.Vector3(x, y, z)),
      false,
      'centripetal'
    );
    const branchCurve = new THREE.CatmullRomCurve3(
      FLYOVER_BRANCH_POINTS.map(([x, y, z]) => new THREE.Vector3(x, y, z)),
      false,
      'centripetal'
    );

    const pMainW = mainCurve.getPointAt(0.45);
    const pMainE = mainCurve.getPointAt(0.55);
    const pBranchTop = branchCurve.getPointAt(0.088); // z ≈ 14.2

    const zMainEdge = FLYOVER_DECK_WIDTH / 2 - 0.18; // +6.62 (exact south curb of 13.6m 4-lane deck!)
    const xBranchEdge = FLYOVER_BRANCH_WIDTH / 2 - 0.18; // +3.22 (exact edge of 6.8m branch deck!)
    const thickness = 1.05;

    const westWing = new THREE.CatmullRomCurve3(
      [
        new THREE.Vector3(pMainW.x, pMainW.y, zMainEdge),
        new THREE.Vector3(pMainW.x * 0.56, pMainW.y + 0.08, zMainEdge + 0.35),
        new THREE.Vector3(-xBranchEdge - 2.1, THREE.MathUtils.lerp(pMainW.y, pBranchTop.y, 0.55), pBranchTop.z - 4.2),
        new THREE.Vector3(-xBranchEdge, pBranchTop.y, pBranchTop.z),
      ],
      false,
      'centripetal'
    );
    const eastWing = new THREE.CatmullRomCurve3(
      [
        new THREE.Vector3(pMainE.x, pMainE.y, zMainEdge),
        new THREE.Vector3(pMainE.x * 0.56, pMainE.y + 0.08, zMainEdge + 0.35),
        new THREE.Vector3(xBranchEdge + 2.1, THREE.MathUtils.lerp(pMainE.y, pBranchTop.y, 0.55), pBranchTop.z - 4.2),
        new THREE.Vector3(xBranchEdge, pBranchTop.y, pBranchTop.z),
      ],
      false,
      'centripetal'
    );

    // Exact filled deck apron strictly BETWEEN each wing curve and the straight main south curb (no overhang!)
    const buildCornerDeck = (wing: THREE.CatmullRomCurve3, side: -1 | 1, segs = 28): THREE.BufferGeometry => {
      const positions: number[] = [];
      const uvs: number[] = [];
      const indices: number[] = [];
      for (let i = 0; i <= segs; i++) {
        const t = i / segs;
        const outer = wing.getPointAt(t);
        // Inner edge connects straight back inside main curb (strictly hidden under main deck with zero gap!)
        const innerX = THREE.MathUtils.lerp(outer.x, 0, Math.pow(t, 0.85));
        const innerZ = zMainEdge - 0.35;
        const innerY = THREE.MathUtils.lerp(
          mainCurve.getPointAt(0.5 + innerX / 392).y,
          pBranchTop.y,
          0
        ) - 0.004;
        // Top-outer, Top-inner, Bot-inner, Bot-outer
        positions.push(
          outer.x, outer.y - 0.004, outer.z,
          innerX, innerY, innerZ,
          innerX, innerY - thickness, innerZ,
          outer.x, outer.y - thickness - 0.004, outer.z
        );
        uvs.push(outer.x * 0.08, outer.z * 0.08, innerX * 0.08, innerZ * 0.08, innerX * 0.08, innerZ * 0.08, outer.x * 0.08, outer.z * 0.08);
      }
      for (let i = 0; i < segs; i++) {
        const a = i * 4;
        const b = (i + 1) * 4;
        if (side === -1) {
          indices.push(a + 0, b + 0, b + 1, a + 0, b + 1, a + 1); // top (+Y)
          indices.push(a + 2, b + 2, b + 3, a + 2, b + 3, a + 3); // bottom (-Y)
          indices.push(a + 3, b + 3, b + 0, a + 3, b + 0, a + 0); // outer wall
        } else {
          indices.push(a + 1, b + 1, b + 0, a + 1, b + 0, a + 0); // top (+Y)
          indices.push(a + 3, b + 3, b + 2, a + 3, b + 2, a + 2); // bottom (-Y)
          indices.push(a + 0, b + 0, b + 3, a + 0, b + 3, a + 3); // outer wall
        }
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      geo.setIndex(indices);
      geo.computeVertexNormals();
      return geo;
    };

    // Thin clean painted gore V-markings & lane diverge/merge guide lines
    const westEdgeLine = new THREE.CatmullRomCurve3(
      [
        new THREE.Vector3(pMainW.x, pMainW.y + 0.04, zMainEdge - 0.55),
        new THREE.Vector3(pMainW.x * 0.56, pMainW.y + 0.12, zMainEdge - 0.15),
        new THREE.Vector3(-xBranchEdge - 1.55, THREE.MathUtils.lerp(pMainW.y, pBranchTop.y, 0.55) + 0.04, pBranchTop.z - 4.0),
        new THREE.Vector3(-xBranchEdge + 0.55, pBranchTop.y + 0.04, pBranchTop.z),
      ],
      false,
      'centripetal'
    );
    const eastEdgeLine = new THREE.CatmullRomCurve3(
      [
        new THREE.Vector3(pMainE.x, pMainE.y + 0.04, zMainEdge - 0.55),
        new THREE.Vector3(pMainE.x * 0.56, pMainE.y + 0.12, zMainEdge - 0.15),
        new THREE.Vector3(xBranchEdge + 1.55, THREE.MathUtils.lerp(pMainE.y, pBranchTop.y, 0.55) + 0.04, pBranchTop.z - 4.0),
        new THREE.Vector3(xBranchEdge - 0.55, pBranchTop.y + 0.04, pBranchTop.z),
      ],
      false,
      'centripetal'
    );

    // Clean flat painted gore chevron V-lines (no raised white blocks!) matching widened 13.6m deck edge
    const goreChevrons: { pos: [number, number, number]; width: number; rotY: number }[] = [
      { pos: [0, 13.78, 7.2], width: 3.6, rotY: 0 },
      { pos: [0, 13.71, 8.3], width: 2.7, rotY: 0 },
      { pos: [0, 13.62, 9.4], width: 1.8, rotY: 0 },
      { pos: [0, 13.52, 10.5], width: 0.9, rotY: 0 },
    ];

    return {
      westDeck: buildCornerDeck(westWing, -1, 28),
      eastDeck: buildCornerDeck(eastWing, 1, 28),
      westBarrier: buildRibbonGeometry(westWing, 0.34, 0.96, 28, 0.82, 0),
      eastBarrier: buildRibbonGeometry(eastWing, 0.34, 0.96, 28, 0.82, 0),
      westRail: buildRibbonGeometry(westWing, 0.12, 0.08, 28, 0.99, 0),
      eastRail: buildRibbonGeometry(eastWing, 0.12, 0.08, 28, 0.99, 0),
      westEdgeLine: buildRibbonGeometry(westEdgeLine, 0.13, 0.025, 24, 0.02, 0),
      eastEdgeLine: buildRibbonGeometry(eastEdgeLine, 0.13, 0.025, 24, 0.02, 0),
      goreChevrons,
    };
  }, []);

  return (
    <group name="flyover-skyway">
      {/* Main W–E 4-lane elevated skyway (left-hand traffic, raised median, road-safe piers!) */}
      <ElevatedDeckSpan
        points={FLYOVER_MAIN_POINTS}
        width={FLYOVER_DECK_WIDTH}
        thickness={1.05}
        segments={96}
        pierPositionsT={[0.14, 0.27, 0.37, 0.44, 0.56, 0.63, 0.73, 0.86]}
        hasDoubleYellow
        includeLamps
        splitRightBarrierGap={[0.45, 0.55]}
        hasRaisedMedian
      />

      {/* Exact Filled Y-Junction Corner Decks, Thin Continuous Outer Barriers, Guardrails & Clean Gore Markings */}
      <mesh geometry={yJunction.westDeck} material={shared.asphaltDark} castShadow receiveShadow />
      <mesh geometry={yJunction.eastDeck} material={shared.asphaltDark} castShadow receiveShadow />
      <mesh geometry={yJunction.westBarrier} material={shared.concreteLight} castShadow receiveShadow />
      <mesh geometry={yJunction.eastBarrier} material={shared.concreteLight} castShadow receiveShadow />
      <mesh geometry={yJunction.westRail} material={shared.steelLight} />
      <mesh geometry={yJunction.eastRail} material={shared.steelLight} />
      <mesh geometry={yJunction.westEdgeLine} material={shared.markingWhite} />
      <mesh geometry={yJunction.eastEdgeLine} material={shared.markingWhite} />
      {yJunction.goreChevrons.map((g, gi) => (
        <mesh key={`gore-${gi}`} position={g.pos} rotation={[0, g.rotY, 0]} material={shared.markingWhite}>
          <boxGeometry args={[g.width, 0.02, 0.18]} />
        </mesh>
      ))}

      {/* Curved south connector ramp matched to exact 1.05m main deck thickness; now illuminated with inward lamps! */}
      <ElevatedDeckSpan
        points={FLYOVER_BRANCH_POINTS}
        width={FLYOVER_BRANCH_WIDTH}
        thickness={1.05}
        segments={56}
        pierPositionsT={[0.24, 0.42, 0.62, 0.78]}
        hasDoubleYellow
        includeLamps
        barrierStartT={0.088}
      />

      {/* Signature Twin Steel Arches framing widened 13.6m 4-lane deck */}
      {[-7.05, 7.05].map((zOff, i) => (
        <group key={`arch-${i}`} position={[0, 0, zOff]}>
          <mesh geometry={archGeometry} material={shared.steelLight} castShadow />
          {/* Subtle glowing cyan arch spine — NIGHT ONLY */}
          <mesh
            ref={(el) => { cyanRefs.current[i] = el; }}
            geometry={archGeometry}
            scale={[1, 1.01, 0.3]}
            position={[0, 0.35, 0]}
            material={shared.cyanGlow}
          />
          {/* Suspender cables */}
          {cables.map((c, ci) => (
            <mesh key={`cab-${ci}`} position={[c.x, c.midY, 0]} material={shared.steelLight}>
              <cylinderGeometry args={[0.055, 0.055, c.len, 5]} />
            </mesh>
          ))}
        </group>
      ))}

      {/* Cross-bracing overhead struts linking the twin arches */}
      {[-18, -9, 0, 9, 18].map((xPos, i) => {
        const t = (xPos + 34) / 68;
        const y = 13.0 + Math.sin(t * Math.PI) * 18.5;
        return (
          <mesh key={`strut-${i}`} position={[xPos, y, 0]} material={shared.steelDark}>
            <boxGeometry args={[0.65, 0.48, 14.1]} />
          </mesh>
        );
      })}

      {/* Ground-level transition aprons tying main & branch ramps flush to road asphalt */}
      <mesh position={[-196.5, 0.048, 0]} rotation={[0, 0, 0.022]} material={shared.asphaltDark} receiveShadow>
        <boxGeometry args={[8.4, 0.1, FLYOVER_DECK_WIDTH]} />
      </mesh>
      <mesh position={[196.5, 0.048, 0]} rotation={[0, 0, -0.022]} material={shared.asphaltDark} receiveShadow>
        <boxGeometry args={[8.4, 0.1, FLYOVER_DECK_WIDTH]} />
      </mesh>
      <mesh position={[0, 0.048, 118.4]} rotation={[0.025, 0, 0]} material={shared.asphaltDark} receiveShadow>
        <boxGeometry args={[FLYOVER_BRANCH_WIDTH, 0.1, 7.6]} />
      </mesh>
    </group>
  );
};
