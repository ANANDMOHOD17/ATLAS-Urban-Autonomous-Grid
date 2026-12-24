import { API_BASE_URL, ApiError } from './cameraApi';

export type EmergencyCategory = 'ambulance' | 'fire_brigade' | 'police_vehicle' | 'other_emergency';
export type EmergencyStatus =
  | 'DETECTED'
  | 'PENDING_VERIFICATION'
  | 'VERIFIED'
  | 'REJECTED'
  | 'ACTIVE'
  | 'COMPLETED'
  | 'CANCELLED';

export interface RouteNode {
  id: string;
  name: string;
  type: string;
  zone: string;
  x: number;
  y: number;
}

export interface EmergencyRequestItem {
  id: string;
  vehicleCategory: EmergencyCategory;
  vehicleLabel: string;
  source: 'ai_cctv' | 'operator' | 'dispatch';
  sourceCameraId: string | null;
  trackId: number | null;
  confidence: number | null;
  locationMode: 'SIMULATED' | 'MANUAL' | 'GPS';
  startNode: string;
  destinationNode: string | null;
  currentNode: string;
  status: EmergencyStatus;
  assignedOperator: string | null;
  verificationNote: string | null;
  createdAt: string;
  verifiedAt: string | null;
  activatedAt: string | null;
  completedAt: string | null;
  updatedAt: string;
}

export interface CorridorIntersectionPlan {
  intersectionId: string;
  name: string;
  approachAxis: 'NS' | 'EW';
  status: 'PENDING' | 'PRIORITY_ACTIVE' | 'CLEARED';
  currentPhase: string;
}

export interface GreenCorridorItem {
  id: string;
  emergencyId: string;
  route: {
    algorithm: string;
    locationDisclosure: string;
    startNode: string;
    destinationNode: string;
    nodes: string[];
    segments: Array<{ from: string; to: string; road: string; axis: string }>;
    distanceM: number;
    etaSec: number;
    alternativeRoute: { nodes: string[]; distanceM: number; etaSec: number } | null;
    closedRoads: string[];
  };
  intersections: CorridorIntersectionPlan[];
  currentIntersection: string | null;
  nextIntersection: string | null;
  progressPct: number;
  approvalStatus: 'PENDING_APPROVAL' | 'APPROVED' | 'REJECTED';
  approvedBy: string | null;
  status: 'PROPOSED' | 'ACTIVE' | 'COMPLETED' | 'CANCELLED';
  simulationMode: boolean;
  createdAt: string;
  activatedAt: string | null;
  completedAt: string | null;
}

export interface EmergencyNotification {
  id: number;
  timestamp: string;
  eventType: string;
  severity: string;
  emergencyId: string | null;
  corridorId: string | null;
  message: string;
  acknowledged: boolean;
}

export interface EmergencyEvent {
  id: number;
  timestamp: string;
  emergencyId: string | null;
  corridorId: string | null;
  eventType: string;
  actor: string;
  role: string;
  detail: string;
}

export interface EmergencyDetectorStatus {
  modelFile: string;
  modelInstalled: boolean;
  loadStatus: string;
  lastError: string | null;
  executionProvider: string;
  phase3BaseModel: string;
  supportedCategories: EmergencyCategory[];
  whiteVanHeuristicUsed: boolean;
  autoCorridorActivationAllowed: boolean;
  note: string;
}

export interface EmergencyOverview {
  simulationMode: boolean;
  hardwareConnected: boolean;
  gpsConnected: boolean;
  summary: {
    totalRequests: number;
    pendingVerification: number;
    verified: number;
    active: number;
    completed: number;
    activeCorridors: number;
  };
  requests: EmergencyRequestItem[];
  corridors: GreenCorridorItem[];
  notifications: EmergencyNotification[];
  events: EmergencyEvent[];
  nodes: RouteNode[];
  detector: EmergencyDetectorStatus;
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

export const emergencyApi = {
  getOverview: (token: string) => req<EmergencyOverview>('/api/emergency/overview', token),

  createRequest: (
    token: string,
    payload: {
      vehicleCategory: EmergencyCategory;
      vehicleLabel: string;
      source: 'ai_cctv' | 'operator' | 'dispatch';
      locationMode: 'SIMULATED' | 'MANUAL' | 'GPS';
      startNode: string;
      destinationNode: string;
      verificationNote?: string;
    }
  ) =>
    req<{ request: EmergencyRequestItem }>('/api/emergency/requests', token, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  verify: (token: string, id: string, note = '') =>
    req<{ request: EmergencyRequestItem }>(`/api/emergency/requests/${encodeURIComponent(id)}/verify`, token, {
      method: 'POST',
      body: JSON.stringify({ note }),
    }),

  reject: (token: string, id: string, note = '') =>
    req<{ request: EmergencyRequestItem }>(`/api/emergency/requests/${encodeURIComponent(id)}/reject`, token, {
      method: 'POST',
      body: JSON.stringify({ note }),
    }),

  proposeCorridor: (token: string, id: string, destinationNode?: string, closedRoads: string[] = []) =>
    req<{ corridor: GreenCorridorItem }>(`/api/emergency/requests/${encodeURIComponent(id)}/corridor`, token, {
      method: 'POST',
      body: JSON.stringify({ destinationNode, closedRoads }),
    }),

  approveCorridor: (token: string, corridorId: string) =>
    req<{ corridor: GreenCorridorItem }>(`/api/emergency/corridors/${encodeURIComponent(corridorId)}/approve`, token, {
      method: 'POST',
    }),

  cancelCorridor: (token: string, corridorId: string, note = '') =>
    req<{ corridor: GreenCorridorItem }>(`/api/emergency/corridors/${encodeURIComponent(corridorId)}/cancel`, token, {
      method: 'POST',
      body: JSON.stringify({ note }),
    }),

  completeEmergency: (token: string, id: string) =>
    req<{ request: EmergencyRequestItem }>(`/api/emergency/requests/${encodeURIComponent(id)}/complete`, token, {
      method: 'POST',
    }),

  ackNotification: (token: string, notifId: number) =>
    req<{ ok: boolean }>(`/api/emergency/notifications/${notifId}/ack`, token, { method: 'POST' }),

  buildWsUrl: (token: string) => {
    const wsBase = API_BASE_URL.replace(/^http/i, 'ws');
    return `${wsBase}/api/emergency/ws?token=${encodeURIComponent(token)}`;
  },
};
