import * as THREE from 'three';
import { JunctionId } from '../traffic/TrafficTypes';

/**
 * Lightweight shared runtime bridge (zero React re-renders!) linking:
 * - AccidentSimulation -> TrafficManager (block nearby traffic around crash site + green wave signals)
 * - AccidentSimulation -> CameraController (live tracking target for each rescue phase)
 */
class AccidentRuntimeBridge {
  /** Active physical exclusion zone where normal traffic stops & waits */
  blockActive = false;
  blockX = 0;
  blockZ = 0;
  blockRadius = 15;

  /** Junctions currently held Green for emergency vehicles en route */
  priorityJunctions: JunctionId[] = [];
  priorityAxes: Partial<Record<JunctionId, 'ns' | 'ew'>> = {};

  /** Live camera tracking pose written every frame by AccidentSimulation */
  cameraFocusPos = new THREE.Vector3(0, 2, 0);
  cameraOffset = new THREE.Vector3(-22, 19, 26);

  reset(): void {
    this.blockActive = false;
    this.priorityJunctions = [];
    this.priorityAxes = {};
  }
}

export const accidentBridge = new AccidentRuntimeBridge();
