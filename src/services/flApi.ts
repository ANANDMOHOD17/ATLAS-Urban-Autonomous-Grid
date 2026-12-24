import { API_BASE_URL, ApiError } from './cameraApi';

export interface FLEdgeClient {
  id: string;
  name: string;
  zoneId: string | null;
  hardwareInfo: string;
  status: string;
  active: boolean;
  participating: boolean;
  isTestClient: boolean;
  currentModelVersion: string;
  lastSyncAt: string | null;
  localTrainStatus: string;
  createdAt: string;
  updatedAt: string;
}

export interface FLModelRecord {
  version: string;
  modelName: string;
  architecture: string;
  trainingRound: number;
  evalStatus: string;
  accuracy: number | null;
  macroPrecision: number | null;
  macroRecall: number | null;
  macroF1: number | null;
  evalSamples: number;
  inferenceLatencyMs: number | null;
  deploymentStatus: 'CANDIDATE' | 'APPROVED' | 'DEPLOYED' | 'ROLLED_BACK' | 'ARCHIVED';
  previousStableVersion: string | null;
  approvedBy: string | null;
  createdAt: string;
  deployedAt: string | null;
}

export interface FLRoundRecord {
  roundNumber: number;
  modelBaseVersion: string;
  newModelVersion: string | null;
  status: string;
  aggregationMethod: string;
  acceptedClients: number;
  rejectedClients: number;
  epsilonSpent: number;
  epsilonCumulative: number;
  epsilonBudget: number;
  clipNorm: number;
  noiseSigma: number;
  elapsedMs: number;
  summary: {
    clients?: Array<{ clientId: string; samples?: number; encryptedBytes?: number; status: string; reason?: string }>;
    evaluation?: { accuracy: number; macroF1: number };
    datasetType?: string;
  };
  createdAt: string;
}

export interface FLAuditItem {
  id: number;
  timestamp: string;
  eventType: string;
  actor: string;
  role: string;
  targetId: string | null;
  detail: string;
}

export interface FLOverview {
  aggregationMethod: string;
  methodDisclosure: string;
  summary: {
    totalClients: number;
    activeClients: number;
    offlineClients: number;
    deployedVersion: string;
    latestRound: number;
    successfulRounds: number;
    failedRounds: number;
    epsilonCumulative: number;
    epsilonBudget: number;
    clipNorm: number;
    noiseSigma: number;
  };
  clients: FLEdgeClient[];
  models: FLModelRecord[];
  rounds: FLRoundRecord[];
  audit: FLAuditItem[];
  privacyGuarantees: {
    rawVideoUploaded: boolean;
    authenticatedClientTokensHashed: boolean;
    differentialPrivacyImplemented: boolean;
    encryptionCipher: string;
    replayAndDuplicateSafeguards: boolean;
    autoDeployBlocked: boolean;
    secAggImplemented: boolean;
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

export const flApi = {
  getOverview: (token: string) => req<FLOverview>('/api/fl/overview', token),

  registerClient: (
    token: string,
    payload: { id: string; name: string; zoneId: string | null; hardwareInfo: string; isTestClient: boolean }
  ) =>
    req<{ client: FLEdgeClient; clientApiKeyOnce: string }>('/api/fl/clients', token, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateClient: (token: string, id: string, payload: { active?: boolean; participating?: boolean; status?: string }) =>
    req<{ client: FLEdgeClient }>(`/api/fl/clients/${encodeURIComponent(id)}`, token, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  deleteClient: (token: string, id: string) =>
    req<{ ok: boolean }>(`/api/fl/clients/${encodeURIComponent(id)}`, token, { method: 'DELETE' }),

  runRound: (token: string) => req<{ round: FLRoundRecord; candidateModel: FLModelRecord }>('/api/fl/rounds/run', token, { method: 'POST' }),

  approveModel: (token: string, version: string) =>
    req<{ model: FLModelRecord }>(`/api/fl/models/${encodeURIComponent(version)}/approve`, token, { method: 'POST' }),

  deployModel: (token: string, version: string) =>
    req<{ model: FLModelRecord }>(`/api/fl/models/${encodeURIComponent(version)}/deploy`, token, { method: 'POST' }),

  rollbackModel: (token: string) =>
    req<{ rolledBackFrom: string; restoredVersion: string; model: FLModelRecord }>('/api/fl/models/rollback', token, { method: 'POST' }),
};
