import * as THREE from 'three';
import { getAsphaltTextures, getGrassTexture, getSidewalkTexture } from './textures';

/**
 * Shared Materials Library
 * Reusing materials drastically minimizes WebGL shader program switches and memory footprint.
 */

let sharedMaterials: {
  asphaltRoad: THREE.MeshStandardMaterial;
  asphaltDark: THREE.MeshStandardMaterial;
  sidewalk: THREE.MeshStandardMaterial;
  curb: THREE.MeshStandardMaterial;
  concrete: THREE.MeshStandardMaterial;
  concreteDark: THREE.MeshStandardMaterial;
  concreteLight: THREE.MeshStandardMaterial;
  steelDark: THREE.MeshStandardMaterial;
  steelLight: THREE.MeshStandardMaterial;
  glassCyan: THREE.MeshPhysicalMaterial;
  grass: THREE.MeshStandardMaterial;
  parkPath: THREE.MeshStandardMaterial;
  markingWhite: THREE.MeshStandardMaterial;
  markingYellow: THREE.MeshStandardMaterial;
  markingRed: THREE.MeshStandardMaterial;
  lampWarm: THREE.MeshStandardMaterial;
  lampCool: THREE.MeshStandardMaterial;
  cyanGlow: THREE.MeshStandardMaterial;
  redGlow: THREE.MeshStandardMaterial;
  amberGlow: THREE.MeshStandardMaterial;
  greenGlow: THREE.MeshStandardMaterial;
  hazardYellow: THREE.MeshStandardMaterial;
  orangeCone: THREE.MeshStandardMaterial;
  bark: THREE.MeshStandardMaterial;
  foliageGreen: THREE.MeshStandardMaterial;
  foliageGreenLight: THREE.MeshStandardMaterial;
  foliageRed: THREE.MeshStandardMaterial;
  foliageBlue: THREE.MeshStandardMaterial;
  water: THREE.MeshStandardMaterial;
  ballast: THREE.MeshStandardMaterial;
  sleeper: THREE.MeshStandardMaterial;
  railSteel: THREE.MeshStandardMaterial;
} | null = null;

export function getSharedMaterials() {
  if (sharedMaterials) return sharedMaterials;

  const asphalt = getAsphaltTextures();
  const sidewalkTex = getSidewalkTexture();
  const grassTex = getGrassTexture();

  sharedMaterials = {
    asphaltRoad: new THREE.MeshStandardMaterial({
      color: '#2F3B4C',
      map: asphalt.map,
      roughnessMap: asphalt.roughnessMap,
      roughness: 0.8,
      metalness: 0.08,
    }),
    asphaltDark: new THREE.MeshStandardMaterial({
      color: '#2F3B4C',
      map: asphalt.map,
      roughnessMap: asphalt.roughnessMap,
      roughness: 0.8,
      metalness: 0.08,
    }),
    sidewalk: new THREE.MeshStandardMaterial({
      color: '#d4dfec',
      map: sidewalkTex,
      roughness: 0.86,
      metalness: 0.05,
    }),
    curb: new THREE.MeshStandardMaterial({
      color: '#91a3ba',
      roughness: 0.82,
      metalness: 0.06,
    }),
    concrete: new THREE.MeshStandardMaterial({
      color: '#d8e0ea',
      roughness: 0.82,
      metalness: 0.05,
    }),
    concreteDark: new THREE.MeshStandardMaterial({
      color: '#7388a6',
      roughness: 0.86,
      metalness: 0.05,
    }),
    concreteLight: new THREE.MeshStandardMaterial({
      color: '#eef2f6',
      roughness: 0.78,
      metalness: 0.04,
    }),
    steelDark: new THREE.MeshStandardMaterial({
      color: '#5a6573',
      roughness: 0.48,
      metalness: 0.45,
    }),
    steelLight: new THREE.MeshStandardMaterial({
      color: '#b4bec9',
      roughness: 0.36,
      metalness: 0.52,
    }),
    glassCyan: new THREE.MeshPhysicalMaterial({
      color: '#6b9cc4',
      emissive: '#0c2742',
      emissiveIntensity: 0.0,
      roughness: 0.18,
      metalness: 0.35,
      transparent: true,
      opacity: 0.78,
    }),
    grass: new THREE.MeshStandardMaterial({
      color: '#a8d1bd',
      map: grassTex,
      roughness: 0.94,
      metalness: 0.0,
    }),
    parkPath: new THREE.MeshStandardMaterial({
      color: '#d8dde3',
      roughness: 0.86,
      metalness: 0.02,
    }),
    markingWhite: new THREE.MeshStandardMaterial({
      color: '#eef2f6',
      emissive: '#8fa4bf',
      emissiveIntensity: 0.02,
      roughness: 0.62,
      metalness: 0.02,
    }),
    markingYellow: new THREE.MeshStandardMaterial({
      color: '#f0b83a',
      emissive: '#d19a21',
      emissiveIntensity: 0.04,
      roughness: 0.62,
      metalness: 0.02,
    }),
    markingRed: new THREE.MeshStandardMaterial({
      color: '#df4a4a',
      emissive: '#dc2626',
      emissiveIntensity: 0.08,
      roughness: 0.55,
      metalness: 0.02,
    }),
    lampWarm: new THREE.MeshStandardMaterial({
      color: '#d8dee6',
      emissive: '#ffbe66',
      emissiveIntensity: 0.0,
      toneMapped: false,
      roughness: 0.25,
    }),
    lampCool: new THREE.MeshStandardMaterial({
      color: '#d8dee6',
      emissive: '#7dd3fc',
      emissiveIntensity: 0.0,
      toneMapped: false,
      roughness: 0.25,
    }),
    cyanGlow: new THREE.MeshStandardMaterial({
      color: '#9aa7b4',
      emissive: '#22d3ee',
      emissiveIntensity: 0.0,
      toneMapped: true,
      roughness: 0.35,
      metalness: 0.3,
    }),
    redGlow: new THREE.MeshStandardMaterial({
      color: '#e54848',
      emissive: '#ef4444',
      emissiveIntensity: 0.25,
      toneMapped: true,
      roughness: 0.3,
    }),
    amberGlow: new THREE.MeshStandardMaterial({
      color: '#d49a38',
      emissive: '#f59e0b',
      emissiveIntensity: 0.0,
      toneMapped: true,
      roughness: 0.35,
    }),
    greenGlow: new THREE.MeshStandardMaterial({
      color: '#22c55e',
      emissive: '#22c55e',
      emissiveIntensity: 0.8,
      toneMapped: false,
      roughness: 0.25,
    }),
    hazardYellow: new THREE.MeshStandardMaterial({
      color: '#eab308',
      roughness: 0.45,
      metalness: 0.22,
    }),
    orangeCone: new THREE.MeshStandardMaterial({
      color: '#f97316',
      emissive: '#ea580c',
      emissiveIntensity: 0.04,
      roughness: 0.55,
    }),
    bark: new THREE.MeshStandardMaterial({
      color: '#6b4e3d',
      roughness: 0.94,
      metalness: 0.0,
    }),
    foliageGreen: new THREE.MeshStandardMaterial({
      color: '#3f7d42',
      roughness: 0.88,
      metalness: 0.0,
    }),
    foliageGreenLight: new THREE.MeshStandardMaterial({
      color: '#5a9b51',
      roughness: 0.86,
      metalness: 0.0,
    }),
    foliageRed: new THREE.MeshStandardMaterial({
      color: '#b84b3c',
      roughness: 0.86,
      metalness: 0.0,
    }),
    foliageBlue: new THREE.MeshStandardMaterial({
      color: '#4f7ea3',
      roughness: 0.86,
      metalness: 0.0,
    }),
    water: new THREE.MeshStandardMaterial({
      color: '#2b7ca8',
      emissive: '#0c3a57',
      emissiveIntensity: 0.05,
      roughness: 0.14,
      metalness: 0.45,
    }),
    ballast: new THREE.MeshStandardMaterial({
      color: '#7c7870',
      roughness: 0.96,
      metalness: 0.02,
    }),
    sleeper: new THREE.MeshStandardMaterial({
      color: '#66513e',
      roughness: 0.92,
      metalness: 0.02,
    }),
    railSteel: new THREE.MeshStandardMaterial({
      color: '#aab6c4',
      roughness: 0.3,
      metalness: 0.85,
    }),
  };

  return sharedMaterials;
}
