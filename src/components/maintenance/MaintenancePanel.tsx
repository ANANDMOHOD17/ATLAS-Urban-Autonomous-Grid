import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Cpu,
  HardDrive,
  LogIn,
  RefreshCw,
  Save,
  Settings2,
  Wifi,
  WifiOff,
  Wrench,
  X,
} from 'lucide-react';
import { MaintenanceConfig, maintenanceApi } from '../../services/maintenanceApi';
import { useCameraStore } from '../../store/cameraStore';
import { MaintenanceTab, useMaintenanceStore } from '../../store/maintenanceStore';
import { useEnvironmentStore } from '../../store/environmentStore';
import { computeDayNightState } from '../../environment/dayNight/dayNightCycle';

const RISK_BADGE: Record<string, string> = {
  LOW: 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border-emerald-500/40',
  MEDIUM: 'bg-amber-500/20 text-amber-800 dark:text-amber-300 border-amber-500/40',
  HIGH: 'bg-orange-500/20 text-orange-800 dark:text-orange-300 border-orange-500/40',
  CRITICAL: 'bg-red-500/20 text-red-700 dark:text-red-300 border-red-500/40',
};

const CAM_HEALTH_BADGE: Record<string, string> = {
  Healthy: 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border-emerald-500/40',
  Warning: 'bg-amber-500/20 text-amber-800 dark:text-amber-300 border-amber-500/40',
  Critical: 'bg-red-500/20 text-red-700 dark:text-red-300 border-red-500/40',
  Offline: 'bg-slate-500/20 text-slate-700 dark:text-slate-300 border-slate-500/35',
};

export const MaintenancePanel: React.FC = () => {
  const panelOpen = useMaintenanceStore((s) => s.panelOpen);
  const setPanelOpen = useMaintenanceStore((s) => s.setPanelOpen);
  const activeTab = useMaintenanceStore((s) => s.activeTab);
  const setActiveTab = useMaintenanceStore((s) => s.setActiveTab);
  const overview = useMaintenanceStore((s) => s.overview);
  const wsConnected = useMaintenanceStore((s) => s.wsConnected);
  const setOverview = useMaintenanceStore((s) => s.setOverview);
  const setWsConnected = useMaintenanceStore((s) => s.setWsConnected);
  const error = useMaintenanceStore((s) => s.error);
  const setError = useMaintenanceStore((s) => s.setError);
  const notice = useMaintenanceStore((s) => s.notice);
  const setNotice = useMaintenanceStore((s) => s.setNotice);
  const fetchOverview = useMaintenanceStore((s) => s.fetchOverview);

  const token = useCameraStore((s) => s.token);
  const user = useCameraStore((s) => s.user);
  const setAuthDialogOpen = useCameraStore((s) => s.setAuthDialogOpen);

  const cityTimeHours = useEnvironmentStore((s) => s.cityTimeHours);
  const isDay = computeDayNightState(cityTimeHours).isDay;

  const [cfgDraft, setCfgDraft] = useState<MaintenanceConfig | null>(null);
  const isAdmin = user?.role === 'admin';
  const canOperate = user?.role === 'admin' || user?.role === 'operator';

  useEffect(() => {
    if (!panelOpen || !token || !user) return;
    fetchOverview(token);

    let closed = false;
    let ws: WebSocket | null = null;
    try {
      ws = new WebSocket(maintenanceApi.buildWsUrl(token));
      ws.onopen = () => !closed && setWsConnected(true);
      ws.onmessage = (ev) => {
        if (closed) return;
        try {
          setOverview(JSON.parse(ev.data));
        } catch {
          // ignore
        }
      };
      ws.onclose = () => !closed && setWsConnected(false);
      ws.onerror = () => !closed && setWsConnected(false);
    } catch {
      setWsConnected(false);
    }
    return () => {
      closed = true;
      setWsConnected(false);
      if (ws && ws.readyState < 2) ws.close();
    };
  }, [panelOpen, token, user, fetchOverview, setOverview, setWsConnected]);

  useEffect(() => {
    if (panelOpen && activeTab === 'config' && overview?.config) {
      setCfgDraft({ ...overview.config });
    }
  }, [panelOpen, activeTab, overview?.config]);

  if (!panelOpen) return null;

  const cardBg = isDay ? 'bg-white/52 border-slate-900/12' : 'bg-slate-900/58 border-white/12';
  const inputCls = `h-8 px-2.5 rounded-xl text-xs border outline-none focus:ring-2 focus:ring-[#2563eb] ${
    isDay ? 'bg-white/80 border-slate-900/15 text-slate-900' : 'bg-slate-900/80 border-white/15 text-white'
  }`;

  const h = overview?.host;
  const hist = overview?.history || [];
  const openAlerts = (overview?.alerts || []).filter((a) => a.status !== 'RESOLVED').length;

  const fmtUptime = (sec: number | null | undefined) => {
    if (sec === null || sec === undefined) return 'Not Available';
    const hrs = Math.floor(sec / 3600);
    const mins = Math.floor((sec % 3600) / 60);
    return `${hrs}h ${mins}m`;
  };

  const renderTrendSvg = (label: string, color: string, getter: (row: { cpuPercent: number | null; ramPercent: number | null; diskPercent: number | null }) => number | null) => {
    const pts = hist.map((r) => getter(r)).filter((v): v is number => v !== null);
    return (
      <div className={`p-4 rounded-2xl border ${cardBg}`}>
        <div className="flex justify-between text-xs font-bold mb-2">
          <span>{label}</span>
          <span className="font-mono">{pts.length ? `${pts[pts.length - 1]}%` : 'N/A'}</span>
        </div>
        {pts.length >= 2 ? (
          <svg viewBox="0 0 320 96" className="w-full h-24 overflow-visible">
            <polyline
              fill="none"
              stroke={color}
              strokeWidth="2.3"
              points={pts.map((v, i) => `${((i / Math.max(1, pts.length - 1)) * 316 + 2).toFixed(1)},${(90 - (Math.min(100, Math.max(0, v)) / 100) * 82).toFixed(1)}`).join(' ')}
            />
          </svg>
        ) : (
          <div className="h-24 flex items-center justify-center text-[11px] opacity-65">
            Collecting real samples ({pts.length}/2 needed)…
          </div>
        )}
      </div>
    );
  };

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      className="pointer-events-auto fixed inset-0 z-[62] flex items-center justify-center p-3 sm:p-5 bg-slate-950/50 backdrop-blur-sm"
    >
      <div
        className={`w-full max-w-6xl max-h-[92vh] rounded-3xl flex flex-col overflow-hidden shadow-2xl ${
          isDay ? 'ref-glass-day' : 'ref-glass-night'
        }`}
      >
        {/* Header */}
        <div className="px-5 py-3 flex flex-wrap items-center justify-between gap-2.5 border-b border-current/10 shrink-0">
          <div className="flex items-center gap-2.5">
            <Wrench className="w-5 h-5 text-emerald-500" />
            <div>
              <h2 className="text-sm font-bold leading-tight">
                Predictive Maintenance & Edge Device Health (Phase 9)
              </h2>
              <p className="text-[10.5px] opacity-70">
                Real psutil Host Metrics · Camera & FL Health · Heuristic Rule-Based Risk Estimates
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {overview && (
              <span className={`px-2.5 py-1 rounded-full font-mono text-[10px] font-bold border ${RISK_BADGE[overview.risk.riskLevel]}`}>
                RISK: {overview.risk.riskLevel}
              </span>
            )}
            {user && (
              <span
                className={`px-2.5 py-1 rounded-full font-mono text-[10px] font-semibold border flex items-center gap-1 ${
                  wsConnected
                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/35'
                    : 'bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-500/35'
                }`}
              >
                {wsConnected ? <Wifi className="w-3 h-3" /> : <WifiOff className="w-3 h-3" />}
                {wsConnected ? 'WS LIVE' : 'HTTP'}
              </span>
            )}
            {canOperate && token && (
              <button
                onClick={async () => {
                  const data = await maintenanceApi.collectNow(token);
                  setOverview(data);
                  setNotice('Collected fresh real device health snapshot.');
                }}
                className="w-8 h-8 rounded-full border border-current/15 flex items-center justify-center hover:bg-black/10"
                title="Collect Snapshot Now"
              >
                <RefreshCw className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              onClick={() => setPanelOpen(false)}
              aria-label="Close Health Panel"
              className="w-8 h-8 rounded-full border border-current/20 flex items-center justify-center hover:bg-black/10"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Tabs */}
        {user && (
          <div className="px-5 py-2 border-b border-current/10 flex flex-wrap gap-1.5 shrink-0">
            {([
              { id: 'overview' as MaintenanceTab, label: 'Health Overview & Risks', icon: Cpu },
              { id: 'trends' as MaintenanceTab, label: 'Trends & History', icon: Activity },
              { id: 'alerts' as MaintenanceTab, label: `Maintenance Alerts (${openAlerts})`, icon: AlertTriangle },
              { id: 'config' as MaintenanceTab, label: 'Thresholds & Audit', icon: Settings2 },
            ]).map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                onClick={() => setActiveTab(id)}
                className={`px-3 py-1.5 rounded-full text-xs font-semibold flex items-center gap-1.5 transition ${
                  activeTab === id ? 'bg-emerald-600 text-white' : `${cardBg} opacity-80 hover:opacity-100`
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {label}
              </button>
            ))}
          </div>
        )}

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {!user ? (
            <div className={`rounded-2xl border p-8 text-center space-y-3 ${cardBg}`}>
              <HardDrive className="w-8 h-8 mx-auto text-emerald-500 opacity-80" />
              <h3 className="text-sm font-bold">Sign In Required for Device Health Monitoring</h3>
              <p className="text-xs opacity-75 max-w-md mx-auto">
                Host diagnostics, risk assessments, and maintenance alerts require server-side authentication.
              </p>
              <button onClick={() => setAuthDialogOpen(true)} className="px-4 py-2 rounded-full bg-[#2563eb] text-white text-xs font-semibold inline-flex items-center gap-1.5">
                <LogIn className="w-3.5 h-3.5" />
                Sign In
              </button>
            </div>
          ) : (
            <>
              {error && (
                <div className="px-3.5 py-2 rounded-xl bg-red-500/15 border border-red-500/35 text-red-800 dark:text-red-200 text-xs flex justify-between">
                  <span>{error}</span>
                  <button onClick={() => setError(null)}><X className="w-3.5 h-3.5" /></button>
                </div>
              )}
              {notice && (
                <div className="px-3.5 py-2 rounded-xl bg-emerald-500/15 border border-emerald-500/35 text-emerald-800 dark:text-emerald-200 text-xs flex justify-between">
                  <span className="flex items-center gap-1.5"><CheckCircle2 className="w-3.5 h-3.5" />{notice}</span>
                  <button onClick={() => setNotice(null)}><X className="w-3.5 h-3.5" /></button>
                </div>
              )}

              {/* TAB 1: OVERVIEW */}
              {activeTab === 'overview' && overview && h && (
                <div className="space-y-4">
                  {/* Real Host Metrics */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
                    {[
                      { l: 'CPU Usage', v: h.cpuPercent !== null ? `${h.cpuPercent}%` : 'Not Available' },
                      { l: 'RAM Usage', v: h.ramPercent !== null ? `${h.ramPercent}%` : 'Not Available' },
                      { l: 'Disk Used', v: h.diskPercent !== null ? `${h.diskPercent}%` : 'Not Available' },
                      { l: 'Disk Free', v: h.diskFreeGb !== null ? `${h.diskFreeGb} GB` : 'Not Available' },
                      { l: 'Uptime', v: fmtUptime(h.uptimeSec) },
                      { l: 'CPU Temp', v: h.cpuTempC !== null ? `${h.cpuTempC}°C` : 'Not Available' },
                      { l: 'GPU Util', v: h.gpuUtil !== null ? `${h.gpuUtil}%` : 'Not Available' },
                    ].map((k) => (
                      <div key={k.l} className={`p-2.5 rounded-2xl border ${cardBg}`}>
                        <div className="text-[9.5px] opacity-70">{k.l}</div>
                        <div className="text-sm font-bold font-mono">{k.v}</div>
                      </div>
                    ))}
                  </div>

                  {/* Risk Assessment + Recommendations */}
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
                    <div className={`p-4 rounded-2xl border space-y-2 ${cardBg}`}>
                      <div className="flex items-center justify-between">
                        <span className="font-bold">Heuristic Device Risk Assessment ({overview.risk.deviceId})</span>
                        <span className={`px-2 py-0.5 rounded-full font-mono text-[10px] font-bold border ${RISK_BADGE[overview.risk.riskLevel]}`}>
                          {overview.risk.riskLevel} (score {overview.risk.riskScore})
                        </span>
                      </div>
                      <div className="text-[10px] opacity-70">{overview.risk.methodDisclosure}</div>
                      {overview.risk.warningSigns.length === 0 ? (
                        <div className="text-emerald-700 dark:text-emerald-300 text-[11px] font-semibold py-2">
                          ✓ No active risk warning signs detected on local host.
                        </div>
                      ) : (
                        <ul className="space-y-1 text-[11px]">
                          {overview.risk.warningSigns.map((w, i) => (
                            <li key={i}>⚠ {w}</li>
                          ))}
                        </ul>
                      )}
                      {overview.risk.recommendations.length > 0 && (
                        <div className="pt-2 border-t border-current/10 space-y-1">
                          <div className="font-bold text-[10.5px] uppercase opacity-75">Recommended Actions</div>
                          {overview.risk.recommendations.map((rec, idx) => (
                            <div key={idx} className="text-[10.5px]">
                              <strong>[{rec.priority}] {rec.issue}:</strong> {rec.action}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Camera & FL Health */}
                    <div className={`p-4 rounded-2xl border space-y-2.5 overflow-x-auto ${cardBg}`}>
                      <div className="flex justify-between items-center">
                        <span className="font-bold">Camera Health</span>
                        <span className="font-mono text-[10px] opacity-75">
                          FL Global: {overview.flHealth.deployedVersion} ({overview.flHealth.activeClients}/{overview.flHealth.totalClients} online)
                        </span>
                      </div>
                      <table className="w-full text-left text-[10.5px] font-mono">
                        <thead>
                          <tr className="border-b border-current/10 opacity-70">
                            <th className="py-1">Camera</th>
                            <th className="py-1">Health</th>
                            <th className="py-1">Reason</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-current/10">
                          {overview.cameraHealth.map((c) => (
                            <tr key={c.cameraId}>
                              <td className="py-1.5 font-bold">{c.cameraId}</td>
                              <td className="py-1.5">
                                <span className={`px-2 py-0.5 rounded-full text-[9px] font-bold border ${CAM_HEALTH_BADGE[c.health]}`}>
                                  {c.health}
                                </span>
                              </td>
                              <td className="py-1.5 font-sans opacity-80">{c.reason}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 2: TRENDS */}
              {activeTab === 'trends' && (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  {renderTrendSvg('CPU Usage (%)', '#2563eb', (r) => r.cpuPercent)}
                  {renderTrendSvg('RAM Usage (%)', '#f59e0b', (r) => r.ramPercent)}
                  {renderTrendSvg('Disk Usage (%)', '#10b981', (r) => r.diskPercent)}
                </div>
              )}

              {/* TAB 3: ALERTS */}
              {activeTab === 'alerts' && overview && (
                <div className={`rounded-2xl border overflow-x-auto ${cardBg}`}>
                  <table className="w-full text-left text-[11px] min-w-[700px]">
                    <thead>
                      <tr className="border-b border-current/10 text-[9.5px] uppercase opacity-70">
                        <th className="py-2 px-3">ID / Time</th>
                        <th className="py-2 px-3">Severity</th>
                        <th className="py-2 px-3">Device / Issue</th>
                        <th className="py-2 px-3">Status</th>
                        <th className="py-2 px-3 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-current/10">
                      {overview.alerts.length === 0 ? (
                        <tr><td colSpan={5} className="py-8 text-center opacity-65">No maintenance alerts generated yet.</td></tr>
                      ) : (
                        overview.alerts.map((a) => (
                          <tr key={a.id}>
                            <td className="py-2 px-3 font-mono text-[10px]">{a.id} · {new Date(a.timestamp).toLocaleTimeString()}</td>
                            <td className="py-2 px-3">
                              <span className={`px-2 py-0.5 rounded-full font-mono text-[9px] font-bold border ${RISK_BADGE[a.severity]}`}>
                                {a.severity}
                              </span>
                            </td>
                            <td className="py-2 px-3">
                              <div className="font-bold">{a.title} ({a.deviceId})</div>
                              <div className="text-[10px] opacity-75">{a.detail} — {a.recommendedAction}</div>
                            </td>
                            <td className="py-2 px-3 font-mono text-[10px]">{a.status}</td>
                            <td className="py-2 px-3 text-right">
                              {canOperate && token && (
                                <div className="inline-flex gap-1">
                                  {a.status === 'OPEN' && (
                                    <button
                                      onClick={async () => {
                                        await maintenanceApi.ackAlert(token, a.id);
                                        await fetchOverview(token);
                                      }}
                                      className="px-2.5 py-1 rounded-full border border-current/20 text-[10px] font-semibold"
                                    >
                                      Ack
                                    </button>
                                  )}
                                  {a.status !== 'RESOLVED' && (
                                    <button
                                      onClick={async () => {
                                        await maintenanceApi.resolveAlert(token, a.id);
                                        await fetchOverview(token);
                                      }}
                                      className="px-2.5 py-1 rounded-full bg-emerald-600 text-white text-[10px] font-semibold"
                                    >
                                      Resolve
                                    </button>
                                  )}
                                </div>
                              )}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              )}

              {/* TAB 4: CONFIG & AUDIT */}
              {activeTab === 'config' && overview && (
                <div className="space-y-4 text-xs">
                  {cfgDraft && (
                    <div className={`p-4 rounded-2xl border space-y-3 ${cardBg}`}>
                      <div className="font-bold">Alert Thresholds (Admin Only)</div>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                        {([
                          ['intervalSec', 'Interval (s)'],
                          ['cpuWarn', 'CPU Warn (%)'],
                          ['ramWarn', 'RAM Warn (%)'],
                          ['ramCrit', 'RAM Crit (%)'],
                          ['diskWarn', 'Disk Warn (%)'],
                          ['latencyWarnMs', 'Latency Warn (ms)'],
                          ['heartbeatTimeoutSec', 'Heartbeat Timeout (s)'],
                          ['cooldownSec', 'Cooldown (s)'],
                        ] as const).map(([key, lbl]) => (
                          <div key={key}>
                            <label className="block text-[9.5px] uppercase opacity-75 mb-1">{lbl}</label>
                            <input
                              type="number"
                              disabled={!isAdmin}
                              value={cfgDraft[key]}
                              onChange={(e) => setCfgDraft({ ...cfgDraft, [key]: Number(e.target.value) })}
                              className={`${inputCls} w-full font-mono`}
                            />
                          </div>
                        ))}
                      </div>
                      {isAdmin && token && (
                        <button
                          onClick={async () => {
                            await maintenanceApi.saveConfig(token, cfgDraft);
                            setNotice('Saved predictive maintenance thresholds.');
                            await fetchOverview(token);
                          }}
                          className="px-4 py-2 rounded-full bg-[#2563eb] text-white font-semibold inline-flex items-center gap-1.5"
                        >
                          <Save className="w-3.5 h-3.5" />
                          Save Thresholds
                        </button>
                      )}
                    </div>
                  )}

                  <div className={`p-4 rounded-2xl border overflow-x-auto ${cardBg}`}>
                    <div className="font-bold mb-2">Maintenance Audit Log ({overview.audit.length})</div>
                    <table className="w-full text-left text-[10px] font-mono">
                      <thead>
                        <tr className="border-b border-current/10 opacity-70">
                          <th className="py-1 px-2">Time</th>
                          <th className="py-1 px-2">Event</th>
                          <th className="py-1 px-2">Target</th>
                          <th className="py-1 px-2">Detail</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-current/10">
                        {overview.audit.length === 0 ? (
                          <tr><td colSpan={4} className="py-6 text-center opacity-65 font-sans">No maintenance audit events yet.</td></tr>
                        ) : (
                          overview.audit.map((a) => (
                            <tr key={a.id}>
                              <td className="py-1.5 px-2 opacity-75">{new Date(a.timestamp).toLocaleTimeString()}</td>
                              <td className="py-1.5 px-2 font-bold">{a.eventType}</td>
                              <td className="py-1.5 px-2">{a.targetId || '—'}</td>
                              <td className="py-1.5 px-2 font-sans">{a.actor} ({a.role}) — {a.detail}</td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
};
