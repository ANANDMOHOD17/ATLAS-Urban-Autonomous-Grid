import { API_BASE_URL, ApiError } from './cameraApi';

export type VehicleClass = 'car' | 'motorcycle' | 'bus' | 'truck' | 'bicycle';
export type DensityLevel = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
export type InDirection = 'down' | 'up' | 'left' | 'right';

export interface CountingLineConfig {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  inDirection: InDirection;
}

export interface DensityThresholdsConfig {
  medium: number;
  high: number;
  critical: number;
}

export interface CameraAIConfig {
  cameraId?: string;
  enabledClasses: VehicleClass[];
  confidenceThreshold: number;
  iouThreshold: number;
  countingLine: CountingLineConfig;
  roiPolygon: number[][] | null;
  densityThresholds: DensityThresholdsConfig;
  targetFps: number;
  updatedAt?: string | null;
}

export interface DensityReport {
  level: DensityLevel;
  label: string;
  score: number;
  activeVehicles: number;
  trend: 'RISING' | 'FALLING' | 'STABLE';
  thresholds: DensityThresholdsConfig;
  isEstimated: boolean;
  basis: string;
}

export interface AIDetectionItem {
  cameraId: string;
  trackId: number;
  class: VehicleClass;
  confidence: number;
  bbox: [number, number, number, number];
  counted: boolean;
  timestamp: string;
}

export interface VehicleCrossingEvent {
  id: number;
  cameraId: string;
  zoneId: string | null;
  trackId: number;
  class: VehicleClass;
  confidence: number;
  direction: 'IN' | 'OUT';
  timestamp: string;
}

export interface EdgeAIWorkerSnapshot {
  cameraId: string;
  zoneId: string | null;
  isSampleSource: boolean;
  sourceLabel: string;
  status: 'STARTING' | 'RUNNING' | 'STOPPED' | 'ERROR';
  lastError: string | null;
  processingFps: number;
  lastLatencyMs: number;
  avgLatencyMs: number;
  framesProcessed: number;
  activeVehicles: number;
  total: number;
  incoming: number;
  outgoing: number;
  vehiclesPerMinute: number;
  countsByClass: Record<VehicleClass, number>;
  confidence: { avg: number; min: number; max: number };
  density: DensityReport;
  latestDetections: AIDetectionItem[];
  recentCrossings: VehicleCrossingEvent[];
  trackerAlgorithm: string;
  lastUpdateTs: number | null;
  uptimeSeconds: number;
  ramBufferBytes: number;
  config: CameraAIConfig;
}

export interface ModelStatus {
  modelName: string;
  modelPathExists: boolean;
  modelSizeMb: number | null;
  loadStatus: string;
  lastError: string | null;
  inputSize: number;
  executionProvider: string;
  availableProviders: string[];
  gpuAccelerated: boolean;
  supportedClasses: VehicleClass[];
  runtime: string;
}

export interface EdgeDeviceStatus {
  edgeDeviceId: string;
  deviceStatus: 'ACTIVE' | 'IDLE';
  activeCameras: string[];
  activeWorkerCount: number;
  processingFps: number;
  avgInferenceLatencyMs: number;
  cpuPercent: number | null;
  cpuCount: number | null;
  ramPercent: number | null;
  ramUsedMb: number | null;
  ramTotalMb: number | null;
  gpuAvailable: boolean;
  gpuUtilization: number | null;
  gpuNote: string;
  frameBufferMb: number;
  psutilAvailable: boolean;
  model: ModelStatus;
  sampleVideoAvailable: boolean;
  sampleCameraId: string;
  privacy: {
    localInferenceOnly: boolean;
    rawVideoStored: boolean;
    cloudVideoUpload: boolean;
    faceRecognition: boolean;
    plateCollection: boolean;
    privacyShieldPhase4Active: boolean;
  };
  timestamp: string;
}

export interface DensityHistorySample {
  id: number;
  cameraId: string;
  zoneId: string | null;
  vehicleCount: number;
  densityLevel: DensityLevel;
  densityScore: number;
  avgConfidence: number;
  fps: number;
  latencyMs: number;
  timestamp: string;
}

export interface ZoneTrafficSummary {
  zoneId: string;
  activeVehicles: number;
  total: number;
  incoming: number;
  outgoing: number;
  cameraCount: number;
  density: DensityReport;
}

export interface AIAnalyticsPayload {
  summary: {
    totalVehicles: number;
    activeVehicles: number;
    incoming: number;
    outgoing: number;
    vehiclesPerMinute: number;
    countsByClass: Record<VehicleClass, number>;
    avgConfidence: number;
    overallDensity: DensityReport;
  };
  zones: ZoneTrafficSummary[];
  cameras: EdgeAIWorkerSnapshot[];
  history: DensityHistorySample[];
  recentCrossings: VehicleCrossingEvent[];
  edgeDevice: EdgeDeviceStatus;
  timestamp: string;
}

export interface AIStreamInfo {
  cameraId: string;
  status: string;
  isSampleSource: boolean;
  streamUrl: string | null;
  ticketExpiresAt: number | null;
  privacyShieldPhase4Active: boolean;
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

export const edgeAiApi = {
  getAnalytics: (token: string) => req<AIAnalyticsPayload>('/api/ai/analytics', token),
  getStatus: (token: string) => req<EdgeDeviceStatus>('/api/ai/status', token),

  startSample: (token: string) =>
    req<{ worker: EdgeAIWorkerSnapshot }>('/api/ai/sample/start', token, { method: 'POST' }),
  stopSample: (token: string) =>
    req<{ ok: boolean; stopped: boolean }>('/api/ai/sample/stop', token, { method: 'POST' }),

  startCamera: (token: string, cameraId: string) =>
    req<{ worker: EdgeAIWorkerSnapshot }>(`/api/ai/cameras/${encodeURIComponent(cameraId)}/start`, token, {
      method: 'POST',
    }),
  stopCamera: (token: string, cameraId: string) =>
    req<{ ok: boolean; stopped: boolean }>(`/api/ai/cameras/${encodeURIComponent(cameraId)}/stop`, token, {
      method: 'POST',
    }),
  resetCounts: (token: string, cameraId: string) =>
    req<{ worker: EdgeAIWorkerSnapshot }>(`/api/ai/cameras/${encodeURIComponent(cameraId)}/reset-counts`, token, {
      method: 'POST',
    }),

  getConfig: (token: string, cameraId: string) =>
    req<{ config: CameraAIConfig }>(`/api/ai/cameras/${encodeURIComponent(cameraId)}/config`, token),
  saveConfig: (token: string, cameraId: string, cfg: Omit<CameraAIConfig, 'cameraId' | 'updatedAt'>) =>
    req<{ config: CameraAIConfig }>(`/api/ai/cameras/${encodeURIComponent(cameraId)}/config`, token, {
      method: 'PUT',
      body: JSON.stringify(cfg),
    }),

  getStreamInfo: (token: string, cameraId: string) =>
    req<AIStreamInfo>(`/api/ai/cameras/${encodeURIComponent(cameraId)}/stream-info`, token),

  pruneAnalytics: (token: string, retentionDays = 7) =>
    req<{ deletedCrossings: number; deletedDensitySamples: number; retentionDays: number }>(
      `/api/ai/maintenance/prune?retention_days=${retentionDays}`,
      token,
      { method: 'POST' }
    ),

  buildWsUrl: (token: string) => {
    const wsBase = API_BASE_URL.replace(/^http/i, 'ws');
    return `${wsBase}/api/ai/ws/traffic?token=${encodeURIComponent(token)}`;
  },

  buildStreamUrl: (rel: string) => (rel.startsWith('http') ? rel : `${API_BASE_URL}${rel}`),
};
