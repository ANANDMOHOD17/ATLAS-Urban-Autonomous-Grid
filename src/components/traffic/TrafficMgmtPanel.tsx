import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  CheckCircle2,
  GitBranch,
  History,
  LogIn,
  Save,
  Settings2,
  ShieldCheck,
  Siren,
  TrendingUp,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import {
  DirKey,
  LampColor,
  SignalConfig,
  TrafficDensityLvl,
  trafficMgmtApi,
} from '../../services/trafficMgmtApi';
import { useCameraStore } from '../../store/cameraStore';
import { TrafficMgmtTab, useTrafficMgmtStore } from '../../store/trafficMgmtStore';
import { useEnvironmentStore } from '../../store/environmentStore';
import { computeDayNightState } from '../../environment/dayNight/dayNightCycle';

const LAMP_CLS: Record<LampColor, string> = {
  GREEN: 'bg-emerald-500 shadow-[0_0_12px_rgba(16,185,129,0.7)]',
  YELLOW: 'bg-amber-400 shadow-[0_0_12px_rgba(251,191,36,0.7)]',
  RED: 'bg-red-500 shadow-[0_0_10px_rgba(239,68,68,0.55)]',
};

const DENSITY_CLS: Record<TrafficDensityLvl, string> = {
  UNKNOWN: 'bg-slate-500/20 text-slate-700 dark:text-slate-300 border-slate-500/35',
  LOW: 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border-emerald-500/40',
  MEDIUM: 'bg-amber-500/20 text-amber-800 dark:text-amber-300 border-amber-500/40',
  HIGH: 'bg-orange-500/20 text-orange-800 dark:text-orange-300 border-orange-500/40',
  CRITICAL: 'bg-red-500/20 text-red-700 dark:text-red-300 border-red-500/40',
};

export const TrafficMgmtPanel: React.FC = () => {
  const panelOpen = useTrafficMgmtStore((s) => s.panelOpen);
  const setPanelOpen = useTrafficMgmtStore((s) => s.setPanelOpen);
  const activeTab = useTrafficMgmtStore((s) => s.activeTab);
  const setActiveTab = useTrafficMgmtStore((s) => s.setActiveTab);
  const selectedId = useTrafficMgmtStore((s) => s.selectedId);
  const setSelectedId = useTrafficMgmtStore((s) => s.setSelectedId);
  const overview = useTrafficMgmtStore((s) => s.overview);
  const wsConnected = useTrafficMgmtStore((s) => s.wsConnected);
  const setOverview = useTrafficMgmtStore((s) => s.setOverview);
  const setWsConnected = useTrafficMgmtStore((s) => s.setWsConnected);
  const error = useTrafficMgmtStore((s) => s.error);
  const setError = useTrafficMgmtStore((s) => s.setError);
  const notice = useTrafficMgmtStore((s) => s.notice);
  const setNotice = useTrafficMgmtStore((s) => s.setNotice);

  const fetchOverview = useTrafficMgmtStore((s) => s.fetchOverview);
  const overrideAxis = useTrafficMgmtStore((s) => s.overrideAxis);
  const requestEmergency = useTrafficMgmtStore((s) => s.requestEmergency);
  const approveEmergency = useTrafficMgmtStore((s) => s.approveEmergency);
  const ackAlert = useTrafficMgmtStore((s) => s.ackAlert);

  const token = useCameraStore((s) => s.token);
  const user = useCameraStore((s) => s.user);
  const cameras = useCameraStore((s) => s.cameras);
  const setAuthDialogOpen = useCameraStore((s) => s.setAuthDialogOpen);
  const refreshCameras = useCameraStore((s) => s.refreshAll);

  const cityTimeHours = useEnvironmentStore((s) => s.cityTimeHours);
  const isDay = computeDayNightState(cityTimeHours).isDay;

  const [emAxis, setEmAxis] = useState<'NS' | 'EW'>('NS');
  const [emRef, setEmRef] = useState('AMB-108');
  const [cfgDraft, setCfgDraft] = useState<SignalConfig | null>(null);
  const [dirMapDraft, setDirMapDraft] = useState<Record<DirKey, string>>({ N: '', S: '', E: '', W: '' });
  const [cfgSaving, setCfgSaving] = useState(false);

  const isAdmin = user?.role === 'admin';
  const canOperate = user?.role === 'admin' || user?.role === 'operator';

  // Live WebSocket stream for 1s signal countdowns & adaptive recommendations
  useEffect(() => {
    if (!panelOpen || !token || !user) return;
    fetchOverview(token);
    refreshCameras();

    let closed = false;
    let ws: WebSocket | null = null;
    try {
      ws = new WebSocket(trafficMgmtApi.buildWsUrl(token));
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
  }, [panelOpen, token, user, fetchOverview, refreshCameras, setOverview, setWsConnected]);

  const current = overview?.intersections.find((i) => i.id === selectedId) || overview?.intersections[0] || null;

  useEffect(() => {
    if (activeTab === 'config' && current) {
      setCfgDraft({ ...current.config });
      setDirMapDraft({
        N: current.directions.N.cameraId || '',
        S: current.directions.S.cameraId || '',
        E: current.directions.E.cameraId || '',
        W: current.directions.W.cameraId || '',
      });
    }
  }, [activeTab, current?.id]);

  if (!panelOpen) return null;

  const cardBg = isDay ? 'bg-white/52 border-slate-900/12' : 'bg-slate-900/58 border-white/12';
  const inputCls = `h-8 px-2.5 rounded-xl text-xs border outline-none focus:ring-2 focus:ring-[#2563eb] ${
    isDay ? 'bg-white/80 border-slate-900/15 text-slate-900' : 'bg-slate-900/80 border-white/15 text-white'
  }`;

  const saveConfig = async () => {
    if (!token || !current || !cfgDraft) return;
    setCfgSaving(true);
    setError(null);
    setNotice(null);
    try {
      await trafficMgmtApi.upsertIntersection(token, {
        id: current.id,
        name: current.name,
        zoneId: current.zoneId,
        location: current.location,
        config: cfgDraft,
        directions: (['N', 'S', 'E', 'W'] as DirKey[]).map((d) => ({
          direction: d,
          cameraId: dirMapDraft[d] || null,
          priorityWeight: current.directions[d].priorityWeight,
          lanes: current.directions[d].lanes,
        })),
      });
      setNotice(`Saved ${current.id} signal constraints & camera mappings.`);
      await fetchOverview(token);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save intersection config.');
    } finally {
      setCfgSaving(false);
    }
  };

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      className="pointer-events-auto fixed inset-0 z-[58] flex items-center justify-center p-3 sm:p-5 bg-slate-950/50 backdrop-blur-sm"
    >
      <div
        className={`w-full max-w-6xl max-h-[92vh] rounded-3xl flex flex-col overflow-hidden shadow-2xl ${
          isDay ? 'ref-glass-day' : 'ref-glass-night'
        }`}
      >
        {/* Header */}
        <div className="px-5 py-3 flex flex-wrap items-center justify-between gap-2.5 border-b border-current/10 shrink-0">
          <div className="flex items-center gap-2.5">
            <GitBranch className="w-5 h-5 text-[#2563eb]" />
            <div>
              <h2 className="text-sm font-bold leading-tight">
                Intelligent Traffic Management & Adaptive Signal Control (Phase 5)
              </h2>
              <p className="text-[10.5px] opacity-70">
                Explainable Rule-Based Optimizer · Conflict-Free FSM · Real Phase 3 Data (UNKNOWN when absent)
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className="px-2.5 py-1 rounded-full font-mono text-[10px] font-bold bg-amber-500/20 border border-amber-500/40 text-amber-800 dark:text-amber-200">
              SIMULATION MODE · NO HARDWARE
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
              aria-label="Close Traffic Control"
              className="w-8 h-8 rounded-full border border-current/20 flex items-center justify-center hover:bg-black/10"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Tabs */}
        {user && (
          <div className="px-5 py-2 border-b border-current/10 flex flex-wrap items-center justify-between gap-2 shrink-0">
            <div className="flex flex-wrap items-center gap-1.5">
              {([
                { id: 'live' as TrafficMgmtTab, label: 'Intersections & Signals', icon: GitBranch },
                { id: 'alerts' as TrafficMgmtTab, label: 'Alerts & Forecast', icon: TrendingUp },
                { id: 'config' as TrafficMgmtTab, label: 'Intersection Config', icon: Settings2 },
                { id: 'events' as TrafficMgmtTab, label: 'Events & Safety', icon: History },
              ]).map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  onClick={() => setActiveTab(id)}
                  className={`px-3 py-1.5 rounded-full text-xs font-semibold flex items-center gap-1.5 transition ${
                    activeTab === id ? 'bg-[#2563eb] text-white' : `${cardBg} opacity-80 hover:opacity-100`
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {label}
                </button>
              ))}
            </div>

            {overview && (
              <div className="flex items-center gap-1">
                {overview.intersections.map((i) => (
                  <button
                    key={i.id}
                    onClick={() => setSelectedId(i.id)}
                    className={`px-2.5 py-1 rounded-full font-mono text-[10.5px] font-bold transition ${
                      selectedId === i.id ? 'bg-emerald-600 text-white' : `${cardBg} opacity-80`
                    }`}
                  >
                    {i.id}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {!user ? (
            <div className={`rounded-2xl border p-8 text-center space-y-3 ${cardBg}`}>
              <GitBranch className="w-8 h-8 mx-auto text-[#2563eb] opacity-80" />
              <h3 className="text-sm font-bold">Sign In Required for Adaptive Traffic Control</h3>
              <p className="text-xs opacity-75 max-w-md mx-auto">
                Signal states, adaptive timing recommendations, and override controls require server-side authentication.
              </p>
              <button
                onClick={() => setAuthDialogOpen(true)}
                className="px-4 py-2 rounded-full bg-[#2563eb] text-white text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <LogIn className="w-3.5 h-3.5" />
                Sign In
              </button>
            </div>
          ) : (
            <>
              {error && (
                <div className="px-3.5 py-2 rounded-xl bg-red-500/15 border border-red-500/35 text-red-800 dark:text-red-200 text-xs flex items-center justify-between">
                  <span>{error}</span>
                  <button onClick={() => setError(null)}><X className="w-3.5 h-3.5" /></button>
                </div>
              )}
              {notice && (
                <div className="px-3.5 py-2 rounded-xl bg-emerald-500/15 border border-emerald-500/35 text-emerald-800 dark:text-emerald-200 text-xs flex items-center justify-between">
                  <span className="flex items-center gap-1.5"><CheckCircle2 className="w-3.5 h-3.5" />{notice}</span>
                  <button onClick={() => setNotice(null)}><X className="w-3.5 h-3.5" /></button>
                </div>
              )}

              {/* TAB 1: LIVE INTERSECTION & SIGNALS */}
              {activeTab === 'live' && current && (
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                  {/* Left 2 cols: 4-Direction Compass Grid */}
                  <div className="lg:col-span-2 space-y-3">
                    <div className={`rounded-2xl border p-4 flex flex-wrap items-center justify-between gap-3 ${cardBg}`}>
                      <div>
                        <div className="text-sm font-bold">{current.id} · {current.name}</div>
                        <div className="text-[10.5px] opacity-75">
                          {current.location} · Controller: <strong className="font-mono">SIMULATION MODE</strong>
                        </div>
                      </div>
                      <div className="flex items-center gap-3">
                        <div className="text-right">
                          <div className="font-mono text-xs font-bold">{current.phase}</div>
                          <div className="text-[10px] opacity-70">
                            {current.conflictFreeVerified ? 'Conflict-Free ✓' : 'SAFETY HOLD'}
                          </div>
                        </div>
                        <div className="w-12 h-12 rounded-full border-2 border-[#2563eb] flex items-center justify-center font-mono text-sm font-bold">
                          {current.countdownSec}s
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {(['N', 'S', 'E', 'W'] as DirKey[]).map((d) => {
                        const ds = current.directions[d];
                        return (
                          <div key={d} className={`rounded-2xl border p-3.5 space-y-2 ${cardBg}`}>
                            <div className="flex items-center justify-between">
                              <div className="flex items-center gap-2">
                                <span className={`w-3.5 h-3.5 rounded-full ${LAMP_CLS[ds.signalState]}`} />
                                <span className="font-bold text-xs">{ds.label} ({d})</span>
                                <span className="font-mono text-[10px] opacity-75">{ds.signalState}</span>
                              </div>
                              <span className={`px-2 py-0.5 rounded-full font-mono text-[9.5px] font-bold border ${DENSITY_CLS[ds.density.level]}`}>
                                {ds.density.level}
                              </span>
                            </div>

                            <div className="grid grid-cols-3 gap-2 font-mono text-[10.5px]">
                              <div>
                                <div className="opacity-65 text-[9.5px]">Vehicles</div>
                                <div className="font-bold">{ds.vehicleCount !== null ? ds.vehicleCount : 'UNKNOWN'}</div>
                              </div>
                              <div>
                                <div className="opacity-65 text-[9.5px]">Wait Time</div>
                                <div className="font-bold">{Math.round(ds.waitingSeconds)}s</div>
                              </div>
                              <div>
                                <div className="opacity-65 text-[9.5px]">Rec Green</div>
                                <div className="font-bold text-[#2563eb]">{ds.recommendedGreenSec}s</div>
                              </div>
                            </div>

                            <div className="text-[10px] opacity-70 truncate">
                              Camera: {ds.cameraId ? `${ds.cameraId} (${ds.cameraConnected ? 'LIVE' : 'OFFLINE'})` : 'Not mapped'} ·{' '}
                              {current.recommendation.directions[d].reason}
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {/* Safe Manual Controls */}
                    {canOperate && token && (
                      <div className={`rounded-2xl border p-3.5 flex flex-wrap items-center justify-between gap-2 ${cardBg}`}>
                        <span className="text-[11px] font-semibold">Safe Manual Override (YELLOW/ALL-RED enforced):</span>
                        <div className="flex flex-wrap gap-1.5">
                          <button onClick={() => overrideAxis(token, current.id, 'NS')} className="px-3 py-1 rounded-full bg-emerald-600 text-white text-[11px] font-semibold">Force NS Green</button>
                          <button onClick={() => overrideAxis(token, current.id, 'EW')} className="px-3 py-1 rounded-full bg-[#2563eb] text-white text-[11px] font-semibold">Force EW Green</button>
                          <button onClick={() => overrideAxis(token, current.id, 'PED')} className="px-3 py-1 rounded-full bg-amber-600 text-white text-[11px] font-semibold">Pedestrian Walk</button>
                          <button onClick={() => overrideAxis(token, current.id, 'ALL_RED')} className="px-3 py-1 rounded-full bg-red-600 text-white text-[11px] font-semibold">Safe All-Red</button>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Right col: Adaptive Recommendation + Emergency Priority */}
                  <div className="space-y-3">
                    <div className={`rounded-2xl border p-3.5 space-y-2 text-xs ${cardBg}`}>
                      <div className="font-bold">Adaptive Timing Recommendation</div>
                      <div className="text-[10px] opacity-75">{current.recommendation.algorithmDisclosure}</div>
                      <div className="grid grid-cols-2 gap-2 font-mono text-[11px] pt-1">
                        <div className="p-2 rounded-xl bg-black/5 dark:bg-white/5">
                          <div className="opacity-65 text-[9.5px]">N-S Green</div>
                          <div className="font-bold text-sm">{current.recommendation.recommendedGreenNS}s</div>
                        </div>
                        <div className="p-2 rounded-xl bg-black/5 dark:bg-white/5">
                          <div className="opacity-65 text-[9.5px]">E-W Green</div>
                          <div className="font-bold text-sm">{current.recommendation.recommendedGreenEW}s</div>
                        </div>
                      </div>
                      <div className="text-[10.5px] font-mono opacity-80">
                        Cycle: {current.recommendation.cycleTotalSec}s · Yellow {current.recommendation.yellowSec}s · All-Red {current.recommendation.allRedSec}s
                      </div>
                      <div className="text-[10.5px]">
                        Preferred Axis: <strong>{current.recommendation.preferredAxis}</strong>
                        {current.recommendation.starvationFairnessTriggered
                          ? ` (Fairness boost: ${current.recommendation.starvationFairnessTriggered})`
                          : ''}
                      </div>
                    </div>

                    {/* Emergency Priority Workflow */}
                    <div className={`rounded-2xl border p-3.5 space-y-2.5 text-xs ${cardBg}`}>
                      <div className="flex items-center gap-1.5 font-bold text-red-600 dark:text-red-400">
                        <Siren className="w-4 h-4" />
                        Emergency Vehicle Priority
                      </div>
                      <p className="text-[10px] opacity-75">
                        Ordinary detection never triggers overrides. Authorized operator approval is mandatory.
                      </p>

                      {current.emergencyPending && (
                        <div className="p-2.5 rounded-xl bg-red-500/15 border border-red-500/35 space-y-1.5">
                          <div className="font-mono text-[10.5px] font-bold">
                            PENDING: {current.emergencyPending.vehicleRef} → {current.emergencyPending.targetAxis}
                          </div>
                          <div className="text-[10px] opacity-80">{current.emergencyPending.safetyNote}</div>
                          {canOperate && token && (
                            <button
                              onClick={() => approveEmergency(token, current.id)}
                              className="w-full py-1.5 rounded-full bg-red-600 hover:bg-red-700 text-white text-[11px] font-semibold"
                            >
                              Approve Safe Priority Corridor
                            </button>
                          )}
                        </div>
                      )}

                      {canOperate && token && (
                        <div className="flex items-center gap-1.5">
                          <input
                            value={emRef}
                            onChange={(e) => setEmRef(e.target.value)}
                            className={`${inputCls} flex-1 font-mono`}
                            placeholder="AMB-108"
                          />
                          <select
                            value={emAxis}
                            onChange={(e) => setEmAxis(e.target.value as 'NS' | 'EW')}
                            className={`${inputCls} font-mono`}
                          >
                            <option value="NS">NS</option>
                            <option value="EW">EW</option>
                          </select>
                          <button
                            onClick={() => requestEmergency(token, current.id, emAxis, emRef)}
                            className="px-2.5 h-8 rounded-xl border border-red-500/40 text-red-700 dark:text-red-300 text-[10.5px] font-semibold"
                          >
                            Request
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 2: CONGESTION ALERTS & FORECAST */}
              {activeTab === 'alerts' && overview && (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <div className={`rounded-2xl border p-4 space-y-2.5 ${cardBg}`}>
                    <div className="flex items-center gap-1.5 font-bold text-xs">
                      <AlertTriangle className="w-4 h-4 text-amber-500" />
                      Congestion Alerts ({overview.congestionEvents.length})
                    </div>
                    <div className="max-h-[300px] overflow-y-auto space-y-2 text-[11px]">
                      {overview.congestionEvents.length === 0 ? (
                        <div className="opacity-65 py-4 text-center">No congestion alerts recorded yet.</div>
                      ) : (
                        overview.congestionEvents.map((a) => (
                          <div key={a.id} className="p-2.5 rounded-xl bg-black/5 dark:bg-white/5 flex items-start justify-between gap-2">
                            <div>
                              <div className="font-mono font-bold text-[10.5px]">
                                {a.intersectionId} · {a.direction} · {a.severity}
                              </div>
                              <div>{a.condition}</div>
                              <div className="text-[10px] opacity-70">{a.recommendedAction}</div>
                            </div>
                            {canOperate && token && !a.acknowledged && (
                              <button
                                onClick={() => ackAlert(token, a.id)}
                                className="px-2 py-0.5 rounded-full border border-current/20 text-[9.5px] font-semibold shrink-0"
                              >
                                Ack
                              </button>
                            )}
                          </div>
                        ))
                      )}
                    </div>
                  </div>

                  <div className={`rounded-2xl border p-4 space-y-3 text-xs ${cardBg}`}>
                    <div className="flex items-center justify-between">
                      <span className="font-bold flex items-center gap-1.5">
                        <TrendingUp className="w-4 h-4 text-[#2563eb]" />
                        Traffic Volume Forecast (Baseline)
                      </span>
                      <span className="font-mono text-[10px]">{overview.forecast.status}</span>
                    </div>
                    <div className="text-[10.5px] opacity-75">{overview.forecast.limitation}</div>

                    {overview.forecast.status === 'INSUFFICIENT_DATA' ? (
                      <div className="p-4 rounded-xl bg-black/5 dark:bg-white/5 text-center opacity-80">
                        {overview.forecast.message}
                      </div>
                    ) : (
                      <div className="space-y-2">
                        <div className="font-mono text-[11px]">
                          Trend: <strong>{overview.forecast.trend}</strong> · Recent Avg: {overview.forecast.recentAverage} veh · Peak: {overview.forecast.peakObservedCount} veh
                        </div>
                        <div className="grid grid-cols-3 gap-2">
                          {overview.forecast.intervals.map((iv) => (
                            <div key={iv.horizon} className="p-2.5 rounded-xl bg-black/5 dark:bg-white/5 font-mono">
                              <div className="text-[9.5px] opacity-70">{iv.horizon}</div>
                              <div className="font-bold text-sm">{iv.predictedVehicles} veh</div>
                              <div className="text-[9.5px] opacity-80">{iv.possibleCongestion}</div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* TAB 3: INTERSECTION CONFIG */}
              {activeTab === 'config' && current && cfgDraft && (
                <div className={`rounded-2xl border p-5 space-y-4 text-xs ${cardBg}`}>
                  <div className="font-bold">Configure {current.id} · {current.name} (Admin Only)</div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    {(['N', 'S', 'E', 'W'] as DirKey[]).map((d) => (
                      <div key={d}>
                        <label className="block text-[10px] font-semibold uppercase opacity-75 mb-1">
                          {d} Camera Mapping
                        </label>
                        <select
                          disabled={!isAdmin}
                          value={dirMapDraft[d]}
                          onChange={(e) => setDirMapDraft({ ...dirMapDraft, [d]: e.target.value })}
                          className={`${inputCls} w-full font-mono`}
                        >
                          <option value="">None (UNKNOWN)</option>
                          <option value="SAMPLE-TEST-01">SAMPLE-TEST-01 (Test)</option>
                          {cameras
                            .filter((c) => c.isRealHardware)
                            .map((c) => (
                              <option key={c.id} value={c.id}>{c.id}</option>
                            ))}
                        </select>
                      </div>
                    ))}
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
                    {([
                      ['minGreenSec', 'Min Green (s)'],
                      ['maxGreenSec', 'Max Green (s)'],
                      ['yellowSec', 'Yellow (s)'],
                      ['allRedSec', 'All-Red (s)'],
                      ['pedestrianSec', 'Pedestrian (s)'],
                      ['maxWaitFairnessSec', 'Max Wait (s)'],
                    ] as const).map(([key, lbl]) => (
                      <div key={key}>
                        <label className="block text-[9.5px] font-semibold uppercase opacity-75 mb-1">{lbl}</label>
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

                  {isAdmin && (
                    <button
                      onClick={saveConfig}
                      disabled={cfgSaving}
                      className="px-4 py-2 rounded-full bg-[#2563eb] hover:bg-blue-700 text-white font-semibold inline-flex items-center gap-1.5"
                    >
                      <Save className="w-3.5 h-3.5" />
                      {cfgSaving ? 'Saving…' : 'Save Intersection Configuration'}
                    </button>
                  )}
                </div>
              )}

              {/* TAB 4: EVENTS & SAFETY */}
              {activeTab === 'events' && overview && (
                <div className="space-y-4">
                  <div className={`p-3.5 rounded-2xl border grid grid-cols-2 sm:grid-cols-4 gap-3 text-[11px] ${cardBg}`}>
                    <div className="flex items-center gap-1.5"><ShieldCheck className="w-4 h-4 text-emerald-500" />Conflict-Free: <strong>ENFORCED</strong></div>
                    <div className="flex items-center gap-1.5"><ShieldCheck className="w-4 h-4 text-emerald-500" />Yellow/All-Red Skip: <strong>BLOCKED</strong></div>
                    <div className="flex items-center gap-1.5"><ShieldCheck className="w-4 h-4 text-emerald-500" />Emergency Approval: <strong>REQUIRED</strong></div>
                    <div className="flex items-center gap-1.5"><AlertTriangle className="w-4 h-4 text-amber-500" />Hardware: <strong>SIMULATION ONLY</strong></div>
                  </div>

                  <div className={`rounded-2xl border overflow-x-auto ${cardBg}`}>
                    <table className="w-full text-left border-collapse min-w-[680px] text-[10.5px]">
                      <thead>
                        <tr className="border-b border-current/10 text-[9.5px] uppercase opacity-70">
                          <th className="py-2 px-3">Time</th>
                          <th className="py-2 px-3">Int.</th>
                          <th className="py-2 px-3">Event</th>
                          <th className="py-2 px-3">Phase</th>
                          <th className="py-2 px-3">Actor / Detail</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-current/10 font-mono">
                        {overview.recentSignalEvents.length === 0 ? (
                          <tr>
                            <td colSpan={5} className="py-8 text-center opacity-65 font-sans">
                              No signal control events logged yet.
                            </td>
                          </tr>
                        ) : (
                          overview.recentSignalEvents.map((ev) => (
                            <tr key={ev.id}>
                              <td className="py-2 px-3 opacity-80">{new Date(ev.timestamp).toLocaleTimeString()}</td>
                              <td className="py-2 px-3 font-bold">{ev.intersectionId}</td>
                              <td className="py-2 px-3">{ev.eventType}</td>
                              <td className="py-2 px-3">{ev.phase}</td>
                              <td className="py-2 px-3 font-sans">{ev.actor} ({ev.role}) — {ev.detail}</td>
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
