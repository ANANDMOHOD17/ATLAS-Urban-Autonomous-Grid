import React from 'react';
import { Bloom, BrightnessContrast, EffectComposer, HueSaturation, ToneMapping, Vignette } from '@react-three/postprocessing';
import { ToneMappingMode } from 'postprocessing';
import { useEnvironmentStore } from '../store/environmentStore';
import { computeDayNightState } from '../environment/dayNight/dayNightCycle';

/**
 * Separate Dual Color Grading Pipelines:
 * - DAY: Clean ACES filmic tone mapping, subtle natural vibrancy & contrast (crisp sunlit look, fast FPS!)
 * - NIGHT: Restrained bloom strictly on bright light sources, subtle teal/orange cinematic vignette & ACES tone mapping
 */
export const PostEffects: React.FC = () => {
  const cityTimeHours = useEnvironmentStore((s) => s.cityTimeHours);
  const resolvedQuality = useEnvironmentStore((s) => s.resolvedQuality);
  const isDay = computeDayNightState(cityTimeHours).isDay;

  // Low tier & Medium Day skip full-screen EffectComposer pass (native hardware ACES tone mapping — ~45-60% faster!)
  if (resolvedQuality === 'low' || (resolvedQuality === 'medium' && isDay)) {
    return null;
  }

  if (isDay) {
    return (
      <EffectComposer multisampling={0}>
        <BrightnessContrast brightness={0.015} contrast={0.055} />
        <HueSaturation saturation={0.08} />
        <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
      </EffectComposer>
    );
  }

  return (
    <EffectComposer multisampling={0}>
      <Bloom mipmapBlur luminanceThreshold={1.08} luminanceSmoothing={0.28} intensity={0.32} />
      <BrightnessContrast brightness={0.01} contrast={0.08} />
      <HueSaturation saturation={0.06} />
      <Vignette eskil={false} offset={0.32} darkness={0.36} />
      <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
    </EffectComposer>
  );
};
