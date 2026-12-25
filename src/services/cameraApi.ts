// Single centralized backend URL configuration (local dev vs production build env var)
const LOCAL_API_BASE_URL = 'http://localhost:8000';
const ENV_API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || '').trim();

export const isLocalRuntime =
  typeof window !== 'undefined' &&
  (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');

export const API_BASE_URL = (
  ENV_API_BASE_URL || (isLocalRuntime ? LOCAL_API_BASE_URL : '')
).replace(/\/+$/, '');

export const isBackendConfigured = Boolean(API_BASE_URL);

export type CameraType = 'usb_webcam' | 'ip_camera' | 'rtsp_camera' | 'demo_camera';
export type CameraStatus = 'ONLINE' | 'OFFLINE' | 'CONNECTING' | 'ERROR' | 'UNAUTHORIZED';
export type AuthRole =
  | 'admin'
  | 'security_admin'
  | 'traffic_admin'
  | 'ai_engineer'
  | 'maintenance_engineer'
  | 'operator'
  | 'auditor'
  | 'viewer';

export interface AuthUser {
  username: string;
  displayName: string;
  role: AuthRole;
  allowedZone: string | null;
  mfaEnabled?: boolean;
  permissions?: Record<string, boolean>;
}

export type LoginResponse =
  | { mfaRequired: true; message: string }
  | {
      mfaRequired?: false;
      accessToken: string;
      tokenType?: string;
      expiresAt: number;
      user: AuthUser;
    };

export interface ZoneRecord {
  id: string;
  name: string;
  description: string;
  defaultLocation: string;
  updatedAt: string;
}

export interface CameraLiveMetrics {
  resolution: string | null;
  width: number;
  height: number;
  fps: number;
  frameAvailable: boolean;
  frameCount: number;
  streamDurationSeconds: number;
  lastFrameAgeSeconds: number | null;
}

export interface CameraRecord {
  id: string;
  cameraName: string;
  cameraType: CameraType;
  zoneId: string | null;
  location: string;
  latitude: number | null;
  longitude: number | null;
  streamReferenceMasked: string;
  hasCredentials: boolean;
  edgeDeviceId: string;
  description: string;
  status: CameraStatus;
  lastError: string | null;
  createdAt: string;
  updatedAt: string;
  lastConnectedAt: string | null;
  isRealHardware: boolean;
  privacyShieldActive: boolean;
  live: CameraLiveMetrics;
}

export interface ZoneCameraSummary {
  zoneId: string;
  name: string;
  defaultLocation?: string;
  total: number;
  online: number;
  offline: number;
  error: number;
  unauthorized: number;
}

export interface CameraStatsSummary {
  totalCameras: number;
  onlineRealHardware: number;
  onlineTotal: number;
  offlineCount: number;
  errorCount: number;
  demoSimCount: number;
}

export interface CameraListResponse {
  cameras: CameraRecord[];
  zoneSummaries: ZoneCameraSummary[];
  unlocatedSummary: ZoneCameraSummary;
  stats?: CameraStatsSummary;
  privacyShieldActive: boolean;
  privacyNotice: string;
}

export interface WebcamDevice {
  index: number;
  label: string;
  resolution: string | null;
  available: boolean;
}

export interface WebcamProbeResponse {
  cv2Available: boolean;
  cv2Version?: string;
  devices: WebcamDevice[];
  note: string | null;
}

export interface CameraEventRecord {
  id: number;
  timestamp: string;
  cameraId: string | null;
  eventType: string;
  actor: string;
  role: string;
  detail: string;
}

export interface TestConnectionResponse {
  ok: boolean;
  status: string;
  message: string;
  resolution?: string | null;
  reportedFps?: number | null;
  latencyMs?: number;
}

export interface StreamInfoResponse {
  id: string;
  cameraName: string;
  cameraType: CameraType;
  location: string;
  status: CameraStatus;
  isRealHardware: boolean;
  lastError: string | null;
  live: CameraLiveMetrics;
  streamUrl: string | null;
  ticketExpiresAt: number | null;
  privacyShieldActive: boolean;
  privacyNotice: string;
}

export interface SystemMetricsResponse {
  cv2Available: boolean;
  cv2Version: string | null;
  activeStreams: number;
  trackedWorkers: number;
  frameBufferBytes: number;
  frameBufferMb: number;
  cpuPercent: number | null;
  memoryPercent: number | null;
  psutilAvailable: boolean;
  privacyShieldActive: boolean;
}

export interface CameraCreatePayload {
  id: string;
  cameraName: string;
  cameraType: CameraType;
  zoneId: string | null;
  location: string;
  latitude?: number | null;
  longitude?: number | null;
  cameraSource?: string;
  edgeDeviceId: string;
  description: string;
}

export interface CameraUpdatePayload {
  cameraName?: string;
  cameraType?: CameraType;
  zoneId?: string | null;
  location?: string;
  latitude?: number | null;
  longitude?: number | null;
  cameraSource?: string;
  edgeDeviceId?: string;
  description?: string;
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status = 0) {
    super(message);
    this.status = status;
  }
}

async function requestJson<T>(
  path: string,
  options: RequestInit = {},
  token?: string | null,
  timeoutMs = 12000
): Promise<T> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  const headers: Record<string, string> = {
    ...(options.headers as Record<string, string> | undefined),
  };
  if (options.body && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  try {
    const res = await fetch(`${API_BASE_URL}${path}`, {
      ...options,
      headers,
      signal: controller.signal,
    });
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
          : `Request failed (HTTP ${res.status}).`;
      throw new ApiError(detail, res.status);
    }
    return json as T;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new ApiError('Request timed out. The backend or camera did not respond in time.', 408);
    }
    throw new ApiError(
      `Backend unavailable at ${API_BASE_URL}. Start the FastAPI backend server and retry.`,
      0
    );
  } finally {
    window.clearTimeout(timer);
  }
}

export const cameraApi = {
  health: () =>
    requestJson<{ status: string; version: string; cameraModule?: string; privacyShieldActive?: boolean }>(
      '/api/health',
      {},
      null,
      4000
    ),

  login: (username: string, password: string, totpCode?: string, recoveryCode?: string) =>
    requestJson<LoginResponse>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        username,
        password,
        ...(totpCode ? { totpCode } : {}),
        ...(recoveryCode ? { recoveryCode } : {}),
      }),
    }),

  logout: (token: string) =>
    requestJson<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }, token),

  me: (token: string) =>
    requestJson<AuthUser & { permissions: Record<string, boolean> }>('/api/auth/me', {}, token),

  listZones: (token: string) =>
    requestJson<{ zones: ZoneRecord[] }>('/api/zones', {}, token),

  listCameras: (
    token: string,
    filters?: { zone?: string; status?: string; cameraType?: string }
  ) => {
    const qs = new URLSearchParams();
    if (filters?.zone && filters.zone !== 'ALL') qs.set('zone', filters.zone);
    if (filters?.status && filters.status !== 'ALL') qs.set('status', filters.status);
    if (filters?.cameraType && filters.cameraType !== 'ALL') qs.set('cameraType', filters.cameraType);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return requestJson<CameraListResponse>(`/api/cameras${suffix}`, {}, token);
  },

  probeWebcams: (token: string) =>
    requestJson<WebcamProbeResponse>('/api/cameras/webcams', {}, token, 15000),

  getSystemMetrics: (token: string) =>
    requestJson<SystemMetricsResponse>('/api/cameras/system-metrics', {}, token),

  listEvents: (token: string, limit = 100, cameraId?: string) => {
    const qs = new URLSearchParams({ limit: String(limit) });
    if (cameraId) qs.set('cameraId', cameraId);
    return requestJson<{ events: CameraEventRecord[] }>(`/api/cameras/events?${qs.toString()}`, {}, token);
  },

  createCamera: (token: string, payload: CameraCreatePayload) =>
    requestJson<{ camera: CameraRecord }>(
      '/api/cameras',
      { method: 'POST', body: JSON.stringify(payload) },
      token
    ),

  updateCamera: (token: string, id: string, payload: CameraUpdatePayload) =>
    requestJson<{ camera: CameraRecord }>(
      `/api/cameras/${encodeURIComponent(id)}`,
      { method: 'PUT', body: JSON.stringify(payload) },
      token
    ),

  deleteCamera: (token: string, id: string) =>
    requestJson<{ ok: boolean; deletedId: string }>(
      `/api/cameras/${encodeURIComponent(id)}`,
      { method: 'DELETE' },
      token
    ),

  connectCamera: (token: string, id: string) =>
    requestJson<{ camera: CameraRecord }>(
      `/api/cameras/${encodeURIComponent(id)}/connect`,
      { method: 'POST' },
      token
    ),

  disconnectCamera: (token: string, id: string) =>
    requestJson<{ camera: CameraRecord }>(
      `/api/cameras/${encodeURIComponent(id)}/disconnect`,
      { method: 'POST' },
      token
    ),

  testCamera: (token: string, id: string) =>
    requestJson<TestConnectionResponse>(
      `/api/cameras/${encodeURIComponent(id)}/test`,
      { method: 'POST' },
      token,
      15000
    ),

  testUnsavedSource: (token: string, cameraType: CameraType, cameraSource: string) =>
    requestJson<TestConnectionResponse>(
      '/api/cameras/test-source',
      { method: 'POST', body: JSON.stringify({ cameraType, cameraSource }) },
      token,
      15000
    ),

  getStreamInfo: (token: string, id: string) =>
    requestJson<StreamInfoResponse>(
      `/api/cameras/${encodeURIComponent(id)}/stream-info`,
      {},
      token
    ),

  buildAbsoluteStreamUrl: (relativePath: string) =>
    relativePath.startsWith('http') ? relativePath : `${API_BASE_URL}${relativePath}`,
};

export function cameraTypeLabel(type: CameraType): string {
  switch (type) {
    case 'usb_webcam':
      return 'USB Webcam';
    case 'ip_camera':
      return 'IP Camera';
    case 'rtsp_camera':
      return 'RTSP Camera';
    case 'demo_camera':
      return 'Demo Camera (3D Sim)';
  }
}

export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}
