import { Vector3 } from 'three';

export interface FlyoverVehicleDebugInfo {
  id: string;
  routeId: string;
  lane: string;
  speedKmh: number;
  progressPct: number;
  nextWaypoint: string;
  stopReason: string;
  waitSec: number;
  pos: Vector3;
}

class FlyoverDebugBridge {
  items: FlyoverVehicleDebugInfo[] = [];
  respawnCount = 0;
  respawnLogs: string[] = [];
  activeMergeLock: string | null = null;
}

export const flyoverDebugBridge = new FlyoverDebugBridge();
