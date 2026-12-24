import { API_BASE_URL, ApiError } from './cameraApi';

export type AnalyticsPeriod = '24h' | '7d' | '30d' | '90d';

export interface DataReadinessResponse {
  sources: {
    table: string;
    rowCount: number;
    earliest: string | null;
    latest: string | null;
    readiness: 'READY' | 'LIMITED' | 'EMPTY' | 'ERROR';
  }[];
  warnings: string[];
  supportedVehicleCategories: string[];
  forecastMinSamples: number;
  generatedAt: string;
}

export interface TrafficAnalyticsResponse {
  classification: string;
  period: string;
  dateFrom: string;
  dateTo: string;
  hasData: boolean;
  summary: {
    totalCrossings: number;
    uniqueTrackedVehicles: number;
    densitySamples: number;
    avgVehicleCount: number | null;
    minVehicleCount: number | null;
    maxVehicleCount: number | null;
    avgDensityScore: number | null;
    inCount: number;
    outCount: number;
  };
  byCategory: { category: string; count: number }[];
  byDirection: Record<string, number>;
  byCamera: { cameraId: string; count: number }[];
  byZone: { zoneId: string; count: number }[];
  congestionFrequency: Record<string, number>;
  hourlyVolume: { hour: string; count: number }[];
  dailyVolume: { date: string; count: number }[];
  densityTrend: { time: string; avgVehicles: number; avgDensity: number }[];
  note: string | null;
}

export interface PeakPatternsResponse {
  hasData: boolean;
  peakHour: { hour: string; count: number } | null;
  lowHour: { hour: string; count: number } | null;
  hourlyRanked: { hour: string; count: number }[];
  weekdayDistribution: { day: string; count: number }[];
  summaries: string[];
  note: string | null;
}

export interface ForecastResponse {
  status: 'OK' | 'INSUFFICIENT_DATA';
  classification: string;
  cameraId: string;
  horizonMinutes: number;
  method: string;
  sampleCount: number;
  minRequired?: number;
  dataFrom?: string;
  dataTo?: string;
  evaluation: {
    trainSamples: number;
    testSamples: number;
    mae: number | null;
    rmse: number | null;
    mape: number | null;
    naiveBaselineMae: number | null;
    beatsNaiveBaseline: boolean;
    validationType: string;
  } | null;
  predictions: {
    stepMinutes: number;
    targetTime: string;
    predictedVehicleCount: number;
    predictedDensityScore: number;
  }[];
  note: string;
}

export interface CongestionRiskResponse {
  classification: string;
  items: {
    cameraId: string;
    cameraName: string;
    zoneId: string | null;
    currentCondition: string;
    riskLevel: string;
    horizonMinutes: number;
    contributingFactors: string[];
    dataTimestamp: string | null;
    method: string;
  }[];
  note: string;
}

export interface IntersectionAnalyticsResponse {
  intersections: {
    intersectionId: string;
    name: string;
    zoneId: string | null;
    controllerMode: string;
    signalEvents: number;
    congestionEvents: number;
    zoneVehicleCrossings: number;
    recommendation: string;
    safetyNote: string;
  }[];
  note: string;
}

export interface IncidentAnalyticsResponse {
  totalIncidents: number;
  possibleDetections: number;
  verifiedIncidents: number;
  falsePositives: number;
  byCategoryStatus: { category: string; status: string; count: number }[];
  byCamera: { cameraId: string; count: number }[];
  note: string;
}

export interface EmergencyAnalyticsResponse {
  totalRequests: number;
  byStatus: Record<string, number>;
  greenCorridorsCount: number;
  avgVerificationSeconds: number | null;
  note: string;
}

export interface MaintenanceAnalyticsResponse {
  resourceTrend: { time: string; cpuPercent: number | null; ramPercent: number | null; diskPercent: number | null }[];
  deviceSummaries: {
    deviceId: string;
    samples: number;
    avgCpu: number | null;
    maxCpu: number | null;
    avgRam: number | null;
    avgDisk: number | null;
  }[];
  alertsBySeverityCategory: { severity: string; category: string; count: number }[];
  note: string;
}

export interface ModelsFLAnalyticsResponse {
  flModels: {
    version: string;
    modelName: string;
    trainingRound: number;
    accuracy: number | null;
    macroPrecision: number | null;
    macroRecall: number | null;
    macroF1: number | null;
    evalSamples: number;
    inferenceLatencyMs: number | null;
    deploymentStatus: string;
  }[];
  flRoundsCount: number;
  flClientsCount: number;
  flClientsActive: number;
  forecastModels: {
    modelId: string;
    cameraId: string;
    method: string;
    horizonMinutes: number;
    mae: number | null;
    rmse: number | null;
    beatsBaseline: boolean;
    status: string;
    trainedAt: string;
  }[];
  note: string;
}

export interface SecurityAnalyticsResponse {
  totalEvents: number;
  byCategory: { category: string; count: number }[];
  bySeverity: Record<string, number>;
  dailyTrend: { date: string; count: number }[];
  note: string;
}

export interface InsightsResponse {
  insights: {
    id: string;
    title: string;
    modules: string[];
    evidenceQuality: string;
    observationPeriod: string;
    supportingData: string;
    explanation: string;
    suggestedAction: string;
  }[];
  disclaimer: string;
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

export const analyticsApi = {
  readiness: (token: string) => req<DataReadinessResponse>('/api/analytics/readiness', token),
  traffic: (token: string, period: AnalyticsPeriod) =>
    req<TrafficAnalyticsResponse>(`/api/analytics/traffic?period=${period}`, token),
  peaks: (token: string, period: AnalyticsPeriod) =>
    req<PeakPatternsResponse>(`/api/analytics/peaks?period=${period}`, token),
  forecast: (token: string, horizonMinutes: number, method: string) =>
    req<ForecastResponse>(`/api/analytics/forecast?horizonMinutes=${horizonMinutes}&method=${method}`, token),
  trainForecast: (token: string, horizonMinutes: 15 | 30 | 60, method: 'SMA' | 'EXP_SMOOTHING' | 'NAIVE') =>
    req<ForecastResponse>('/api/analytics/forecast/train', token, {
      method: 'POST',
      body: JSON.stringify({ cameraId: 'ALL', horizonMinutes, method, persistModel: true }),
    }),
  congestionRisk: (token: string) => req<CongestionRiskResponse>('/api/analytics/congestion-risk', token),
  intersections: (token: string, period: AnalyticsPeriod) =>
    req<IntersectionAnalyticsResponse>(`/api/analytics/intersections?period=${period}`, token),
  incidents: (token: string, period: AnalyticsPeriod) =>
    req<IncidentAnalyticsResponse>(`/api/analytics/incidents?period=${period}`, token),
  emergency: (token: string, period: AnalyticsPeriod) =>
    req<EmergencyAnalyticsResponse>(`/api/analytics/emergency?period=${period}`, token),
  maintenance: (token: string, period: AnalyticsPeriod) =>
    req<MaintenanceAnalyticsResponse>(`/api/analytics/maintenance?period=${period}`, token),
  models: (token: string) => req<ModelsFLAnalyticsResponse>('/api/analytics/models', token),
  security: (token: string, period: AnalyticsPeriod) =>
    req<SecurityAnalyticsResponse>(`/api/analytics/security?period=${period}`, token),
  insights: (token: string, period: AnalyticsPeriod) =>
    req<InsightsResponse>(`/api/analytics/insights?period=${period}`, token),
  exportCsv: async (token: string, reportType: string, period: AnalyticsPeriod) => {
    const res = await fetch(
      `${API_BASE_URL}/api/analytics/reports/export.csv?reportType=${encodeURIComponent(reportType)}&period=${period}`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    if (!res.ok) throw new ApiError(`Export failed (HTTP ${res.status})`, res.status);
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `atlas_analytics_${reportType}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  },
};
