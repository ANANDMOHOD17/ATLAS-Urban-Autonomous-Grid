import * as THREE from 'three';

/**
 * Lightweight Shared Bridge for Multi-Zone Secondary CCTV Rendering & Real Object Tracking.
 * - Supports primary mini/HD Theater canvases AND concurrent multi-zone camera ID canvases
 *   across Zone A, Zone B, Zone C, and Zone D.
 */

export interface TrackedWorldObject {
  id: string;
  label: 'VEH' | 'PED' | 'EMG';
  category?: string;
  position: THREE.Vector3;
}

export interface RegisteredSimCanvas {
  canvas: HTMLCanvasElement;
  zoneId?: string | null;
}

class CCTVBridge {
  smallCanvas: HTMLCanvasElement | null = null;
  largeCanvas: HTMLCanvasElement | null = null;
  multiCanvases: Map<string, RegisteredSimCanvas> = new Map();
  vehicles: TrackedWorldObject[] = [];
  pedestrians: TrackedWorldObject[] = [];
}

export const cctvBridge = new CCTVBridge();
