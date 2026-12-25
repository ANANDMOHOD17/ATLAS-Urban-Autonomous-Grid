import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { Environment, Lightformer, Stars } from '@react-three/drei';
import { CITY_EXTENT, ELEV } from '../city/CityConfig';
import { useEnvironmentStore } from '../store/environmentStore';
import { computeDayNightState } from '../environment/dayNight/dayNightCycle';
import { SkyClouds } from '../environment/clouds/SkyClouds';
import { WeatherEffects } from '../environment/weather/WeatherEffects';
import { EndlessOutskirts } from '../city/outskirts/EndlessOutskirts';

/**
 * Dual-Look Dynamic Environment:
 * - DAY: Realistic multi-stop blue sky -> soft horizon haze (NO green band!), sunlit clouds, endless suburban districts & hills
 * - NIGHT: Deep blue starry sky, luminous moon, warm night city glow, seamless fog fade
 */
// Pre-allocated color constants — ZERO per-frame heap allocations in Environment.tsx!
const E_RAIN_TOP = new THREE.Color('#2e3e52');
const E_RAIN_HOR = new THREE.Color('#6b7e94');
const E_RAIN_FOG = new THREE.Color('#5a6d82');
const E_CLD_TOP = new THREE.Color('#6a829c');
const E_CLD_HOR = new THREE.Color('#a8bccf');
const E_CLD_FOG = new THREE.Color('#97abbf');
const E_FOG_TOP = new THREE.Color('#7289a1');
const E_FOG_HOR = new THREE.Color('#b6c8da');
const E_FOG_FOG = new THREE.Color('#adc0d2');
const E_STM_TOP = new THREE.Color('#0c1424');
const E_STM_HOR = new THREE.Color('#233247');
const E_STM_FOG = new THREE.Color('#1d2a3d');
const E_GND_DAY = new THREE.Color('#5c756d');
const E_GND_NIGHT = new THREE.Color('#0c171b');

export const CityEnvironment: React.FC = () => {
  const [outskirtsReady, setOutskirtsReady] = useState(false);

  // Load main city first, then mount distant outskirts after initial frame paints
  useEffect(() => {
    const id = window.setTimeout(() => setOutskirtsReady(true), 180);
    return () => window.clearTimeout(id);
  }, []);

  const tmpTop = useMemo(() => new THREE.Color(), []);
  const tmpHor = useMemo(() => new THREE.Color(), []);
  const tmpMid = useMemo(() => new THREE.Color(), []);
  const tmpFog = useMemo(() => new THREE.Color(), []);

  const skyUniforms = useMemo(
    () => ({
      uTopColor: { value: new THREE.Color('#2d6cb5') },
      uMidColor: { value: new THREE.Color('#7cb0de') },
      uHorizonColor: { value: new THREE.Color('#d7e6f5') },
    }),
    []
  );

  const bgRef = useRef<THREE.Color>(null);
  const fogRef = useRef<THREE.FogExp2>(null);
  const sunGroupRef = useRef<THREE.Group>(null);
  const moonGroupRef = useRef<THREE.Group>(null);
  const starsGroupRef = useRef<THREE.Group>(null);
  const groundMatRef = useRef<THREE.MeshStandardMaterial>(null);

  useFrame((_, rawDelta) => {
    const delta = Math.min(rawDelta, 0.05);
    const { cityTimeHours, weatherMode } = useEnvironmentStore.getState();
    const dn = computeDayNightState(cityTimeHours);

    tmpTop.copy(dn.skyTop);
    tmpHor.copy(dn.skyHorizon);
    tmpMid.copy(tmpTop).lerp(tmpHor, 0.56);
    tmpFog.copy(dn.fogColor);
    let fogD = dn.fogDensity;

    if (weatherMode === 'rain') {
      tmpTop.lerp(E_RAIN_TOP, 0.42);
      tmpHor.lerp(E_RAIN_HOR, 0.42);
      tmpFog.lerp(E_RAIN_FOG, 0.45);
      fogD = Math.max(fogD, 0.0026);
    } else if (weatherMode === 'cloudy') {
      tmpTop.lerp(E_CLD_TOP, 0.38);
      tmpHor.lerp(E_CLD_HOR, 0.38);
      tmpFog.lerp(E_CLD_FOG, 0.35);
      fogD = Math.max(fogD, 0.0019);
    } else if (weatherMode === 'fog') {
      tmpTop.lerp(E_FOG_TOP, 0.5);
      tmpHor.lerp(E_FOG_HOR, 0.65);
      tmpFog.lerp(E_FOG_FOG, 0.65);
      fogD = 0.0042;
    } else if (weatherMode === 'thunderstorm') {
      tmpTop.lerp(E_STM_TOP, 0.72);
      tmpHor.lerp(E_STM_HOR, 0.7);
      tmpFog.lerp(E_STM_FOG, 0.72);
      fogD = 0.0036;
    }

    const k = delta * 3.0;
    skyUniforms.uTopColor.value.lerp(tmpTop, k);
    skyUniforms.uMidColor.value.lerp(tmpMid, k);
    skyUniforms.uHorizonColor.value.lerp(tmpHor, k);

    if (bgRef.current) bgRef.current.lerp(tmpFog, k);
    if (fogRef.current) {
      fogRef.current.color.lerp(tmpFog, k);
      fogRef.current.density = THREE.MathUtils.lerp(fogRef.current.density, fogD, k);
    }
    if (groundMatRef.current) {
      groundMatRef.current.color.lerp(dn.isDay ? E_GND_DAY : E_GND_NIGHT, k);
    }

    if (sunGroupRef.current) {
      sunGroupRef.current.position.set(...dn.sunPosition);
      sunGroupRef.current.visible = dn.sunElevation > -0.15 && weatherMode !== 'thunderstorm';
    }
    if (moonGroupRef.current) {
      moonGroupRef.current.position.set(...dn.moonPosition);
      moonGroupRef.current.visible = dn.nightFactor > 0.35 && weatherMode !== 'thunderstorm';
    }
    if (starsGroupRef.current) {
      starsGroupRef.current.visible = dn.starOpacity > 0.08 && weatherMode === 'clear';
    }
  });

  return (
    <group name="city-environment">
      <color ref={bgRef} attach="background" args={['#d4e3f2']} />
      <fogExp2 ref={fogRef} attach="fog" args={['#d4e3f2', 0.00145]} />

      {/* 3-Stop Photorealistic Atmospheric Sky Dome */}
      <mesh>
        <sphereGeometry args={[760, 32, 20]} />
        <shaderMaterial
          side={THREE.BackSide}
          depthWrite={false}
          fog={false}
          uniforms={skyUniforms}
          vertexShader={`
            varying vec3 vWorldPos;
            void main() {
              vec4 wp = modelMatrix * vec4(position, 1.0);
              vWorldPos = wp.xyz;
              gl_Position = projectionMatrix * viewMatrix * wp;
            }
          `}
          fragmentShader={`
            uniform vec3 uTopColor;
            uniform vec3 uMidColor;
            uniform vec3 uHorizonColor;
            varying vec3 vWorldPos;
            void main() {
              float h = clamp(normalize(vWorldPos).y, 0.0, 1.0);
              vec3 lowToMid = mix(uHorizonColor, uMidColor, smoothstep(0.0, 0.24, h));
              vec3 col = mix(lowToMid, uTopColor, smoothstep(0.18, 0.82, h));
              gl_FragColor = vec4(col, 1.0);
            }
          `}
        />
      </mesh>

      {/* Procedural IBL Environment for Realistic Glass & Metal Reflections */}
      <Environment resolution={128} frames={1} environmentIntensity={0.56}>
        <Lightformer form="rect" intensity={2.0} color="#cce3ff" scale={[140, 50, 1]} position={[0, 75, -80]} rotation={[0.4, 0, 0]} />
        <Lightformer form="rect" intensity={1.35} color="#fff1dc" scale={[110, 30, 1]} position={[90, 28, 60]} rotation={[0, -Math.PI / 2, 0]} />
        <Lightformer form="rect" intensity={1.15} color="#a4d4ff" scale={[110, 28, 1]} position={[-90, 28, 20]} rotation={[0, Math.PI / 2, 0]} />
        <Lightformer form="ring" intensity={0.8} color="#d8ebff" scale={80} position={[0, 95, 0]} rotation={[Math.PI / 2, 0, 0]} />
      </Environment>

      {/* Stars */}
      <group ref={starsGroupRef}>
        <Stars radius={420} depth={90} count={2400} factor={2.8} saturation={0.14} fade speed={0.18} />
      </group>

      {/* Sun Disc */}
      <group ref={sunGroupRef} position={[180, 180, -140]}>
        <mesh>
          <sphereGeometry args={[16, 24, 24]} />
          <meshBasicMaterial color="#fff9eb" fog={false} />
        </mesh>
        <mesh>
          <sphereGeometry args={[34, 20, 20]} />
          <meshBasicMaterial color="#ffe2b0" transparent opacity={0.18} fog={false} />
        </mesh>
      </group>

      {/* Luminous Moon */}
      <group ref={moonGroupRef} position={[185, 195, -240]}>
        <mesh>
          <sphereGeometry args={[14, 24, 24]} />
          <meshBasicMaterial color="#e8f1ff" fog={false} />
        </mesh>
        <mesh>
          <sphereGeometry args={[28, 20, 20]} />
          <meshBasicMaterial color="#80b5ff" transparent opacity={0.14} fog={false} />
        </mesh>
      </group>

      {/* Drifting Clouds & Weather Effects */}
      <SkyClouds />
      <WeatherEffects />

      {/* Massive Haze-Matched Urban Ground Plane (zero green band, zero world drop-off!) */}
      <mesh position={[0, ELEV.outerGround, 10]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[CITY_EXTENT.horizonSize * 1.8, CITY_EXTENT.horizonSize * 1.8]} />
        <meshStandardMaterial ref={groundMatRef} color="#5c756d" roughness={0.94} metalness={0.04} />
      </mesh>

      {/* Endless Instanced Procedural Districts + Parks + Rolling Distant Hills */}
      {outskirtsReady && <EndlessOutskirts />}
    </group>
  );
};
