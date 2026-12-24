import { API_BASE_URL, ApiError } from './cameraApi';

export interface SecurityOverview {
  summary: {
    totalEvents: number;
    criticalEvents: number;
    highEvents: number;
    failedLogins: number;
    accountLockouts: number;
    unauthorizedAttempts: number;
    rateLimitViolations: number;
    activeAlerts: number;
  };
  users: { total: number; active: number; inactive: number; mfaEnabled: number; locked: number };
  devices: { total: number; active: number; revoked: number };
  bySeverity: Record<string, number>;
  byCategory: Record<string, number>;
  auditIntegrity: { valid: boolean; checkedCount: number; brokenAtId: number | null; note?: string; reason?: string };
  events: SecurityEventItem[];
  timestamp: string;
}

export interface SecurityEventItem {
  id: string;
  timestamp: string;
  category: string;
  severity: string;
  actor: string;
  resource: string;
  requestId: string;
  description: string;
  source: string;
  status: string;
  assignedTo: string | null;
  notes: string | null;
}

export interface AuditChainEntry {
  id: number;
  timestamp: string;
  actor: string;
  role: string;
  action: string;
  resource: string;
  resourceId: string;
  result: string;
  requestId: string;
  sourceIp: string;
  detail: string;
  prevHash: string;
  entryHash: string;
}

export interface SecurityUserRow {
  username: string;
  displayName: string;
  role: string;
  createdAt: string;
  active: boolean;
  failedAttempts: number;
  lockedUntil: string | null;
  mfaEnabled: boolean;
  passwordChangedAt: string | null;
}

export interface SessionRow {
  jti: string;
  sessionRef: string;
  username: string;
  role: string;
  createdAt: string;
  lastSeenAt: string;
  expiresAt: number;
  userAgent: string;
  sourceIp: string;
  revoked: boolean;
  isCurrent: boolean;
}

export interface SecurityConfig {
  maxLoginAttempts: number;
  lockoutMinutes: number;
  sessionTimeoutMin: number;
  rateLimitPerMin: number;
  loginRateLimitPerMin: number;
  auditRetentionDays: number;
  requireMfaAdmin: boolean;
  updatedAt?: string | null;
}

export interface AssessmentFinding {
  id: string;
  issue: string;
  severity: string;
  affected: string;
  fix: string;
  status: string;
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

export const securityApi = {
  getOverview: (token: string) => req<SecurityOverview>('/api/security/overview', token),
  getReport: (token: string) => req<{ generatedAt: string; findings: AssessmentFinding[] }>('/api/security/report', token),
  listUsers: (token: string) => req<{ users: SecurityUserRow[] }>('/api/security/users', token),
  createUser: (token: string, payload: { username: string; displayName: string; role: string; password: string }) =>
    req<{ user: SecurityUserRow }>('/api/security/users', token, { method: 'POST', body: JSON.stringify(payload) }),
  updateUser: (token: string, username: string, payload: { role?: string; active?: boolean; unlockAccount?: boolean }) =>
    req<{ user: SecurityUserRow }>(`/api/security/users/${encodeURIComponent(username)}`, token, { method: 'PUT', body: JSON.stringify(payload) }),
  changePassword: (token: string, currentPassword: string, newPassword: string) =>
    req<{ ok: boolean; revokedOtherSessions: number }>('/api/security/users/change-password', token, { method: 'POST', body: JSON.stringify({ currentPassword, newPassword }) }),
  listRoles: (token: string) => req<{ roles: Array<{ roleName: string; description: string; permissions: string[]; isSystem: boolean }>; allPermissions: string[] }>('/api/security/roles', token),

  mfaStatus: (token: string) => req<{ mfaEnabled: boolean; recoveryCodesRemaining: number }>('/api/security/mfa/status', token),
  mfaSetup: (token: string) => req<{ otpauthUri: string; setupKeyOnce: string; note: string }>('/api/security/mfa/setup', token, { method: 'POST' }),
  mfaEnable: (token: string, code: string) => req<{ mfaEnabled: boolean; recoveryCodesOnce: string[] }>('/api/security/mfa/enable', token, { method: 'POST', body: JSON.stringify({ code }) }),
  mfaDisable: (token: string, currentPassword: string) => req<{ mfaEnabled: boolean }>('/api/security/mfa/disable', token, { method: 'POST', body: JSON.stringify({ currentPassword }) }),

  listSessions: (token: string) => req<{ sessions: SessionRow[] }>('/api/security/sessions', token),
  revokeSession: (token: string, jti: string) => req<{ ok: boolean }>(`/api/security/sessions/${encodeURIComponent(jti)}/revoke`, token, { method: 'POST' }),
  revokeOthers: (token: string) => req<{ ok: boolean; revokedCount: number }>('/api/security/sessions/revoke-others', token, { method: 'POST' }),

  updateEvent: (token: string, id: string, status: string, notes = '') =>
    req<{ event: SecurityEventItem }>(`/api/security/events/${encodeURIComponent(id)}/update`, token, { method: 'POST', body: JSON.stringify({ status, notes }) }),

  listAudit: (token: string, search = '', result = 'ALL', limit = 80, offset = 0) => {
    const qs = new URLSearchParams({ search, result, limit: String(limit), offset: String(offset) });
    return req<{ total: number; entries: AuditChainEntry[] }>(`/api/security/audit?${qs.toString()}`, token);
  },
  verifyAudit: (token: string) => req<{ valid: boolean; checkedCount: number; brokenAtId: number | null; note?: string; reason?: string }>('/api/security/audit/verify', token),
  exportAuditCsv: async (token: string): Promise<void> => {
    const res = await fetch(`${API_BASE_URL}/api/security/audit/export.csv`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) throw new ApiError('Unable to export audit CSV.', res.status);
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'atlas_audit_report.csv';
    a.click();
    URL.revokeObjectURL(url);
  },

  getConfig: (token: string) => req<{ config: SecurityConfig }>('/api/security/config', token),
  saveConfig: (token: string, cfg: Omit<SecurityConfig, 'updatedAt'>) =>
    req<{ config: SecurityConfig }>('/api/security/config', token, { method: 'PUT', body: JSON.stringify(cfg) }),
};
