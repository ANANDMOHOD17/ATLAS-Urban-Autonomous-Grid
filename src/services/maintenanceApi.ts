import { API_BASE_URL, ApiError } from './cameraApi';

export interface HostMetrics {
  deviceId: string;
  psutilAvailable: boolean;
  cpuPercent: number | null;
  ramPercent: number | null;
  ramUsedMb: number | null;
  ramTotalMb: number | null;
  diskPercent: number | null;
  diskFreeGb: number | null;
  diskTotalGb: number | null;
  cpuTempC: number | null;
  gpuUtil: number | null;
  gpuMemPercent: number | null;
  uptimeSec: number | null;
  networkLatencyMs: number | null;
}

export interface MaintenanceAlertItem {
  id: string;
  timestamp: string;
  deviceId: string;
  severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  category: string;
  title: string;
  detail: string;
  recommendedAction: string;
  status: 'OPEN' | 'ACKNOWLEDGED' | 'RESOLVED';
  assignedTo: string | null;
  acknowledgedAt: string | null;
  resolvedAt: string | null;
}

export interface MaintenanceConfig {
  intervalSec: number;
  cpuWarn: number;
  ramWarn: number;
  ramCrit: number;
  diskWarn: number;
  latencyWarnMs: number;
  heartbeatTimeoutSec: number;
  cooldownSec: number;
  updatedAt: string | null;
}

export interface MaintenanceOverview {
  host: HostMetrics;
  risk: {
    deviceId: string;
    deviceName: string;
    method: string;
    methodDisclosure: string;
    riskLevel: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
    riskScore: number;
    warningSigns: string[];
    recommendations: Array<{ priority: string; issue: string; action: string; deviceId: string }>;
    assessedAt: string;
  };
  cameraHealth: Array<{
    cameraId: string;
    name: string;
    type: string;
    zoneId: string | null;
    health: 'Healthy' | 'Warning' | 'Critical' | 'Offline';
    reason: string;
    fps: number;
    frameAgeSec: number | null;
    lastConnectedAt: string | null;
  }>;
  aiHealth: {
    modelStatus: string;
    modelName: string;
    processingFps: number;
    avgLatencyMs: number;
    activeWorkers: number;
  };
  flHealth: {
    deployedVersion: string;
    totalClients: number;
    activeClients: number;
    offlineClients: number;
    versionDriftClients: string[];
  };
  history: Array<{
    timestamp: string;
    cpuPercent: number | null;
    ramPercent: number | null;
    diskPercent: number | null;
    aiLatencyMs: number | null;
  }>;
  alerts: MaintenanceAlertItem[];
  config: MaintenanceConfig;
  audit: Array<{
    id: number;
    timestamp: string;
    eventType: string;
    actor: string;
    role: string;
    targetId: string | null;
    detail: string;
  }>;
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

export const maintenanceApi = {
  getOverview: (token: string) => req<MaintenanceOverview>('/api/maintenance/overview', token),
  collectNow: (token: string) => req<MaintenanceOverview>('/api/maintenance/collect-now', token, { method: 'POST' }),
  ackAlert: (token: string, id: string) =>
    req<{ alert: MaintenanceAlertItem }>(`/api/maintenance/alerts/${encodeURIComponent(id)}/ack`, token, { method: 'POST' }),
  resolveAlert: (token: string, id: string) =>
    req<{ alert: MaintenanceAlertItem }>(`/api/maintenance/alerts/${encodeURIComponent(id)}/resolve`, token, { method: 'POST' }),
  saveConfig: (token: string, cfg: Omit<MaintenanceConfig, 'updatedAt'>) =>
    req<{ config: MaintenanceConfig }>('/api/maintenance/config', token, { method: 'PUT', body: JSON.stringify(cfg) }),
  buildWsUrl: (token: string) => {
    const wsBase = API_BASE_URL.replace(/^http/i, 'ws');
    return `${wsBase}/api/maintenance/ws?token=${encodeURIComponent(token)}`;
  },
};
