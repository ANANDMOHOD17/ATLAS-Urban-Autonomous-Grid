import React, { useCallback, useEffect, useState } from 'react';
import {
  GitCompare,
  History,
  Map as MapIcon,
  Navigation,
  Network,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Square,
  StepForward,
  X,
} from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { computeDayNightState } from '../../environment/dayNight/dayNightCycle';
import { RouteResult, TwinOverview, WhatIfResult, twinApi } from '../../services/twinApi';
import { useCameraStore } from '../../store/cameraStore';
import { useEnvironmentStore } from '../../store/environmentStore';
import { TwinTab, useTwinStore } from '../../store/twinStore';

const TABS: { id: TwinTab; label: string; icon: React.ReactNode }[] = [
  { id: 'map', label: 'Twin Map & Overview', icon: <MapIcon className="w-3.5 h-3.5" /> },
  { id: 'network', label: 'Road Network', icon: <Network className="w-3.5 h-3.5" /> },
  { id: 'simulation', label: 'Live Simulation', icon: <Play className="w-3.5 h-3.5" /> },
  { id: 'whatif', label: 'What-If Analysis', icon: <GitCompare className="w-3.5 h-3.5" /> },
  { id: 'routing', label: 'Route Optimizer', icon: <Navigation className="w-3.5 h-3.5" /> },
  { id: 'history', label: 'Sim History', icon: <History className="w-3.5 h-3.5" /> },
];

export const DigitalTwinPanel: React.FC = () => {
  const panelOpen = useTwinStore((s) => s.panelOpen);
  const setPanelOpen = useTwinStore((s) => s.setPanelOpen);
  const activeTab = useTwinStore((s) => s.activeTab);
  const setActiveTab = useTwinStore((s) => s.setActiveTab);

  const token = useCameraStore((s) => s.token);
  const setAuthDialogOpen = useCameraStore((s) => s.setAuthDialogOpen);
  const cityTimeHours = useEnvironmentStore((s) => s.cityTimeHours);
  const isDay = computeDayNightState(cityTimeHours).isDay;

  const [ov, setOv] = useState<TwinOverview | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedNode, setSelectedNode] = useState<string | null>(null);

  const [whatIfResults, setWhatIfResults] = useState<WhatIfResult[]>([]);
  const [whatIfNote, setWhatIfNote] = useState('');
  const [routeStart, setRouteStart] = useState('HOSP');
  const [routeEnd, setRouteEnd] = useState('FIRE_STN');
  const [routeMode, setRouteMode] = useState<'shortest' | 'congestion_aware' | 'emergency'>('emergency');
  const [routeClosed, setRouteClosed] = useState<string[]>([]);
  const [routeRes, setRouteRes] = useState<RouteResult | null>(null);
  const [historyData, setHistoryData] = useState<{
    sessions: { sessionId: string; scenarioName: string; status: string; simTimeSec: number; startedAt: string }[];
    results: WhatIfResult[];
  } | null>(null);

  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      const data = await twinApi.overview(token);
      setOv(data);
      if (activeTab === 'history') {
        setHistoryData(await twinApi.history(token));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load Digital Twin.');
    } finally {
      setLoading(false);
    }
  }, [token, activeTab]);

  useEffect(() => {
    if (panelOpen && token) load();
  }, [panelOpen, token, activeTab, load]);

  if (!panelOpen) return null;

  const surfaceCls = isDay ? 'ref-glass-day text-slate-900' : 'ref-glass-night text-slate-100';
  const cardCls = isDay ? 'bg-white/60 border-slate-900/10' : 'bg-slate-900/55 border-white/10';
  const inputCls = isDay ? 'bg-white/80 border-slate-900/15 text-slate-900' : 'bg-slate-900/80 border-white/15 text-white';

  const runDefaultWhatIf = async () => {
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      const res = await twinApi.compareWhatIf(token, [
        { name: 'A: Baseline (Fixed 24s)', signalMode: 'FIXED', nsGreenSec: 24, ewGreenSec: 24, arrivalRatePerSec: 0.45, durationSec: 180 },
        { name: 'B: Adaptive Timing', signalMode: 'ADAPTIVE', nsGreenSec: 28, ewGreenSec: 24, arrivalRatePerSec: 0.45, durationSec: 180 },
        { name: 'C: Surge Volume (+65%)', signalMode: 'ADAPTIVE', nsGreenSec: 28, ewGreenSec: 28, arrivalRatePerSec: 0.75, durationSec: 180 },
        { name: 'D: Central Spine Closed', signalMode: 'ADAPTIVE', closedRoadIds: ['RD-J1-J2'], arrivalRatePerSec: 0.45, durationSec: 180 },
      ]);
      setWhatIfResults(res.results);
      setWhatIfNote(res.disclaimer);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'What-If comparison failed.');
    } finally {
      setLoading(false);
    }
  };

  const simAction = async (act: 'pause' | 'resume' | 'stop' | 'reset' | 'step', steps = 10) => {
    if (!token) return;
    try {
      const snap = await twinApi.controlSim(token, act, steps);
      setOv((prev) => (prev ? { ...prev, simulation: snap } : prev));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Simulation control failed.');
    }
  };

  const nodesById = new Map((ov?.nodes || []).map((n) => [n.nodeId, n]));
  const mapX = (lx: number) => 200 + lx * 1.4;
  const mapY = (ly: number) => 175 + ly * 1.15;

  return (
    <div className="pointer-events-auto fixed inset-x-3 top-16 bottom-3 z-50 flex items-center justify-center">
      <div className={`w-full max-w-6xl h-full max-h-[84vh] rounded-3xl shadow-2xl flex flex-col overflow-hidden ${surfaceCls}`}>
        <div className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-2 border-b border-current/10">
          <div className="flex items-center gap-2.5">
            <MapIcon className="w-5 h-5 text-[#2563eb]" />
            <div>
              <h2 className="text-sm font-bold tracking-wide">Smart City Digital Twin & Traffic Simulation</h2>
              <p className="text-[10.5px] opacity-70">
                Phase 13 · Isolated Virtual Network · Conflict-Free Signals · Zero Live Controller Override
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {token && (
              <button onClick={load} className="h-8 px-2.5 rounded-full border border-current/15 text-[11px] font-semibold flex items-center gap-1 hover:bg-black/10">
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
              </button>
            )}
            <button onClick={() => setPanelOpen(false)} aria-label="Close Digital Twin" className="w-8 h-8 rounded-full border border-current/15 flex items-center justify-center hover:bg-black/10">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {!token ? (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center gap-3">
            <ShieldAlert className="w-10 h-10 text-[#2563eb] opacity-85" />
            <h3 className="text-base font-bold">Authentication Required</h3>
            <p className="text-xs max-w-md opacity-80">Sign in to inspect the Digital Twin network, run What-If scenarios, and optimize simulated routes.</p>
            <button onClick={() => setAuthDialogOpen(true)} className="mt-2 h-9 px-5 rounded-full bg-[#2563eb] text-white text-xs font-semibold">Sign In</button>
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

            {error && <div className="mx-4 mt-3 px-3 py-2 rounded-xl bg-red-500/15 border border-red-500/35 text-xs">{error}</div>}

            <div className="flex-1 overflow-y-auto p-4 space-y-4">
              {/* TAB 1: MAP & OVERVIEW */}
              {activeTab === 'map' && ov && (
                <>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    <div className={`p-3 rounded-2xl border ${cardCls}`}><div className="text-[10px] opacity-70">Nodes / Intersections</div><div className="text-lg font-bold">{ov.summary.totalNodes} / {ov.summary.intersections}</div></div>
                    <div className={`p-3 rounded-2xl border ${cardCls}`}><div className="text-[10px] opacity-70">Active / Total Roads</div><div className="text-lg font-bold">{ov.summary.activeRoads} / {ov.summary.totalRoads}</div></div>
                    <div className={`p-3 rounded-2xl border ${cardCls}`}><div className="text-[10px] opacity-70">Linked Cameras</div><div className="text-lg font-bold">{ov.summary.camerasLinked}</div></div>
                    <div className={`p-3 rounded-2xl border ${cardCls}`}><div className="text-[10px] opacity-70">Connectivity</div><div className={`text-lg font-bold ${ov.summary.networkValid ? 'text-emerald-600' : 'text-red-600'}`}>{ov.summary.networkValid ? 'VALID' : 'WARNING'}</div></div>
                  </div>

                  <div className="grid md:grid-cols-3 gap-3">
                    <div className={`md:col-span-2 p-3 rounded-2xl border ${cardCls}`}>
                      <div className="text-xs font-bold mb-1">Logical Road-Network Map (Simulation Coordinates — Not Real-World GPS)</div>
                      <svg viewBox="0 0 400 350" className="w-full h-72 rounded-xl bg-slate-950/10 dark:bg-slate-950/40">
                        {ov.roads.map((r) => {
                          const a = nodesById.get(r.startNode);
                          const b = nodesById.get(r.endNode);
                          if (!a || !b) return null;
                          const inRoute = routeRes?.primaryRoute?.roads.includes(r.roadId);
                          const stroke = inRoute ? '#10b981' : r.status === 'ACTIVE' ? '#3b82f6' : '#ef4444';
                          return (
                            <line
                              key={r.roadId}
                              x1={mapX(a.logicalX)}
                              y1={mapY(a.logicalY)}
                              x2={mapX(b.logicalX)}
                              y2={mapY(b.logicalY)}
                              stroke={stroke}
                              strokeWidth={inRoute ? 6 : 4}
                              strokeDasharray={r.status === 'ACTIVE' ? undefined : '6 4'}
                              opacity={0.85}
                            />
                          );
                        })}
                        {ov.nodes.map((n) => (
                          <g key={n.nodeId} onClick={() => setSelectedNode(n.nodeId)} className="cursor-pointer">
                            <circle
                              cx={mapX(n.logicalX)}
                              cy={mapY(n.logicalY)}
                              r={n.nodeType === 'intersection' ? 13 : 9}
                              fill={n.nodeType === 'hospital' ? '#ef4444' : n.nodeType === 'fire_station' ? '#f97316' : n.nodeType === 'intersection' ? '#2563eb' : '#64748b'}
                              stroke="#fff"
                              strokeWidth={selectedNode === n.nodeId ? 3 : 1.5}
                            />
                            <text x={mapX(n.logicalX)} y={mapY(n.logicalY) - 17} textAnchor="middle" className="fill-current text-[10px] font-bold">
                              {n.nodeId}
                            </text>
                          </g>
                        ))}
                      </svg>
                    </div>

                    <div className={`p-3.5 rounded-2xl border text-xs space-y-2 ${cardCls}`}>
                      <div className="font-bold">Linked Real Cameras (Privacy Shield Active)</div>
                      {ov.cameras.map((c) => (
                        <div key={c.cameraId} className={`p-2 rounded-xl border ${cardCls}`}>
                          <div className="flex justify-between font-semibold"><span>{c.cameraId}</span><span>{c.freshness}</span></div>
                          <div className="text-[10px] opacity-70">{c.status} · Zone {c.zoneId || 'N/A'} · Vehicles: {c.vehicleCount ?? 'N/A'}</div>
                        </div>
                      ))}
                      <div className="text-[10px] opacity-70 pt-1">{ov.dataPolicy}</div>
                    </div>
                  </div>
                </>
              )}

              {/* TAB 2: ROAD NETWORK */}
              {activeTab === 'network' && ov && (
                <div className="space-y-2 text-xs">
                  {ov.connectivity.warnings.map((w) => (
                    <div key={w} className="p-2.5 rounded-xl bg-amber-500/15 border border-amber-500/35">{w}</div>
                  ))}
                  <div className="grid sm:grid-cols-2 gap-2">
                    {ov.roads.map((r) => (
                      <div key={r.roadId} className={`p-3 rounded-xl border flex items-center justify-between gap-2 ${cardCls}`}>
                        <div>
                          <div className="font-semibold">{r.roadName} ({r.roadId})</div>
                          <div className="text-[10.5px] opacity-70">{r.startNode} ↔ {r.endNode} · {r.lanes} lanes · {r.lengthM}m · Cap {r.capacityVeh}</div>
                        </div>
                        <select
                          value={r.status}
                          onChange={async (e) => {
                            await twinApi.updateRoadStatus(token, r.roadId, e.target.value as 'ACTIVE' | 'DISABLED' | 'CLOSED' | 'BLOCKED');
                            load();
                          }}
                          className={`h-7 px-2 rounded-lg border text-[10.5px] ${inputCls}`}
                        >
                          <option value="ACTIVE">ACTIVE</option>
                          <option value="CLOSED">CLOSED</option>
                          <option value="BLOCKED">BLOCKED</option>
                          <option value="DISABLED">DISABLED</option>
                        </select>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* TAB 3: LIVE SIMULATION */}
              {activeTab === 'simulation' && ov && (
                <div className="space-y-3 text-xs">
                  <div className="p-3 rounded-xl border border-amber-500/40 bg-amber-500/10">{ov.simulation.safetyNotice}</div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      onClick={async () => {
                        const s = await twinApi.startSim(token, { name: 'Interactive Twin Run', arrivalRatePerSec: 0.45, signalMode: 'ADAPTIVE', closedRoadIds: [], emergencyPriority: false });
                        setOv((prev) => (prev ? { ...prev, simulation: s } : prev));
                      }}
                      className="h-8 px-3 rounded-full bg-emerald-600 text-white font-semibold flex items-center gap-1"
                    >
                      <Play className="w-3.5 h-3.5" /> Start
                    </button>
                    <button onClick={() => simAction('pause')} className="h-8 px-3 rounded-full border border-current/20 font-semibold flex items-center gap-1"><Pause className="w-3.5 h-3.5" /> Pause</button>
                    <button onClick={() => simAction('resume')} className="h-8 px-3 rounded-full border border-current/20 font-semibold flex items-center gap-1"><Play className="w-3.5 h-3.5" /> Resume</button>
                    <button onClick={() => simAction('step', 10)} className="h-8 px-3 rounded-full bg-[#2563eb] text-white font-semibold flex items-center gap-1"><StepForward className="w-3.5 h-3.5" /> Step +10s</button>
                    <button onClick={() => simAction('reset')} className="h-8 px-3 rounded-full border border-current/20 font-semibold flex items-center gap-1"><RotateCcw className="w-3.5 h-3.5" /> Reset</button>
                    <button onClick={() => simAction('stop')} className="h-8 px-3 rounded-full bg-red-600 text-white font-semibold flex items-center gap-1"><Square className="w-3.5 h-3.5" /> Stop</button>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                    <div className={`p-3 rounded-2xl border ${cardCls}`}>Status: <b>{ov.simulation.status}</b></div>
                    <div className={`p-3 rounded-2xl border ${cardCls}`}>Sim Time: <b>{ov.simulation.simTimeSec}s</b></div>
                    <div className={`p-3 rounded-2xl border ${cardCls}`}>Active Veh: <b>{ov.simulation.activeVehicles}</b></div>
                    <div className={`p-3 rounded-2xl border ${cardCls}`}>Completed: <b>{ov.simulation.completedVehicles}</b></div>
                    <div className={`p-3 rounded-2xl border ${cardCls}`}>Max Queue: <b>{ov.simulation.maxQueueLen}</b></div>
                  </div>
                </div>
              )}

              {/* TAB 4: WHAT-IF */}
              {activeTab === 'whatif' && (
                <div className="space-y-3 text-xs">
                  <button onClick={runDefaultWhatIf} className="h-9 px-4 rounded-full bg-[#2563eb] text-white font-semibold">
                    Run 4-Scenario Comparison (A/B/C/D)
                  </button>
                  {whatIfNote && <div className="p-2.5 rounded-xl border border-amber-500/35 bg-amber-500/10">{whatIfNote}</div>}
                  {whatIfResults.length > 0 && (
                    <div className={`p-3.5 rounded-2xl border ${cardCls}`}>
                      <div className="h-64">
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart data={whatIfResults}>
                            <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
                            <XAxis dataKey="scenarioName" tick={{ fontSize: 10 }} />
                            <YAxis tick={{ fontSize: 10 }} />
                            <Tooltip />
                            <Legend />
                            <Bar dataKey="throughput" fill="#2563eb" name="Throughput (veh)" />
                            <Bar dataKey="maxQueueLen" fill="#ef4444" name="Max Queue" />
                            <Bar dataKey="avgWaitSec" fill="#f59e0b" name="Avg Wait (s)" />
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* TAB 5: ROUTING */}
              {activeTab === 'routing' && ov && (
                <div className="space-y-3 text-xs">
                  <div className="flex flex-wrap gap-2 items-center">
                    <select value={routeStart} onChange={(e) => setRouteStart(e.target.value)} className={`h-8 px-2.5 rounded-xl border ${inputCls}`}>
                      {ov.nodes.map((n) => <option key={n.nodeId} value={n.nodeId}>{n.nodeId} ({n.name})</option>)}
                    </select>
                    <span>→</span>
                    <select value={routeEnd} onChange={(e) => setRouteEnd(e.target.value)} className={`h-8 px-2.5 rounded-xl border ${inputCls}`}>
                      {ov.nodes.map((n) => <option key={n.nodeId} value={n.nodeId}>{n.nodeId} ({n.name})</option>)}
                    </select>
                    <select value={routeMode} onChange={(e) => setRouteMode(e.target.value as 'shortest' | 'congestion_aware' | 'emergency')} className={`h-8 px-2.5 rounded-xl border ${inputCls}`}>
                      <option value="shortest">Shortest Path</option>
                      <option value="congestion_aware">Congestion-Aware</option>
                      <option value="emergency">Emergency Corridor</option>
                    </select>
                    <button
                      onClick={async () => setRouteRes(await twinApi.route(token, routeStart, routeEnd, routeMode, routeClosed))}
                      className="h-8 px-4 rounded-full bg-[#2563eb] text-white font-semibold"
                    >
                      Compute Route
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {ov.roads.map((r) => (
                      <button
                        key={r.roadId}
                        onClick={() => setRouteClosed((prev) => prev.includes(r.roadId) ? prev.filter((x) => x !== r.roadId) : [...prev, r.roadId])}
                        className={`px-2 py-0.5 rounded-full border text-[10px] ${routeClosed.includes(r.roadId) ? 'bg-red-600 text-white border-transparent' : 'border-current/20'}`}
                      >
                        {routeClosed.includes(r.roadId) ? `Closed: ${r.roadId}` : `Block ${r.roadId}`}
                      </button>
                    ))}
                  </div>
                  {routeRes && (
                    <div className={`p-3.5 rounded-2xl border space-y-1 ${cardCls}`}>
                      <div className="font-bold">{routeRes.found ? `Primary Route: ${routeRes.primaryRoute?.nodes.join(' → ')}` : routeRes.warning}</div>
                      {routeRes.primaryRoute && (
                        <div className="opacity-75">Distance: {routeRes.primaryRoute.distanceM} m · Est. Time: {routeRes.primaryRoute.estimatedTimeSec} s · Intersections: {routeRes.primaryRoute.intersections.join(', ')}</div>
                      )}
                      {routeRes.alternativeRoutes[0] && (
                        <div className="text-[11px] opacity-75">Alternative: {routeRes.alternativeRoutes[0].nodes.join(' → ')} ({routeRes.alternativeRoutes[0].distanceM} m)</div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* TAB 6: HISTORY */}
              {activeTab === 'history' && historyData && (
                <div className="grid md:grid-cols-2 gap-3 text-xs">
                  <div className={`p-3.5 rounded-2xl border ${cardCls}`}>
                    <div className="font-bold mb-2">Recent Simulation Sessions ({historyData.sessions.length})</div>
                    {historyData.sessions.map((s) => (
                      <div key={s.sessionId} className={`p-2 rounded-xl border mb-1.5 ${cardCls}`}>{s.scenarioName} · {s.status} · {s.simTimeSec}s</div>
                    ))}
                  </div>
                  <div className={`p-3.5 rounded-2xl border ${cardCls}`}>
                    <div className="font-bold mb-2">Saved What-If Results ({historyData.results.length})</div>
                    {historyData.results.map((r) => (
                      <div key={r.resultId} className={`p-2 rounded-xl border mb-1.5 ${cardCls}`}>{r.scenarioName}: Throughput {r.throughput}, Wait {r.avgWaitSec}s ({r.congestionLevel})</div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
};
