import * as THREE from 'three';

export interface DayNightParameters {
  phase: 'Sunrise' | 'Morning' | 'Noon' | 'Afternoon' | 'Sunset' | 'Evening' | 'Midnight';
  isDay: boolean;
  sunElevation: number; // -1 .. +1
  sunPosition: [number, number, number];
  moonPosition: [number, number, number];
  sunColor: THREE.Color;
  skyTop: THREE.Color;
  skyHorizon: THREE.Color;
  fogColor: THREE.Color;
  fogDensity: number;
  ambientColor: THREE.Color;
  ambientIntensity: number;
  hemiSky: THREE.Color;
  hemiGround: THREE.Color;
  hemiIntensity: number;
  keyIntensity: number;
  rimIntensity: number;
  nightFactor: number; // 0 = bright noon, 1 = deep night
  starOpacity: number;
  cloudColor: THREE.Color;
  cloudOpacity: number;
  exposure: number;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Pure deterministic 24-hour astronomical + atmospheric interpolation curve.
 * Guarantees silky smooth continuous transitions across Sunrise, Morning, Noon,
 * Afternoon, Sunset, Evening and Midnight without abrupt jumps.
 */
export function computeDayNightState(hours: number): DayNightParameters {
  const h = ((hours % 24) + 24) % 24;

  // Phase label
  let phase: DayNightParameters['phase'];
  if (h >= 5 && h < 7.5) phase = 'Sunrise';
  else if (h >= 7.5 && h < 11) phase = 'Morning';
  else if (h >= 11 && h < 14.5) phase = 'Noon';
  else if (h >= 14.5 && h < 17.5) phase = 'Afternoon';
  else if (h >= 17.5 && h < 19.75) phase = 'Sunset';
  else if (h >= 19.75 && h < 22) phase = 'Evening';
  else phase = 'Midnight';

  // Sun angle: rises at 6:00, peaks at 12:30, sets at 19:00
  const sunAngle = ((h - 6.0) / 13.0) * Math.PI;
  const sunSin = Math.sin(sunAngle);
  const sunCos = Math.cos(sunAngle);

  const dayWeight = smoothstep(5.2, 7.6, h) * (1 - smoothstep(17.6, 19.9, h));
  const nightFactor = 1 - dayWeight;

  // Golden hour glow near sunrise & sunset
  const sunriseGlow = Math.exp(-Math.pow((h - 6.4) / 1.15, 2));
  const sunsetGlow = Math.exp(-Math.pow((h - 18.6) / 1.25, 2));
  const golden = Math.min(1, sunriseGlow + sunsetGlow);

  // Realistic Two-Look Sky & Fog Grading (Day sunlit blue + soft haze, Night deep blue cinematic, smooth sunrise/sunset)
  const cNightTop = new THREE.Color('#040b1d');
  const cDayTop = new THREE.Color('#2d6cb5');
  const cGoldenTop = new THREE.Color('#2b4070');

  const cNightHorizon = new THREE.Color('#13274a');
  const cDayHorizon = new THREE.Color('#d7e6f5');
  const cGoldenHorizon = new THREE.Color('#e69462');

  const skyTop = cNightTop.clone().lerp(cDayTop, dayWeight).lerp(cGoldenTop, golden * 0.58);
  const skyHorizon = cNightHorizon
    .clone()
    .lerp(cDayHorizon, dayWeight)
    .lerp(cGoldenHorizon, golden * 0.78);

  const fogColor = new THREE.Color('#0c1933')
    .lerp(new THREE.Color('#d4e3f2'), dayWeight)
    .lerp(new THREE.Color('#d49574'), golden * 0.42);

  const sunColor = new THREE.Color('#9dc1f0')
    .lerp(new THREE.Color('#fff9ed'), dayWeight)
    .lerp(new THREE.Color('#ffaf70'), golden * 0.78);

  // Celestial arc positions
  const sunX = sunCos * 230;
  const sunY = Math.max(-40, sunSin * 215);
  const sunZ = -125 + Math.cos(sunAngle * 0.5) * 35;

  const moonAngle = sunAngle + Math.PI;
  const moonPosition: [number, number, number] = [
    Math.cos(moonAngle) * 215 + 45,
    Math.max(40, Math.sin(moonAngle) * 165 + 95),
    -235,
  ];

  // Key directional light follows sun in day, moonlight at night
  const activeKeyPos: [number, number, number] =
    dayWeight > 0.25 ? [sunX, Math.max(48, sunY), sunZ] : [135, 165, -155];

  const cloudColor = new THREE.Color('#1d2b45')
    .lerp(new THREE.Color('#e8f0fa'), dayWeight)
    .lerp(new THREE.Color('#f2b694'), golden * 0.65);

  return {
    phase,
    isDay: dayWeight > 0.42,
    sunElevation: sunSin,
    sunPosition: activeKeyPos,
    moonPosition,
    sunColor,
    skyTop,
    skyHorizon,
    fogColor,
    fogDensity: THREE.MathUtils.lerp(0.00205, 0.00145, dayWeight),
    ambientColor: new THREE.Color('#6f96c9').lerp(new THREE.Color('#e6f0fc'), dayWeight),
    ambientIntensity: THREE.MathUtils.lerp(0.32, 0.56, dayWeight),
    hemiSky: new THREE.Color('#3b699e').lerp(new THREE.Color('#bdd8f6'), dayWeight),
    hemiGround: new THREE.Color('#0f1a2c').lerp(new THREE.Color('#5a6a7b'), dayWeight),
    hemiIntensity: THREE.MathUtils.lerp(0.52, 0.88, dayWeight),
    keyIntensity: THREE.MathUtils.lerp(1.12, 1.55, dayWeight),
    rimIntensity: THREE.MathUtils.lerp(0.42, 0.56, dayWeight),
    nightFactor,
    starOpacity: smoothstep(0.45, 0.9, nightFactor),
    cloudColor,
    cloudOpacity: THREE.MathUtils.lerp(0.78, 0.14, nightFactor),
    exposure: THREE.MathUtils.lerp(0.94, 0.96, dayWeight),
  };
}

export function formatCityClock(hours: number): string {
  const h = ((hours % 24) + 24) % 24;
  const hh = Math.floor(h);
  const mm = Math.floor((h - hh) * 60);
  return `${hh.toString().padStart(2, '0')}:${mm.toString().padStart(2, '0')}`;
}
