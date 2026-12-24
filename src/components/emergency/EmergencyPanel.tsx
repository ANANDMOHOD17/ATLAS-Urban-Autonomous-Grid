import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  Bell,
  CheckCircle2,
  Cpu,
  LogIn,
  Plus,
  Route,
  ShieldCheck,
  Siren,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import {
  EmergencyCategory,
  EmergencyStatus,
  emergencyApi,
} from '../../services/emergencyApi';
import { useCameraStore } from '../../store/cameraStore';
import { EmergencyTab, useEmergencyStore } from '../../store/emergencyStore';
import { useEnvironmentStore } from '../../store/environmentStore';
import { computeDayNightState } from '../../environment/dayNight/dayNightCycle';

const STATUS_BADGE: Record<EmergencyStatus, string> = {
  DETECTED: 'bg-amber-500/20 text-amber-800 dark:text-amber-300 border-amber-500/40',
  PENDING_VERIFICATION: 'bg-amber-500/20 text-amber-800 dark:text-amber-300 border-amber-500/40',
  VERIFIED: 'bg-blue-500/20 text-blue-700 dark:text-blue-300 border-blue-500/40',
  REJECTED: 'bg-slate-500/20 text-slate-700 dark:text-slate-300 border-slate-500/35',
  ACTIVE: 'bg-red-500/20 text-red-700 dark:text-red-300 border-red-500/45',
  COMPLETED: 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border-emerald-500/40',
  CANCELLED: 'bg-slate-500/20 text-slate-700 dark:text-slate-300 border-slate-500/35',
};

const CAT_LABEL: Record<EmergencyCategory, string> = {
  ambulance: 'Ambulance',
  fire_brigade: 'Fire Brigade',
  police_vehicle: 'Police Vehicle',
  other_emergency: 'Other Emergency',
};

export const EmergencyPanel: React.FC = () => {
  const panelOpen = useEmergencyStore((s) => s.panelOpen);
  const setPanelOpen = useEmergencyStore((s) => s.setPanelOpen);
  const activeTab = useEmergencyStore((s) => s.activeTab);
  const setActiveTab = useEmergencyStore((s) => s.setActiveTab);
  const overview = useEmergencyStore((s) => s.overview);
  const wsConnected = useEmergencyStore((s) => s.wsConnected);
  const setOverview = useEmergencyStore((s) => s.setOverview);
  const setWsConnected = useEmergencyStore((s) => s.setWsConnected);
  const error = useEmergencyStore((s) => s.error);
  const setError = useEmergencyStore((s) => s.setError);
  const notice = useEmergencyStore((s) => s.notice);
  const setNotice = useEmergencyStore((s) => s.setNotice);
  const fetchOverview = useEmergencyStore((s) => s.fetchOverview);

  const token = useCameraStore((s) => s.token);
  const user = useCameraStore((s) => s.user);
  const setAuthDialogOpen = useCameraStore((s) => s.setAuthDialogOpen);

  const cityTimeHours = useEnvironmentStore((s) => s.cityTimeHours);
  const isDay = computeDayNightState(cityTimeHours).isDay;

  const [category, setCategory] = useState<EmergencyCategory>('ambulance');
  const [label, setLabel] = useState('AMB-108');
  const [startNode, setStartNode] = useState('J1');
  const [destNode, setDestNode] = useState('HOSP');
  const [source, setSource] = useState<'operator' | 'dispatch'>('operator');
  const [closedRoad, setClosedRoad] = useState('');

  const canOperate = user?.role === 'admin' || user?.role === 'operator';

  useEffect(() => {
    if (!panelOpen || !token || !user) return;
    fetchOverview(token);

    let closed = false;
    let ws: WebSocket | null = null;
    try {
      ws = new WebSocket(emergencyApi.buildWsUrl(token));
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

  if (!panelOpen) return null;

  const cardBg = isDay ? 'bg-white/52 border-slate-900/12' : 'bg-slate-900/58 border-white/12';
  const inputCls = `h-8 px-2.5 rounded-xl text-xs border outline-none focus:ring-2 focus:ring-[#2563eb] ${
    isDay ? 'bg-white/80 border-slate-900/15 text-slate-900' : 'bg-slate-900/80 border-white/15 text-white'
  }`;

  const runAction = async (fn: () => Promise<unknown>, okMsg: string) => {
    if (!token) return;
    setError(null);
    setNotice(null);
    try {
      await fn();
      setNotice(okMsg);
      await fetchOverview(token);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed.');
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    await runAction(
      () =>
        emergencyApi.createRequest(token, {
          vehicleCategory: category,
          vehicleLabel: label.trim() || 'EMG-UNIT',
          source,
          locationMode: 'MANUAL',
          startNode,
          destinationNode: destNode,
        }),
      `Emergency request logged for ${label} (PENDING VERIFICATION).`
    );
  };

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      className="pointer-events-auto fixed inset-0 z-[59] flex items-center justify-center p-3 sm:p-5 bg-slate-950/50 backdrop-blur-sm"
    >
      <div
        className={`w-full max-w-6xl max-h-[92vh] rounded-3xl flex flex-col overflow-hidden shadow-2xl ${
          isDay ? 'ref-glass-day' : 'ref-glass-night'
        }`}
      >
        {/* Header */}
        <div className="px-5 py-3 flex flex-wrap items-center justify-between gap-2.5 border-b border-current/10 shrink-0">
          <div className="flex items-center gap-2.5">
            <Siren className="w-5 h-5 text-red-500" />
            <div>
              <h2 className="text-sm font-bold leading-tight">
                Emergency Vehicle Detection & Green Corridor Command Center (Phase 6)
              </h2>
              <p className="text-[10.5px] opacity-70">
                Verification-Gated Priority · Dijkstra Congestion-Weighted Routing · Conflict-Free Phase 5 Signal Sync
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span className="px-2.5 py-1 rounded-full font-mono text-[10px] font-bold bg-amber-500/20 border border-amber-500/40 text-amber-800 dark:text-amber-200">
              SIMULATION MODE · NO GPS/HARDWARE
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
              aria-label="Close Emergency Center"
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
              { id: 'command' as EmergencyTab, label: 'Command & Verification', icon: Siren },
              { id: 'corridor' as EmergencyTab, label: 'Green Corridors & Routes', icon: Route },
              { id: 'events' as EmergencyTab, label: 'Notifications & Audit', icon: Bell },
              { id: 'detector' as EmergencyTab, label: 'Detector & Privacy', icon: Cpu },
            ]).map(({ id, label: lbl, icon: Icon }) => (
              <button
                key={id}
                onClick={() => setActiveTab(id)}
                className={`px-3 py-1.5 rounded-full text-xs font-semibold flex items-center gap-1.5 transition ${
                  activeTab === id ? 'bg-red-600 text-white' : `${cardBg} opacity-80 hover:opacity-100`
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {lbl}
              </button>
            ))}
          </div>
        )}

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {!user ? (
            <div className={`rounded-2xl border p-8 text-center space-y-3 ${cardBg}`}>
              <Siren className="w-8 h-8 mx-auto text-red-500 opacity-80" />
              <h3 className="text-sm font-bold">Sign In Required for Emergency Command Center</h3>
              <p className="text-xs opacity-75 max-w-md mx-auto">
                Emergency verification, green corridor approval, and audit logs require server-side RBAC authentication.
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

              {/* TAB 1: COMMAND & VERIFICATION */}
              {activeTab === 'command' && overview && (
                <div className="space-y-4">
                  {/* KPI Strip */}
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
                    {[
                      { l: 'Total Requests', v: overview.summary.totalRequests },
                      { l: 'Pending Verify', v: overview.summary.pendingVerification },
                      { l: 'Verified', v: overview.summary.verified },
                      { l: 'Active', v: overview.summary.active },
                      { l: 'Completed', v: overview.summary.completed },
                      { l: 'Active Corridors', v: overview.summary.activeCorridors },
                    ].map((k) => (
                      <div key={k.l} className={`p-3 rounded-2xl border ${cardBg}`}>
                        <div className="text-[10px] opacity-70">{k.l}</div>
                        <div className="text-xl font-bold">{k.v}</div>
                      </div>
                    ))}
                  </div>

                  {/* Create Manual / Dispatch Request Form */}
                  {canOperate && (
                    <form onSubmit={handleCreate} className={`rounded-2xl border p-4 space-y-2.5 text-xs ${cardBg}`}>
                      <div className="font-bold flex items-center gap-1.5">
                        <Plus className="w-3.5 h-3.5 text-red-500" />
                        Create Emergency Request (Manual / Authorized Dispatch — SIMULATION)
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-6 gap-2">
                        <select value={category} onChange={(e) => setCategory(e.target.value as EmergencyCategory)} className={inputCls}>
                          <option value="ambulance">Ambulance</option>
                          <option value="fire_brigade">Fire Brigade</option>
                          <option value="police_vehicle">Police Vehicle</option>
                          <option value="other_emergency">Other Emergency</option>
                        </select>
                        <input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="AMB-108" className={`${inputCls} font-mono`} />
                        <select value={source} onChange={(e) => setSource(e.target.value as 'operator' | 'dispatch')} className={inputCls}>
                          <option value="operator">Operator Manual</option>
                          <option value="dispatch">Dispatch Feed</option>
                        </select>
                        <select value={startNode} onChange={(e) => setStartNode(e.target.value)} className={`${inputCls} font-mono`}>
                          {overview.nodes.map((n) => <option key={n.id} value={n.id}>From: {n.id}</option>)}
                        </select>
                        <select value={destNode} onChange={(e) => setDestNode(e.target.value)} className={`${inputCls} font-mono`}>
                          {overview.nodes.map((n) => <option key={n.id} value={n.id}>To: {n.id}</option>)}
                        </select>
                        <button type="submit" className="h-8 rounded-xl bg-red-600 hover:bg-red-700 text-white font-semibold">
                          Log Request
                        </button>
                      </div>
                    </form>
                  )}

                  {/* Requests Table */}
                  <div className={`rounded-2xl border overflow-x-auto ${cardBg}`}>
                    <table className="w-full text-left border-collapse min-w-[780px] text-[11px]">
                      <thead>
                        <tr className="border-b border-current/10 text-[9.5px] uppercase opacity-70">
                          <th className="py-2 px-3">ID & Vehicle</th>
                          <th className="py-2 px-3">Source / Loc Mode</th>
                          <th className="py-2 px-3">Route (Start → Dest)</th>
                          <th className="py-2 px-3">Status</th>
                          <th className="py-2 px-3">Operator</th>
                          <th className="py-2 px-3 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-current/10">
                        {overview.requests.length === 0 ? (
                          <tr>
                            <td colSpan={6} className="py-8 text-center opacity-65">
                              No emergency requests recorded yet. Create one above to test verification and Green Corridor routing.
                            </td>
                          </tr>
                        ) : (
                          overview.requests.map((r) => (
                            <tr key={r.id}>
                              <td className="py-2 px-3">
                                <div className="font-mono font-bold">{r.id} · {r.vehicleLabel}</div>
                                <div className="text-[10px] opacity-75">{CAT_LABEL[r.vehicleCategory]}</div>
                              </td>
                              <td className="py-2 px-3 font-mono text-[10px]">
                                {r.source} · {r.locationMode}
                                {r.confidence !== null ? ` (${Math.round(r.confidence * 100)}%)` : ''}
                              </td>
                              <td className="py-2 px-3 font-mono text-[10.5px]">
                                {r.startNode} → {r.destinationNode || 'UNASSIGNED'} (at {r.currentNode})
                              </td>
                              <td className="py-2 px-3">
                                <span className={`px-2 py-0.5 rounded-full font-mono text-[9px] font-bold border ${STATUS_BADGE[r.status]}`}>
                                  {r.status}
                                </span>
                              </td>
                              <td className="py-2 px-3 font-mono text-[10px] opacity-80">{r.assignedOperator || '—'}</td>
                              <td className="py-2 px-3">
                                {canOperate && token && (
                                  <div className="flex items-center justify-end gap-1">
                                    {(r.status === 'PENDING_VERIFICATION' || r.status === 'DETECTED') && (
                                      <>
                                        <button
                                          onClick={() => runAction(() => emergencyApi.verify(token, r.id), `${r.id} verified.`)}
                                          className="px-2.5 py-1 rounded-full bg-emerald-600 text-white text-[10px] font-semibold"
                                        >
                                          Verify
                                        </button>
                                        <button
                                          onClick={() => runAction(() => emergencyApi.reject(token, r.id), `${r.id} rejected.`)}
                                          className="px-2.5 py-1 rounded-full border border-current/20 text-[10px] font-semibold"
                                        >
                                          Reject
                                        </button>
                                      </>
                                    )}
                                    {r.status === 'VERIFIED' && (
                                      <button
                                        onClick={() => {
                                          runAction(
                                            () => emergencyApi.proposeCorridor(token, r.id, r.destinationNode || 'HOSP', closedRoad ? [closedRoad] : []),
                                            `Green Corridor proposed for ${r.id}. Open Green Corridors tab to approve.`
                                          );
                                          setActiveTab('corridor');
                                        }}
                                        className="px-2.5 py-1 rounded-full bg-[#2563eb] text-white text-[10px] font-semibold"
                                      >
                                        Plan Corridor
                                      </button>
                                    )}
                                    {r.status === 'ACTIVE' && (
                                      <button
                                        onClick={() => runAction(() => emergencyApi.completeEmergency(token, r.id), `${r.id} completed.`)}
                                        className="px-2.5 py-1 rounded-full bg-emerald-600 text-white text-[10px] font-semibold"
                                      >
                                        Complete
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
                </div>
              )}

              {/* TAB 2: GREEN CORRIDORS & ROUTES */}
              {activeTab === 'corridor' && overview && (
                <div className="space-y-3">
                  <div className={`rounded-2xl border p-3 flex flex-wrap items-center justify-between gap-2 text-xs ${cardBg}`}>
                    <span>Optional Road Closure Exclusion (applies when planning new corridors):</span>
                    <select value={closedRoad} onChange={(e) => setClosedRoad(e.target.value)} className={`${inputCls} font-mono`}>
                      <option value="">None (all roads open)</option>
                      <option value="J1-J2">J1-J2 (Central Spine Ave)</option>
                      <option value="J1-J3">J1-J3 (Downtown Express)</option>
                      <option value="J2-J4">J2-J4 (Greenview Blvd)</option>
                      <option value="J3-J4">J3-J4 (Hospital Corridor)</option>
                    </select>
                  </div>

                  {overview.corridors.length === 0 ? (
                    <div className={`rounded-2xl border p-8 text-center text-xs opacity-70 ${cardBg}`}>
                      No green corridors planned yet. Verify an emergency request and click <strong>Plan Corridor</strong>.
                    </div>
                  ) : (
                    overview.corridors.map((c) => (
                      <div key={c.id} className={`rounded-2xl border p-4 space-y-3 text-xs ${cardBg}`}>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <div className="font-mono font-bold text-sm">
                              {c.id} · {c.emergencyId} · [{c.status}] · Approval: {c.approvalStatus}
                            </div>
                            <div className="text-[10.5px] opacity-75">
                              Route: <strong className="font-mono">{c.route.nodes.join(' → ')}</strong> · {c.route.distanceM}m · ETA ~{c.route.etaSec}s
                              {c.route.alternativeRoute
                                ? ` · Alt: ${c.route.alternativeRoute.nodes.join(' → ')} (${c.route.alternativeRoute.etaSec}s)`
                                : ''}
                            </div>
                          </div>
                          {canOperate && token && (
                            <div className="flex items-center gap-1.5">
                              {c.status === 'PROPOSED' && (
                                <button
                                  onClick={() => runAction(() => emergencyApi.approveCorridor(token, c.id), `Approved & activated SIMULATED corridor ${c.id}.`)}
                                  className="px-3 py-1.5 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-[11px]"
                                >
                                  Approve & Activate (Sim)
                                </button>
                              )}
                              {(c.status === 'PROPOSED' || c.status === 'ACTIVE') && (
                                <button
                                  onClick={() => runAction(() => emergencyApi.cancelCorridor(token, c.id, 'Operator cancelled'), `Cancelled corridor ${c.id}.`)}
                                  className="px-3 py-1.5 rounded-full bg-red-600/85 hover:bg-red-700 text-white font-semibold text-[11px]"
                                >
                                  Cancel
                                </button>
                              )}
                            </div>
                          )}
                        </div>

                        {/* Simulated Progress Bar */}
                        <div className="space-y-1">
                          <div className="flex justify-between font-mono text-[10px]">
                            <span>SIMULATED Progress: {c.progressPct}%</span>
                            <span>Current: {c.currentIntersection || '—'} · Next: {c.nextIntersection || 'Destination'}</span>
                          </div>
                          <div className="h-2 rounded-full bg-black/15 overflow-hidden">
                            <div className="h-full bg-emerald-500 transition-all duration-500" style={{ width: `${c.progressPct}%` }} />
                          </div>
                        </div>

                        {/* Intersections Plan */}
                        <div className="flex flex-wrap gap-2">
                          {c.intersections.map((ip) => (
                            <div key={ip.intersectionId} className="px-3 py-1.5 rounded-xl bg-black/5 dark:bg-white/5 font-mono text-[10px] border border-current/10">
                              <strong>{ip.intersectionId}</strong> ({ip.approachAxis}) · {ip.status} · {ip.currentPhase}
                            </div>
                          ))}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}

              {/* TAB 3: NOTIFICATIONS & AUDIT */}
              {activeTab === 'events' && overview && (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-[11px]">
                  <div className={`rounded-2xl border p-4 space-y-2 ${cardBg}`}>
                    <div className="font-bold text-xs flex items-center gap-1.5">
                      <Bell className="w-4 h-4 text-amber-500" />
                      Real-Time Notifications ({overview.notifications.length})
                    </div>
                    <div className="max-h-[300px] overflow-y-auto space-y-1.5">
                      {overview.notifications.length === 0 ? (
                        <div className="opacity-65 py-4 text-center">No notifications yet.</div>
                      ) : (
                        overview.notifications.map((n) => (
                          <div key={n.id} className="p-2 rounded-xl bg-black/5 dark:bg-white/5 flex items-start justify-between gap-2">
                            <div>
                              <div className="font-mono text-[9.5px] font-bold">{n.eventType} · {n.severity}</div>
                              <div>{n.message}</div>
                            </div>
                            {canOperate && token && !n.acknowledged && (
                              <button
                                onClick={() => runAction(() => emergencyApi.ackNotification(token, n.id), 'Notification acknowledged.')}
                                className="px-2 py-0.5 rounded-full border border-current/20 text-[9.5px]"
                              >
                                Ack
                              </button>
                            )}
                          </div>
                        ))
                      )}
                    </div>
                  </div>

                  <div className={`rounded-2xl border p-4 space-y-2 ${cardBg}`}>
                    <div className="font-bold text-xs">Audit Event History ({overview.events.length})</div>
                    <div className="max-h-[300px] overflow-y-auto space-y-1.5 font-mono text-[10px]">
                      {overview.events.length === 0 ? (
                        <div className="opacity-65 py-4 text-center font-sans">No emergency audit events yet.</div>
                      ) : (
                        overview.events.map((ev) => (
                          <div key={ev.id} className="p-2 rounded-xl bg-black/5 dark:bg-white/5">
                            <div className="font-bold">{ev.eventType} · {ev.emergencyId || '—'} · {new Date(ev.timestamp).toLocaleTimeString()}</div>
                            <div className="font-sans opacity-85">{ev.actor} ({ev.role}) — {ev.detail}</div>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 4: DETECTOR & PRIVACY */}
              {activeTab === 'detector' && overview && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                  <div className={`rounded-2xl border p-4 space-y-2 ${cardBg}`}>
                    <div className="font-bold flex items-center gap-1.5">
                      <AlertTriangle className="w-4 h-4 text-amber-500" />
                      Emergency Vehicle Detection Model Status
                    </div>
                    <div className="flex justify-between"><span className="opacity-70">Custom Model Slot</span><span className="font-mono">{overview.detector.modelFile}</span></div>
                    <div className="flex justify-between"><span className="opacity-70">Status</span><span className="font-mono font-bold text-amber-700 dark:text-amber-300">{overview.detector.loadStatus}</span></div>
                    <div className="flex justify-between"><span className="opacity-70">White-Van Heuristic Used?</span><span className="font-mono font-bold">NO (Strictly disabled)</span></div>
                    <div className="flex justify-between"><span className="opacity-70">Auto Corridor Activation?</span><span className="font-mono font-bold">NO (Approval mandatory)</span></div>
                    <p className="text-[10.5px] opacity-80 pt-1 border-t border-current/10">
                      {overview.detector.note}
                    </p>
                  </div>

                  <div className={`rounded-2xl border p-4 space-y-2 ${cardBg}`}>
                    <div className="font-bold flex items-center gap-1.5">
                      <ShieldCheck className="w-4 h-4 text-emerald-500" />
                      Safety & PS-06 Privacy Compliance
                    </div>
                    <ul className="space-y-1 text-[11.5px]">
                      <li>✓ Visual detections require explicit operator verification</li>
                      <li>✓ Yellow & All-Red clearance never skipped on priority transitions</li>
                      <li>✓ Pedestrian safety & conflict-free Phase 5 invariant enforced</li>
                      <li>✓ No face recognition, citizen ID, or plate-owner lookup</li>
                      <li>✓ Local-only anonymized video pipeline reused</li>
                      <li>✓ Clearly labeled SIMULATION MODE (no physical GPS or traffic lights)</li>
                    </ul>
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
