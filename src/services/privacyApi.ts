import { API_BASE_URL, ApiError } from './cameraApi';

export type PrivacyStatusLevel = 'ACTIVE' | 'WARNING' | 'ERROR' | 'OFFLINE';
export type AnonymizationMethod = 'blur' | 'pixelate' | 'both';

export interface PrivacyCameraStatus {
  cameraId: string;
  status: PrivacyStatusLevel;
  framesProcessed: number;
  facesAnonymized: number;
  platesAnonymized: number;
  failures: number;
  failsafeFrames: number;
  lastFaceLatencyMs: number;
  lastPlateLatencyMs: number;
  lastTotalLatencyMs: number;
  avgTotalLatencyMs: number;
  lastError: string | null;
  lastSuccessAt: string | null;
}

export interface PrivacyModelMeta {
  name: string;
  version: string;
  source: string;
  license: string;
  purpose: string;
  loadStatus: string;
  lastError: string | null;
  sizeKb?: number | null;
  sizeMb?: number | null;
  executionProvider: string;
  gpuAccelerated: boolean;
}

export interface PrivacyAuditEvent {
  id: number;
  timestamp: string;
  cameraId: string | null;
  eventType: string;
  facesAnonymized: number;
  platesAnonymized: number;
  status: string;
  errorDetail: string | null;
  modelVersion: string;
  actor: string;
  role: string;
}

export interface PrivacyStatusPayload {
  overallStatus: PrivacyStatusLevel;
  privacyShieldActive: boolean;
  protectedCameraCount: number;
  errorCameraCount: number;
  totalFacesAnonymized: number;
  totalPlatesAnonymized: number;
  totalFailures: number;
  totalFailsafeFrames: number;
  avgLatencyMs: number;
  lastSuccessAt: string | null;
  simulatedFailureActive: boolean;
  models: {
    face: PrivacyModelMeta;
    plate: PrivacyModelMeta;
  };
  system: {
    cpuPercent: number | null;
    ramPercent: number | null;
    gpuAvailable: boolean;
    localEdgeProcessing: boolean;
    rawVideoStored: boolean;
    faceRecognitionEnabled: boolean;
    plateOcrEnabled: boolean;
  };
  cameras: PrivacyCameraStatus[];
  recentEvents?: PrivacyAuditEvent[];
  recentErrors?: PrivacyAuditEvent[];
  disclaimer: string;
  timestamp: string;
}

export interface PrivacyConfigRecord {
  scopeId: string;
  faceEnabled: boolean;
  plateEnabled: boolean;
  method: AnonymizationMethod;
  blurStrength: number;
  faceConfThreshold: number;
  plateConfThreshold: number;
  failSafeEnabled: boolean;
  updatedBy: string;
  updatedAt: string | null;
}

async function req<T>(path: string, token: string, options: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
    ...(options.headers as Record<string, string> | undefined),
  };
  if (options.body && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }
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

export const privacyApi = {
  getStatus: (token: string) => req<PrivacyStatusPayload>('/api/privacy/status', token),

  getConfig: (token: string, scope = 'GLOBAL') =>
    req<{ config: PrivacyConfigRecord }>(`/api/privacy/config?scope=${encodeURIComponent(scope)}`, token),

  saveConfig: (
    token: string,
    payload: Omit<PrivacyConfigRecord, 'updatedBy' | 'updatedAt'>
  ) =>
    req<{ config: PrivacyConfigRecord }>('/api/privacy/config', token, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  getAudit: (token: string, limit = 100, eventType = 'ALL') => {
    const qs = new URLSearchParams({ limit: String(limit) });
    if (eventType && eventType !== 'ALL') qs.set('eventType', eventType);
    return req<{ events: PrivacyAuditEvent[] }>(`/api/privacy/audit?${qs.toString()}`, token);
  },

  setSimulatedFailure: (token: string, active: boolean) =>
    req<{ simulatedFailureActive: boolean }>('/api/privacy/simulate-failure', token, {
      method: 'POST',
      body: JSON.stringify({ active }),
    }),

  buildWsUrl: (token: string) => {
    const wsBase = API_BASE_URL.replace(/^http/i, 'ws');
    return `${wsBase}/api/privacy/ws?token=${encodeURIComponent(token)}`;
  },
};
