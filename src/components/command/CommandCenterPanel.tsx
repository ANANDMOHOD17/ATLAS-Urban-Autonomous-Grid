import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Bell,
  Camera,
  Check,
  CheckCheck,
  Download,
  FileBarChart2,
  LayoutDashboard,
  MapPin,
  Radio,
  RefreshCw,
  ShieldAlert,
  Siren,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { computeDayNightState } from '../../environment/dayNight/dayNightCycle';
import {
  CommandEvent,
  CommandNotification,
  CommandOverview,
  CommandReport,
  EscalationRule,
  ExternalChannelInfo,
  MapResource,
  ServiceHealthItem,
  UnifiedIncident,
  buildCommandWsUrl,
  commandApi,
} from '../../services/commandApi';
import { useCameraStore } from '../../store/cameraStore';
import { CommandTab, useCommandStore } from '../../store/commandStore';
import { useEnvironmentStore } from '../../store/environmentStore';
import { useSecurityStore } from '../../store/securityStore';

const TABS: { id: CommandTab; label: string; icon: React.ReactNode }[] = [
  { id: 'overview', label: 'Overview', icon: <LayoutDashboard className="w-3.5 h-3.5" /> },
  { id: 'notifications', label: 'Notifications', icon: <Bell className="w-3.5 h-3.5" /> },
  { id: 'incidents', label: 'Incidents', icon: <AlertTriangle className="w-3.5 h-3.5" /> },
  { id: 'map', label: 'Map', icon: <MapPin className="w-3.5 h-3.5" /> },
  { id: 'cameras', label: 'Cameras & Traffic', icon: <Camera className="w-3.5 h-3.5" /> },
  { id: 'emergency', label: 'Emergency', icon: <Siren className="w-3.5 h-3.5" /> },
  { id: 'health', label: 'System Health', icon: <Activity className="w-3.5 h-3.5" /> },
  { id: 'reports', label: 'Reports', icon: <FileBarChart2 className="w-3.5 h-3.5" /> },
];

const SEV_BADGE: Record<string, string> = {
  CRITICAL: 'bg-red-500/20 text-red-700 dark:text-red-300 border-red-500/40',
  HIGH: 'bg-orange-500/20 text-orange-700 dark:text-orange-300 border-orange-500/40',
  MEDIUM: 'bg-amber-500/20 text-amber-700 dark:text-amber-300 border-amber-500/40',
  LOW: 'bg-blue-500/20 text-blue-700 dark:text-blue-300 border-blue-500/40',
  INFO: 'bg-slate-500/20 text-slate-700 dark:text-slate-300 border-slate-500/30',
};

const SVC_BADGE: Record<string, string> = {
  Operational: 'bg-emerald-500/18 text-emerald-700 dark:text-emerald-300 border-emerald-500/40',
  Degraded: 'bg-amber-500/18 text-amber-700 dark:text-amber-300 border-amber-500/40',
  Offline: 'bg-red-500/18 text-red-700 dark:text-red-300 border-red-500/40',
  Unknown: 'bg-slate-500/18 text-slate-700 dark:text-slate-300 border-slate-500/30',
};

export const CommandCenterPanel: React.FC = () => {
  const panelOpen = useCommandStore((s) => s.panelOpen);
  const setPanelOpen = useCommandStore((s) => s.setPanelOpen);
  const activeTab = useCommandStore((s) => s.activeTab);
  const setActiveTab = useCommandStore((s) => s.setActiveTab);
  const wsStatus = useCommandStore((s) => s.wsStatus);
  const setWsStatus = useCommandStore((s) => s.setWsStatus);
  const unreadCount = useCommandStore((s) => s.unreadCount);
  const setUnreadCount = useCommandStore((s) => s.setUnreadCount);

  const token = useCameraStore((s) => s.token);
  const user = useCameraStore((s) => s.user);
  const setAuthDialogOpen = useCameraStore((s) => s.setAuthDialogOpen);
  const setSecurityOpen = useSecurityStore((s) => s.setPanelOpen);

  const cityTimeHours = useEnvironmentStore((s) => s.cityTimeHours);
  const isDay = computeDayNightState(cityTimeHours).isDay;

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [overview, setOverview] = useState<CommandOverview | null>(null);
  const [notifications, setNotifications] = useState<CommandNotification[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [extChannels, setExtChannels] = useState<Record<string, ExternalChannelInfo>>({});
  const [escRules, setEscRules] = useState<EscalationRule[]>([]);
  const [notifCat, setNotifCat] = useState('ALL');
  const [notifRead, setNotifRead] = useState('ALL');
  const [notifSearch, setNotifSearch] = useState('');

  const [incidents, setIncidents] = useState<UnifiedIncident[]>([]);
  const [selectedInc, setSelectedInc] = useState<UnifiedIncident | null>(null);
  const [assignUser, setAssignUser] = useState('');
  const [assignNote, setAssignNote] = useState('');

  const [located, setLocated] = useState<MapResource[]>([]);
  const [unlocated, setUnlocated] = useState<MapResource[]>([]);
  const [mapPolicy, setMapPolicy] = useState('');
  const [mapFilter, setMapFilter] = useState<'ALL' | 'camera' | 'intersection' | 'edge_device'>('ALL');

  const [camTraffic, setCamTraffic] = useState<Awaited<ReturnType<typeof commandApi.cameraTrafficOverview>> | null>(null);
  const [emergencyData, setEmergencyData] = useState<Awaited<ReturnType<typeof commandApi.emergencyOverview>> | null>(null);
  const [services, setServices] = useState<ServiceHealthItem[]>([]);
  const [report, setReport] = useState<CommandReport | null>(null);
  const [reportCat, setReportCat] = useState('ALL');
  const [reportFrom, setReportFrom] = useState('');
  const [reportTo, setReportTo] = useState('');

  const wsRef = useRef<WebSocket | null>(null);
  const lastEventIdRef = useRef<string | undefined>(undefined);
  const reconnectTimerRef = useRef<number | null>(null);

  const loadTab = useCallback(
    async (tab: CommandTab) => {
      if (!token) return;
      setLoading(true);
      setError(null);
      try {
        if (tab === 'overview') {
          const ov = await commandApi.overview(token);
          setOverview(ov);
          setUnreadCount(ov.kpis.unreadNotifications);
          setExtChannels(ov.externalChannels);
          if (ov.recentActivity[0]?.eventId) {
            lastEventIdRef.current = ov.recentActivity[0].eventId;
          }
        } else if (tab === 'notifications') {
          const [nr, er] = await Promise.all([
            commandApi.notifications(token, { category: notifCat, readFilter: notifRead, search: notifSearch }),
            commandApi.escalationRules(token),
          ]);
          setNotifications(nr.notifications);
          setUnreadCount(nr.unreadCount);
          setCategories(nr.categories);
          setExtChannels(nr.externalChannels);
          setEscRules(er.rules);
        } else if (tab === 'incidents') {
          const res = await commandApi.unifiedIncidents(token);
          setIncidents(res.incidents);
        } else if (tab === 'map') {
          const res = await commandApi.mapResources(token);
          setLocated(res.located);
          setUnlocated(res.unlocated);
          setMapPolicy(res.coordinatePolicy);
        } else if (tab === 'cameras') {
          setCamTraffic(await commandApi.cameraTrafficOverview(token));
        } else if (tab === 'emergency') {
          setEmergencyData(await commandApi.emergencyOverview(token));
        } else if (tab === 'health') {
          const res = await commandApi.health(token);
          setServices(res.services);
          setExtChannels(res.externalChannels);
        } else if (tab === 'reports') {
          const res = await commandApi.reports(token, {
            category: reportCat,
            dateFrom: reportFrom || undefined,
            dateTo: reportTo || undefined,
          });
          setReport(res);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to load Command Center data.');
      } finally {
        setLoading(false);
      }
    },
    [token, notifCat, notifRead, notifSearch, reportCat, reportFrom, reportTo, setUnreadCount]
  );

  // Real-time Authenticated WebSocket with auto-reconnect & RBAC-filtered events
  useEffect(() => {
    if (!panelOpen || !token) {
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
      setWsStatus('DISCONNECTED');
      return;
    }

    let cancelled = false;
    const connect = () => {
      if (cancelled) return;
      setWsStatus(wsStatus === 'DISCONNECTED' ? 'CONNECTING' : 'RECONNECTING');
      const ws = new WebSocket(buildCommandWsUrl(token, lastEventIdRef.current));
      wsRef.current = ws;

      ws.onopen = () => {
        if (!cancelled) setWsStatus('LIVE');
      };
      ws.onmessage = (evt) => {
        try {
          const msg = JSON.parse(evt.data) as {
            type: string;
            event?: CommandEvent;
            notification?: CommandNotification;
            services?: ServiceHealthItem[];
          };
          if (msg.type === 'event' && msg.event) {
            lastEventIdRef.current = msg.event.eventId;
            setOverview((prev) =>
              prev
                ? { ...prev, recentActivity: [msg.event!, ...prev.recentActivity].slice(0, 25) }
                : prev
            );
          } else if (msg.type === 'notification' && msg.notification) {
            setNotifications((prev) => [msg.notification!, ...prev]);
            setUnreadCount(useCommandStore.getState().unreadCount + 1);
          } else if (msg.type === 'health' && msg.services) {
            setServices(msg.services);
          }
        } catch {
          // ignore malformed frames
        }
      };
      ws.onclose = () => {
        if (!cancelled) {
          setWsStatus('RECONNECTING');
          reconnectTimerRef.current = window.setTimeout(connect, 4000);
        }
      };
      ws.onerror = () => ws.close();
    };

    connect();
    return () => {
      cancelled = true;
      if (reconnectTimerRef.current) window.clearTimeout(reconnectTimerRef.current);
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
      setWsStatus('DISCONNECTED');
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [panelOpen, token]);

  useEffect(() => {
    if (panelOpen && token) {
      loadTab(activeTab);
    }
  }, [panelOpen, token, activeTab, loadTab]);

  if (!panelOpen) return null;

  const surfaceCls = isDay ? 'ref-glass-day text-slate-900' : 'ref-glass-night text-slate-100';
  const cardCls = isDay
    ? 'bg-white/60 border-slate-900/10'
    : 'bg-slate-900/55 border-white/10';
  const inputCls = isDay
    ? 'bg-white/80 border-slate-900/15 text-slate-900'
    : 'bg-slate-900/80 border-white/15 text-white';

  const handleAssignSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token || !selectedInc) return;
    try {
      await commandApi.assignIncident(token, {
        resourceType: selectedInc.resourceType,
        resourceId: selectedInc.resourceId,
        assignedTo: assignUser.trim() || undefined,
        note: assignNote.trim() || undefined,
      });
      setAssignNote('');
      await loadTab('incidents');
      setSelectedInc(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Assignment failed.');
    }
  };

  return (
    <div className="pointer-events-auto fixed inset-x-3 top-16 bottom-3 z-50 flex items-center justify-center">
      <div className={`w-full max-w-6xl h-full max-h-[84vh] rounded-3xl shadow-2xl flex flex-col overflow-hidden ${surfaceCls}`}>
        {/* Header */}
        <div className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-2 border-b border-current/10">
          <div className="flex items-center gap-2.5">
            <Radio className="w-5 h-5 text-[#2563eb]" />
            <div>
              <h2 className="text-sm font-bold tracking-wide">Centralized Command Center</h2>
              <p className="text-[10.5px] opacity-70">
                Phase 11 Unified Event Bus · Phases 1–10 Live Integration · RBAC-Filtered Stream
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span
              className={`px-2.5 py-1 rounded-full border text-[10px] font-semibold flex items-center gap-1.5 ${
                wsStatus === 'LIVE'
                  ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                  : 'border-amber-500/40 bg-amber-500/15 text-amber-700 dark:text-amber-300'
              }`}
            >
              {wsStatus === 'LIVE' ? <Wifi className="w-3 h-3" /> : <WifiOff className="w-3 h-3" />}
              WS {wsStatus}
            </span>

            {token && (
              <button
                onClick={() => loadTab(activeTab)}
                className="h-8 px-2.5 rounded-full border border-current/15 text-[11px] font-medium flex items-center gap-1 hover:bg-black/10 transition"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                Refresh
              </button>
            )}
            <button
              onClick={() => setPanelOpen(false)}
              aria-label="Close Command Center"
              className="w-8 h-8 rounded-full border border-current/15 flex items-center justify-center hover:bg-black/10 transition"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {!token ? (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center gap-3">
            <ShieldAlert className="w-10 h-10 text-[#2563eb] opacity-85" />
            <h3 className="text-base font-bold">Authentication Required</h3>
            <p className="text-xs max-w-md opacity-80">
              Sign in with your RBAC account to access the Centralized Command Center, real-time event stream,
              notifications, unified incidents, and operational reports.
            </p>
            <button
              onClick={() => setAuthDialogOpen(true)}
              className="mt-2 h-9 px-5 rounded-full bg-[#2563eb] hover:bg-blue-700 text-white text-xs font-semibold transition"
            >
              Sign In
            </button>
          </div>
        ) : (
          <>
            {/* Navigation Tabs */}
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
                  <span>{t.label}</span>
                  {t.id === 'notifications' && unreadCount > 0 && (
                    <span className="min-w-[16px] h-4 px-1 rounded-full bg-red-500 text-white text-[9px] font-bold flex items-center justify-center">
                      {unreadCount}
                    </span>
                  )}
                </button>
              ))}
            </div>

            {error && (
              <div className="mx-4 mt-3 px-3 py-2 rounded-xl bg-red-500/15 border border-red-500/35 text-red-700 dark:text-red-300 text-xs flex items-center justify-between">
                <span>{error}</span>
                <button onClick={() => setError(null)} className="text-[11px] underline">Dismiss</button>
              </div>
            )}

            {/* Main Scrollable Content */}
            <div className="flex-1 overflow-y-auto p-4 space-y-4">
              {/* TAB 1: OVERVIEW */}
              {activeTab === 'overview' && overview && (
                <>
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
                    {[
                      { label: 'Cameras (On/Total)', val: `${overview.kpis.onlineCameras}/${overview.kpis.totalCameras}` },
                      { label: 'Cameras Offline/Err', val: overview.kpis.offlineCameras },
                      { label: 'Edge Devices Active', val: overview.kpis.activeEdgeDevices },
                      { label: 'Active AI Nodes', val: overview.kpis.activeAiNodes },
                      { label: 'Traffic Condition', val: overview.kpis.trafficCondition },
                      { label: 'Active Incidents', val: overview.kpis.activeIncidents },
                      { label: 'Pending Accidents', val: overview.kpis.pendingAccidents },
                      { label: 'Active Emergencies', val: overview.kpis.activeEmergencies },
                      { label: 'Maint. Alerts', val: overview.kpis.activeMaintenanceAlerts },
                      {
                        label: 'Critical Security',
                        val: overview.kpis.criticalSecurityAlerts === null ? 'Restricted' : overview.kpis.criticalSecurityAlerts,
                      },
                      { label: 'Unread Notifs', val: overview.kpis.unreadNotifications },
                      { label: 'Live WS Clients', val: overview.wsClientsConnected },
                    ].map((k) => (
                      <div key={k.label} className={`p-3 rounded-2xl border ${cardCls}`}>
                        <div className="text-[10px] uppercase tracking-wider opacity-70">{k.label}</div>
                        <div className="text-lg font-bold mt-0.5">{k.val}</div>
                      </div>
                    ))}
                  </div>

                  {/* Operational Status Strip */}
                  <div className={`p-3.5 rounded-2xl border ${cardCls}`}>
                    <div className="text-[11px] font-bold mb-2">Subsystem Operational Status (Real Health Probes)</div>
                    <div className="flex flex-wrap gap-2">
                      {Object.entries(overview.operationalStatus).map(([k, st]) => (
                        <span
                          key={k}
                          className={`px-2.5 py-1 rounded-full border text-[10.5px] font-semibold capitalize ${SVC_BADGE[st] || SVC_BADGE.Unknown}`}
                        >
                          {k.replace(/([A-Z])/g, ' $1')}: {st}
                        </span>
                      ))}
                    </div>
                  </div>

                  {/* Recent Activity Feed */}
                  <div className={`p-3.5 rounded-2xl border ${cardCls}`}>
                    <div className="flex items-center justify-between mb-2.5">
                      <div className="text-[11px] font-bold">Unified Real-Time Activity Feed</div>
                      <span className="text-[10px] opacity-70">Role: {user?.role} · {overview.recentActivity.length} shown</span>
                    </div>
                    {overview.recentActivity.length === 0 ? (
                      <div className="text-xs opacity-70 py-6 text-center">
                        No events recorded yet. Real camera, incident, emergency, maintenance, and security events appear here automatically.
                      </div>
                    ) : (
                      <div className="space-y-1.5">
                        {overview.recentActivity.map((ev) => (
                          <div key={ev.eventId} className={`px-3 py-2 rounded-xl border flex flex-wrap items-center justify-between gap-2 text-xs ${cardCls}`}>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className={`px-1.5 py-0.5 rounded-md border text-[9.5px] font-bold ${SEV_BADGE[ev.severity] || SEV_BADGE.INFO}`}>
                                  {ev.severity}
                                </span>
                                {ev.isTest && (
                                  <span className="px-1.5 py-0.5 rounded-md bg-purple-500/20 text-purple-700 dark:text-purple-300 text-[9.5px] font-bold">
                                    TEST
                                  </span>
                                )}
                                <span className="font-semibold truncate">{ev.title}</span>
                              </div>
                              <div className="text-[10.5px] opacity-75 mt-0.5">
                                {ev.sourceModule} · {ev.category} · {ev.createdAt}
                              </div>
                            </div>
                            {ev.status === 'OPEN' && user?.role !== 'viewer' && user?.role !== 'auditor' ? (
                              <button
                                onClick={async () => {
                                  await commandApi.acknowledgeEvent(token, ev.eventId);
                                  loadTab('overview');
                                }}
                                className="px-2.5 py-1 rounded-full border border-current/20 text-[10px] font-semibold hover:bg-black/10"
                              >
                                Acknowledge
                              </button>
                            ) : (
                              <span className="text-[10px] opacity-70">{ev.status}</span>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </>
              )}

              {/* TAB 2: NOTIFICATIONS */}
              {activeTab === 'notifications' && (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <select value={notifCat} onChange={(e) => setNotifCat(e.target.value)} className={`h-8 px-2.5 rounded-xl border text-xs ${inputCls}`}>
                      <option value="ALL">All Categories</option>
                      {categories.map((c) => <option key={c} value={c}>{c}</option>)}
                    </select>
                    <select value={notifRead} onChange={(e) => setNotifRead(e.target.value)} className={`h-8 px-2.5 rounded-xl border text-xs ${inputCls}`}>
                      <option value="ALL">All Status</option>
                      <option value="UNREAD">Unread</option>
                      <option value="READ">Read</option>
                    </select>
                    <input
                      value={notifSearch}
                      onChange={(e) => setNotifSearch(e.target.value)}
                      placeholder="Search notifications..."
                      className={`h-8 px-3 rounded-xl border text-xs flex-1 min-w-[160px] ${inputCls}`}
                    />
                    <button
                      onClick={async () => { await commandApi.markAllRead(token); loadTab('notifications'); }}
                      className="h-8 px-3 rounded-full bg-[#2563eb] text-white text-[11px] font-semibold flex items-center gap-1"
                    >
                      <CheckCheck className="w-3.5 h-3.5" /> Mark All Read
                    </button>
                    <button
                      onClick={async () => { await commandApi.evaluateEscalations(token); loadTab('notifications'); }}
                      className="h-8 px-3 rounded-full border border-current/20 text-[11px] font-semibold hover:bg-black/10"
                    >
                      Run Escalation Check
                    </button>
                  </div>

                  {/* External channels honesty bar */}
                  <div className={`px-3 py-2 rounded-xl border text-[10.5px] flex flex-wrap gap-3 ${cardCls}`}>
                    <span>Delivery Channels:</span>
                    {Object.entries(extChannels).map(([ch, info]) => (
                      <span key={ch} className={info.configured ? 'text-emerald-600 dark:text-emerald-400 font-semibold' : 'opacity-70'}>
                        {ch.toUpperCase()}: {info.status}
                      </span>
                    ))}
                  </div>

                  <div className="space-y-1.5">
                    {notifications.length === 0 ? (
                      <div className={`p-6 rounded-2xl border text-center text-xs opacity-70 ${cardCls}`}>No notifications match the current filter.</div>
                    ) : notifications.map((n) => (
                      <div key={n.notificationId} className={`p-3 rounded-xl border flex flex-wrap items-center justify-between gap-2 ${cardCls} ${!n.isRead ? 'ring-1 ring-[#2563eb]/40' : 'opacity-80'}`}>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className={`px-1.5 py-0.5 rounded-md border text-[9.5px] font-bold ${SEV_BADGE[n.severity] || SEV_BADGE.INFO}`}>{n.severity}</span>
                            {n.escalated && (
                              <span className="px-1.5 py-0.5 rounded-md bg-red-600 text-white text-[9.5px] font-bold">ESCALATED L{n.escalationLevel}</span>
                            )}
                            {n.isTest && <span className="px-1.5 py-0.5 rounded-md bg-purple-500/20 text-purple-600 text-[9.5px] font-bold">TEST</span>}
                            <span className="text-xs font-semibold">{n.title}</span>
                          </div>
                          <p className="text-[11px] opacity-75 mt-0.5">{n.description}</p>
                          <div className="text-[10px] opacity-60 mt-0.5">{n.category} · Priority {n.priorityScore} · {n.createdAt}</div>
                        </div>
                        <button
                          onClick={async () => {
                            if (n.isRead) await commandApi.markUnread(token, n.notificationId);
                            else await commandApi.markRead(token, n.notificationId);
                            loadTab('notifications');
                          }}
                          className="h-7 px-2.5 rounded-full border border-current/20 text-[10px] font-semibold flex items-center gap-1 hover:bg-black/10"
                        >
                          <Check className="w-3 h-3" /> {n.isRead ? 'Mark Unread' : 'Mark Read'}
                        </button>
                      </div>
                    ))}
                  </div>

                  {escRules.length > 0 && (
                    <div className={`p-3 rounded-2xl border ${cardCls}`}>
                      <div className="text-[11px] font-bold mb-2">Active Escalation Rules</div>
                      <div className="grid sm:grid-cols-2 gap-2 text-[11px]">
                        {escRules.map((r) => (
                          <div key={r.ruleId} className={`p-2.5 rounded-xl border ${cardCls}`}>
                            <div className="font-semibold">{r.name} ({r.enabled ? 'Enabled' : 'Disabled'})</div>
                            <div className="opacity-75 mt-0.5">
                              {r.category} ≥ {r.minSeverity} → after {r.afterMinutes}m escalate to {r.escalatedSeverity} ({r.targetRole})
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* TAB 3: UNIFIED INCIDENTS */}
              {activeTab === 'incidents' && (
                <div className="space-y-3">
                  {incidents.length === 0 ? (
                    <div className={`p-6 rounded-2xl border text-center text-xs opacity-70 ${cardCls}`}>
                      No active unified incidents across permitted modules.
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      {incidents.map((inc) => (
                        <div key={inc.key} className={`p-3 rounded-xl border flex flex-wrap items-center justify-between gap-2 text-xs ${cardCls}`}>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className={`px-1.5 py-0.5 rounded-md border text-[9.5px] font-bold ${SEV_BADGE[inc.priority] || SEV_BADGE.INFO}`}>{inc.priority}</span>
                              <span className="font-semibold">{inc.title}</span>
                              <span className="text-[10px] opacity-65">({inc.sourceModule} · {inc.status})</span>
                            </div>
                            <div className="text-[10.5px] opacity-70 mt-0.5">
                              Assigned: {inc.assignedTo || 'Unassigned'} · Notes: {inc.notes.length} · {inc.timestamp}
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5">
                            {inc.resourceType === 'security_event' && (
                              <button
                                onClick={() => { setPanelOpen(false); setSecurityOpen(true); }}
                                className="h-7 px-2.5 rounded-full border border-blue-500/40 text-blue-600 dark:text-blue-300 text-[10px] font-semibold"
                              >
                                Investigate
                              </button>
                            )}
                            {user?.role !== 'viewer' && user?.role !== 'auditor' && (
                              <button
                                onClick={() => { setSelectedInc(inc); setAssignUser(inc.assignedTo || user?.username || ''); }}
                                className="h-7 px-2.5 rounded-full bg-[#2563eb] text-white text-[10px] font-semibold"
                              >
                                Assign / Note
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {selectedInc && (
                    <form onSubmit={handleAssignSubmit} className={`p-4 rounded-2xl border space-y-2.5 ${cardCls}`}>
                      <div className="flex items-center justify-between">
                        <div className="text-xs font-bold">Operator Action: {selectedInc.title}</div>
                        <button type="button" onClick={() => setSelectedInc(null)} className="text-[11px] underline">Close</button>
                      </div>
                      <input
                        value={assignUser}
                        onChange={(e) => setAssignUser(e.target.value)}
                        placeholder="Assign to username..."
                        className={`w-full h-8 px-3 rounded-xl border text-xs ${inputCls}`}
                      />
                      <textarea
                        value={assignNote}
                        onChange={(e) => setAssignNote(e.target.value)}
                        placeholder="Add investigation note (logged in Phase 10 audit chain)..."
                        rows={2}
                        className={`w-full p-2.5 rounded-xl border text-xs ${inputCls}`}
                      />
                      <button type="submit" className="h-8 px-4 rounded-full bg-[#2563eb] text-white text-xs font-semibold">
                        Save Assignment & Note
                      </button>
                    </form>
                  )}
                </div>
              )}

              {/* TAB 4: MAP */}
              {activeTab === 'map' && (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      {(['ALL', 'camera', 'intersection', 'edge_device'] as const).map((f) => (
                        <button
                          key={f}
                          onClick={() => setMapFilter(f)}
                          className={`px-2.5 py-1 rounded-full text-[10.5px] font-semibold border ${
                            mapFilter === f ? 'bg-[#2563eb] text-white border-transparent' : 'border-current/20'
                          }`}
                        >
                          {f === 'ALL' ? 'All' : f.replace('_', ' ')}
                        </button>
                      ))}
                    </div>
                    <span className="text-[10.5px] opacity-70">{mapPolicy}</span>
                  </div>

                  <div className="grid md:grid-cols-2 gap-3">
                    <div className={`p-3.5 rounded-2xl border ${cardCls}`}>
                      <div className="text-xs font-bold mb-2">Geolocated Resources ({located.length})</div>
                      {located.length === 0 ? (
                        <div className="text-xs opacity-70 py-8 text-center">
                          No cameras have configured latitude/longitude coordinates yet. Configure coordinates in Camera Management to plot markers without inventing GPS locations.
                        </div>
                      ) : (
                        <div className="space-y-1.5">
                          {located.filter((r) => mapFilter === 'ALL' || r.type === mapFilter).map((r) => (
                            <div key={r.id} className={`p-2.5 rounded-xl border text-xs ${cardCls}`}>
                              <div className="font-semibold">{r.name} ({r.status})</div>
                              <div className="text-[10.5px] opacity-75">
                                {r.type} · {r.latitude?.toFixed(5)}, {r.longitude?.toFixed(5)}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className={`p-3.5 rounded-2xl border ${cardCls}`}>
                      <div className="text-xs font-bold mb-2">Unlocated / Logical Resources ({unlocated.length})</div>
                      <div className="space-y-1.5 max-h-80 overflow-y-auto">
                        {unlocated.filter((r) => mapFilter === 'ALL' || r.type === mapFilter).map((r) => (
                          <div key={`${r.type}-${r.id}`} className={`p-2.5 rounded-xl border text-xs flex items-center justify-between ${cardCls}`}>
                            <div>
                              <div className="font-semibold">{r.name}</div>
                              <div className="text-[10px] opacity-70">{r.type} · {r.location || 'No coordinates configured'}</div>
                            </div>
                            <span className="text-[10px] font-semibold opacity-80">{r.status}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 5: CAMERAS & TRAFFIC */}
              {activeTab === 'cameras' && camTraffic && (
                <div className="space-y-3">
                  <div className={`p-3 rounded-xl border text-xs flex flex-wrap gap-3 ${cardCls}`}>
                    <span>Signal Mode: <b>{camTraffic.signalMode}</b></span>
                    <span>Privacy Shield: <b className={camTraffic.privacyShieldActive ? 'text-emerald-600' : 'text-amber-600'}>{camTraffic.privacyShieldActive ? 'ACTIVE' : 'DEGRADED'}</b></span>
                  </div>
                  <div className="grid md:grid-cols-2 gap-3">
                    <div className={`p-3.5 rounded-2xl border ${cardCls}`}>
                      <div className="text-xs font-bold mb-2">Camera Feeds & Edge AI ({camTraffic.cameras.length})</div>
                      <div className="space-y-1.5">
                        {camTraffic.cameras.map((c) => (
                          <div key={c.id} className={`p-2.5 rounded-xl border text-xs flex items-center justify-between ${cardCls}`}>
                            <div>
                              <div className="font-semibold">{c.name} ({c.id})</div>
                              <div className="text-[10px] opacity-70">Zone {c.zoneId || 'N/A'} · AI {c.aiRunning ? 'RUNNING' : 'IDLE'} · Vehicles {c.vehicleCount}</div>
                            </div>
                            <span className="text-[10px] font-semibold">{c.status}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                    <div className={`p-3.5 rounded-2xl border ${cardCls}`}>
                      <div className="text-xs font-bold mb-2">Intersections ({camTraffic.intersections.length})</div>
                      <div className="space-y-1.5">
                        {camTraffic.intersections.map((it, idx) => (
                          <div key={it.id || it.intersectionId || idx} className={`p-2.5 rounded-xl border text-xs flex items-center justify-between ${cardCls}`}>
                            <div>
                              <div className="font-semibold">{it.name || it.id || it.intersectionId}</div>
                              <div className="text-[10px] opacity-70">Phase: {it.activePhase || it.currentPhase || 'N/A'} · Density: {it.densityLevel || 'UNKNOWN'}</div>
                            </div>
                            <span className="text-[10px] opacity-75">{it.controllerStatus || camTraffic.signalMode}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 6: EMERGENCY */}
              {activeTab === 'emergency' && emergencyData && (
                <div className="space-y-3">
                  <div className="p-3 rounded-xl border border-amber-500/40 bg-amber-500/10 text-xs">
                    {emergencyData.safetyNotice}
                  </div>
                  <div className={`p-3.5 rounded-2xl border ${cardCls}`}>
                    <div className="text-xs font-bold mb-2">Emergency Requests ({emergencyData.requests.length})</div>
                    {emergencyData.requests.length === 0 ? (
                      <div className="text-xs opacity-70 py-4 text-center">No emergency requests recorded.</div>
                    ) : emergencyData.requests.map((r) => (
                      <div key={r.emergencyId} className={`p-2.5 rounded-xl border text-xs mb-1.5 flex items-center justify-between ${cardCls}`}>
                        <div>
                          <div className="font-semibold">{r.emergencyId} · {r.vehicleType || 'Emergency'}</div>
                          <div className="text-[10px] opacity-70">{r.startLocation || 'Start TBD'} → {r.destination || 'Destination TBD'}</div>
                        </div>
                        <span className="font-semibold text-[10.5px]">{r.status}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* TAB 7: SYSTEM HEALTH */}
              {activeTab === 'health' && (
                <div className="space-y-3">
                  <div className="flex justify-end">
                    <button
                      onClick={async () => {
                        const res = await commandApi.runHealthCheck(token);
                        setServices(res.services);
                      }}
                      className="h-8 px-3.5 rounded-full bg-[#2563eb] text-white text-xs font-semibold flex items-center gap-1.5"
                    >
                      <Activity className="w-3.5 h-3.5" /> Run Live Health Probes
                    </button>
                  </div>
                  <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                    {services.map((s) => (
                      <div key={s.serviceName} className={`p-3 rounded-2xl border ${cardCls}`}>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold">{s.serviceName}</span>
                          <span className={`px-2 py-0.5 rounded-full border text-[9.5px] font-bold ${SVC_BADGE[s.status] || SVC_BADGE.Unknown}`}>
                            {s.status}
                          </span>
                        </div>
                        <p className="text-[10.5px] opacity-75 mt-1">{s.detail}</p>
                        <div className="text-[10px] opacity-60 mt-1">
                          {s.responseMs !== null ? `${s.responseMs} ms` : 'N/A'} · {s.checkedAt}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* TAB 8: REPORTS */}
              {activeTab === 'reports' && (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <input type="date" value={reportFrom} onChange={(e) => setReportFrom(e.target.value)} className={`h-8 px-2.5 rounded-xl border text-xs ${inputCls}`} />
                    <input type="date" value={reportTo} onChange={(e) => setReportTo(e.target.value)} className={`h-8 px-2.5 rounded-xl border text-xs ${inputCls}`} />
                    <select value={reportCat} onChange={(e) => setReportCat(e.target.value)} className={`h-8 px-2.5 rounded-xl border text-xs ${inputCls}`}>
                      <option value="ALL">All Categories</option>
                      <option value="CCTV Alerts">CCTV Alerts</option>
                      <option value="Traffic Alerts">Traffic Alerts</option>
                      <option value="Accident Alerts">Accident Alerts</option>
                      <option value="Emergency Alerts">Emergency Alerts</option>
                      <option value="Predictive Maintenance Alerts">Predictive Maintenance Alerts</option>
                      <option value="Cybersecurity Alerts">Cybersecurity Alerts</option>
                    </select>
                    <button
                      onClick={() => loadTab('reports')}
                      className="h-8 px-3 rounded-full border border-current/20 text-xs font-semibold hover:bg-black/10"
                    >
                      Generate
                    </button>
                    <button
                      onClick={() => commandApi.exportReportCsv(token, { category: reportCat, dateFrom: reportFrom || undefined, dateTo: reportTo || undefined })}
                      className="h-8 px-3.5 rounded-full bg-[#2563eb] text-white text-xs font-semibold flex items-center gap-1.5"
                    >
                      <Download className="w-3.5 h-3.5" /> Export CSV
                    </button>
                  </div>

                  {report && (
                    <div className="space-y-3">
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                        <div className={`p-3 rounded-2xl border ${cardCls}`}><div className="text-[10px] opacity-70">Total Events</div><div className="text-lg font-bold">{report.totalEvents}</div></div>
                        <div className={`p-3 rounded-2xl border ${cardCls}`}><div className="text-[10px] opacity-70">Cameras Online</div><div className="text-lg font-bold">{report.cameraAvailability.online}/{report.cameraAvailability.total}</div></div>
                        <div className={`p-3 rounded-2xl border ${cardCls}`}><div className="text-[10px] opacity-70">Incidents / Emerg.</div><div className="text-lg font-bold">{report.incidentCount} / {report.emergencyCount}</div></div>
                        <div className={`p-3 rounded-2xl border ${cardCls}`}><div className="text-[10px] opacity-70">Security Events</div><div className="text-lg font-bold">{report.securityEventCount ?? 'Restricted'}</div></div>
                      </div>
                      <div className={`p-3 rounded-xl border text-[11px] opacity-75 ${cardCls}`}>{report.dataNote}</div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
};
