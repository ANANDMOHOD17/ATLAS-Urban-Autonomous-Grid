import { API_BASE_URL, ApiError } from './cameraApi';

export type IncidentCategory =
  | 'possible_accident'
  | 'stationary_vehicle'
  | 'wrong_way_driving'
  | 'road_blockage'
  | 'abnormal_congestion'
  | 'unusual_traffic_movement';

export type IncidentStatus =
  | 'DETECTED'
  | 'PENDING_VERIFICATION'
  | 'VERIFIED'
  | 'FALSE_POSITIVE'
  | 'ESCALATED'
  | 'RESOLVED';

export interface Phase7Incident {
  id: string;
  cameraId: string;
  zoneId: string | null;
  locationLabel: string;
  category: IncidentCategory;
  severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  detectionMethod: string;
  status: IncidentStatus;
  trackIds: number[];
  summary: string;
  recommendedAction: string;
  evidencePath: string | null;
  evidenceStatus: 'ANONYMIZED' | 'NONE' | 'BLOCKED_FAILSAFE';
  assignedOperator: string | null;
  notes: string | null;
  durationSec: number;
  linkedEmergencyId: string | null;
  createdAt: string;
  verifiedAt: string | null;
  resolvedAt: string | null;
  updatedAt: string;
}

export interface Phase7AuditItem {
  id: number;
  timestamp: string;
  incidentId: string;
  eventType: string;
  actor: string;
  role: string;
  detail: string;
}

export interface Phase7Config {
  cameraId: string;
  allowedDirection: 'down' | 'up' | 'left' | 'right' | null;
  stationarySeconds: number;
  blockageSeconds: number;
  congestionThreshold: number;
  cooldownSeconds: number;
  updatedAt: string | null;
}

export interface AnomalyOverview {
  detectionMethod: string;
  methodDisclosure: string;
  summary: {
    total: number;
    pendingVerification: number;
    verified: number;
    falsePositives: number;
    escalated: number;
    resolved: number;
    activeAccidents: number;
    wrongWayAlerts: number;
    blockageAlerts: number;
    congestionAlerts: number;
  };
  byCategory: Record<IncidentCategory, number>;
  byCamera: Array<{ cameraId: string; count: number }>;
  incidents: Phase7Incident[];
  recentAudit: Phase7AuditItem[];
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

export const anomalyApi = {
  getOverview: (token: string) => req<AnomalyOverview>('/api/anomaly/overview', token),

  createManual: (
    token: string,
    payload: {
      cameraId: string;
      zoneId?: string | null;
      locationLabel?: string;
      category: IncidentCategory;
      severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
      summary: string;
    }
  ) =>
    req<{ incident: Phase7Incident }>('/api/anomaly/incidents', token, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  action: (
    token: string,
    id: string,
    verb: 'verify' | 'false-positive' | 'escalate' | 'resolve',
    notes = ''
  ) =>
    req<{ incident: Phase7Incident; trafficRecommendation?: string }>(
      `/api/anomaly/incidents/${encodeURIComponent(id)}/${verb}`,
      token,
      { method: 'POST', body: JSON.stringify({ notes }) }
    ),

  initiateEmergency: (
    token: string,
    id: string,
    payload: { vehicleCategory: 'ambulance' | 'fire_brigade' | 'police_vehicle'; vehicleLabel: string; startNode: string; destinationNode: string }
  ) =>
    req<{ incident: Phase7Incident; emergencyRequest: { id: string } }>(
      `/api/anomaly/incidents/${encodeURIComponent(id)}/initiate-emergency`,
      token,
      { method: 'POST', body: JSON.stringify(payload) }
    ),

  fetchEvidenceBlobUrl: async (token: string, id: string): Promise<string> => {
    const res = await fetch(`${API_BASE_URL}/api/anomaly/incidents/${encodeURIComponent(id)}/evidence`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) throw new ApiError('No anonymized evidence available.', res.status);
    const blob = await res.blob();
    return URL.createObjectURL(blob);
  },

  getConfig: (token: string, cameraId: string) =>
    req<{ config: Phase7Config }>(`/api/anomaly/config/${encodeURIComponent(cameraId)}`, token),

  saveConfig: (
    token: string,
    cameraId: string,
    payload: Omit<Phase7Config, 'cameraId' | 'updatedAt'>
  ) =>
    req<{ config: Phase7Config }>(`/api/anomaly/config/${encodeURIComponent(cameraId)}`, token, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  buildWsUrl: (token: string) => {
    const wsBase = API_BASE_URL.replace(/^http/i, 'ws');
    return `${wsBase}/api/anomaly/ws?token=${encodeURIComponent(token)}`;
  },
};
