import { API_BASE_URL, ApiError } from './cameraApi';

export type DirKey = 'N' | 'S' | 'E' | 'W';
export type LampColor = 'RED' | 'YELLOW' | 'GREEN';
export type TrafficDensityLvl = 'UNKNOWN' | 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';

export interface SignalConfig {
  minGreenSec: number;
  maxGreenSec: number;
  yellowSec: number;
  allRedSec: number;
  pedestrianSec: number;
  maxWaitFairnessSec: number;
  congestionMedThreshold: number;
  congestionHighThreshold: number;
  congestionCritThreshold: number;
}

export interface DirectionState {
  direction: DirKey;
  label: string;
  cameraId: string | null;
  cameraConnected: boolean;
  priorityWeight: number;
  lanes: number;
  dataAvailable: boolean;
  vehicleCount: number | null;
  totalCounted: number | null;
  countsByClass: Record<string, number> | null;
  density: {
    level: TrafficDensityLvl;
    score: number | null;
    dataAvailable: boolean;
    basis: string;
  };
  trend: string;
  queueEstimate: number | null;
  avgSpeedKmh: number | null;
  source: string;
  signalState: LampColor;
  waitingSeconds: number;
  recommendedGreenSec: number;
}

export interface AdaptiveRecommendation {
  algorithmType: string;
  algorithmDisclosure: string;
  preferredAxis: string;
  starvationFairnessTriggered: string | null;
  recommendedGreenNS: number;
  recommendedGreenEW: number;
  yellowSec: number;
  allRedSec: number;
  cycleTotalSec: number;
  hasLiveInput: boolean;
  directions: Record<
    DirKey,
    {
      direction: DirKey;
      label: string;
      vehicleCount: number | null;
      densityLevel: TrafficDensityLvl;
      waitingSeconds: number;
      recommendedGreenSec: number;
      reason: string;
      confidence: number | null;
    }
  >;
}

export interface EmergencyPending {
  intersectionId: string;
  targetAxis: 'NS' | 'EW';
  vehicleRef: string;
  requestedBy: string;
  requestedAt: string;
  status: string;
  safetyNote: string;
}

export interface IntersectionState {
  id: string;
  name: string;
  zoneId: string | null;
  location: string;
  latitude: number | null;
  longitude: number | null;
  controllerMode: string;
  hardwareConnected: boolean;
  controllerStatusLabel: string;
  phase: string;
  countdownSec: number;
  activeGreenNS: number;
  activeGreenEW: number;
  lamps: Record<DirKey, LampColor>;
  conflictFreeVerified: boolean;
  safetyViolationsBlocked: number;
  pedestrianActive: boolean;
  pedestrianRequested: boolean;
  manualOverrideActive: boolean;
  emergencyActive: boolean;
  emergencyPending: EmergencyPending | null;
  config: SignalConfig;
  directions: Record<DirKey, DirectionState>;
  recommendation: AdaptiveRecommendation;
  activeAlerts: Array<{
    intersectionId: string;
    direction: DirKey;
    condition: string;
    severity: string;
    recommendedAction: string;
  }>;
  timestamp: string;
}

export interface SignalEventItem {
  id: number;
  timestamp: string;
  intersectionId: string;
  eventType: string;
  phase: string;
  actor: string;
  role: string;
  detail: string;
}

export interface CongestionEventItem {
  id: number;
  timestamp: string;
  intersectionId: string;
  direction: DirKey;
  condition: string;
  severity: string;
  recommendedAction: string;
  acknowledged: boolean;
}

export interface TrafficForecast {
  status: 'INSUFFICIENT_DATA' | 'AVAILABLE';
  method: string;
  sampleCount: number;
  requiredSamples?: number;
  message?: string;
  recentAverage?: number;
  slopePerSample?: number;
  trend?: string;
  peakObservedCount?: number;
  peakObservedAt?: string;
  intervals: Array<{
    horizon: string;
    predictedVehicles: number;
    possibleCongestion: string;
  }>;
  limitation: string;
}

export interface TrafficMgmtOverview {
  mode: string;
  hardwareConnected: boolean;
  intersections: IntersectionState[];
  recentSignalEvents: SignalEventItem[];
  congestionEvents: CongestionEventItem[];
  forecast: TrafficForecast;
  history: Array<{ vehicleCount: number; densityLevel: string; timestamp: string }>;
  safety: {
    conflictFreeEnforced: boolean;
    yellowAllRedSkipBlocked: boolean;
    emergencyApprovalRequired: boolean;
    hardwareControlEnabled: boolean;
  };
  timestamp: string;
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

export const trafficMgmtApi = {
  getOverview: (token: string) => req<TrafficMgmtOverview>('/api/traffic-mgmt/overview', token),

  upsertIntersection: (
    token: string,
    payload: {
      id: string;
      name: string;
      zoneId: string | null;
      location: string;
      config: SignalConfig;
      directions: Array<{ direction: DirKey; cameraId: string | null; priorityWeight: number; lanes: number }>;
    }
  ) =>
    req<{ intersection: IntersectionState }>('/api/traffic-mgmt/intersections', token, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  override: (token: string, id: string, targetAxis: 'NS' | 'EW' | 'PED' | 'ALL_RED', reason?: string) =>
    req<{ intersection: IntersectionState }>(
      `/api/traffic-mgmt/intersections/${encodeURIComponent(id)}/override`,
      token,
      { method: 'POST', body: JSON.stringify({ targetAxis, reason: reason || 'Manual operator override' }) }
    ),

  requestEmergency: (token: string, id: string, targetAxis: 'NS' | 'EW', vehicleRef: string) =>
    req<{ emergencyRequest: EmergencyPending }>(
      `/api/traffic-mgmt/intersections/${encodeURIComponent(id)}/emergency/request`,
      token,
      { method: 'POST', body: JSON.stringify({ targetAxis, vehicleRef }) }
    ),

  approveEmergency: (token: string, id: string) =>
    req<{ intersection: IntersectionState }>(
      `/api/traffic-mgmt/intersections/${encodeURIComponent(id)}/emergency/approve`,
      token,
      { method: 'POST' }
    ),

  ackAlert: (token: string, alertId: number) =>
    req<{ ok: boolean }>(`/api/traffic-mgmt/alerts/${alertId}/acknowledge`, token, { method: 'POST' }),

  buildWsUrl: (token: string) => {
    const wsBase = API_BASE_URL.replace(/^http/i, 'ws');
    return `${wsBase}/api/traffic-mgmt/ws?token=${encodeURIComponent(token)}`;
  },
};
