import React, { useEffect, useState } from 'react';
import { Canvas, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { CityEnvironment } from './Environment';
import { CityLighting } from './Lighting';
import { CityGenerator } from '../city/CityGenerator';
import { CameraController } from '../camera/CameraController';
import { PostEffects } from '../effects/PostEffects';
import { EnvironmentController } from '../environment/EnvironmentController';
import { CCTVFeedRenderer } from '../city/cctv/CCTVFeedRenderer';
import { FloatingCityLabels } from '../city/labels/FloatingCityLabels';
import { AdaptiveStreetlights } from '../city/lighting/AdaptiveStreetlights';
import { TourMarker3D } from '../city/tour/TourMarker3D';
import { useCityStore } from '../store/useCityStore';
import { useEnvironmentStore } from '../store/environmentStore';
import { CAMERA_PRESETS } from '../city/CityConfig';

const SceneReadySignal: React.FC = () => {
  const setLoaded = useCityStore((s) => s.setLoaded);
  const { camera } = useThree();
  const resolvedQuality = useEnvironmentStore((s) => s.resolvedQuality);

  // Dynamically tune draw distance per quality tier (always > 760m sky dome radius so zero diagonal sky clipping!)
  useEffect(() => {
    const cam = camera as THREE.PerspectiveCamera;
    if (!cam || !('far' in cam)) return;
    cam.far = resolvedQuality === 'low' ? 920 : resolvedQuality === 'medium' ? 1100 : 1400;
    cam.updateProjectionMatrix();
  }, [camera, resolvedQuality]);

  useEffect(() => {
    const id = window.setTimeout(() => setLoaded(true), 250);
    return () => window.clearTimeout(id);
  }, [setLoaded]);

  return null;
};

function isWebGLSupported(): boolean {
  try {
    const c = document.createElement('canvas');
    return !!(window.WebGLRenderingContext && (c.getContext('webgl2') || c.getContext('webgl')));
  } catch {
    return false;
  }
}

export const CityScene: React.FC = () => {
  const [contextLost, setContextLost] = useState(false);
  const [tabHidden, setTabHidden] = useState(() => (typeof document !== 'undefined' ? document.hidden : false));
  const [webglMissing] = useState(() => !isWebGLSupported());
  const resolvedQuality = useEnvironmentStore((s) => s.resolvedQuality);

  // Pause WebGL render loop cleanly when browser tab is hidden (0% GPU/CPU waste!)
  useEffect(() => {
    const onVis = () => setTabHidden(document.hidden);
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);

  if (webglMissing || contextLost) {
    return (
      <div className="w-full h-full flex items-center justify-center bg-[#07111F] text-slate-200 p-6">
        <div className="rounded-2xl bg-slate-900/90 border border-white/15 p-6 max-w-md text-center">
          <h2 className="text-base font-bold tracking-wider mb-2">
            {webglMissing ? 'WEBGL UNAVAILABLE' : 'WEBGL CONTEXT LOST'}
          </h2>
          <p className="text-sm text-slate-300 mb-4">
            {webglMissing
              ? 'Please enable WebGL hardware acceleration in your browser.'
              : 'The 3D graphics context was interrupted. Please reload to restore ATLAS.'}
          </p>
          <button
            onClick={() => window.location.reload()}
            className="px-4 py-2 rounded-full bg-[#2563eb] text-white text-xs font-semibold hover:bg-blue-700 transition"
          >
            Reload ATLAS
          </button>
        </div>
      </div>
    );
  }

  const dpr: number | [number, number] =
    resolvedQuality === 'low' ? 1 : resolvedQuality === 'medium' ? [1, 1.25] : [1, 1.5];

  return (
    <div className="w-full h-full relative">
      <Canvas
        frameloop={tabHidden ? 'never' : 'always'}
        shadows={resolvedQuality === 'low' ? false : 'soft'}
        dpr={dpr}
        camera={{ position: CAMERA_PRESETS[0].position, fov: 44, near: 0.8, far: 1100 }}
        gl={{
          antialias: resolvedQuality !== 'low',
          powerPreference: 'high-performance',
          toneMapping: THREE.ACESFilmicToneMapping,
          toneMappingExposure: 1.0,
        }}
        onCreated={({ gl }) => {
          gl.domElement.addEventListener('webglcontextlost', (e) => {
            e.preventDefault();
            setContextLost(true);
          });
        }}
      >
        <SceneReadySignal />
        <EnvironmentController />
        <CityEnvironment />
        <CityLighting />
        <CityGenerator />
        <FloatingCityLabels />
        <AdaptiveStreetlights />
        <TourMarker3D />
        <CCTVFeedRenderer />
        <CameraController />
        <PostEffects />
      </Canvas>
    </div>
  );
};
