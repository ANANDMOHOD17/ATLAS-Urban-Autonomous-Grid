import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  FileText,
  LogIn,
  Save,
  Settings2,
  ShieldCheck,
  Siren,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import {
  IncidentCategory,
  IncidentStatus,
  Phase7Config,
  anomalyApi,
} from '../../services/anomalyApi';
import { useCameraStore } from '../../store/cameraStore';
import { AnomalyTab, useAnomalyStore } from '../../store/anomalyStore';
import { useEnvironmentStore } from '../../store/environmentStore';
import { computeDayNightState } from '../../environment/dayNight/dayNightCycle';

const CAT_LABELS: Record<IncidentCategory, string> = {
  possible_accident: 'Possible Accident',
  stationary_vehicle: 'Stationary Vehicle',
  wrong_way_driving: 'Wrong-Way Driving',
  road_blockage: 'Road Blockage',
  abnormal_congestion: 'Abnormal Congestion',
  unusual_traffic_movement: 'Unusual Movement',
};

const STATUS_BADGE: Record<IncidentStatus, string> = {
  DETECTED: 'bg-amber-500/20 text-amber-800 dark:text-amber-300 border-amber-500/40',
  PENDING_VERIFICATION: 'bg-amber-500/20 text-amber-800 dark:text-amber-300 border-amber-500/40',
  VERIFIED: 'bg-red-500/20 text-red-700 dark:text-red-300 border-red-500/40',
  FALSE_POSITIVE: 'bg-slate-500/20 text-slate-700 dark:text-slate-300 border-slate-500/35',
  ESCALATED: 'bg-purple-500/20 text-purple-800 dark:text-purple-300 border-purple-500/40',
  RESOLVED: 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border-emerald-500/40',
};

export const IncidentsPanel: React.FC = () => {
  const panelOpen = useAnomalyStore((s) => s.panelOpen);
  const setPanelOpen = useAnomalyStore((s) => s.setPanelOpen);
  const activeTab = useAnomalyStore((s) => s.activeTab);
  const setActiveTab = useAnomalyStore((s) => s.setActiveTab);
  const selectedIncidentId = useAnomalyStore((s) => s.selectedIncidentId);
  const setSelectedIncidentId = useAnomalyStore((s) => s.setSelectedIncidentId);
  const overview = useAnomalyStore((s) => s.overview);
  const wsConnected = useAnomalyStore((s) => s.wsConnected);
  const setOverview = useAnomalyStore((s) => s.setOverview);
  const setWsConnected = useAnomalyStore((s) => s.setWsConnected);
  const error = useAnomalyStore((s) => s.error);
  const setError = useAnomalyStore((s) => s.setError);
  const notice = useAnomalyStore((s) => s.notice);
  const setNotice = useAnomalyStore((s) => s.setNotice);
  const fetchOverview = useAnomalyStore((s) => s.fetchOverview);

  const token = useCameraStore((s) => s.token);
  const user = useCameraStore((s) => s.user);
  const setAuthDialogOpen = useCameraStore((s) => s.setAuthDialogOpen);

  const cityTimeHours = useEnvironmentStore((s) => s.cityTimeHours);
  const isDay = computeDayNightState(cityTimeHours).isDay;

  const [evidenceUrl, setEvidenceUrl] = useState<string | null>(null);
  const [notes, setNotes] = useState('');
  const [cfgCam, setCfgCam] = useState('SAMPLE-TEST-01');
  const [cfg, setCfg] = useState<Phase7Config | null>(null);

  const canOperate = user?.role === 'admin' || user?.role === 'operator';

  useEffect(() => {
    if (!panelOpen || !token || !user) return;
    fetchOverview(token);

    let closed = false;
    let ws: WebSocket | null = null;
    try {
      ws = new WebSocket(anomalyApi.buildWsUrl(token));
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

  const selected = overview?.incidents.find((i) => i.id === selectedIncidentId) || overview?.incidents[0] || null;

  useEffect(() => {
    let urlToRevoke: string | null = null;
    setEvidenceUrl(null);
    if (!panelOpen || activeTab !== 'review' || !token || !selected || selected.evidenceStatus !== 'ANONYMIZED') {
      return;
    }
    anomalyApi
      .fetchEvidenceBlobUrl(token, selected.id)
      .then((url) => {
        urlToRevoke = url;
        setEvidenceUrl(url);
      })
      .catch(() => setEvidenceUrl(null));
    return () => {
      if (urlToRevoke) URL.revokeObjectURL(urlToRevoke);
    };
  }, [panelOpen, activeTab, token, selected?.id, selected?.evidenceStatus]);

  useEffect(() => {
    if (panelOpen && activeTab === 'config' && token && user) {
      anomalyApi.getConfig(token, cfgCam).then((r) => setCfg(r.config)).catch(() => {});
    }
  }, [panelOpen, activeTab, token, user, cfgCam]);

  if (!panelOpen) return null;

  const cardBg = isDay ? 'bg-white/52 border-slate-900/12' : 'bg-slate-900/58 border-white/12';
  const inputCls = `h-8 px-2.5 rounded-xl text-xs border outline-none focus:ring-2 focus:ring-[#2563eb] ${
    isDay ? 'bg-white/80 border-slate-900/15 text-slate-900' : 'bg-slate-900/80 border-white/15 text-white'
  }`;

  const runAction = async (fn: () => Promise<string>) => {
    setError(null);
    setNotice(null);
    try {
      const msg = await fn();
      setNotice(msg);
      if (token) await fetchOverview(token);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed.');
    }
  };

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      className="pointer-events-auto fixed inset-0 z-[60] flex items-center justify-center p-3 sm:p-5 bg-slate-950/50 backdrop-blur-sm"
    >
      <div
        className={`w-full max-w-6xl max-h-[92vh] rounded-3xl flex flex-col overflow-hidden shadow-2xl ${
          isDay ? 'ref-glass-day' : 'ref-glass-night'
        }`}
      >
        {/* Header */}
        <div className="px-5 py-3 flex flex-wrap items-center justify-between gap-2.5 border-b border-current/10 shrink-0">
          <div className="flex items-center gap-2.5">
            <AlertTriangle className="w-5 h-5 text-amber-500" />
            <div>
              <h2 className="text-sm font-bold leading-tight">
                Accident & Traffic Anomaly Detection (Phase 7)
              </h2>
              <p className="text-[10.5px] opacity-70">
                Heuristic Trajectory & Density Engine · Privacy-Protected Evidence · Phase 5/6 Coordination
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className="px-2.5 py-1 rounded-full font-mono text-[10px] font-bold bg-amber-500/20 border border-amber-500/40 text-amber-800 dark:text-amber-200">
              HEURISTIC DETECTOR
            </span>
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
            <button
              onClick={() => setPanelOpen(false)}
              aria-label="Close Incidents Panel"
              className="w-8 h-8 rounded-full border border-current/20 flex items-center justify-center hover:bg-black/10"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Tabs */}
        {user && (
          <div className="px-5 py-2 border-b border-current/10 flex flex-wrap items-center gap-1.5 shrink-0">
            {([
              { id: 'dashboard' as AnomalyTab, label: 'Incident Dashboard', icon: AlertTriangle },
              { id: 'review' as AnomalyTab, label: 'Review & Evidence', icon: Eye },
              { id: 'config' as AnomalyTab, label: 'Detection Config', icon: Settings2 },
              { id: 'audit' as AnomalyTab, label: 'Audit & Evidence Logs', icon: FileText },
            ]).map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                onClick={() => setActiveTab(id)}
                className={`px-3 py-1.5 rounded-full text-xs font-semibold flex items-center gap-1.5 transition ${
                  activeTab === id ? 'bg-amber-600 text-white' : `${cardBg} opacity-80 hover:opacity-100`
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
              <AlertTriangle className="w-8 h-8 mx-auto text-amber-500 opacity-85" />
              <h3 className="text-sm font-bold">Sign In Required for Incident Management</h3>
              <p className="text-xs opacity-75 max-w-md mx-auto">
                Incident verification, anonymized evidence access, and escalation require server-side authentication.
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

              {/* TAB 1: DASHBOARD */}
              {activeTab === 'dashboard' && overview && (
                <div className="space-y-4">
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
                    {[
                      { l: 'Total Detected', v: overview.summary.total },
                      { l: 'Pending Verify', v: overview.summary.pendingVerification },
                      { l: 'Verified', v: overview.summary.verified },
                      { l: 'False Positives', v: overview.summary.falsePositives },
                      { l: 'Escalated', v: overview.summary.escalated },
                      { l: 'Resolved', v: overview.summary.resolved },
                    ].map((k) => (
                      <div key={k.l} className={`p-3 rounded-2xl border ${cardBg}`}>
                        <div className="text-[10px] opacity-70">{k.l}</div>
                        <div className="text-xl font-bold">{k.v}</div>
                      </div>
                    ))}
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                    <div className={`p-4 rounded-2xl border space-y-2 ${cardBg}`}>
                      <div className="text-xs font-bold">Category Distribution</div>
                      {(Object.keys(CAT_LABELS) as IncidentCategory[]).map((cat) => {
                        const c = overview.byCategory[cat] || 0;
                        const maxC = Math.max(1, overview.summary.total);
                        return (
                          <div key={cat} className="space-y-0.5 text-[10.5px] font-mono">
                            <div className="flex justify-between">
                              <span>{CAT_LABELS[cat]}</span>
                              <span>{c}</span>
                            </div>
                            <div className="h-1.5 rounded-full bg-black/10 dark:bg-white/10 overflow-hidden">
                              <div className="h-full bg-amber-500" style={{ width: `${(c / maxC) * 100}%` }} />
                            </div>
                          </div>
                        );
                      })}
                      <p className="text-[9.5px] opacity-65 pt-2">{overview.methodDisclosure}</p>
                    </div>

                    <div className={`lg:col-span-2 p-4 rounded-2xl border overflow-x-auto ${cardBg}`}>
                      <div className="text-xs font-bold mb-2">Recent Incidents</div>
                      <table className="w-full text-left border-collapse min-w-[540px] text-[11px]">
                        <thead>
                          <tr className="border-b border-current/10 text-[9.5px] uppercase opacity-70">
                            <th className="py-1.5 px-2">ID / Camera</th>
                            <th className="py-1.5 px-2">Category</th>
                            <th className="py-1.5 px-2">Severity</th>
                            <th className="py-1.5 px-2">Status</th>
                            <th className="py-1.5 px-2 text-right">Review</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-current/10">
                          {overview.incidents.length === 0 ? (
                            <tr>
                              <td colSpan={5} className="py-8 text-center opacity-65">
                                No traffic anomalies or incidents recorded yet.
                              </td>
                            </tr>
                          ) : (
                            overview.incidents.slice(0, 15).map((inc) => (
                              <tr key={inc.id}>
                                <td className="py-2 px-2 font-mono font-bold">
                                  {inc.id} · {inc.cameraId}
                                </td>
                                <td className="py-2 px-2">{CAT_LABELS[inc.category]}</td>
                                <td className="py-2 px-2 font-mono text-[10px] font-bold">{inc.severity}</td>
                                <td className="py-2 px-2">
                                  <span className={`px-2 py-0.5 rounded-full font-mono text-[9px] font-bold border ${STATUS_BADGE[inc.status]}`}>
                                    {inc.status}
                                  </span>
                                </td>
                                <td className="py-2 px-2 text-right">
                                  <button
                                    onClick={() => {
                                      setSelectedIncidentId(inc.id);
                                      setActiveTab('review');
                                    }}
                                    className="px-2.5 py-1 rounded-full bg-[#2563eb] text-white text-[10px] font-semibold"
                                  >
                                    Inspect
                                  </button>
                                </td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 2: REVIEW & PRIVACY-PROTECTED EVIDENCE */}
              {activeTab === 'review' && (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
                  <div className="space-y-2">
                    <div className="font-bold">Privacy-Protected Evidence</div>
                    <div className="rounded-2xl overflow-hidden aspect-video bg-[#080f1d] border border-white/10 flex items-center justify-center">
                      {evidenceUrl ? (
                        <img src={evidenceUrl} alt="Anonymized incident evidence" className="w-full h-full object-contain bg-black" />
                      ) : (
                        <div className="text-center text-slate-300/80 p-5 text-[11px] space-y-1">
                          <ShieldCheck className="w-6 h-6 mx-auto opacity-65" />
                          <div>
                            {selected?.evidenceStatus === 'BLOCKED_FAILSAFE'
                              ? 'Evidence blocked by Privacy Shield fail-safe (raw frame withheld).'
                              : 'No anonymized evidence frame stored for this incident.'}
                          </div>
                        </div>
                      )}
                    </div>
                    <div className="text-[10px] opacity-70">
                      Every evidence view is authenticated and logged in the audit trail. No raw footage or plate OCR is exposed.
                    </div>
                  </div>

                  {selected ? (
                    <div className={`p-4 rounded-2xl border space-y-3 ${cardBg}`}>
                      <div className="flex justify-between items-center">
                        <span className="font-mono font-bold text-sm">{selected.id} · {CAT_LABELS[selected.category]}</span>
                        <span className={`px-2 py-0.5 rounded-full font-mono text-[9.5px] font-bold border ${STATUS_BADGE[selected.status]}`}>
                          {selected.status}
                        </span>
                      </div>
                      <div className="text-[11px] opacity-85">{selected.summary}</div>
                      <div className="font-mono text-[10px] opacity-70">
                        Camera: {selected.cameraId} · Method: {selected.detectionMethod} · Evidence: {selected.evidenceStatus}
                      </div>
                      <div className="p-2.5 rounded-xl bg-black/5 dark:bg-white/5 text-[10.5px]">
                        <strong>Recommended Action:</strong> {selected.recommendedAction}
                      </div>

                      {canOperate && token && (
                        <>
                          <input
                            value={notes}
                            onChange={(e) => setNotes(e.target.value)}
                            placeholder="Operator review notes..."
                            className={`${inputCls} w-full`}
                          />
                          <div className="flex flex-wrap gap-1.5">
                            <button onClick={() => runAction(async () => { await anomalyApi.action(token, selected.id, 'verify', notes); return `${selected.id} verified.`; })} className="px-3 py-1.5 rounded-full bg-emerald-600 text-white font-semibold">Verify</button>
                            <button onClick={() => runAction(async () => { await anomalyApi.action(token, selected.id, 'false-positive', notes); return `${selected.id} marked False Positive.`; })} className="px-3 py-1.5 rounded-full border border-current/20 font-semibold">False Positive</button>
                            <button onClick={() => runAction(async () => { const r = await anomalyApi.action(token, selected.id, 'escalate', notes); return r.trafficRecommendation || `${selected.id} escalated.`; })} className="px-3 py-1.5 rounded-full bg-purple-600 text-white font-semibold">Escalate</button>
                            <button onClick={() => runAction(async () => { await anomalyApi.action(token, selected.id, 'resolve', notes); return `${selected.id} resolved.`; })} className="px-3 py-1.5 rounded-full bg-[#2563eb] text-white font-semibold">Resolve</button>
                            {(selected.status === 'VERIFIED' || selected.status === 'ESCALATED') && !selected.linkedEmergencyId && (
                              <button
                                onClick={() => runAction(async () => {
                                  const r = await anomalyApi.initiateEmergency(token, selected.id, {
                                    vehicleCategory: 'ambulance',
                                    vehicleLabel: `AMB-${selected.id}`,
                                    startNode: 'J4',
                                    destinationNode: 'HOSP',
                                  });
                                  return `Initiated Phase 6 emergency request ${r.emergencyRequest.id} (PENDING_VERIFICATION).`;
                                })}
                                className="px-3 py-1.5 rounded-full bg-red-600 text-white font-semibold inline-flex items-center gap-1"
                              >
                                <Siren className="w-3.5 h-3.5" />
                                Request Emergency
                              </button>
                            )}
                          </div>
                        </>
                      )}
                    </div>
                  ) : (
                    <div className={`p-8 rounded-2xl border text-center opacity-70 ${cardBg}`}>
                      Select an incident from the Dashboard tab to review evidence.
                    </div>
                  )}
                </div>
              )}

              {/* TAB 3: DETECTION CONFIG */}
              {activeTab === 'config' && (
                <div className={`rounded-2xl border p-5 space-y-4 text-xs ${cardBg}`}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold">Per-Camera Heuristic Anomaly Thresholds</span>
                    <input value={cfgCam} onChange={(e) => setCfgCam(e.target.value)} className={`${inputCls} font-mono`} />
                  </div>
                  {cfg && (
                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                      <div>
                        <label className="block text-[9.5px] uppercase opacity-75 mb-1">Allowed Lane Dir</label>
                        <select
                          value={cfg.allowedDirection || ''}
                          onChange={(e) => setCfg({ ...cfg, allowedDirection: (e.target.value || null) as Phase7Config['allowedDirection'] })}
                          className={`${inputCls} w-full`}
                        >
                          <option value="">Unconfigured (off)</option>
                          <option value="down">Down</option>
                          <option value="up">Up</option>
                          <option value="right">Right</option>
                          <option value="left">Left</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-[9.5px] uppercase opacity-75 mb-1">Stationary (s)</label>
                        <input type="number" value={cfg.stationarySeconds} onChange={(e) => setCfg({ ...cfg, stationarySeconds: Number(e.target.value) })} className={`${inputCls} w-full font-mono`} />
                      </div>
                      <div>
                        <label className="block text-[9.5px] uppercase opacity-75 mb-1">Blockage (s)</label>
                        <input type="number" value={cfg.blockageSeconds} onChange={(e) => setCfg({ ...cfg, blockageSeconds: Number(e.target.value) })} className={`${inputCls} w-full font-mono`} />
                      </div>
                      <div>
                        <label className="block text-[9.5px] uppercase opacity-75 mb-1">Congestion (veh)</label>
                        <input type="number" value={cfg.congestionThreshold} onChange={(e) => setCfg({ ...cfg, congestionThreshold: Number(e.target.value) })} className={`${inputCls} w-full font-mono`} />
                      </div>
                      <div>
                        <label className="block text-[9.5px] uppercase opacity-75 mb-1">Cooldown (s)</label>
                        <input type="number" value={cfg.cooldownSeconds} onChange={(e) => setCfg({ ...cfg, cooldownSeconds: Number(e.target.value) })} className={`${inputCls} w-full font-mono`} />
                      </div>
                    </div>
                  )}
                  {canOperate && token && cfg && (
                    <button
                      onClick={() => runAction(async () => {
                        await anomalyApi.saveConfig(token, cfgCam, {
                          allowedDirection: cfg.allowedDirection,
                          stationarySeconds: cfg.stationarySeconds,
                          blockageSeconds: cfg.blockageSeconds,
                          congestionThreshold: cfg.congestionThreshold,
                          cooldownSeconds: cfg.cooldownSeconds,
                        });
                        return `Saved Phase 7 thresholds for ${cfgCam}.`;
                      })}
                      className="px-4 py-2 rounded-full bg-[#2563eb] text-white font-semibold inline-flex items-center gap-1.5"
                    >
                      <Save className="w-3.5 h-3.5" />
                      Save Config
                    </button>
                  )}
                </div>
              )}

              {/* TAB 4: AUDIT */}
              {activeTab === 'audit' && overview && (
                <div className={`rounded-2xl border overflow-x-auto ${cardBg}`}>
                  <table className="w-full text-left border-collapse min-w-[680px] text-[10.5px]">
                    <thead>
                      <tr className="border-b border-current/10 text-[9.5px] uppercase opacity-70">
                        <th className="py-2 px-3">Time</th>
                        <th className="py-2 px-3">Incident</th>
                        <th className="py-2 px-3">Event</th>
                        <th className="py-2 px-3">Actor / Detail</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-current/10 font-mono">
                      {overview.recentAudit.length === 0 ? (
                        <tr><td colSpan={4} className="py-8 text-center opacity-65 font-sans">No incident audit events recorded yet.</td></tr>
                      ) : (
                        overview.recentAudit.map((ev) => (
                          <tr key={ev.id}>
                            <td className="py-2 px-3 opacity-80">{new Date(ev.timestamp).toLocaleTimeString()}</td>
                            <td className="py-2 px-3 font-bold">{ev.incidentId}</td>
                            <td className="py-2 px-3">{ev.eventType}</td>
                            <td className="py-2 px-3 font-sans">{ev.actor} ({ev.role}) — {ev.detail}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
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
