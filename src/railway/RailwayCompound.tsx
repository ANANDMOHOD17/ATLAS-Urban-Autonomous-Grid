import React, { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { RAILWAY_CONFIG } from '../city/CityConfig';
import { getSharedMaterials } from '../city/materials';
import { createSignTexture } from '../city/textures';

const tempObj = new THREE.Object3D();

interface WallSpan {
  x1: number;
  z1: number;
  x2: number;
  z2: number;
  height?: number;
  hasFence?: boolean;
}

const CORRIDOR_WALLS: WallSpan[] = [
  // Continuous South Railway Corridor Boundary Wall (closes entire track corridor)
  { x1: -258, z1: 185.2, x2: 258, z2: 185.2, height: 2.35, hasFence: true },
  // North Corridor Wall — West Wing (outside station compound)
  { x1: -258, z1: 159.0, x2: -72.2, z2: 159.0, height: 2.35, hasFence: true },
  // North Corridor Wall — East Wing (outside station compound)
  { x1: 72.2, z1: 159.0, x2: 258, z2: 159.0, height: 2.35, hasFence: true },
  // Station Compound West Perimeter Wall
  { x1: -72.2, z1: 135.2, x2: -72.2, z2: 159.0, height: 2.1, hasFence: true },
  // Station Compound East Perimeter Wall
  { x1: 72.2, z1: 135.2, x2: 72.2, z2: 159.0, height: 2.1, hasFence: true },
  // Station Compound North Street Wall — Left of Main Entrance Gate
  { x1: -72.2, z1: 135.2, x2: -18.5, z2: 135.2, height: 1.95, hasFence: true },
  // Station Compound North Street Wall — Right of Main Entrance Gate
  { x1: 18.5, z1: 135.2, x2: 72.2, z2: 135.2, height: 1.95, hasFence: true },
];

/**
 * Modern Indian Railway Station Compound & Corridor Boundary Walls
 * - Continuous precast concrete boundary walls + pilasters + coping caps + top metal security fencing
 * - Grand main entrance arch gate facing Station Boulevard with guard/ticket kiosks & access bollards
 * - Concrete drainage channels & trackside maintenance walkways
 * - Iconic yellow/black Indian Railway platform name boards, clocks, LED train boards & warning signs
 */
export const RailwayCompound: React.FC = () => {
  const shared = useMemo(() => getSharedMaterials(), []);

  const pilasterRef = useRef<THREE.InstancedMesh>(null);
  const fencePostRef = useRef<THREE.InstancedMesh>(null);
  const bollardRef = useRef<THREE.InstancedMesh>(null);

  const wallConcreteMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: '#b8bec6',
        roughness: 0.9,
        metalness: 0.04,
      }),
    []
  );

  const wallBaseMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: '#737c88',
        roughness: 0.94,
        metalness: 0.04,
      }),
    []
  );

  const hazardBandMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: '#d9a406',
        roughness: 0.72,
        metalness: 0.06,
      }),
    []
  );

  const fenceMetalMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: '#475569',
        roughness: 0.45,
        metalness: 0.75,
      }),
    []
  );

  const entranceSignTex = useMemo(
    () =>
      createSignTexture({
        text: 'ATLAS CENTRAL',
        subtext: 'INDIAN RAILWAYS MODEL · MAIN ENTRANCE',
        bgColor: '#f5b800',
        borderColor: '#111827',
        textColor: '#111827',
        accentColor: '#1f2937',
        width: 1024,
        height: 192,
        fontSize: 68,
      }),
    []
  );

  const pf1SignTex = useMemo(
    () =>
      createSignTexture({
        text: 'PLATFORM 1',
        subtext: 'ATLAS CENTRAL · WESTBOUND EXPRESS',
        bgColor: '#facc15',
        borderColor: '#111827',
        textColor: '#111827',
        accentColor: '#1f2937',
        width: 768,
        height: 192,
        fontSize: 64,
      }),
    []
  );

  const pf2SignTex = useMemo(
    () =>
      createSignTexture({
        text: 'PLATFORM 2',
        subtext: 'ATLAS CENTRAL · EASTBOUND LOCAL',
        bgColor: '#facc15',
        borderColor: '#111827',
        textColor: '#111827',
        accentColor: '#1f2937',
        width: 768,
        height: 192,
        fontSize: 64,
      }),
    []
  );

  const ledBoard1Tex = useMemo(
    () =>
      createSignTexture({
        text: '12951 EXP  PF-1  ON TIME',
        bgColor: '#09111f',
        borderColor: '#38bdf8',
        textColor: '#facc15',
        width: 768,
        height: 128,
        fontSize: 42,
      }),
    []
  );

  const ledBoard2Tex = useMemo(
    () =>
      createSignTexture({
        text: '22436 LOC  PF-2  BOARDING',
        bgColor: '#09111f',
        borderColor: '#38bdf8',
        textColor: '#4ade80',
        width: 768,
        height: 128,
        fontSize: 42,
      }),
    []
  );

  const clockTex = useMemo(() => {
    if (typeof document === 'undefined') return null;
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 256;
    const ctx = c.getContext('2d');
    if (!ctx) return null;
    ctx.fillStyle = '#f8fafc';
    ctx.beginPath();
    ctx.arc(128, 128, 120, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 10;
    ctx.stroke();
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2 - Math.PI / 2;
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = i % 3 === 0 ? 7 : 3;
      ctx.beginPath();
      ctx.moveTo(128 + Math.cos(a) * 88, 128 + Math.sin(a) * 88);
      ctx.lineTo(128 + Math.cos(a) * 108, 128 + Math.sin(a) * 108);
      ctx.stroke();
    }
    // Clock hands (10:10 iconic dial)
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 9;
    ctx.beginPath();
    ctx.moveTo(128, 128);
    ctx.lineTo(86, 98);
    ctx.stroke();
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(128, 128);
    ctx.lineTo(182, 86);
    ctx.stroke();
    ctx.fillStyle = '#dc2626';
    ctx.beginPath();
    ctx.arc(128, 128, 8, 0, Math.PI * 2);
    ctx.fill();
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  }, []);

  // Precompute wall pilasters, security fence posts, and entrance bollards
  const { pilasters, fencePosts, bollards } = useMemo(() => {
    const pList: { x: number; z: number; h: number; rotY: number }[] = [];
    const fList: { x: number; z: number; y: number; rotY: number }[] = [];

    CORRIDOR_WALLS.forEach((w) => {
      const len = Math.hypot(w.x2 - w.x1, w.z2 - w.z1);
      const rotY = Math.atan2(w.z2 - w.z1, w.x2 - w.x1);
      const h = w.height ?? 2.2;
      const pilasterCount = Math.max(2, Math.floor(len / 12) + 1);
      for (let i = 0; i <= pilasterCount; i++) {
        const t = i / pilasterCount;
        pList.push({
          x: w.x1 + (w.x2 - w.x1) * t,
          z: w.z1 + (w.z2 - w.z1) * t,
          h,
          rotY,
        });
      }
      if (w.hasFence) {
        const postCount = Math.max(3, Math.floor(len / 6) + 1);
        for (let i = 0; i <= postCount; i++) {
          const t = i / postCount;
          fList.push({
            x: w.x1 + (w.x2 - w.x1) * t,
            z: w.z1 + (w.z2 - w.z1) * t,
            y: h + 0.45,
            rotY,
          });
        }
      }
    });

    // Controlled pedestrian access bollards across station main gate
    const bList: { x: number; z: number }[] = [];
    for (let x = -15; x <= 15; x += 3) {
      if (Math.abs(x) < 2) continue; // center clear passage
      bList.push({ x, z: 135.4 });
    }

    return { pilasters: pList, fencePosts: fList, bollards: bList };
  }, []);

  useEffect(() => {
    if (pilasterRef.current) {
      pilasters.forEach((p, i) => {
        tempObj.position.set(p.x, p.h / 2, p.z);
        tempObj.rotation.set(0, -p.rotY, 0);
        tempObj.scale.set(1, p.h, 1);
        tempObj.updateMatrix();
        pilasterRef.current!.setMatrixAt(i, tempObj.matrix);
      });
      pilasterRef.current.instanceMatrix.needsUpdate = true;
    }

    if (fencePostRef.current) {
      fencePosts.forEach((f, i) => {
        tempObj.position.set(f.x, f.y, f.z);
        tempObj.rotation.set(0, -f.rotY, 0);
        tempObj.scale.set(1, 1, 1);
        tempObj.updateMatrix();
        fencePostRef.current!.setMatrixAt(i, tempObj.matrix);
      });
      fencePostRef.current.instanceMatrix.needsUpdate = true;
    }

    if (bollardRef.current) {
      bollards.forEach((b, i) => {
        tempObj.position.set(b.x, 0.22 + 0.44, b.z);
        tempObj.rotation.set(0, 0, 0);
        tempObj.scale.set(1, 1, 1);
        tempObj.updateMatrix();
        bollardRef.current!.setMatrixAt(i, tempObj.matrix);
      });
      bollardRef.current.instanceMatrix.needsUpdate = true;
    }
  }, [pilasters, fencePosts, bollards]);

  return (
    <group name="railway-compound" userData={{ nonGround: true }}>
      {/* 1. Continuous Railway Corridor & Station Compound Precast Concrete Walls */}
      {CORRIDOR_WALLS.map((w, idx) => {
        const cx = (w.x1 + w.x2) / 2;
        const cz = (w.z1 + w.z2) / 2;
        const len = Math.hypot(w.x2 - w.x1, w.z2 - w.z1);
        const angleY = Math.atan2(w.z2 - w.z1, w.x2 - w.x1);
        const h = w.height ?? 2.2;
        return (
          <group key={`rwall-${idx}`} position={[cx, 0, cz]} rotation={[0, -angleY, 0]}>
            {/* Darker stone plinth base */}
            <mesh position={[0, 0.24, 0]} material={wallBaseMat} receiveShadow castShadow>
              <boxGeometry args={[len, 0.48, 0.44]} />
            </mesh>
            {/* Main concrete wall body */}
            <mesh position={[0, h / 2 + 0.12, 0]} material={wallConcreteMat} receiveShadow castShadow>
              <boxGeometry args={[len, h - 0.24, 0.30]} />
            </mesh>
            {/* Iconic Indian Railway subtle yellow safety band along upper face */}
            <mesh position={[0, h - 0.34, 0]} material={hazardBandMat}>
              <boxGeometry args={[len, 0.16, 0.33]} />
            </mesh>
            {/* Chamfered coping cap slab */}
            <mesh position={[0, h + 0.06, 0]} material={shared.concreteLight} castShadow>
              <boxGeometry args={[len + 0.12, 0.14, 0.44]} />
            </mesh>
            {/* Top galvanized horizontal security fence rails */}
            {w.hasFence && (
              <>
                <mesh position={[0, h + 0.36, 0]} material={fenceMetalMat}>
                  <boxGeometry args={[len, 0.045, 0.045]} />
                </mesh>
                <mesh position={[0, h + 0.62, 0]} material={fenceMetalMat}>
                  <boxGeometry args={[len, 0.045, 0.045]} />
                </mesh>
                <mesh position={[0, h + 0.88, 0]} material={fenceMetalMat}>
                  <boxGeometry args={[len, 0.05, 0.05]} />
                </mesh>
              </>
            )}
          </group>
        );
      })}

      {/* Instanced Structural Wall Pilasters */}
      <instancedMesh ref={pilasterRef} args={[undefined, undefined, pilasters.length]} material={shared.concrete} castShadow receiveShadow>
        <boxGeometry args={[0.56, 1.0, 0.56]} />
      </instancedMesh>

      {/* Instanced Vertical Security Fence Posts */}
      <instancedMesh ref={fencePostRef} args={[undefined, undefined, fencePosts.length]} material={fenceMetalMat}>
        <boxGeometry args={[0.08, 0.9, 0.08]} />
      </instancedMesh>

      {/* Instanced Entrance Pedestrian Security Bollards */}
      <instancedMesh ref={bollardRef} args={[undefined, undefined, bollards.length]} material={shared.steelDark} castShadow>
        <cylinderGeometry args={[0.11, 0.13, 0.88, 8]} />
      </instancedMesh>

      {/* 2. End-of-Corridor Return Walls (West & East edges at x = ±258) */}
      {[-258, 258].map((ex) => (
        <group key={`endwall-${ex}`} position={[ex, 0, 172]}>
          <mesh position={[0, 1.2, -12.2]} material={wallConcreteMat} castShadow>
            <boxGeometry args={[0.36, 2.4, 2.0]} />
          </mesh>
          <mesh position={[0, 1.2, 12.2]} material={wallConcreteMat} castShadow>
            <boxGeometry args={[0.36, 2.4, 2.0]} />
          </mesh>
        </group>
      ))}

      {/* 3. Grand Main Station Entrance Gate Arch (facing Station Boulevard Z=128) */}
      <group name="station-main-entrance-gate" position={[0, 0, 135.2]}>
        {/* Left & Right Monumental Gate Pillars */}
        {[-18.5, 18.5].map((gx) => (
          <group key={`gp-${gx}`} position={[gx, 0, 0]}>
            <mesh position={[0, 3.2, 0]} material={shared.concrete} castShadow receiveShadow>
              <boxGeometry args={[2.1, 6.4, 1.9]} />
            </mesh>
            <mesh position={[0, 6.55, 0]} material={shared.steelDark}>
              <boxGeometry args={[2.45, 0.45, 2.25]} />
            </mesh>
            <mesh position={[0, 6.95, 0]} material={shared.lampWarm}>
              <sphereGeometry args={[0.28, 12, 12]} />
            </mesh>
          </group>
        ))}

        {/* Overhead Steel Welcome Truss & Indian Railways-style Name Board */}
        <mesh position={[0, 6.2, 0]} material={shared.steelDark} castShadow>
          <boxGeometry args={[37.2, 0.55, 0.9]} />
        </mesh>
        <group position={[0, 7.6, 0]}>
          <mesh material={shared.steelDark} castShadow>
            <boxGeometry args={[18.8, 3.2, 0.45]} />
          </mesh>
          <mesh position={[0, 0, -0.26]} rotation={[0, Math.PI, 0]}>
            <planeGeometry args={[18.2, 2.85]} />
            <meshStandardMaterial map={entranceSignTex} roughness={0.45} />
          </mesh>
          <mesh position={[0, 0, 0.26]}>
            <planeGeometry args={[18.2, 2.85]} />
            <meshStandardMaterial map={entranceSignTex} roughness={0.45} />
          </mesh>
        </group>

        {/* Security Guard & Ticketing Check Kiosks flanking Gate */}
        {[-15.2, 15.2].map((kx) => (
          <group key={`kiosk-${kx}`} position={[kx, 0.22, 1.4]}>
            <mesh position={[0, 1.35, 0]} material={shared.concreteLight} castShadow>
              <boxGeometry args={[2.8, 2.7, 2.2]} />
            </mesh>
            <mesh position={[0, 1.55, -1.12]} material={shared.glassCyan}>
              <boxGeometry args={[2.0, 1.0, 0.08]} />
            </mesh>
            <mesh position={[0, 2.8, 0]} material={shared.steelDark}>
              <boxGeometry args={[3.2, 0.22, 2.6]} />
            </mesh>
          </group>
        ))}

        {/* Designated Pedestrian Zebra Crossing linking Station Boulevard to Entrance Gate */}
        {[-9, -6, -3, 0, 3, 6, 9].map((cx) => (
          <mesh key={`rzebra-${cx}`} position={[cx, 0.06, -2.5]} material={shared.markingWhite}>
            <boxGeometry args={[1.35, 0.03, 3.8]} />
          </mesh>
        ))}
      </group>

      {/* 4. Trackside Concrete Drainage Channels & Maintenance Walkways */}
      <mesh position={[0, 0.08, 183.75]} material={shared.concreteDark} receiveShadow>
        <boxGeometry args={[512, 0.14, 1.1]} />
      </mesh>
      <mesh position={[0, 0.06, 184.45]} material={wallBaseMat} receiveShadow>
        <boxGeometry args={[512, 0.10, 0.45]} />
      </mesh>
      <mesh position={[-164, 0.08, 160.1]} material={shared.concreteDark} receiveShadow>
        <boxGeometry args={[186, 0.14, 1.0]} />
      </mesh>
      <mesh position={[164, 0.08, 160.1]} material={shared.concreteDark} receiveShadow>
        <boxGeometry args={[186, 0.14, 1.0]} />
      </mesh>

      {/* 5. Iconic Indian Railways Yellow Platform Name Boards, Clocks & LED Boards */}
      {[
        { z: RAILWAY_CONFIG.platforms[0].z, signTex: pf1SignTex, ledTex: ledBoard1Tex },
        { z: RAILWAY_CONFIG.platforms[1].z, signTex: pf2SignTex, ledTex: ledBoard2Tex },
      ].map((pf, idx) => (
        <group key={`pf-meta-${idx}`} position={[0, 0, pf.z]}>
          {/* Yellow Platform Name Boards at West & East ends */}
          {[-42, 42].map((bx) => (
            <group key={`pfb-${bx}`} position={[bx, 2.35, 0]}>
              <mesh position={[-2.1, -0.55, 0]} material={shared.steelDark}>
                <cylinderGeometry args={[0.08, 0.08, 2.3, 6]} />
              </mesh>
              <mesh position={[2.1, -0.55, 0]} material={shared.steelDark}>
                <cylinderGeometry args={[0.08, 0.08, 2.3, 6]} />
              </mesh>
              <mesh material={shared.steelDark} castShadow>
                <boxGeometry args={[5.0, 1.25, 0.18]} />
              </mesh>
              <mesh position={[0, 0, -0.1]}>
                <planeGeometry args={[4.75, 1.1]} />
                <meshStandardMaterial map={pf.signTex} roughness={0.4} side={THREE.DoubleSide} />
              </mesh>
              <mesh position={[0, 0, 0.1]}>
                <planeGeometry args={[4.75, 1.1]} />
                <meshStandardMaterial map={pf.signTex} roughness={0.4} />
              </mesh>
            </group>
          ))}

          {/* Overhead Suspended Digital LED Train Information Boards */}
          {[-18, 18].map((lx) => (
            <group key={`led-${lx}`} position={[lx, 4.45, 0]}>
              <mesh position={[0, 0.55, 0]} material={shared.steelDark}>
                <boxGeometry args={[0.12, 0.8, 0.12]} />
              </mesh>
              <mesh material={shared.steelDark}>
                <boxGeometry args={[4.6, 0.82, 0.24]} />
              </mesh>
              <mesh position={[0, 0, 0.14]}>
                <planeGeometry args={[4.4, 0.72]} />
                <meshStandardMaterial map={pf.ledTex} emissiveMap={pf.ledTex} emissive="#ffffff" emissiveIntensity={0.85} />
              </mesh>
              <mesh position={[0, 0, -0.14]} rotation={[0, Math.PI, 0]}>
                <planeGeometry args={[4.4, 0.72]} />
                <meshStandardMaterial map={pf.ledTex} emissiveMap={pf.ledTex} emissive="#ffffff" emissiveIntensity={0.85} />
              </mesh>
            </group>
          ))}

          {/* Double-Sided Suspended Railway Station Clock */}
          {clockTex && (
            <group position={[0, 4.45, 0]}>
              <mesh position={[0, 0.55, 0]} material={shared.steelDark}>
                <boxGeometry args={[0.1, 0.75, 0.1]} />
              </mesh>
              <mesh rotation={[Math.PI / 2, 0, 0]} material={shared.steelDark}>
                <cylinderGeometry args={[0.56, 0.56, 0.18, 24]} />
              </mesh>
              <mesh position={[0, 0, 0.1]}>
                <circleGeometry args={[0.5, 24]} />
                <meshStandardMaterial map={clockTex} roughness={0.35} />
              </mesh>
              <mesh position={[0, 0, -0.1]} rotation={[0, Math.PI, 0]}>
                <circleGeometry args={[0.5, 24]} />
                <meshStandardMaterial map={clockTex} roughness={0.35} />
              </mesh>
            </group>
          )}
        </group>
      ))}

      {/* 6. Trackside Railway Warning / Whistle Boards along Corridor */}
      {[-195, -135, -88, 88, 135, 195].map((wx) => (
        <group key={`wboard-${wx}`} position={[wx, 0, 183.1]}>
          <mesh position={[0, 1.35, 0]} material={shared.steelDark}>
            <cylinderGeometry args={[0.06, 0.08, 2.7, 6]} />
          </mesh>
          <mesh position={[0, 2.5, 0]} material={hazardBandMat}>
            <boxGeometry args={[0.92, 0.92, 0.08]} />
          </mesh>
        </group>
      ))}
    </group>
  );
};
