import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { useGLTF } from '@react-three/drei';
import { clone as cloneSkeleton } from 'three/examples/jsm/utils/SkeletonUtils.js';
import * as THREE from 'three';

export type HumanAnimationState =
  | 'Idle'
  | 'Walk'
  | 'Run'
  | 'TurnLeft'
  | 'TurnRight'
  | 'Stop';

export type HumanVariantId =
  | 'reference'
  | 'navy-hoodie'
  | 'olive-jacket'
  | 'burgundy-knit'
  | 'teal-casual'
  | 'slate-runner';

export interface HumanVariantStyle {
  id: HumanVariantId;
  label: string;
  skinTint: string;
  hoodieTint: string;
  jeansTint: string;
  sneakerTint: string;
  hairTint: string;
}

export const HUMAN_VARIANTS: HumanVariantStyle[] = [
  {
    id: 'reference',
    label: 'Reference (Grey Hoodie & Denim)',
    skinTint: '#ffffff',
    hoodieTint: '#ffffff',
    jeansTint: '#ffffff',
    sneakerTint: '#ffffff',
    hairTint: '#ffffff',
  },
  {
    id: 'navy-hoodie',
    label: 'Navy Pullover & Khaki',
    skinTint: '#f6ede4',
    hoodieTint: '#365486',
    jeansTint: '#d8c5a2',
    sneakerTint: '#f4f4f5',
    hairTint: '#1f1c1b',
  },
  {
    id: 'olive-jacket',
    label: 'Olive Urban & Dark Denim',
    skinTint: '#e9c7b0',
    hoodieTint: '#597445',
    jeansTint: '#64748b',
    sneakerTint: '#e2e8f0',
    hairTint: '#2b2118',
  },
  {
    id: 'burgundy-knit',
    label: 'Burgundy Fleece & Indigo',
    skinTint: '#f3d4be',
    hoodieTint: '#9f3b4a',
    jeansTint: '#b8cde8',
    sneakerTint: '#ffffff',
    hairTint: '#1a181a',
  },
  {
    id: 'teal-casual',
    label: 'Teal Hoodie & Light Wash',
    skinTint: '#f7e0ce',
    hoodieTint: '#3b8c9c',
    jeansTint: '#dce6f5',
    sneakerTint: '#f8fafc',
    hairTint: '#3d2c22',
  },
  {
    id: 'slate-runner',
    label: 'Amber Athletic & Charcoal',
    skinTint: '#dfba9f',
    hoodieTint: '#e08e36',
    jeansTint: '#606c7a',
    sneakerTint: '#ffffff',
    hairTint: '#18181b',
  },
];

const MODEL_PATH = `${import.meta.env.BASE_URL}models/atlas_human.glb`;

let cachedShadowTex: THREE.CanvasTexture | null = null;
function getContactShadowTexture(): THREE.CanvasTexture | null {
  if (cachedShadowTex) return cachedShadowTex;
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  const grad = ctx.createRadialGradient(32, 32, 4, 32, 32, 30);
  grad.addColorStop(0, 'rgba(6, 12, 22, 0.45)');
  grad.addColorStop(0.55, 'rgba(6, 12, 22, 0.18)');
  grad.addColorStop(1, 'rgba(6, 12, 22, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  cachedShadowTex = new THREE.CanvasTexture(c);
  cachedShadowTex.needsUpdate = true;
  return cachedShadowTex;
}

export interface HumanCharacterProps {
  variant?: HumanVariantId;
  animation?: HumanAnimationState;
  animationRef?: React.MutableRefObject<HumanAnimationState>;
  speedRatioRef?: React.MutableRefObject<number>;
  wireframe?: boolean;
  scale?: number;
  position?: [number, number, number];
  rotationY?: number;
  phaseOffset?: number;
  showShadow?: boolean;
  lodDistance?: number;
  onAssetStats?: (stats: { vertices: number; triangles: number; bones: number; animations: string[] }) => void;
}

export const HumanCharacter: React.FC<HumanCharacterProps> = ({
  variant = 'reference',
  animation = 'Idle',
  animationRef,
  speedRatioRef,
  wireframe = false,
  scale = 1,
  position = [0, 0, 0],
  rotationY = 0,
  phaseOffset = 0,
  showShadow = true,
  lodDistance = 120,
  onAssetStats,
}) => {
  const gltf = useGLTF(MODEL_PATH);
  const camera = useThree((s) => s.camera);
  const rootRef = useRef<THREE.Group>(null);
  const frameTickRef = useRef(0);
  const activeClipRef = useRef<HumanAnimationState>(animationRef ? animationRef.current : animation);
  const worldPosTmp = useMemo(() => new THREE.Vector3(), []);
  const onAssetStatsRef = useRef(onAssetStats);
  onAssetStatsRef.current = onAssetStats;

  const style = useMemo(
    () => HUMAN_VARIANTS.find((v) => v.id === variant) ?? HUMAN_VARIANTS[0],
    [variant]
  );

  // Clone skeleton cleanly once per model/variant (never re-clone on animation or wireframe toggles!)
  const { clonedScene, actions, mixer, stats } = useMemo(() => {
    const cloned = cloneSkeleton(gltf.scene);
    let verts = 0;
    let tris = 0;
    let boneCount = 0;

    cloned.traverse((obj) => {
      if (obj instanceof THREE.Bone) boneCount += 1;
      if (obj instanceof THREE.SkinnedMesh || obj instanceof THREE.Mesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
        obj.frustumCulled = false;

        const geo = obj.geometry;
        if (geo) {
          verts += geo.getAttribute('position')?.count ?? 0;
          tris += geo.index ? geo.index.count / 3 : (geo.getAttribute('position')?.count ?? 0) / 3;
        }

        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        const clonedMats = mats.map((m) => {
          const mat = m.clone() as THREE.MeshStandardMaterial;
          if (mat.name === 'skin_face') mat.color.set(style.skinTint);
          else if (mat.name === 'hoodie_fleece') mat.color.set(style.hoodieTint);
          else if (mat.name === 'jeans_denim') mat.color.set(style.jeansTint);
          else if (mat.name === 'sneaker_white') mat.color.set(style.sneakerTint);
          else if (mat.name === 'hair_dark') mat.color.set(style.hairTint);
          mat.needsUpdate = true;
          return mat;
        });
        obj.material = Array.isArray(obj.material) ? clonedMats : clonedMats[0];
      }
    });

    const animMixer = new THREE.AnimationMixer(cloned);
    const clipActions: Partial<Record<HumanAnimationState, THREE.AnimationAction>> = {};
    gltf.animations.forEach((clip) => {
      const action = animMixer.clipAction(clip);
      clipActions[clip.name as HumanAnimationState] = action;
    });

    return {
      clonedScene: cloned,
      actions: clipActions,
      mixer: animMixer,
      stats: {
        vertices: verts,
        triangles: Math.round(tris),
        bones: boneCount,
        animations: gltf.animations.map((a) => a.name),
      },
    };
  }, [gltf, style]);

  // Report stats safely via effect
  useEffect(() => {
    onAssetStatsRef.current?.(stats);
  }, [stats]);

  // Update wireframe flag dynamically without re-cloning skeleton
  useEffect(() => {
    clonedScene.traverse((obj) => {
      if (obj instanceof THREE.SkinnedMesh || obj instanceof THREE.Mesh) {
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        mats.forEach((m) => {
          if ('wireframe' in m) {
            (m as THREE.MeshStandardMaterial).wireframe = wireframe;
          }
        });
      }
    });
  }, [clonedScene, wireframe]);

  // Initialize starting clip only when cloned mixer mounts (never on animation prop change!)
  useEffect(() => {
    const startClip = animationRef ? animationRef.current : activeClipRef.current;
    const initAction = actions[startClip] ?? actions.Idle ?? Object.values(actions)[0];
    if (initAction) {
      initAction.reset().play();
      initAction.time = phaseOffset % (initAction.getClip().duration || 1);
      activeClipRef.current = startClip;
    }
    return () => {
      mixer.stopAllAction();
    };
  }, [actions, mixer, animationRef, phaseOffset]);

  // Smooth crossfade when animation prop changes in Character Studio
  useEffect(() => {
    if (animationRef) return;
    if (animation === activeClipRef.current) return;
    const prev = actions[activeClipRef.current];
    const next = actions[animation];
    if (next) {
      next.reset().setEffectiveTimeScale(1).setEffectiveWeight(1).play();
      if (prev && prev !== next) {
        prev.crossFadeTo(next, 0.22, true);
      }
      activeClipRef.current = animation;
    }
  }, [animation, animationRef, actions]);

  useFrame((_, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);

    if (animationRef) {
      const target = animationRef.current;
      if (target !== activeClipRef.current) {
        const prev = actions[activeClipRef.current];
        const next = actions[target];
        if (next) {
          next.reset().setEffectiveTimeScale(1).setEffectiveWeight(1).play();
          if (prev && prev !== next) {
            prev.crossFadeTo(next, 0.2, true);
          }
          activeClipRef.current = target;
        }
      }
    }

    // Match Walk/Run gait playback rate to movement speed to prevent foot sliding
    const currentAction = actions[activeClipRef.current];
    if (currentAction && speedRatioRef) {
      const isLocomotion =
        activeClipRef.current === 'Walk' ||
        activeClipRef.current === 'Run' ||
        activeClipRef.current === 'TurnLeft' ||
        activeClipRef.current === 'TurnRight';
      currentAction.timeScale = isLocomotion ? THREE.MathUtils.clamp(speedRatioRef.current, 0.45, 1.8) : 1;
    }

    frameTickRef.current += 1;
    if (rootRef.current && lodDistance > 0) {
      rootRef.current.getWorldPosition(worldPosTmp);
      const dist = camera.position.distanceTo(worldPosTmp);
      if (dist > lodDistance && frameTickRef.current % 2 === 1) {
        return;
      }
      mixer.update(dist > lodDistance ? dt * 2 : dt);
    } else {
      mixer.update(dt);
    }
  });

  const shadowTex = useMemo(() => (showShadow ? getContactShadowTexture() : null), [showShadow]);

  return (
    <group ref={rootRef} position={position} rotation={[0, rotationY, 0]} scale={[scale, scale, scale]}>
      <primitive object={clonedScene} />
      {shadowTex && (
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.008, 0]}>
          <planeGeometry args={[0.56, 0.56]} />
          <meshBasicMaterial map={shadowTex} transparent depthWrite={false} opacity={0.72} />
        </mesh>
      )}
    </group>
  );
};

useGLTF.preload(MODEL_PATH);
