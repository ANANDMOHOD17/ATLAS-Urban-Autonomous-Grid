import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { createSeededRandom } from '../../utils/seededRandom';
import { useEnvironmentStore } from '../../store/environmentStore';
import { computeDayNightState } from '../../environment/dayNight/dayNightCycle';
import { getFacadeTextures } from '../textures';
import { composeGroundedMatrix } from '../../vegetation/groundPlacement';
import { getVegetationAssetPack } from '../../vegetation/treeGeometries';

const tempObj = new THREE.Object3D();
const tempCol = new THREE.Color();

/**
 * Endless Procedural Outskirts (InstancedMesh — only ~4 draw calls!)
 * Surrounds the 4-zone core cleanly from 148m out to 460m with:
 * - Varied mid-rise & low-rise suburban/urban blocks (real lit facade textures, Day/Night adaptive!)
 * - Soft green neighborhood park patches
 * - Gentle distant rolling hills ring around the horizon fading into atmospheric haze
 * Guarantees ZERO black boxes and ZERO empty void ground.
 */
export const EndlessOutskirts: React.FC = () => {
  const bldgRef = useRef<THREE.InstancedMesh>(null);
  const roofRef = useRef<THREE.InstancedMesh>(null);
  const parkRef = useRef<THREE.InstancedMesh>(null);
  const hillRef = useRef<THREE.InstancedMesh>(null);
  const outTrunkRef = useRef<THREE.InstancedMesh>(null);
  const outFoliageRef = useRef<THREE.InstancedMesh>(null);
  const vegPack = useMemo(() => getVegetationAssetPack(), []);

  const tex = useMemo(() => getFacadeTextures('residential-cool', 8811), []);

  const bldgMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        map: tex.map,
        emissive: new THREE.Color('#ffd996'),
        emissiveMap: tex.emissiveMap,
        emissiveIntensity: 0.0,
        roughness: 0.72,
        metalness: 0.08,
      }),
    [tex]
  );

  const roofMat = useMemo(
    () => new THREE.MeshStandardMaterial({ color: '#c4cdd6', roughness: 0.85, metalness: 0.06 }),
    []
  );
  const parkMat = useMemo(
    () => new THREE.MeshStandardMaterial({ color: '#619657', roughness: 0.94, metalness: 0.0 }),
    []
  );
  const hillMat = useMemo(
    () => new THREE.MeshStandardMaterial({ color: '#8ba4b0', roughness: 0.96, metalness: 0.0 }),
    []
  );

  const data = useMemo(() => {
    const rng = createSeededRandom(20260);
    const bldgs: { x: number; z: number; w: number; d: number; h: number; ry: number; color: string }[] = [];
    const parks: { x: number; z: number; sx: number; sz: number }[] = [];
    const parkTrees: { x: number; z: number; scale: number; rotY: number }[] = [];
    const hills: { x: number; z: number; r: number; h: number }[] = [];

    // Balanced architectural multiplier swatches (multiplies with slate residential-cool texture -> mid-slate/stone, NOT dark/black or glared white!)
    const daySwatches = ['#c6d0db', '#b8c4d0', '#d4cdc2', '#b0bfd0', '#c0c8d2', '#cdd3da', '#bfb7ac'];

    // Structured, spacious suburban grid surrounding the core city footprint
    const step = 38;
    for (let gx = -420; gx <= 420; gx += step) {
      for (let gz = -420; gz <= 420; gz += step) {
        // Keep core city + railway station apron clear (allow outskirts cleanly behind south tracks!)
        if (Math.abs(gx) < 150 && gz > -148 && gz < 190) continue;
        // Keep south railway-side AND north outer curved flyover ramp corridors clear
        if (Math.abs(gz) > 120 && Math.abs(gz) < 158 && Math.abs(gx) < 242) continue;
        // Keep east-west railway track corridor clear
        if (gz > 154 && gz < 188) continue;
        // Keep outer cardinal highway extensions clear
        if (Math.abs(gx) < 12 || Math.abs(gx - 64) < 10 || Math.abs(gx + 64) < 10 || Math.abs(gx - 128) < 9 || Math.abs(gx + 128) < 9) {
          if (Math.abs(gz) < 280) continue;
        }
        if (Math.abs(gz) < 12 || Math.abs(gz - 64) < 10 || Math.abs(gz + 64) < 10 || Math.abs(gz - 128) < 9 || Math.abs(gz + 128) < 9) {
          if (Math.abs(gx) < 280) continue;
        }

        const dist = Math.hypot(gx, gz);
        if (dist > 440) continue;

        if (rng() < 0.32) {
          const px = gx + (rng() - 0.5) * 4;
          const pz = gz + (rng() - 0.5) * 4;
          const sx = 16 + rng() * 10;
          const sz = 16 + rng() * 10;
          parks.push({ x: px, z: pz, sx, sz });
          // Grounded outskirts park trees positioned strictly inside each green patch at surface y = -0.02
          const count = rng() > 0.45 ? 2 : 1;
          for (let t = 0; t < count; t++) {
            parkTrees.push({
              x: px + (rng() - 0.5) * (sx * 0.55),
              z: pz + (rng() - 0.5) * (sz * 0.55),
              scale: 0.85 + rng() * 0.35,
              rotY: rng() * Math.PI * 2,
            });
          }
          continue;
        }

        // Height tapers naturally outward from mid-rise near core to low-rise suburbs
        const falloff = Math.max(0.28, 1 - (dist - 150) / 360);
        const h = (8 + rng() * 20) * falloff + (dist < 230 && rng() > 0.72 ? 12 : 0);
        const w = 11 + rng() * 11;
        const d = 11 + rng() * 11;
        bldgs.push({
          x: gx + (rng() - 0.5) * 5,
          z: gz + (rng() - 0.5) * 5,
          w,
          d,
          h,
          ry: (Math.floor(rng() * 4) * Math.PI) / 2,
          color: daySwatches[Math.floor(rng() * daySwatches.length)],
        });
      }
    }

    // Soft distant hills encircling the horizon (480–620m)
    for (let i = 0; i < 42; i++) {
      const a = (i / 42) * Math.PI * 2 + (rng() - 0.5) * 0.08;
      const d = 500 + rng() * 105;
      hills.push({
        x: Math.cos(a) * d,
        z: Math.sin(a) * d,
        r: 72 + rng() * 48,
        h: 22 + rng() * 34,
      });
    }

    return { bldgs, parks, parkTrees, hills };
  }, []);

  useEffect(() => {
    const bm = bldgRef.current;
    const rm = roofRef.current;
    if (bm && rm) {
      data.bldgs.forEach((b, i) => {
        tempObj.position.set(b.x, b.h / 2 - 0.12, b.z);
        tempObj.rotation.set(0, b.ry, 0);
        tempObj.scale.set(b.w, b.h, b.d);
        tempObj.updateMatrix();
        bm.setMatrixAt(i, tempObj.matrix);
        tempCol.set(b.color);
        bm.setColorAt(i, tempCol);

        tempObj.position.set(b.x, b.h - 0.05, b.z);
        tempObj.scale.set(b.w + 0.35, 0.35, b.d + 0.35);
        tempObj.updateMatrix();
        rm.setMatrixAt(i, tempObj.matrix);
      });
      bm.instanceMatrix.needsUpdate = true;
      if (bm.instanceColor) bm.instanceColor.needsUpdate = true;
      rm.instanceMatrix.needsUpdate = true;
    }

    const pm = parkRef.current;
    if (pm) {
      data.parks.forEach((p, i) => {
        tempObj.position.set(p.x, -0.08, p.z);
        tempObj.rotation.set(0, 0, 0);
        tempObj.scale.set(p.sx, 0.12, p.sz);
        tempObj.updateMatrix();
        pm.setMatrixAt(i, tempObj.matrix);
      });
      pm.instanceMatrix.needsUpdate = true;
    }

    // Grounded outer-park shade trees sitting directly on top of park patch surface (y = -0.02)
    if (outTrunkRef.current && outFoliageRef.current && data.parkTrees.length > 0) {
      const m = new THREE.Matrix4();
      data.parkTrees.forEach((pt, i) => {
        composeGroundedMatrix(pt.x, -0.02, pt.z, pt.rotY, pt.scale, pt.scale, pt.scale, 0.04, m);
        outTrunkRef.current!.setMatrixAt(i, m);
        outFoliageRef.current!.setMatrixAt(i, m);
      });
      outTrunkRef.current.instanceMatrix.needsUpdate = true;
      outFoliageRef.current.instanceMatrix.needsUpdate = true;
    }

    const hm = hillRef.current;
    if (hm) {
      data.hills.forEach((h, i) => {
        tempObj.position.set(h.x, -2, h.z);
        tempObj.rotation.set(0, 0, 0);
        tempObj.scale.set(h.r, h.h, h.r);
        tempObj.updateMatrix();
        hm.setMatrixAt(i, tempObj.matrix);
      });
      hm.instanceMatrix.needsUpdate = true;
    }
  }, [data]);

  useFrame((_, rawDelta) => {
    const delta = Math.min(rawDelta, 0.05);
    const dn = computeDayNightState(useEnvironmentStore.getState().cityTimeHours);
    bldgMat.emissiveIntensity = THREE.MathUtils.lerp(
      bldgMat.emissiveIntensity,
      dn.isDay ? 0.0 : 0.72,
      delta * 3
    );
    roofMat.color.lerp(dn.isDay ? new THREE.Color('#445366') : new THREE.Color('#172130'), delta * 3);
    parkMat.color.lerp(dn.isDay ? new THREE.Color('#3f6e59') : new THREE.Color('#0c1e1d'), delta * 3);
    hillMat.color.lerp(dn.isDay ? new THREE.Color('#5a7587') : new THREE.Color('#0a1524'), delta * 3);
  });

  return (
    <group name="endless-outskirts">
      <instancedMesh ref={bldgRef} args={[undefined, undefined, data.bldgs.length]} material={bldgMat} castShadow={false} receiveShadow>
        <boxGeometry args={[1, 1, 1]} />
      </instancedMesh>
      <instancedMesh ref={roofRef} args={[undefined, undefined, data.bldgs.length]} material={roofMat} castShadow={false} receiveShadow>
        <boxGeometry args={[1, 1, 1]} />
      </instancedMesh>
      <instancedMesh ref={parkRef} args={[undefined, undefined, data.parks.length]} material={parkMat} castShadow={false} receiveShadow>
        <boxGeometry args={[1, 1, 1]} />
      </instancedMesh>
      {data.parkTrees.length > 0 && (
        <group name="outskirts-vegetation" userData={{ nonGround: true }}>
          <instancedMesh
            ref={outTrunkRef}
            args={[vegPack.trees['roadside-medium'].trunk, vegPack.barkMaterial, data.parkTrees.length]}
            castShadow={false}
            receiveShadow={false}
          />
          <instancedMesh
            ref={outFoliageRef}
            args={[vegPack.trees['roadside-medium'].foliage, vegPack.foliageMaterials.green, data.parkTrees.length]}
            castShadow={false}
            receiveShadow={false}
          />
        </group>
      )}
      <instancedMesh ref={hillRef} args={[undefined, undefined, data.hills.length]} material={hillMat} castShadow={false} receiveShadow={false}>
        <sphereGeometry args={[1, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2]} />
      </instancedMesh>
    </group>
  );
};
