import { API_BASE_URL, ApiError } from './cameraApi';

export type SeverityLevel = 'INFO' | 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
export type ServiceStatus = 'Operational' | 'Degraded' | 'Offline' | 'Unknown';

export interface CommandEvent {
  eventId: string;
  correlationId: string;
  sourceModule: string;
  category: string;
  eventType: string;
  severity: SeverityLevel;
  resourceType: string;
  resourceId: string;
  title: string;
  description: string;
  status: string;
  isTest: boolean;
  metadata: Record<string, unknown>;
  acknowledgedBy: string | null;
  acknowledgedAt: string | null;
  createdAt: string;
}

export interface CommandNotification {
  notificationId: string;
  eventId: string | null;
  title: string;
  description: string;
  category: string;
  severity: SeverityLevel;
  priorityScore: number;
  resourceType: string;
  resourceId: string;
  isRead: boolean;
  assignedTo: string | null;
  actionStatus: string;
  escalated: boolean;
  escalationLevel: number;
  targetRole: string | null;
  isTest: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ExternalChannelInfo {
  configured: boolean;
  provider: string | null;
  status: string;
  requiredEnv?: string[];
}

export interface CommandOverview {
  kpis: {
    totalCameras: number;
    onlineCameras: number;
    offlineCameras: number;
    activeEdgeDevices: number;
    offlineEdgeDevices: number;
    activeAiNodes: number;
    trafficCondition: string;
    activeIncidents: number;
    pendingAccidents: number;
    activeEmergencies: number;
    activeMaintenanceAlerts: number;
    criticalSecurityAlerts: number | null;
    unreadNotifications: number;
  };
  operationalStatus: Record<string, ServiceStatus>;
  recentActivity: CommandEvent[];
  wsClientsConnected: number;
  externalChannels: Record<string, ExternalChannelInfo>;
  role: string;
  timestamp: string;
}

export interface UnifiedIncident {
  key: string;
  resourceType: 'incident' | 'emergency' | 'camera' | 'device' | 'security_event';
  resourceId: string;
  sourceModule: string;
  category: string;
  title: string;
  status: string;
  severity: SeverityLevel;
  relatedCamera: string | null;
  relatedDevice: string | null;
  timestamp: string;
  assignedTo: string | null;
  priority: SeverityLevel;
  statusOverride: string | null;
  notes: { actor: string; text: string; timestamp: string }[];
  updatedBy: string | null;
}

export interface ServiceHealthItem {
  serviceName: string;
  status: ServiceStatus;
  responseMs: number | null;
  detail: string;
  checkedAt: string;
}

export interface MapResource {
  id: string;
  name: string;
  type: 'camera' | 'intersection' | 'edge_device';
  status: string;
  zoneId: string | null;
  location: string | null;
  latitude: number | null;
  longitude: number | null;
  updatedAt: string | null;
  alerts: number;
}

export interface EscalationRule {
  ruleId: string;
  name: string;
  category: string;
  minSeverity: SeverityLevel;
  afterMinutes: number;
  targetRole: string;
  escalatedSeverity: SeverityLevel;
  message: string;
  enabled: boolean;
  updatedAt: string;
}

export interface NotificationPrefs {
  username: string;
  enabledCategories: string[];
  minSeverity: SeverityLevel;
  inAppEnabled: boolean;
  emailEnabled: boolean;
  smsEnabled: boolean;
  pushEnabled: boolean;
  emailAddress: string;
  updatedAt: string | null;
}

export interface CommandReport {
  generatedAt: string;
  dateFrom: string | null;
  dateTo: string | null;
  totalEvents: number;
  byCategory: Record<string, number>;
  bySeverity: Record<string, number>;
  cameraAvailability: { total: number; online: number; offline: number };
  incidentCount: number;
  emergencyCount: number;
  maintenanceAlertCount: number;
  flRoundsCount: number;
  securityEventCount: number | null;
  rows: CommandEvent[];
  dataNote: string;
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

export function buildCommandWsUrl(token: string, sinceEventId?: string): string {
  const base = API_BASE_URL.replace(/^http/, 'ws');
  const qs = new URLSearchParams({ token });
  if (sinceEventId) qs.set('since', sinceEventId);
  return `${base}/api/command/ws?${qs.toString()}`;
}

export const commandApi = {
  overview: (token: string) => req<CommandOverview>('/api/command/overview', token),
  events: (token: string, params?: { category?: string; severity?: string; search?: string }) => {
    const qs = new URLSearchParams();
    if (params?.category && params.category !== 'ALL') qs.set('category', params.category);
    if (params?.severity && params.severity !== 'ALL') qs.set('severity', params.severity);
    if (params?.search) qs.set('search', params.search);
    return req<{ events: CommandEvent[]; total: number; visibleCount: number }>(
      `/api/command/events?${qs.toString()}`,
      token
    );
  },
  acknowledgeEvent: (token: string, eventId: string) =>
    req<{ event: CommandEvent }>(`/api/command/events/${encodeURIComponent(eventId)}/acknowledge`, token, {
      method: 'POST',
    }),
  notifications: (
    token: string,
    params?: { category?: string; severity?: string; readFilter?: string; search?: string }
  ) => {
    const qs = new URLSearchParams();
    if (params?.category && params.category !== 'ALL') qs.set('category', params.category);
    if (params?.severity && params.severity !== 'ALL') qs.set('severity', params.severity);
    if (params?.readFilter && params.readFilter !== 'ALL') qs.set('readFilter', params.readFilter);
    if (params?.search) qs.set('search', params.search);
    return req<{
      notifications: CommandNotification[];
      total: number;
      unreadCount: number;
      categories: string[];
      deliveryHistory: {
        id: number;
        notificationId: string;
        channel: string;
        provider: string;
        status: string;
        detail: string;
        attemptedAt: string;
      }[];
      externalChannels: Record<string, ExternalChannelInfo>;
    }>(`/api/command/notifications?${qs.toString()}`, token);
  },
  markRead: (token: string, id: string) =>
    req<{ notification: CommandNotification }>(`/api/command/notifications/${encodeURIComponent(id)}/read`, token, {
      method: 'POST',
    }),
  markUnread: (token: string, id: string) =>
    req<{ notification: CommandNotification }>(`/api/command/notifications/${encodeURIComponent(id)}/unread`, token, {
      method: 'POST',
    }),
  markAllRead: (token: string) =>
    req<{ ok: boolean; updatedCount: number }>('/api/command/notifications/mark-all-read', token, {
      method: 'POST',
    }),
  getPrefs: (token: string) =>
    req<{
      preferences: NotificationPrefs;
      allCategories: string[];
      externalChannels: Record<string, ExternalChannelInfo>;
    }>('/api/command/notifications/preferences', token),
  savePrefs: (token: string, prefs: Partial<NotificationPrefs>) =>
    req<{ preferences: NotificationPrefs }>('/api/command/notifications/preferences', token, {
      method: 'PUT',
      body: JSON.stringify(prefs),
    }),
  escalationRules: (token: string) =>
    req<{ rules: EscalationRule[] }>('/api/command/escalation-rules', token),
  evaluateEscalations: (token: string) =>
    req<{ escalatedCount: number }>('/api/command/escalations/evaluate', token, { method: 'POST' }),
  unifiedIncidents: (token: string) =>
    req<{ incidents: UnifiedIncident[]; total: number }>('/api/command/incidents/unified', token),
  assignIncident: (
    token: string,
    payload: {
      resourceType: UnifiedIncident['resourceType'];
      resourceId: string;
      assignedTo?: string | null;
      priority?: SeverityLevel;
      note?: string;
    }
  ) =>
    req<{ assignment: unknown }>('/api/command/assignments', token, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  mapResources: (token: string) =>
    req<{ located: MapResource[]; unlocated: MapResource[]; coordinatePolicy: string }>(
      '/api/command/map-resources',
      token
    ),
  cameraTrafficOverview: (token: string) =>
    req<{
      cameras: {
        id: string;
        name: string;
        zoneId: string | null;
        status: string;
        streamType: string;
        aiRunning: boolean;
        vehicleCount: number;
        densityLevel: string;
        privacyShieldActive: boolean;
      }[];
      intersections: {
        id?: string;
        intersectionId?: string;
        name?: string;
        densityLevel?: string;
        activePhase?: string;
        currentPhase?: string;
        controllerStatus?: string;
      }[];
      signalMode: string;
      privacyShieldActive: boolean;
    }>('/api/command/camera-traffic-overview', token),
  emergencyOverview: (token: string) =>
    req<{
      requests: {
        emergencyId: string;
        vehicleType?: string;
        status?: string;
        startLocation?: string;
        destination?: string;
        createdAt?: string;
      }[];
      corridors: { corridorId?: string; emergencyId?: string; status?: string }[];
      safetyNotice: string;
    }>('/api/command/emergency-overview', token),
  health: (token: string) =>
    req<{
      services: ServiceHealthItem[];
      externalChannels: Record<string, ExternalChannelInfo>;
    }>('/api/command/health', token),
  runHealthCheck: (token: string) =>
    req<{ services: ServiceHealthItem[]; checkedAt: string }>('/api/command/health/check', token, {
      method: 'POST',
    }),
  reports: (token: string, params?: { dateFrom?: string; dateTo?: string; category?: string }) => {
    const qs = new URLSearchParams();
    if (params?.dateFrom) qs.set('dateFrom', params.dateFrom);
    if (params?.dateTo) qs.set('dateTo', params.dateTo);
    if (params?.category && params.category !== 'ALL') qs.set('category', params.category);
    return req<CommandReport>(`/api/command/reports?${qs.toString()}`, token);
  },
  exportReportCsv: async (
    token: string,
    params?: { dateFrom?: string; dateTo?: string; category?: string }
  ) => {
    const qs = new URLSearchParams();
    if (params?.dateFrom) qs.set('dateFrom', params.dateFrom);
    if (params?.dateTo) qs.set('dateTo', params.dateTo);
    if (params?.category && params.category !== 'ALL') qs.set('category', params.category);
    const res = await fetch(`${API_BASE_URL}/api/command/reports/export.csv?${qs.toString()}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) throw new ApiError(`Export failed (HTTP ${res.status})`, res.status);
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'atlas_command_report.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  },
};
