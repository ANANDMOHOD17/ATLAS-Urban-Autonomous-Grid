import { API_BASE_URL, ApiError } from './cameraApi';

export interface TwinNode {
  nodeId: string;
  name: string;
  nodeType: string;
  zoneId: string | null;
  logicalX: number;
  logicalY: number;
  latitude: number | null;
  longitude: number | null;
  signalMode: 'FIXED' | 'ADAPTIVE';
  pedestrianCrossing: boolean;
  minGreenSec: number;
  maxGreenSec: number;
  yellowSec: number;
  allRedSec: number;
  nsGreenSec: number;
  ewGreenSec: number;
  cameraId: string | null;
}

export interface TwinRoad {
  roadId: string;
  roadName: string;
  startNode: string;
  endNode: string;
  axis: 'NS' | 'EW';
  lanes: number;
  direction: 'TWO_WAY' | 'ONE_WAY';
  capacityVeh: number;
  speedLimitKmh: number;
  lengthM: number;
  status: 'ACTIVE' | 'DISABLED' | 'CLOSED' | 'BLOCKED';
  cameraId: string | null;
}

export interface TwinCameraMeta {
  cameraId: string;
  cameraName: string;
  zoneId: string | null;
  status: string;
  privacyShieldActive: boolean;
  freshness: 'LIVE' | 'STALE' | 'UNAVAILABLE';
  vehicleCount: number | null;
  densityLevel: string;
  lastDataAt: string | null;
}

export interface SimSnapshot {
  sessionId: string | null;
  scenarioName: string;
  status: 'RUNNING' | 'PAUSED' | 'STOPPED' | 'COMPLETED';
  simTimeSec: number;
  speedMult: number;
  activeVehicles: number;
  completedVehicles: number;
  avgWaitSec: number;
  maxQueueLen: number;
  signals: Record<string, { phaseIdx: number; timer: number; phase: string }>;
  safetyNotice: string;
}

export interface TwinOverview {
  summary: {
    totalNodes: number;
    intersections: number;
    totalRoads: number;
    activeRoads: number;
    camerasLinked: number;
    networkValid: boolean;
    privacyShieldActive: boolean;
  };
  nodes: TwinNode[];
  roads: TwinRoad[];
  cameras: TwinCameraMeta[];
  connectivity: {
    valid: boolean;
    isolatedNodes: string[];
    unreachableNodes: string[];
    warnings: string[];
  };
  simulation: SimSnapshot;
  dataPolicy: string;
}

export interface WhatIfResult {
  resultId: string;
  scenarioName: string;
  throughput: number;
  avgWaitSec: number;
  maxQueueLen: number;
  avgTravelSec: number;
  congestionLevel: string;
  roadUtilizationPct: number;
  assumptions: Record<string, unknown>;
}

export interface RouteResult {
  found: boolean;
  mode: string;
  classification: string;
  primaryRoute: { nodes: string[]; roads: string[]; distanceM: number; estimatedTimeSec: number; intersections: string[] } | null;
  alternativeRoutes: { nodes: string[]; roads: string[]; distanceM: number; estimatedTimeSec: number }[];
  warning?: string;
  note?: string;
}

async function req<T>(path: string, token: string, options: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
    ...(options.headers as Record<string, string> | undefined),
  };
  if (options.body && !headers['Content-Type']) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${API_BASE_URL}${path}`, { ...options, headers });
  const text = await res.text();
  let json: unknown = null;
  if (text) {
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
  }
  if (!res.ok) {
    const detail =
      json && typeof json === 'object' && 'detail' in json
        ? String((json as { detail: unknown }).detail)
        : `HTTP ${res.status}`;
    throw new ApiError(detail, res.status);
  }
  return json as T;
}

export const twinApi = {
  overview: (token: string) => req<TwinOverview>('/api/twin/overview', token),
  addRoad: (token: string, payload: Omit<TwinRoad, 'cameraId'>) =>
    req<{ road: TwinRoad }>('/api/twin/roads', token, { method: 'POST', body: JSON.stringify(payload) }),
  updateRoadStatus: (token: string, roadId: string, status: TwinRoad['status']) =>
    req<{ road: TwinRoad }>(`/api/twin/roads/${encodeURIComponent(roadId)}`, token, {
      method: 'PUT',
      body: JSON.stringify({ status }),
    }),
  deleteRoad: (token: string, roadId: string) =>
    req<{ ok: boolean }>(`/api/twin/roads/${encodeURIComponent(roadId)}`, token, { method: 'DELETE' }),
  startSim: (token: string, payload: { name: string; arrivalRatePerSec: number; signalMode: 'FIXED' | 'ADAPTIVE'; closedRoadIds: string[]; emergencyPriority: boolean }) =>
    req<SimSnapshot>('/api/twin/simulation/start', token, { method: 'POST', body: JSON.stringify(payload) }),
  controlSim: (token: string, action: 'pause' | 'resume' | 'stop' | 'reset' | 'step' | 'speed', steps = 10, speedMult?: number) =>
    req<SimSnapshot>('/api/twin/simulation/control', token, {
      method: 'POST',
      body: JSON.stringify({ action, steps, speedMult }),
    }),
  compareWhatIf: (token: string, scenarios: Record<string, unknown>[]) =>
    req<{ comparisonGroup: string; results: WhatIfResult[]; disclaimer: string }>('/api/twin/what-if/compare', token, {
      method: 'POST',
      body: JSON.stringify({ scenarios }),
    }),
  route: (token: string, startNode: string, endNode: string, mode: 'shortest' | 'congestion_aware' | 'emergency', closedRoadIds: string[]) =>
    req<RouteResult>('/api/twin/route', token, {
      method: 'POST',
      body: JSON.stringify({ startNode, endNode, mode, closedRoadIds }),
    }),
  history: (token: string) =>
    req<{
      sessions: { sessionId: string; scenarioName: string; status: string; simTimeSec: number; startedAt: string }[];
      results: WhatIfResult[];
    }>('/api/twin/history', token),
};
