import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  FileText,
  Lock,
  LogIn,
  Save,
  Settings2,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import {
  AnonymizationMethod,
  PrivacyStatusLevel,
  privacyApi,
} from '../../services/privacyApi';
import { edgeAiApi } from '../../services/edgeAiApi';
import { useCameraStore } from '../../store/cameraStore';
import { PrivacyTab, usePrivacyStore } from '../../store/privacyStore';
import { useEnvironmentStore } from '../../store/environmentStore';
import { computeDayNightState } from '../../environment/dayNight/dayNightCycle';

const STATUS_BADGE: Record<PrivacyStatusLevel, string> = {
  ACTIVE: 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border-emerald-500/40',
  WARNING: 'bg-amber-500/20 text-amber-800 dark:text-amber-300 border-amber-500/40',
  ERROR: 'bg-red-500/20 text-red-700 dark:text-red-300 border-red-500/40',
  OFFLINE: 'bg-slate-500/15 text-slate-700 dark:text-slate-300 border-slate-500/30',
};

export const PrivacyShieldPanel: React.FC = () => {
  const panelOpen = usePrivacyStore((s) => s.panelOpen);
  const setPanelOpen = usePrivacyStore((s) => s.setPanelOpen);
  const activeTab = usePrivacyStore((s) => s.activeTab);
  const setActiveTab = usePrivacyStore((s) => s.setActiveTab);
  const status = usePrivacyStore((s) => s.status);
  const wsConnected = usePrivacyStore((s) => s.wsConnected);
  const setStatus = usePrivacyStore((s) => s.setStatus);
  const setWsConnected = usePrivacyStore((s) => s.setWsConnected);
  const configScope = usePrivacyStore((s) => s.configScope);
  const setConfigScope = usePrivacyStore((s) => s.setConfigScope);
  const editingConfig = usePrivacyStore((s) => s.editingConfig);
  const setEditingConfig = usePrivacyStore((s) => s.setEditingConfig);
  const auditEvents = usePrivacyStore((s) => s.auditEvents);
  const saving = usePrivacyStore((s) => s.saving);
  const notice = usePrivacyStore((s) => s.notice);
  const error = usePrivacyStore((s) => s.error);
  const setError = usePrivacyStore((s) => s.setError);

  const fetchStatus = usePrivacyStore((s) => s.fetchStatus);
  const loadConfig = usePrivacyStore((s) => s.loadConfig);
  const saveConfig = usePrivacyStore((s) => s.saveConfig);
  const fetchAudit = usePrivacyStore((s) => s.fetchAudit);

  const token = useCameraStore((s) => s.token);
  const user = useCameraStore((s) => s.user);
  const cameras = useCameraStore((s) => s.cameras);
  const setAuthDialogOpen = useCameraStore((s) => s.setAuthDialogOpen);
  const refreshCameras = useCameraStore((s) => s.refreshAll);

  const cityTimeHours = useEnvironmentStore((s) => s.cityTimeHours);
  const isDay = computeDayNightState(cityTimeHours).isDay;

  const [previewCamId, setPreviewCamId] = useState('SAMPLE-TEST-01');
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [auditFilter, setAuditFilter] = useState('ALL');

  const isAdmin = user?.role === 'admin';
  const canConfigure = user?.role === 'admin' || user?.role === 'operator';

  // Live WebSocket telemetry stream (zero polling spam!)
  useEffect(() => {
    if (!panelOpen || !token || !user) return;
    fetchStatus(token);
    refreshCameras();

    let closed = false;
    let ws: WebSocket | null = null;
    try {
      ws = new WebSocket(privacyApi.buildWsUrl(token));
      ws.onopen = () => !closed && setWsConnected(true);
      ws.onmessage = (ev) => {
        if (closed) return;
        try {
          setStatus(JSON.parse(ev.data));
        } catch {
          // ignore malformed packet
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
  }, [panelOpen, token, user, fetchStatus, refreshCameras, setStatus, setWsConnected]);

  useEffect(() => {
    if (!panelOpen || !token || !user) return;
    if (activeTab === 'config') loadConfig(token, configScope);
    if (activeTab === 'audit') fetchAudit(token, auditFilter);
  }, [panelOpen, token, user, activeTab, configScope, auditFilter, loadConfig, fetchAudit]);

  // Fetch signed ticket for anonymized preview (ONLY anonymized streams exist for routine views!)
  useEffect(() => {
    let active = true;
    if (!panelOpen || !token || !canConfigure) {
      setPreviewUrl(null);
      return;
    }
    const fetchTicket = async () => {
      try {
        const info = await edgeAiApi.getStreamInfo(token, previewCamId);
        if (active) {
          setPreviewUrl(info.streamUrl ? edgeAiApi.buildStreamUrl(info.streamUrl) : null);
        }
      } catch {
        if (active) setPreviewUrl(null);
      }
    };
    fetchTicket();
    const id = window.setInterval(fetchTicket, 15000);
    return () => {
      active = false;
      window.clearInterval(id);
    };
  }, [panelOpen, token, canConfigure, previewCamId]);

  if (!panelOpen) return null;

  const cardBg = isDay ? 'bg-white/52 border-slate-900/12' : 'bg-slate-900/58 border-white/12';
  const inputCls = `h-8 px-2.5 rounded-xl text-xs border outline-none focus:ring-2 focus:ring-[#2563eb] ${
    isDay ? 'bg-white/80 border-slate-900/15 text-slate-900' : 'bg-slate-900/80 border-white/15 text-white'
  }`;

  const overall = status?.overallStatus || 'OFFLINE';

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      className="pointer-events-auto fixed inset-0 z-[57] flex items-center justify-center p-3 sm:p-5 bg-slate-950/50 backdrop-blur-sm"
    >
      <div
        className={`w-full max-w-6xl max-h-[92vh] rounded-3xl flex flex-col overflow-hidden shadow-2xl ${
          isDay ? 'ref-glass-day' : 'ref-glass-night'
        }`}
      >
        {/* Header */}
        <div className="px-5 py-3 flex flex-wrap items-center justify-between gap-2.5 border-b border-current/10 shrink-0">
          <div className="flex items-center gap-2.5">
            {overall === 'ERROR' ? (
              <ShieldAlert className="w-5 h-5 text-red-500" />
            ) : (
              <ShieldCheck className="w-5 h-5 text-emerald-500" />
            )}
            <div>
              <h2 className="text-sm font-bold leading-tight">
                Privacy Shield · Real-Time Face & Number Plate Anonymization (Phase 4)
              </h2>
              <p className="text-[10.5px] opacity-70">
                Local On-Device YuNet Face + YOLOv8 Plate Redaction · Fail-Safe Video Withholding · Zero Recognition / Zero OCR
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {user && (
              <>
                <span className={`px-2.5 py-1 rounded-full font-mono text-[10px] font-bold border ${STATUS_BADGE[overall]}`}>
                  SHIELD: {overall}
                </span>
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
              </>
            )}
            <button
              onClick={() => setPanelOpen(false)}
              aria-label="Close Privacy Shield"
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
              { id: 'overview' as PrivacyTab, label: 'Protected Feeds & Status', icon: Shield },
              { id: 'config' as PrivacyTab, label: 'Privacy Configuration', icon: Settings2 },
              { id: 'audit' as PrivacyTab, label: 'Audit Logs & Models', icon: FileText },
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
              <Lock className="w-8 h-8 mx-auto text-emerald-500 opacity-85" />
              <h3 className="text-sm font-bold">Sign In Required for Privacy Shield</h3>
              <p className="text-xs opacity-75 max-w-md mx-auto">
                Privacy configuration, fail-safe diagnostics, and anonymization audit logs require server-side authentication.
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

              {/* TAB 1: OVERVIEW & PROTECTED FEEDS */}
              {activeTab === 'overview' && (
                <div className="space-y-4">
                  {/* KPI Cards */}
                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                    <div className={`p-3.5 rounded-2xl border ${cardBg}`}>
                      <div className="text-[10.5px] opacity-70">Cameras Protected</div>
                      <div className="text-2xl font-bold">{status?.protectedCameraCount ?? 0}</div>
                      <div className="text-[10px] font-mono opacity-75">
                        Errors: {status?.errorCameraCount ?? 0} · Fail-safe frames: {status?.totalFailsafeFrames ?? 0}
                      </div>
                    </div>
                    <div className={`p-3.5 rounded-2xl border ${cardBg}`}>
                      <div className="text-[10.5px] opacity-70">Faces Anonymized</div>
                      <div className="text-2xl font-bold text-emerald-600 dark:text-emerald-400">
                        {status?.totalFacesAnonymized ?? 0}
                      </div>
                      <div className="text-[10px] font-mono opacity-75">No recognition / no embeddings</div>
                    </div>
                    <div className={`p-3.5 rounded-2xl border ${cardBg}`}>
                      <div className="text-[10.5px] opacity-70">Number Plates Anonymized</div>
                      <div className="text-2xl font-bold text-blue-600 dark:text-blue-400">
                        {status?.totalPlatesAnonymized ?? 0}
                      </div>
                      <div className="text-[10px] font-mono opacity-75">No OCR / no text stored</div>
                    </div>
                    <div className={`p-3.5 rounded-2xl border ${cardBg}`}>
                      <div className="text-[10.5px] opacity-70">Anonymization Latency</div>
                      <div className="text-2xl font-bold">{status?.avgLatencyMs ?? 0} ms</div>
                      <div className="text-[10px] font-mono opacity-75 truncate">
                        Last OK: {status?.lastSuccessAt ? new Date(status.lastSuccessAt).toLocaleTimeString() : 'Idle'}
                      </div>
                    </div>
                  </div>

                  {/* Preview + Camera Privacy Table */}
                  <div className="grid grid-cols-1 lg:grid-cols-5 gap-4">
                    <div className="lg:col-span-2 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold">Anonymized Preview</span>
                        <select
                          value={previewCamId}
                          onChange={(e) => setPreviewCamId(e.target.value)}
                          className={`${inputCls} font-mono text-[10.5px]`}
                        >
                          <option value="SAMPLE-TEST-01">SAMPLE-TEST-01 (Test)</option>
                          {cameras
                            .filter((c) => c.isRealHardware)
                            .map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.id}
                              </option>
                            ))}
                        </select>
                      </div>
                      <div className="rounded-2xl overflow-hidden aspect-video bg-[#080f1d] border border-white/10 flex items-center justify-center">
                        {previewUrl ? (
                          <img
                            src={previewUrl}
                            alt={`Anonymized feed for ${previewCamId}`}
                            className="w-full h-full object-contain bg-black"
                          />
                        ) : (
                          <div className="text-center text-slate-300/80 p-4 text-[11px] space-y-1">
                            <ShieldCheck className="w-6 h-6 mx-auto opacity-60" />
                            <div>No active anonymized stream on {previewCamId}.</div>
                            <div className="opacity-70">Start a camera or Edge AI sample test to inspect live redaction.</div>
                          </div>
                        )}
                      </div>
                      <div className="text-[10px] opacity-75 leading-relaxed px-1">
                        <AlertTriangle className="w-3 h-3 inline mr-1 text-amber-500" />
                        {status?.disclaimer}
                      </div>
                    </div>

                    <div className={`lg:col-span-3 rounded-2xl border p-3.5 overflow-x-auto ${cardBg}`}>
                      <div className="flex items-center justify-between mb-2">
                        <span className="text-xs font-bold">Camera-wise Privacy Status</span>
                        {isAdmin && token && (
                          <button
                            onClick={() =>
                              privacyApi
                                .setSimulatedFailure(token, !status?.simulatedFailureActive)
                                .then(() => fetchStatus(token))
                            }
                            className={`px-2.5 py-1 rounded-full text-[10px] font-semibold border transition ${
                              status?.simulatedFailureActive
                                ? 'bg-red-600 text-white border-red-600'
                                : 'border-amber-500/40 text-amber-800 dark:text-amber-300 hover:bg-amber-500/15'
                            }`}
                          >
                            {status?.simulatedFailureActive ? 'Clear Fail-Safe Test' : 'Admin: Test Fail-Safe'}
                          </button>
                        )}
                      </div>

                      <table className="w-full text-left border-collapse min-w-[480px] text-[11px]">
                        <thead>
                          <tr className="border-b border-current/10 text-[9.5px] uppercase opacity-70">
                            <th className="py-1.5 pr-2">Camera</th>
                            <th className="py-1.5 px-2">Status</th>
                            <th className="py-1.5 px-2">Faces</th>
                            <th className="py-1.5 px-2">Plates</th>
                            <th className="py-1.5 px-2">Latency</th>
                            <th className="py-1.5 pl-2">Last Error</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-current/10 font-mono">
                          {status && status.cameras.length > 0 ? (
                            status.cameras.map((c) => (
                              <tr key={c.cameraId}>
                                <td className="py-2 pr-2 font-bold">{c.cameraId}</td>
                                <td className="py-2 px-2">
                                  <span className={`px-2 py-0.5 rounded-full text-[9px] font-bold border ${STATUS_BADGE[c.status]}`}>
                                    {c.status}
                                  </span>
                                </td>
                                <td className="py-2 px-2">{c.facesAnonymized}</td>
                                <td className="py-2 px-2">{c.platesAnonymized}</td>
                                <td className="py-2 px-2">{c.avgTotalLatencyMs}ms</td>
                                <td className="py-2 pl-2 text-[9.5px] text-red-700 dark:text-red-300 max-w-[160px] truncate" title={c.lastError || ''}>
                                  {c.lastError || '—'}
                                </td>
                              </tr>
                            ))
                          ) : (
                            <tr>
                              <td colSpan={6} className="py-6 text-center opacity-65 font-sans">
                                No camera streams have processed frames through Privacy Shield yet.
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 2: PRIVACY CONFIGURATION */}
              {activeTab === 'config' && (
                <div className={`rounded-2xl border p-5 space-y-4 text-xs ${cardBg}`}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="font-bold">Anonymization Policy & Thresholds</div>
                      <div className="text-[10.5px] opacity-70">
                        Ordinary operators cannot disable face/plate protection or fail-safe mode. No raw-video toggle is exposed.
                      </div>
                    </div>
                    <select
                      value={configScope}
                      onChange={(e) => setConfigScope(e.target.value)}
                      className={`${inputCls} font-mono font-semibold`}
                    >
                      <option value="GLOBAL">GLOBAL DEFAULT</option>
                      <option value="SAMPLE-TEST-01">SAMPLE-TEST-01</option>
                      {cameras
                        .filter((c) => c.isRealHardware)
                        .map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.id}
                          </option>
                        ))}
                    </select>
                  </div>

                  {editingConfig && (
                    <div className="space-y-4">
                      {/* Locked Protection Flags */}
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        {([
                          { key: 'faceEnabled' as const, label: 'Face Anonymization' },
                          { key: 'plateEnabled' as const, label: 'Number Plate Anonymization' },
                          { key: 'failSafeEnabled' as const, label: 'Fail-Safe Video Withholding' },
                        ]).map(({ key, label }) => (
                          <div key={key} className={`p-3 rounded-xl border flex items-center justify-between ${cardBg}`}>
                            <span className="font-semibold text-[11px]">{label}</span>
                            {isAdmin ? (
                              <input
                                type="checkbox"
                                checked={editingConfig[key]}
                                onChange={(e) => setEditingConfig({ ...editingConfig, [key]: e.target.checked })}
                                className="w-4 h-4 accent-[#2563eb]"
                              />
                            ) : (
                              <span className="inline-flex items-center gap-1 font-mono text-[10px] text-emerald-700 dark:text-emerald-300 font-bold">
                                <Lock className="w-3 h-3" />
                                LOCKED ON
                              </span>
                            )}
                          </div>
                        ))}
                      </div>

                      {!isAdmin && (
                        <div className="px-3 py-2 rounded-xl bg-amber-500/12 border border-amber-500/25 text-[10.5px]">
                          <strong>Role restriction:</strong> Operators may strengthen blur/pixelation and tune detection thresholds,
                          but cannot disable privacy protection. All disable attempts are blocked and audited server-side.
                        </div>
                      )}

                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                        <div>
                          <label className="block text-[10px] font-semibold uppercase opacity-75 mb-1">Method</label>
                          <select
                            value={editingConfig.method}
                            onChange={(e) =>
                              setEditingConfig({ ...editingConfig, method: e.target.value as AnonymizationMethod })
                            }
                            className={`${inputCls} w-full`}
                          >
                            <option value="both">Pixelate + Strong Blur (Recommended)</option>
                            <option value="blur">Strong Gaussian Blur</option>
                            <option value="pixelate">Mosaic Pixelation</option>
                          </select>
                        </div>

                        <div>
                          <label className="block text-[10px] font-semibold uppercase opacity-75 mb-1">
                            Strength Level ({editingConfig.blurStrength}/5)
                          </label>
                          <input
                            type="range"
                            min={1}
                            max={5}
                            step={1}
                            value={editingConfig.blurStrength}
                            onChange={(e) =>
                              setEditingConfig({ ...editingConfig, blurStrength: Number(e.target.value) })
                            }
                            className="w-full ref-slider"
                          />
                        </div>

                        <div>
                          <label className="block text-[10px] font-semibold uppercase opacity-75 mb-1">
                            Face Conf Threshold ({Math.round(editingConfig.faceConfThreshold * 100)}%)
                          </label>
                          <input
                            type="range"
                            min={0.2}
                            max={0.9}
                            step={0.05}
                            value={editingConfig.faceConfThreshold}
                            onChange={(e) =>
                              setEditingConfig({ ...editingConfig, faceConfThreshold: Number(e.target.value) })
                            }
                            className="w-full ref-slider"
                          />
                        </div>

                        <div>
                          <label className="block text-[10px] font-semibold uppercase opacity-75 mb-1">
                            Plate Conf Threshold ({Math.round(editingConfig.plateConfThreshold * 100)}%)
                          </label>
                          <input
                            type="range"
                            min={0.15}
                            max={0.9}
                            step={0.05}
                            value={editingConfig.plateConfThreshold}
                            onChange={(e) =>
                              setEditingConfig({ ...editingConfig, plateConfThreshold: Number(e.target.value) })
                            }
                            className="w-full ref-slider"
                          />
                        </div>
                      </div>

                      {notice && (
                        <div className="px-3 py-2 rounded-xl bg-emerald-500/15 border border-emerald-500/35 text-emerald-800 dark:text-emerald-200 flex items-center gap-1.5">
                          <CheckCircle2 className="w-4 h-4 shrink-0" />
                          {notice}
                        </div>
                      )}

                      {canConfigure && token && (
                        <button
                          onClick={() => saveConfig(token, editingConfig)}
                          disabled={saving}
                          className="px-4 py-2 rounded-full bg-[#2563eb] hover:bg-blue-700 disabled:opacity-60 text-white font-semibold inline-flex items-center gap-1.5"
                        >
                          <Save className="w-3.5 h-3.5" />
                          {saving ? 'Saving…' : 'Save Privacy Policy'}
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* TAB 3: AUDIT LOGS & MODELS */}
              {activeTab === 'audit' && (
                <div className="space-y-4">
                  {/* Model Cards */}
                  {status && (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                      <div className={`p-3.5 rounded-2xl border space-y-1 ${cardBg}`}>
                        <div className="flex items-center justify-between font-bold">
                          <span className="flex items-center gap-1.5"><Cpu className="w-3.5 h-3.5 text-emerald-500" />Face Detector</span>
                          <span className="font-mono text-[10px]">{status.models.face.loadStatus}</span>
                        </div>
                        <div className="font-mono text-[10.5px]">{status.models.face.name}</div>
                        <div className="text-[10.5px] opacity-75">
                          Source: {status.models.face.source} · License: {status.models.face.license} · {status.models.face.sizeKb} KB
                        </div>
                        <div className="text-[10px] opacity-70">{status.models.face.purpose}</div>
                      </div>

                      <div className={`p-3.5 rounded-2xl border space-y-1 ${cardBg}`}>
                        <div className="flex items-center justify-between font-bold">
                          <span className="flex items-center gap-1.5"><Cpu className="w-3.5 h-3.5 text-blue-500" />Number Plate Detector</span>
                          <span className="font-mono text-[10px]">{status.models.plate.loadStatus}</span>
                        </div>
                        <div className="font-mono text-[10.5px]">{status.models.plate.name}</div>
                        <div className="text-[10.5px] opacity-75">
                          Source: {status.models.plate.source} · {status.models.plate.sizeMb} MB · {status.models.plate.executionProvider}
                        </div>
                        <div className="text-[10px] opacity-70">{status.models.plate.purpose}</div>
                      </div>
                    </div>
                  )}

                  {/* Audit Event Log */}
                  <div className={`rounded-2xl border overflow-x-auto ${cardBg}`}>
                    <div className="px-4 py-2.5 flex items-center justify-between border-b border-current/10">
                      <span className="text-xs font-bold">Privacy Audit Events (Metadata Only — Zero Images / Plates)</span>
                      <select
                        value={auditFilter}
                        onChange={(e) => setAuditFilter(e.target.value)}
                        className={`${inputCls} font-mono text-[10.5px]`}
                      >
                        <option value="ALL">All Events</option>
                        <option value="ANONYMIZED">ANONYMIZED</option>
                        <option value="FAILSAFE_TRIGGERED">FAILSAFE_TRIGGERED</option>
                        <option value="MODEL_ERROR">MODEL_ERROR</option>
                        <option value="DISABLE_ATTEMPT_BLOCKED">DISABLE_ATTEMPT_BLOCKED</option>
                        <option value="CONFIG_UPDATED">CONFIG_UPDATED</option>
                      </select>
                    </div>
                    <table className="w-full text-left border-collapse min-w-[720px] text-[10.5px]">
                      <thead>
                        <tr className="border-b border-current/10 text-[9.5px] uppercase opacity-70">
                          <th className="py-2 px-3">ID / Time</th>
                          <th className="py-2 px-3">Camera</th>
                          <th className="py-2 px-3">Event</th>
                          <th className="py-2 px-3">Faces / Plates</th>
                          <th className="py-2 px-3">Status</th>
                          <th className="py-2 px-3">Actor / Detail</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-current/10 font-mono">
                        {auditEvents.length === 0 ? (
                          <tr>
                            <td colSpan={6} className="py-8 text-center opacity-65 font-sans">
                              No privacy audit events recorded for this filter yet.
                            </td>
                          </tr>
                        ) : (
                          auditEvents.map((ev) => (
                            <tr key={ev.id}>
                              <td className="py-2 px-3 opacity-80">
                                #{ev.id} · {new Date(ev.timestamp).toLocaleTimeString()}
                              </td>
                              <td className="py-2 px-3">{ev.cameraId || 'GLOBAL'}</td>
                              <td className="py-2 px-3 font-bold">{ev.eventType}</td>
                              <td className="py-2 px-3">
                                {ev.facesAnonymized}F / {ev.platesAnonymized}P
                              </td>
                              <td className="py-2 px-3">{ev.status}</td>
                              <td className="py-2 px-3 font-sans opacity-85">
                                {ev.actor} ({ev.role}){ev.errorDetail ? ` — ${ev.errorDetail}` : ''}
                              </td>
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
