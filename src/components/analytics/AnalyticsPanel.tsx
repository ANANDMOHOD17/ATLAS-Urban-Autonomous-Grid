import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Brain,
  Cpu,
  Download,
  GitBranch,
  Lightbulb,
  RefreshCw,
  ShieldAlert,
  TrendingUp,
  X,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { computeDayNightState } from '../../environment/dayNight/dayNightCycle';
import {
  AnalyticsPeriod,
  CongestionRiskResponse,
  DataReadinessResponse,
  EmergencyAnalyticsResponse,
  ForecastResponse,
  IncidentAnalyticsResponse,
  InsightsResponse,
  IntersectionAnalyticsResponse,
  MaintenanceAnalyticsResponse,
  ModelsFLAnalyticsResponse,
  PeakPatternsResponse,
  SecurityAnalyticsResponse,
  TrafficAnalyticsResponse,
  analyticsApi,
} from '../../services/analyticsApi';
import { AnalyticsTab, useAnalyticsStore } from '../../store/analyticsStore';
import { useCameraStore } from '../../store/cameraStore';
import { useEnvironmentStore } from '../../store/environmentStore';

const TABS: { id: AnalyticsTab; label: string; icon: React.ReactNode }[] = [
  { id: 'overview', label: 'Readiness & Overview', icon: <BarChart3 className="w-3.5 h-3.5" /> },
  { id: 'historical', label: 'Historical & Peaks', icon: <Activity className="w-3.5 h-3.5" /> },
  { id: 'forecast', label: 'Forecast & Risk', icon: <TrendingUp className="w-3.5 h-3.5" /> },
  { id: 'intersections', label: 'Intersections', icon: <GitBranch className="w-3.5 h-3.5" /> },
  { id: 'incidents', label: 'Incidents & Emerg.', icon: <AlertTriangle className="w-3.5 h-3.5" /> },
  { id: 'maintenance', label: 'Maintenance', icon: <Cpu className="w-3.5 h-3.5" /> },
  { id: 'models', label: 'AI Models & FL', icon: <Brain className="w-3.5 h-3.5" /> },
  { id: 'security', label: 'Security', icon: <ShieldAlert className="w-3.5 h-3.5" /> },
  { id: 'insights', label: 'AI Insights', icon: <Lightbulb className="w-3.5 h-3.5" /> },
];

const PERIODS: AnalyticsPeriod[] = ['24h', '7d', '30d', '90d'];

export const AnalyticsPanel: React.FC = () => {
  const panelOpen = useAnalyticsStore((s) => s.panelOpen);
  const setPanelOpen = useAnalyticsStore((s) => s.setPanelOpen);
  const activeTab = useAnalyticsStore((s) => s.activeTab);
  const setActiveTab = useAnalyticsStore((s) => s.setActiveTab);
  const period = useAnalyticsStore((s) => s.period);
  const setPeriod = useAnalyticsStore((s) => s.setPeriod);

  const token = useCameraStore((s) => s.token);
  const setAuthDialogOpen = useCameraStore((s) => s.setAuthDialogOpen);
  const cityTimeHours = useEnvironmentStore((s) => s.cityTimeHours);
  const isDay = computeDayNightState(cityTimeHours).isDay;

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [readiness, setReadiness] = useState<DataReadinessResponse | null>(null);
  const [traffic, setTraffic] = useState<TrafficAnalyticsResponse | null>(null);
  const [peaks, setPeaks] = useState<PeakPatternsResponse | null>(null);
  const [forecast, setForecast] = useState<ForecastResponse | null>(null);
  const [risk, setRisk] = useState<CongestionRiskResponse | null>(null);
  const [horizon, setHorizon] = useState<15 | 30 | 60>(30);
  const [method, setMethod] = useState<'EXP_SMOOTHING' | 'SMA' | 'NAIVE'>('EXP_SMOOTHING');
  const [inters, setInters] = useState<IntersectionAnalyticsResponse | null>(null);
  const [incs, setIncs] = useState<IncidentAnalyticsResponse | null>(null);
  const [emerg, setEmerg] = useState<EmergencyAnalyticsResponse | null>(null);
  const [maint, setMaint] = useState<MaintenanceAnalyticsResponse | null>(null);
  const [models, setModels] = useState<ModelsFLAnalyticsResponse | null>(null);
  const [sec, setSec] = useState<SecurityAnalyticsResponse | null>(null);
  const [insights, setInsights] = useState<InsightsResponse | null>(null);

  const loadTab = useCallback(
    async (tab: AnalyticsTab) => {
      if (!token) return;
      setLoading(true);
      setError(null);
      try {
        if (tab === 'overview') {
          const [rd, tr] = await Promise.all([
            analyticsApi.readiness(token),
            analyticsApi.traffic(token, period),
          ]);
          setReadiness(rd);
          setTraffic(tr);
        } else if (tab === 'historical') {
          const [tr, pk] = await Promise.all([
            analyticsApi.traffic(token, period),
            analyticsApi.peaks(token, period),
          ]);
          setTraffic(tr);
          setPeaks(pk);
        } else if (tab === 'forecast') {
          const [fc, rk] = await Promise.all([
            analyticsApi.forecast(token, horizon, method),
            analyticsApi.congestionRisk(token),
          ]);
          setForecast(fc);
          setRisk(rk);
        } else if (tab === 'intersections') {
          setInters(await analyticsApi.intersections(token, period));
        } else if (tab === 'incidents') {
          const [ic, em] = await Promise.all([
            analyticsApi.incidents(token, period),
            analyticsApi.emergency(token, period),
          ]);
          setIncs(ic);
          setEmerg(em);
        } else if (tab === 'maintenance') {
          setMaint(await analyticsApi.maintenance(token, period));
        } else if (tab === 'models') {
          setModels(await analyticsApi.models(token));
        } else if (tab === 'security') {
          setSec(await analyticsApi.security(token, period));
        } else if (tab === 'insights') {
          setInsights(await analyticsApi.insights(token, period));
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to load analytics.');
      } finally {
        setLoading(false);
      }
    },
    [token, period, horizon, method]
  );

  useEffect(() => {
    if (panelOpen && token) loadTab(activeTab);
  }, [panelOpen, token, activeTab, loadTab]);

  if (!panelOpen) return null;

  const surfaceCls = isDay ? 'ref-glass-day text-slate-900' : 'ref-glass-night text-slate-100';
  const cardCls = isDay ? 'bg-white/60 border-slate-900/10' : 'bg-slate-900/55 border-white/10';
  const inputCls = isDay ? 'bg-white/80 border-slate-900/15 text-slate-900' : 'bg-slate-900/80 border-white/15 text-white';

  return (
    <div className="pointer-events-auto fixed inset-x-3 top-16 bottom-3 z-50 flex items-center justify-center">
      <div className={`w-full max-w-6xl h-full max-h-[84vh] rounded-3xl shadow-2xl flex flex-col overflow-hidden ${surfaceCls}`}>
        {/* Header */}
        <div className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-2 border-b border-current/10">
          <div className="flex items-center gap-2.5">
            <BarChart3 className="w-5 h-5 text-[#2563eb]" />
            <div>
              <h2 className="text-sm font-bold tracking-wide">Advanced Analytics & Predictive Traffic Intelligence</h2>
              <p className="text-[10.5px] opacity-70">
                Phase 12 · Real SQL Aggregations · Honest Data Readiness · Explainable Forecasting
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {token && (
              <>
                <div className="flex items-center gap-1 bg-black/5 dark:bg-white/5 p-0.5 rounded-full">
                  {PERIODS.map((p) => (
                    <button
                      key={p}
                      onClick={() => setPeriod(p)}
                      className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                        period === p ? 'bg-[#2563eb] text-white' : 'opacity-75'
                      }`}
                    >
                      {p}
                    </button>
                  ))}
                </div>
                <button
                  onClick={() => analyticsApi.exportCsv(token, 'overall', period)}
                  className="h-8 px-2.5 rounded-full border border-current/15 text-[10.5px] font-semibold flex items-center gap-1 hover:bg-black/10"
                >
                  <Download className="w-3.5 h-3.5" /> CSV
                </button>
                <button
                  onClick={() => loadTab(activeTab)}
                  className="h-8 px-2.5 rounded-full border border-current/15 text-[10.5px] font-semibold flex items-center gap-1 hover:bg-black/10"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                </button>
              </>
            )}
            <button
              onClick={() => setPanelOpen(false)}
              aria-label="Close Analytics"
              className="w-8 h-8 rounded-full border border-current/15 flex items-center justify-center hover:bg-black/10"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {!token ? (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center gap-3">
            <ShieldAlert className="w-10 h-10 text-[#2563eb] opacity-85" />
            <h3 className="text-base font-bold">Authentication Required</h3>
            <p className="text-xs max-w-md opacity-80">Sign in to view RBAC-protected traffic analytics, forecasting, model metrics, and reports.</p>
            <button onClick={() => setAuthDialogOpen(true)} className="mt-2 h-9 px-5 rounded-full bg-[#2563eb] text-white text-xs font-semibold">
              Sign In
            </button>
          </div>
        ) : (
          <>
            <div className="px-4 py-2 flex items-center gap-1.5 overflow-x-auto border-b border-current/10 no-scrollbar">
              {TABS.map((t) => (
                <button
                  key={t.id}
                  onClick={() => setActiveTab(t.id)}
                  className={`px-3 py-1.5 rounded-full text-[11px] font-semibold flex items-center gap-1.5 whitespace-nowrap transition ${
                    activeTab === t.id ? 'bg-[#2563eb] text-white shadow-sm' : 'hover:bg-black/10 opacity-85'
                  }`}
                >
                  {t.icon}
                  {t.label}
                </button>
              ))}
            </div>

            {error && (
              <div className="mx-4 mt-3 px-3 py-2 rounded-xl bg-red-500/15 border border-red-500/35 text-red-700 dark:text-red-300 text-xs">
                {error}
              </div>
            )}

            <div className="flex-1 overflow-y-auto p-4 space-y-4">
              {/* TAB 1: READINESS & OVERVIEW */}
              {activeTab === 'overview' && (
                <>
                  {traffic && (
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                      <div className={`p-3 rounded-2xl border ${cardCls}`}><div className="text-[10px] opacity-70">Vehicle Crossings</div><div className="text-lg font-bold">{traffic.summary.totalCrossings}</div></div>
                      <div className={`p-3 rounded-2xl border ${cardCls}`}><div className="text-[10px] opacity-70">Unique Tracks</div><div className="text-lg font-bold">{traffic.summary.uniqueTrackedVehicles}</div></div>
                      <div className={`p-3 rounded-2xl border ${cardCls}`}><div className="text-[10px] opacity-70">Avg Density Score</div><div className="text-lg font-bold">{traffic.summary.avgDensityScore ?? 'N/A'}</div></div>
                      <div className={`p-3 rounded-2xl border ${cardCls}`}><div className="text-[10px] opacity-70">Density Samples</div><div className="text-lg font-bold">{traffic.summary.densitySamples}</div></div>
                    </div>
                  )}

                  {readiness && (
                    <div className={`p-3.5 rounded-2xl border ${cardCls}`}>
                      <div className="text-xs font-bold mb-2">Data Readiness Audit (Live SQLite Sources)</div>
                      {readiness.warnings.map((w) => (
                        <div key={w} className="mb-2 px-2.5 py-1.5 rounded-lg bg-amber-500/15 border border-amber-500/30 text-[11px]">{w}</div>
                      ))}
                      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-2 text-[11px]">
                        {readiness.sources.map((s) => (
                          <div key={s.table} className={`p-2 rounded-xl border ${cardCls} flex items-center justify-between`}>
                            <span className="font-mono text-[10px] truncate">{s.table}</span>
                            <span className={`font-bold text-[10px] ${s.readiness === 'READY' ? 'text-emerald-600' : s.readiness === 'LIMITED' ? 'text-amber-600' : 'opacity-50'}`}>
                              {s.rowCount} ({s.readiness})
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              )}

              {/* TAB 2: HISTORICAL & PEAKS */}
              {activeTab === 'historical' && traffic && (
                <div className="space-y-3">
                  {!traffic.hasData ? (
                    <div className={`p-6 rounded-2xl border text-center text-xs opacity-75 ${cardCls}`}>{traffic.note}</div>
                  ) : (
                    <div className="grid md:grid-cols-2 gap-3">
                      <div className={`p-3.5 rounded-2xl border ${cardCls}`}>
                        <div className="text-xs font-bold mb-2">Vehicle Category Distribution</div>
                        <div className="h-56">
                          <ResponsiveContainer width="100%" height="100%">
                            <BarChart data={traffic.byCategory}>
                              <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
                              <XAxis dataKey="category" tick={{ fontSize: 10 }} />
                              <YAxis tick={{ fontSize: 10 }} />
                              <Tooltip />
                              <Bar dataKey="count" fill="#2563eb" radius={[6, 6, 0, 0]} />
                            </BarChart>
                          </ResponsiveContainer>
                        </div>
                      </div>
                      <div className={`p-3.5 rounded-2xl border ${cardCls}`}>
                        <div className="text-xs font-bold mb-2">Density Trend</div>
                        <div className="h-56">
                          <ResponsiveContainer width="100%" height="100%">
                            <AreaChart data={traffic.densityTrend}>
                              <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
                              <XAxis dataKey="time" tick={{ fontSize: 9 }} />
                              <YAxis tick={{ fontSize: 10 }} />
                              <Tooltip />
                              <Area type="monotone" dataKey="avgDensity" stroke="#10b981" fill="#10b981" fillOpacity={0.2} />
                            </AreaChart>
                          </ResponsiveContainer>
                        </div>
                      </div>
                    </div>
                  )}
                  {peaks && (
                    <div className={`p-3.5 rounded-2xl border text-xs ${cardCls}`}>
                      <div className="font-bold mb-1">Peak-Hour Discovery</div>
                      {peaks.hasData ? (
                        <ul className="list-disc pl-4 space-y-1">{peaks.summaries.map((s) => <li key={s}>{s}</li>)}</ul>
                      ) : (
                        <p className="opacity-75">{peaks.note}</p>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* TAB 3: FORECAST & RISK */}
              {activeTab === 'forecast' && (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <select value={horizon} onChange={(e) => setHorizon(Number(e.target.value) as 15 | 30 | 60)} className={`h-8 px-2.5 rounded-xl border text-xs ${inputCls}`}>
                      <option value={15}>15 min horizon</option>
                      <option value={30}>30 min horizon</option>
                      <option value={60}>60 min horizon</option>
                    </select>
                    <select value={method} onChange={(e) => setMethod(e.target.value as 'EXP_SMOOTHING' | 'SMA' | 'NAIVE')} className={`h-8 px-2.5 rounded-xl border text-xs ${inputCls}`}>
                      <option value="EXP_SMOOTHING">Exponential Smoothing (SES)</option>
                      <option value="SMA">Simple Moving Average</option>
                      <option value="NAIVE">Naive Baseline</option>
                    </select>
                  </div>

                  {forecast && (
                    <div className={`p-3.5 rounded-2xl border text-xs space-y-2 ${cardCls}`}>
                      <div className="font-bold">Forecast Status: {forecast.status} ({forecast.classification})</div>
                      <p className="opacity-75">{forecast.note}</p>
                      {forecast.evaluation && (
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
                          <div className={`p-2 rounded-xl border ${cardCls}`}>MAE: <b>{forecast.evaluation.mae}</b></div>
                          <div className={`p-2 rounded-xl border ${cardCls}`}>RMSE: <b>{forecast.evaluation.rmse}</b></div>
                          <div className={`p-2 rounded-xl border ${cardCls}`}>MAPE: <b>{forecast.evaluation.mape ?? 'N/A'}%</b></div>
                          <div className={`p-2 rounded-xl border ${cardCls}`}>Beats Baseline: <b>{forecast.evaluation.beatsNaiveBaseline ? 'Yes' : 'No'}</b></div>
                        </div>
                      )}
                    </div>
                  )}

                  {risk && (
                    <div className={`p-3.5 rounded-2xl border ${cardCls}`}>
                      <div className="text-xs font-bold mb-1">Rule-Based Congestion Risk ({risk.classification})</div>
                      <p className="text-[10.5px] opacity-70 mb-2">{risk.note}</p>
                      <div className="grid sm:grid-cols-2 gap-2 text-xs">
                        {risk.items.map((r) => (
                          <div key={r.cameraId} className={`p-2.5 rounded-xl border ${cardCls}`}>
                            <div className="flex justify-between font-semibold"><span>{r.cameraName}</span><span>{r.riskLevel}</span></div>
                            <div className="text-[10.5px] opacity-75 mt-0.5">{r.contributingFactors.join(' ')}</div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* TAB 4: INTERSECTIONS */}
              {activeTab === 'intersections' && inters && (
                <div className="space-y-2">
                  <div className="text-[11px] opacity-75">{inters.note}</div>
                  <div className="grid sm:grid-cols-2 gap-2.5">
                    {inters.intersections.map((i) => (
                      <div key={i.intersectionId} className={`p-3.5 rounded-2xl border text-xs space-y-1 ${cardCls}`}>
                        <div className="font-bold">{i.name} ({i.intersectionId})</div>
                        <div className="opacity-75">Mode: {i.controllerMode} · Signal Events: {i.signalEvents} · Congestion: {i.congestionEvents} · Crossings: {i.zoneVehicleCrossings}</div>
                        <div className="text-[11px]">Recommendation: {i.recommendation}</div>
                        <div className="text-[10px] opacity-60">{i.safetyNote}</div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* TAB 5: INCIDENTS & EMERGENCY */}
              {activeTab === 'incidents' && (
                <div className="grid md:grid-cols-2 gap-3 text-xs">
                  {incs && (
                    <div className={`p-3.5 rounded-2xl border space-y-1.5 ${cardCls}`}>
                      <div className="font-bold">Accident & Anomaly Analytics</div>
                      <div>Total: {incs.totalIncidents} · Possible: {incs.possibleDetections} · Verified: {incs.verifiedIncidents} · False Positives: {incs.falsePositives}</div>
                      <div className="text-[10.5px] opacity-70">{incs.note}</div>
                    </div>
                  )}
                  {emerg && (
                    <div className={`p-3.5 rounded-2xl border space-y-1.5 ${cardCls}`}>
                      <div className="font-bold">Emergency Response Analytics</div>
                      <div>Requests: {emerg.totalRequests} · Green Corridors: {emerg.greenCorridorsCount} · Avg Verify: {emerg.avgVerificationSeconds ?? 'N/A'}s</div>
                      <div className="text-[10.5px] opacity-70">{emerg.note}</div>
                    </div>
                  )}
                </div>
              )}

              {/* TAB 6: MAINTENANCE */}
              {activeTab === 'maintenance' && maint && (
                <div className="space-y-3">
                  <div className={`p-3.5 rounded-2xl border ${cardCls}`}>
                    <div className="text-xs font-bold mb-2">Real Host CPU & RAM Utilization Trend (psutil)</div>
                    {maint.resourceTrend.length === 0 ? (
                      <div className="text-xs opacity-70 py-6 text-center">No device health samples recorded in this period.</div>
                    ) : (
                      <div className="h-60">
                        <ResponsiveContainer width="100%" height="100%">
                          <LineChart data={maint.resourceTrend}>
                            <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
                            <XAxis dataKey="time" tick={{ fontSize: 9 }} />
                            <YAxis domain={[0, 100]} tick={{ fontSize: 10 }} />
                            <Tooltip />
                            <Line type="monotone" dataKey="cpuPercent" stroke="#ef4444" name="CPU %" dot={false} />
                            <Line type="monotone" dataKey="ramPercent" stroke="#2563eb" name="RAM %" dot={false} />
                            <Line type="monotone" dataKey="diskPercent" stroke="#10b981" name="Disk %" dot={false} />
                          </LineChart>
                        </ResponsiveContainer>
                      </div>
                    )}
                    <div className="text-[10.5px] opacity-70 mt-2">{maint.note}</div>
                  </div>
                </div>
              )}

              {/* TAB 7: AI MODELS & FL */}
              {activeTab === 'models' && models && (
                <div className="space-y-3 text-xs">
                  <div className={`p-3.5 rounded-2xl border ${cardCls}`}>
                    <div className="font-bold mb-2">Federated Learning Summary</div>
                    <div>Clients: {models.flClientsActive}/{models.flClientsCount} active · Training Rounds: {models.flRoundsCount} · Registered Models: {models.flModels.length}</div>
                    <div className="text-[10.5px] opacity-70 mt-1">{models.note}</div>
                  </div>
                </div>
              )}

              {/* TAB 8: SECURITY */}
              {activeTab === 'security' && sec && (
                <div className={`p-3.5 rounded-2xl border text-xs space-y-2 ${cardCls}`}>
                  <div className="font-bold">Security Event Analytics (Total: {sec.totalEvents})</div>
                  {sec.byCategory.length === 0 ? (
                    <div className="opacity-70 py-4 text-center">No security events recorded in this period.</div>
                  ) : (
                    <div className="h-52">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={sec.byCategory}>
                          <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
                          <XAxis dataKey="category" tick={{ fontSize: 9 }} />
                          <YAxis tick={{ fontSize: 10 }} />
                          <Tooltip />
                          <Bar dataKey="count" fill="#ef4444" radius={[6, 6, 0, 0]} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  )}
                  <div className="text-[10.5px] opacity-70">{sec.note}</div>
                </div>
              )}

              {/* TAB 9: AI INSIGHTS */}
              {activeTab === 'insights' && insights && (
                <div className="space-y-2.5 text-xs">
                  <div className="p-3 rounded-xl border border-amber-500/40 bg-amber-500/10">{insights.disclaimer}</div>
                  {insights.insights.length === 0 ? (
                    <div className={`p-6 rounded-2xl border text-center opacity-70 ${cardCls}`}>Insufficient supporting records to generate cross-module insights.</div>
                  ) : insights.insights.map((ins) => (
                    <div key={ins.id} className={`p-3.5 rounded-2xl border space-y-1 ${cardCls}`}>
                      <div className="flex items-center justify-between">
                        <span className="font-bold">{ins.title}</span>
                        <span className="text-[10px] font-semibold opacity-75">Evidence: {ins.evidenceQuality}</span>
                      </div>
                      <div className="text-[11px] opacity-80">{ins.supportingData} — {ins.explanation}</div>
                      <div className="text-[10.5px] text-[#2563eb]">Suggested action: {ins.suggestedAction}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
};
