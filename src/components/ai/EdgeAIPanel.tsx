import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Activity,
  BarChart3,
  BrainCircuit,
  Cpu,
  HardDrive,
  LogIn,
  Play,
  RotateCcw,
  Save,
  Settings2,
  ShieldCheck,
  Square,
  Trash2,
  VideoOff,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import {
  DensityLevel,
  InDirection,
  VehicleClass,
  edgeAiApi,
} from '../../services/edgeAiApi';
import { useCameraStore } from '../../store/cameraStore';
import { EdgeAITab, useEdgeAIStore } from '../../store/edgeAiStore';
import { useEnvironmentStore } from '../../store/environmentStore';
import { computeDayNightState } from '../../environment/dayNight/dayNightCycle';

const ALL_CLASSES: VehicleClass[] = ['car', 'motorcycle', 'bus', 'truck', 'bicycle'];

const DENSITY_BADGE: Record<DensityLevel, string> = {
  LOW: 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border-emerald-500/40',
  MEDIUM: 'bg-amber-500/20 text-amber-800 dark:text-amber-300 border-amber-500/40',
  HIGH: 'bg-orange-500/20 text-orange-800 dark:text-orange-300 border-orange-500/40',
  CRITICAL: 'bg-red-500/20 text-red-700 dark:text-red-300 border-red-500/40',
};

const CLASS_BAR_COLOR: Record<VehicleClass, string> = {
  car: 'bg-emerald-500',
  motorcycle: 'bg-amber-500',
  bus: 'bg-blue-500',
  truck: 'bg-red-500',
  bicycle: 'bg-cyan-500',
};

export const EdgeAIPanel: React.FC = () => {
  const panelOpen = useEdgeAIStore((s) => s.panelOpen);
  const setPanelOpen = useEdgeAIStore((s) => s.setPanelOpen);
  const activeTab = useEdgeAIStore((s) => s.activeTab);
  const setActiveTab = useEdgeAIStore((s) => s.setActiveTab);
  const selectedCameraId = useEdgeAIStore((s) => s.selectedCameraId);
  const setSelectedCameraId = useEdgeAIStore((s) => s.setSelectedCameraId);
  const analytics = useEdgeAIStore((s) => s.analytics);
  const wsConnected = useEdgeAIStore((s) => s.wsConnected);
  const setAnalytics = useEdgeAIStore((s) => s.setAnalytics);
  const setWsConnected = useEdgeAIStore((s) => s.setWsConnected);
  const error = useEdgeAIStore((s) => s.error);
  const setError = useEdgeAIStore((s) => s.setError);
  const editingConfig = useEdgeAIStore((s) => s.editingConfig);
  const setEditingConfig = useEdgeAIStore((s) => s.setEditingConfig);
  const configSaving = useEdgeAIStore((s) => s.configSaving);
  const configNotice = useEdgeAIStore((s) => s.configNotice);

  const fetchOnce = useEdgeAIStore((s) => s.fetchOnce);
  const loadConfig = useEdgeAIStore((s) => s.loadConfig);
  const saveConfig = useEdgeAIStore((s) => s.saveConfig);
  const startSample = useEdgeAIStore((s) => s.startSample);
  const stopSample = useEdgeAIStore((s) => s.stopSample);
  const startCamera = useEdgeAIStore((s) => s.startCamera);
  const stopCamera = useEdgeAIStore((s) => s.stopCamera);
  const resetCounts = useEdgeAIStore((s) => s.resetCounts);

  const token = useCameraStore((s) => s.token);
  const user = useCameraStore((s) => s.user);
  const cameras = useCameraStore((s) => s.cameras);
  const setAuthDialogOpen = useCameraStore((s) => s.setAuthDialogOpen);
  const refreshCameras = useCameraStore((s) => s.refreshAll);

  const cityTimeHours = useEnvironmentStore((s) => s.cityTimeHours);
  const isDay = computeDayNightState(cityTimeHours).isDay;

  const [streamUrl, setStreamUrl] = useState<string | null>(null);
  const [pruneMsg, setPruneMsg] = useState<string | null>(null);

  const canOperate = user?.role === 'admin' || user?.role === 'operator';
  const isAdmin = user?.role === 'admin';

  // Live WebSocket stream while Edge AI panel is open (NO excessive HTTP polling!)
  useEffect(() => {
    if (!panelOpen || !token || !user) return;
    fetchOnce(token);
    refreshCameras();

    let closed = false;
    let ws: WebSocket | null = null;
    try {
      ws = new WebSocket(edgeAiApi.buildWsUrl(token));
      ws.onopen = () => {
        if (!closed) setWsConnected(true);
      };
      ws.onmessage = (ev) => {
        if (closed) return;
        try {
          const payload = JSON.parse(ev.data);
          setAnalytics(payload);
        } catch {
          // ignore malformed frame
        }
      };
      ws.onclose = () => {
        if (!closed) setWsConnected(false);
      };
      ws.onerror = () => {
        if (!closed) setWsConnected(false);
      };
    } catch {
      setWsConnected(false);
    }

    return () => {
      closed = true;
      setWsConnected(false);
      if (ws && ws.readyState < 2) ws.close();
    };
  }, [panelOpen, token, user, fetchOnce, refreshCameras, setAnalytics, setWsConnected]);

  // Load camera AI config whenever switching to Config tab or camera changes
  useEffect(() => {
    if (!panelOpen || !token || !user) return;
    if (activeTab === 'config') {
      loadConfig(token, selectedCameraId);
    }
  }, [panelOpen, token, user, activeTab, selectedCameraId, loadConfig]);

  const activeWorker = analytics?.cameras.find((c) => c.cameraId === selectedCameraId) || null;
  const workerStatus = activeWorker?.status || 'STOPPED';

  // Fetch short-lived signed stream ticket for annotated YOLO MJPEG preview
  useEffect(() => {
    let mounted = true;
    if (!panelOpen || !token || !canOperate || (workerStatus !== 'RUNNING' && workerStatus !== 'STARTING')) {
      setStreamUrl(null);
      return;
    }
    const fetchTicket = async () => {
      try {
        const info = await edgeAiApi.getStreamInfo(token, selectedCameraId);
        if (mounted) {
          setStreamUrl(info.streamUrl ? edgeAiApi.buildStreamUrl(info.streamUrl) : null);
        }
      } catch {
        if (mounted) setStreamUrl(null);
      }
    };
    fetchTicket();
    const id = window.setInterval(fetchTicket, 240000);
    return () => {
      mounted = false;
      window.clearInterval(id);
    };
  }, [panelOpen, token, canOperate, selectedCameraId, workerStatus]);

  if (!panelOpen) return null;

  const cardBg = isDay ? 'bg-white/52 border-slate-900/12' : 'bg-slate-900/58 border-white/12';
  const inputCls = `h-8 px-2.5 rounded-xl text-xs border outline-none focus:ring-2 focus:ring-[#2563eb] ${
    isDay ? 'bg-white/80 border-slate-900/15 text-slate-900' : 'bg-slate-900/80 border-white/15 text-white'
  }`;

  const realCameras = cameras.filter((c) => c.isRealHardware);
  const edge = analytics?.edgeDevice;
  const summary = analytics?.summary;
  const history = analytics?.history || [];
  const maxHistCount = Math.max(4, ...history.map((h) => h.vehicleCount));

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      className="pointer-events-auto fixed inset-0 z-[56] flex items-center justify-center p-3 sm:p-5 bg-slate-950/50 backdrop-blur-sm"
    >
      <div
        className={`w-full max-w-6xl max-h-[92vh] rounded-3xl flex flex-col overflow-hidden shadow-2xl ${
          isDay ? 'ref-glass-day' : 'ref-glass-night'
        }`}
      >
        {/* Header */}
        <div className="px-5 py-3 flex flex-wrap items-center justify-between gap-2.5 border-b border-current/10 shrink-0">
          <div className="flex items-center gap-2.5">
            <BrainCircuit className="w-5 h-5 text-emerald-500" />
            <div>
              <h2 className="text-sm font-bold leading-tight">
                Edge AI · Real-Time Vehicle Detection & Traffic Analytics (Phase 3)
              </h2>
              <p className="text-[10.5px] opacity-70">
                Local {edge?.model.modelName || 'YOLOv8n ONNX'} · ByteTrack-Lite Tracking · Virtual Line Counting · Zero Cloud Video
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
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
              aria-label="Close Edge AI Panel"
              className="w-8 h-8 rounded-full border border-current/20 flex items-center justify-center hover:bg-black/10"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Navigation Tabs */}
        {user && (
          <div className="px-5 py-2 border-b border-current/10 flex flex-wrap items-center gap-1.5 shrink-0">
            {([
              { id: 'live' as EdgeAITab, label: 'Live Detection', icon: Activity },
              { id: 'analytics' as EdgeAITab, label: 'Traffic Analytics', icon: BarChart3 },
              { id: 'config' as EdgeAITab, label: 'Camera AI Config', icon: Settings2 },
              { id: 'edge' as EdgeAITab, label: 'Edge Device & Privacy', icon: Cpu },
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
        )}

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {!user ? (
            <div className={`rounded-2xl border p-8 text-center space-y-3 ${cardBg}`}>
              <BrainCircuit className="w-8 h-8 mx-auto text-emerald-500 opacity-80" />
              <h3 className="text-sm font-bold">Sign In Required for Edge AI Control</h3>
              <p className="text-xs opacity-75 max-w-md mx-auto">
                Real-time YOLO vehicle detection, annotated streams, and configuration endpoints require server-side authentication.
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
                  <button onClick={() => setError(null)}>
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {/* TAB 1: LIVE AI DETECTION */}
              {activeTab === 'live' && (
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                  {/* Left 2 cols: Annotated Video Feed */}
                  <div className="lg:col-span-2 space-y-3">
                    <div className={`rounded-2xl border p-3 flex flex-wrap items-center justify-between gap-2 ${cardBg}`}>
                      <select
                        value={selectedCameraId}
                        onChange={(e) => setSelectedCameraId(e.target.value)}
                        className={`${inputCls} min-w-[210px] font-semibold`}
                      >
                        <option value="SAMPLE-TEST-01">
                          SAMPLE-TEST-01 · Sample Traffic Video (TEST SOURCE)
                        </option>
                        {realCameras.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.id} · {c.cameraName} [{c.status}]
                          </option>
                        ))}
                      </select>

                      {canOperate && token && (
                        <div className="flex items-center gap-1.5">
                          {workerStatus === 'RUNNING' || workerStatus === 'STARTING' ? (
                            <button
                              onClick={() =>
                                selectedCameraId === 'SAMPLE-TEST-01'
                                  ? stopSample(token)
                                  : stopCamera(token, selectedCameraId)
                              }
                              className="px-3 py-1.5 rounded-full bg-red-600 hover:bg-red-700 text-white text-xs font-semibold flex items-center gap-1"
                            >
                              <Square className="w-3 h-3" />
                              Stop AI
                            </button>
                          ) : (
                            <button
                              onClick={() =>
                                selectedCameraId === 'SAMPLE-TEST-01'
                                  ? startSample(token)
                                  : startCamera(token, selectedCameraId)
                              }
                              className="px-3 py-1.5 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-1"
                            >
                              <Play className="w-3 h-3" />
                              Start AI
                            </button>
                          )}

                          {activeWorker && (
                            <button
                              onClick={() => resetCounts(token, selectedCameraId)}
                              title="Reset Counts & Tracking IDs"
                              className={`px-2.5 py-1.5 rounded-full border text-xs font-semibold flex items-center gap-1 ${cardBg}`}
                            >
                              <RotateCcw className="w-3 h-3" />
                              Reset
                            </button>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="relative rounded-2xl overflow-hidden aspect-video bg-[#080f1d] border border-white/10 flex items-center justify-center">
                      {streamUrl && (workerStatus === 'RUNNING' || workerStatus === 'STARTING') ? (
                        <>
                          <img
                            src={streamUrl}
                            alt={`${selectedCameraId} YOLO annotated feed`}
                            className="w-full h-full object-contain bg-black"
                          />
                          {selectedCameraId === 'SAMPLE-TEST-01' && (
                            <span className="absolute bottom-2 left-2 px-2.5 py-0.5 rounded-full bg-amber-500/85 text-slate-950 font-mono text-[9.5px] font-bold">
                              SAMPLE TEST VIDEO · NOT LIVE CCTV
                            </span>
                          )}
                        </>
                      ) : (
                        <div className="text-center text-slate-300 p-6 space-y-2 max-w-sm">
                          <VideoOff className="w-8 h-8 mx-auto opacity-55" />
                          <div className="text-xs font-bold">Edge AI Not Running on {selectedCameraId}</div>
                          <p className="text-[11px] opacity-75">
                            {activeWorker?.lastError ||
                              'Click "Start AI" to run real local YOLOv8n ONNX vehicle detection, ByteTrack-Lite tracking, and counting.'}
                          </p>
                        </div>
                      )}
                    </div>

                    {activeWorker && (
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                        <div className={`p-2.5 rounded-xl border ${cardBg}`}>
                          <div className="text-[10px] opacity-70">Total Counted</div>
                          <div className="text-lg font-bold">{activeWorker.total}</div>
                          <div className="text-[10px] font-mono opacity-75">
                            IN {activeWorker.incoming} · OUT {activeWorker.outgoing}
                          </div>
                        </div>
                        <div className={`p-2.5 rounded-xl border ${cardBg}`}>
                          <div className="text-[10px] opacity-70">Active In Frame</div>
                          <div className="text-lg font-bold">{activeWorker.activeVehicles}</div>
                          <div className="text-[10px] font-mono opacity-75">
                            {activeWorker.vehiclesPerMinute} veh/min
                          </div>
                        </div>
                        <div className={`p-2.5 rounded-xl border ${cardBg}`}>
                          <div className="text-[10px] opacity-70">Density (Est.)</div>
                          <span className={`inline-block mt-0.5 px-2 py-0.5 rounded-full font-mono text-[10px] font-bold border ${DENSITY_BADGE[activeWorker.density.level]}`}>
                            {activeWorker.density.level}
                          </span>
                          <div className="text-[9.5px] opacity-70 mt-0.5">{activeWorker.density.trend}</div>
                        </div>
                        <div className={`p-2.5 rounded-xl border ${cardBg}`}>
                          <div className="text-[10px] opacity-70">Inference Speed</div>
                          <div className="text-lg font-bold">{activeWorker.processingFps} FPS</div>
                          <div className="text-[10px] font-mono opacity-75">
                            {activeWorker.avgLatencyMs}ms avg
                          </div>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Right col: Live Detections & Crossing Log */}
                  <div className="space-y-3">
                    <div className={`rounded-2xl border p-3 ${cardBg}`}>
                      <div className="text-xs font-bold mb-2">
                        Active Tracked Objects ({activeWorker?.latestDetections.length || 0})
                      </div>
                      <div className="max-h-[180px] overflow-y-auto space-y-1 text-[11px] font-mono">
                        {activeWorker && activeWorker.latestDetections.length > 0 ? (
                          activeWorker.latestDetections.map((d) => (
                            <div
                              key={`${d.cameraId}-${d.trackId}`}
                              className="flex items-center justify-between px-2 py-1 rounded-lg bg-black/5 dark:bg-white/5"
                            >
                              <span>
                                #{d.trackId} {d.class}
                                {d.counted ? ' ✓' : ''}
                              </span>
                              <span>{Math.round(d.confidence * 100)}%</span>
                            </div>
                          ))
                        ) : (
                          <div className="opacity-60 text-[10.5px]">No active detections in frame.</div>
                        )}
                      </div>
                    </div>

                    <div className={`rounded-2xl border p-3 ${cardBg}`}>
                      <div className="text-xs font-bold mb-2">Recent Crossing Events</div>
                      <div className="max-h-[190px] overflow-y-auto space-y-1 text-[10.5px] font-mono">
                        {activeWorker && activeWorker.recentCrossings.length > 0 ? (
                          activeWorker.recentCrossings.map((ev) => (
                            <div
                              key={ev.id}
                              className="flex items-center justify-between px-2 py-1 rounded-lg bg-black/5 dark:bg-white/5"
                            >
                              <span>
                                #{ev.trackId} {ev.class}
                              </span>
                              <span
                                className={
                                  ev.direction === 'IN'
                                    ? 'text-emerald-600 dark:text-emerald-400 font-bold'
                                    : 'text-blue-600 dark:text-blue-400 font-bold'
                                }
                              >
                                {ev.direction} · {Math.round(ev.confidence * 100)}%
                              </span>
                            </div>
                          ))
                        ) : (
                          <div className="opacity-60">No line crossings recorded yet.</div>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 2: TRAFFIC ANALYTICS DASHBOARD */}
              {activeTab === 'analytics' && (
                <div className="space-y-4">
                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                    <div className={`p-3.5 rounded-2xl border ${cardBg}`}>
                      <div className="text-[10.5px] opacity-70">Total Counted Vehicles</div>
                      <div className="text-2xl font-bold">{summary?.totalVehicles ?? 0}</div>
                      <div className="text-[10px] font-mono opacity-75">
                        Active now: {summary?.activeVehicles ?? 0}
                      </div>
                    </div>
                    <div className={`p-3.5 rounded-2xl border ${cardBg}`}>
                      <div className="text-[10.5px] opacity-70">Vehicles Per Minute</div>
                      <div className="text-2xl font-bold">{summary?.vehiclesPerMinute ?? 0}</div>
                      <div className="text-[10px] font-mono opacity-75">Rolling 60s window</div>
                    </div>
                    <div className={`p-3.5 rounded-2xl border ${cardBg}`}>
                      <div className="text-[10.5px] opacity-70">Incoming vs Outgoing</div>
                      <div className="text-2xl font-bold">
                        {summary?.incoming ?? 0} / {summary?.outgoing ?? 0}
                      </div>
                      <div className="h-1.5 rounded-full bg-black/15 overflow-hidden mt-1.5 flex">
                        <div
                          className="bg-emerald-500 h-full"
                          style={{
                            width: `${
                              summary && summary.totalVehicles > 0
                                ? (summary.incoming / summary.totalVehicles) * 100
                                : 50
                            }%`,
                          }}
                        />
                        <div className="bg-blue-500 h-full flex-1" />
                      </div>
                    </div>
                    <div className={`p-3.5 rounded-2xl border ${cardBg}`}>
                      <div className="text-[10.5px] opacity-70">Avg Detection Confidence</div>
                      <div className="text-2xl font-bold">
                        {summary && summary.avgConfidence > 0
                          ? `${Math.round(summary.avgConfidence * 100)}%`
                          : '—'}
                      </div>
                      <span
                        className={`inline-block mt-0.5 px-2 py-0.5 rounded-full font-mono text-[9.5px] font-bold border ${
                          DENSITY_BADGE[summary?.overallDensity.level || 'LOW']
                        }`}
                      >
                        {summary?.overallDensity.level || 'LOW'} (EST.)
                      </span>
                    </div>
                  </div>

                  {/* Category Distribution + Traffic History SVG */}
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    <div className={`p-4 rounded-2xl border space-y-2.5 ${cardBg}`}>
                      <div className="text-xs font-bold">Vehicle Category Distribution</div>
                      {ALL_CLASSES.map((cls) => {
                        const count = summary?.countsByClass[cls] ?? 0;
                        const maxC = Math.max(1, summary?.totalVehicles ?? 1);
                        const pct = Math.round((count / maxC) * 100);
                        return (
                          <div key={cls} className="space-y-0.5">
                            <div className="flex justify-between text-[11px] font-mono">
                              <span className="capitalize">{cls}</span>
                              <span>
                                {count} ({pct}%)
                              </span>
                            </div>
                            <div className="h-2 rounded-full bg-black/10 dark:bg-white/10 overflow-hidden">
                              <div className={`h-full ${CLASS_BAR_COLOR[cls]} transition-all`} style={{ width: `${pct}%` }} />
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    <div className={`p-4 rounded-2xl border flex flex-col justify-between ${cardBg}`}>
                      <div>
                        <div className="text-xs font-bold mb-1">Traffic History (Active Vehicles)</div>
                        <div className="text-[10px] opacity-65 mb-2">
                          Persisted SQLite 3s density samples ({history.length} points)
                        </div>
                      </div>
                      {history.length >= 2 ? (
                        <svg viewBox="0 0 320 110" className="w-full h-28 overflow-visible">
                          <polyline
                            fill="none"
                            stroke="#10b981"
                            strokeWidth="2.2"
                            points={history
                              .map((h, i) => {
                                const x = (i / Math.max(1, history.length - 1)) * 316 + 2;
                                const y = 102 - (h.vehicleCount / maxHistCount) * 90;
                                return `${x.toFixed(1)},${y.toFixed(1)}`;
                              })
                              .join(' ')}
                          />
                        </svg>
                      ) : (
                        <div className="h-28 flex items-center justify-center text-xs opacity-60">
                          Start Edge AI detection to collect live traffic history.
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Zone-wise & Camera-wise Tables */}
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    <div className={`p-4 rounded-2xl border ${cardBg}`}>
                      <div className="text-xs font-bold mb-2">Zone-wise Traffic Condition (Estimated)</div>
                      {analytics && analytics.zones.length > 0 ? (
                        <div className="space-y-2 text-xs">
                          {analytics.zones.map((z) => (
                            <div key={z.zoneId} className="flex items-center justify-between py-1.5 border-b border-current/10">
                              <span className="font-semibold">Zone {z.zoneId}</span>
                              <span className="font-mono text-[11px]">
                                {z.activeVehicles} active · {z.total} counted
                              </span>
                              <span className={`px-2 py-0.5 rounded-full font-mono text-[9.5px] font-bold border ${DENSITY_BADGE[z.density.level]}`}>
                                {z.density.level}
                              </span>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div className="text-xs opacity-65">No active zones reporting AI detections yet.</div>
                      )}
                    </div>

                    <div className={`p-4 rounded-2xl border ${cardBg}`}>
                      <div className="text-xs font-bold mb-2">Camera-wise Vehicle Counts</div>
                      {analytics && analytics.cameras.length > 0 ? (
                        <div className="space-y-2 text-xs">
                          {analytics.cameras.map((c) => (
                            <div key={c.cameraId} className="flex items-center justify-between py-1.5 border-b border-current/10 font-mono text-[10.5px]">
                              <span>
                                {c.cameraId}
                                {c.isSampleSource ? ' (TEST)' : ''}
                              </span>
                              <span>
                                {c.total} tot · IN {c.incoming} / OUT {c.outgoing}
                              </span>
                              <span>{c.processingFps} FPS</span>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div className="text-xs opacity-65">No AI camera workers active yet.</div>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 3: CAMERA AI CONFIGURATION */}
              {activeTab === 'config' && (
                <div className={`rounded-2xl border p-5 space-y-4 ${cardBg}`}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="text-xs font-bold">Per-Camera Edge AI Configuration</div>
                      <div className="text-[10.5px] opacity-70">
                        Settings are validated server-side, saved to SQLite, and synced live to active workers.
                      </div>
                    </div>
                    <select
                      value={selectedCameraId}
                      onChange={(e) => setSelectedCameraId(e.target.value)}
                      className={`${inputCls} font-mono font-semibold`}
                    >
                      <option value="SAMPLE-TEST-01">SAMPLE-TEST-01 (Test Video)</option>
                      {realCameras.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.id} · {c.cameraName}
                        </option>
                      ))}
                    </select>
                  </div>

                  {editingConfig && (
                    <div className="space-y-4 text-xs">
                      {/* Vehicle Classes */}
                      <div>
                        <label className="block text-[10.5px] font-semibold uppercase opacity-75 mb-1.5">
                          Enabled Vehicle Classes
                        </label>
                        <div className="flex flex-wrap gap-2">
                          {ALL_CLASSES.map((cls) => {
                            const on = editingConfig.enabledClasses.includes(cls);
                            return (
                              <button
                                key={cls}
                                type="button"
                                onClick={() => {
                                  const next = on
                                    ? editingConfig.enabledClasses.filter((c) => c !== cls)
                                    : [...editingConfig.enabledClasses, cls];
                                  if (next.length > 0) {
                                    setEditingConfig({ ...editingConfig, enabledClasses: next });
                                  }
                                }}
                                className={`px-3 py-1 rounded-full border font-semibold capitalize transition ${
                                  on
                                    ? 'bg-[#2563eb] text-white border-[#2563eb]'
                                    : `${cardBg} opacity-75`
                                }`}
                              >
                                {cls}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {/* Thresholds & Target FPS */}
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div>
                          <label className="block text-[10px] font-semibold uppercase opacity-75 mb-1">
                            Confidence Threshold ({Math.round(editingConfig.confidenceThreshold * 100)}%)
                          </label>
                          <input
                            type="range"
                            min={0.1}
                            max={0.95}
                            step={0.05}
                            value={editingConfig.confidenceThreshold}
                            onChange={(e) =>
                              setEditingConfig({ ...editingConfig, confidenceThreshold: Number(e.target.value) })
                            }
                            className="w-full ref-slider"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-semibold uppercase opacity-75 mb-1">
                            NMS IoU Threshold ({editingConfig.iouThreshold.toFixed(2)})
                          </label>
                          <input
                            type="range"
                            min={0.15}
                            max={0.85}
                            step={0.05}
                            value={editingConfig.iouThreshold}
                            onChange={(e) =>
                              setEditingConfig({ ...editingConfig, iouThreshold: Number(e.target.value) })
                            }
                            className="w-full ref-slider"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-semibold uppercase opacity-75 mb-1">
                            Target FPS Cap ({editingConfig.targetFps} FPS)
                          </label>
                          <input
                            type="range"
                            min={1}
                            max={15}
                            step={1}
                            value={editingConfig.targetFps}
                            onChange={(e) =>
                              setEditingConfig({ ...editingConfig, targetFps: Number(e.target.value) })
                            }
                            className="w-full ref-slider"
                          />
                        </div>
                      </div>

                      {/* Virtual Counting Line */}
                      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                        {(['x1', 'y1', 'x2', 'y2'] as const).map((k) => (
                          <div key={k}>
                            <label className="block text-[10px] font-semibold uppercase opacity-75 mb-1">
                              Line {k.toUpperCase()} (0–1)
                            </label>
                            <input
                              type="number"
                              min={0}
                              max={1}
                              step={0.05}
                              value={editingConfig.countingLine[k]}
                              onChange={(e) =>
                                setEditingConfig({
                                  ...editingConfig,
                                  countingLine: { ...editingConfig.countingLine, [k]: Number(e.target.value) },
                                })
                              }
                              className={`${inputCls} w-full font-mono`}
                            />
                          </div>
                        ))}
                        <div>
                          <label className="block text-[10px] font-semibold uppercase opacity-75 mb-1">
                            IN Direction
                          </label>
                          <select
                            value={editingConfig.countingLine.inDirection}
                            onChange={(e) =>
                              setEditingConfig({
                                ...editingConfig,
                                countingLine: {
                                  ...editingConfig.countingLine,
                                  inDirection: e.target.value as InDirection,
                                },
                              })
                            }
                            className={`${inputCls} w-full`}
                          >
                            <option value="down">Down</option>
                            <option value="up">Up</option>
                            <option value="right">Right</option>
                            <option value="left">Left</option>
                          </select>
                        </div>
                      </div>

                      {/* Density Thresholds */}
                      <div className="grid grid-cols-3 gap-3">
                        {(['medium', 'high', 'critical'] as const).map((k) => (
                          <div key={k}>
                            <label className="block text-[10px] font-semibold uppercase opacity-75 mb-1">
                              {k} Threshold (veh)
                            </label>
                            <input
                              type="number"
                              min={1}
                              value={editingConfig.densityThresholds[k]}
                              onChange={(e) =>
                                setEditingConfig({
                                  ...editingConfig,
                                  densityThresholds: {
                                    ...editingConfig.densityThresholds,
                                    [k]: Number(e.target.value),
                                  },
                                })
                              }
                              className={`${inputCls} w-full font-mono`}
                            />
                          </div>
                        ))}
                      </div>

                      {configNotice && (
                        <div className="px-3 py-2 rounded-xl bg-emerald-500/15 border border-emerald-500/35 text-emerald-800 dark:text-emerald-200 text-xs">
                          {configNotice}
                        </div>
                      )}

                      {canOperate && token && (
                        <button
                          onClick={() => saveConfig(token, selectedCameraId, editingConfig)}
                          disabled={configSaving}
                          className="px-4 py-2 rounded-full bg-[#2563eb] hover:bg-blue-700 disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                        >
                          <Save className="w-3.5 h-3.5" />
                          {configSaving ? 'Saving…' : 'Save Camera AI Configuration'}
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* TAB 4: EDGE DEVICE MONITORING & PRIVACY */}
              {activeTab === 'edge' && edge && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className={`p-4 rounded-2xl border space-y-2 text-xs ${cardBg}`}>
                    <div className="flex items-center gap-2 font-bold">
                      <HardDrive className="w-4 h-4 text-[#2563eb]" />
                      Edge Compute Telemetry
                    </div>
                    <div className="flex justify-between"><span className="opacity-70">Edge Device ID</span><span className="font-mono font-semibold">{edge.edgeDeviceId}</span></div>
                    <div className="flex justify-between"><span className="opacity-70">Status</span><span className="font-mono font-bold">{edge.deviceStatus}</span></div>
                    <div className="flex justify-between"><span className="opacity-70">Model</span><span className="font-mono">{edge.model.modelName} ({edge.model.modelSizeMb ?? '?'} MB)</span></div>
                    <div className="flex justify-between"><span className="opacity-70">Model Load State</span><span className="font-mono font-bold">{edge.model.loadStatus}</span></div>
                    <div className="flex justify-between"><span className="opacity-70">Execution Provider</span><span className="font-mono">{edge.model.executionProvider}</span></div>
                    <div className="flex justify-between"><span className="opacity-70">Processing FPS</span><span className="font-mono">{edge.processingFps} FPS</span></div>
                    <div className="flex justify-between"><span className="opacity-70">Avg Inference Latency</span><span className="font-mono">{edge.avgInferenceLatencyMs} ms</span></div>
                    <div className="flex justify-between"><span className="opacity-70">CPU Usage ({edge.cpuCount ?? '?'} cores)</span><span className="font-mono">{edge.cpuPercent !== null ? `${edge.cpuPercent}%` : 'Unavailable'}</span></div>
                    <div className="flex justify-between"><span className="opacity-70">RAM Usage</span><span className="font-mono">{edge.ramPercent !== null ? `${edge.ramPercent}% (${edge.ramUsedMb} / ${edge.ramTotalMb} MB)` : 'Unavailable'}</span></div>
                    <div className="flex justify-between"><span className="opacity-70">GPU Acceleration</span><span className="font-mono">{edge.gpuAvailable ? 'Active' : 'Unavailable (CPU only)'}</span></div>
                    <div className="flex justify-between"><span className="opacity-70">RAM Frame Buffer</span><span className="font-mono">{edge.frameBufferMb} MB</span></div>
                  </div>

                  <div className={`p-4 rounded-2xl border space-y-2.5 text-xs ${cardBg}`}>
                    <div className="flex items-center gap-2 font-bold">
                      <ShieldCheck className="w-4 h-4 text-emerald-500" />
                      Privacy & Retention Verification
                    </div>
                    <ul className="space-y-1.5 text-[11.5px]">
                      <li>✓ Local edge inference only (no cloud AI calls)</li>
                      <li>✓ Zero raw video stored on disk (RAM-only latest buffer)</li>
                      <li>✓ No face recognition or citizen identity tracking</li>
                      <li>✓ No license plate OCR/collection</li>
                      <li>✓ Compact metadata-only SQLite persistence</li>
                      <li className="text-emerald-700 dark:text-emerald-300 font-semibold">
                        ✓ Privacy Shield (Phase 4): YuNet face + YOLOv8 plate redaction & fail-safe ACTIVE
                      </li>
                    </ul>

                    {isAdmin && token && (
                      <div className="pt-2 border-t border-current/10 space-y-2">
                        <button
                          onClick={async () => {
                            try {
                              const res = await edgeAiApi.pruneAnalytics(token, 7);
                              setPruneMsg(
                                `Retention cleanup done: removed ${res.deletedCrossings} crossings & ${res.deletedDensitySamples} density samples older than ${res.retentionDays}d.`
                              );
                            } catch (err) {
                              setPruneMsg(err instanceof Error ? err.message : 'Prune failed.');
                            }
                          }}
                          className={`px-3 py-1.5 rounded-full border text-xs font-semibold inline-flex items-center gap-1.5 ${cardBg}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Run 7-Day Retention Cleanup
                        </button>
                        {pruneMsg && <div className="text-[10.5px] opacity-85">{pruneMsg}</div>}
                      </div>
                    )}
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
