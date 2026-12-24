import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Activity,
  AlertTriangle,
  Camera,
  CheckCircle2,
  Eye,
  KeyRound,
  LogIn,
  LogOut,
  MapPin,
  Pencil,
  Plug,
  PlugZap,
  Plus,
  RefreshCw,
  ShieldAlert,
  Trash2,
  Video,
  X,
} from 'lucide-react';
import {
  CameraRecord,
  CameraStatus,
  CameraType,
  TestConnectionResponse,
  cameraApi,
  cameraTypeLabel,
  formatDuration,
} from '../../services/cameraApi';
import { useCameraStore } from '../../store/cameraStore';
import { useEnvironmentStore } from '../../store/environmentStore';
import { computeDayNightState } from '../../environment/dayNight/dayNightCycle';

const STATUS_STYLE: Record<CameraStatus, string> = {
  ONLINE: 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border-emerald-500/40',
  OFFLINE: 'bg-slate-500/15 text-slate-700 dark:text-slate-300 border-slate-500/30',
  CONNECTING: 'bg-blue-500/20 text-blue-700 dark:text-blue-300 border-blue-500/40',
  ERROR: 'bg-red-500/20 text-red-700 dark:text-red-300 border-red-500/40',
  UNAUTHORIZED: 'bg-amber-500/20 text-amber-800 dark:text-amber-300 border-amber-500/40',
};

interface FormState {
  id: string;
  cameraName: string;
  cameraType: CameraType;
  zoneId: string;
  location: string;
  latitude: string;
  longitude: string;
  cameraSource: string;
  edgeDeviceId: string;
  description: string;
}

const EMPTY_FORM: FormState = {
  id: '',
  cameraName: '',
  cameraType: 'usb_webcam',
  zoneId: 'A',
  location: '',
  latitude: '',
  longitude: '',
  cameraSource: '0',
  edgeDeviceId: '',
  description: '',
};

export const CameraManagementPanel: React.FC = () => {
  const activeView = useCameraStore((s) => s.activeView);
  const setActiveView = useCameraStore((s) => s.setActiveView);
  const setAuthDialogOpen = useCameraStore((s) => s.setAuthDialogOpen);
  const token = useCameraStore((s) => s.token);
  const user = useCameraStore((s) => s.user);
  const logout = useCameraStore((s) => s.logout);
  const backendOnline = useCameraStore((s) => s.backendOnline);
  const loading = useCameraStore((s) => s.loading);
  const error = useCameraStore((s) => s.error);
  const clearError = useCameraStore((s) => s.clearError);
  const lastRefreshedAt = useCameraStore((s) => s.lastRefreshedAt);

  const zones = useCameraStore((s) => s.zones);
  const cameras = useCameraStore((s) => s.cameras);
  const zoneSummaries = useCameraStore((s) => s.zoneSummaries);
  const unlocatedSummary = useCameraStore((s) => s.unlocatedSummary);
  const events = useCameraStore((s) => s.events);
  const webcams = useCameraStore((s) => s.webcams);
  const webcamNote = useCameraStore((s) => s.webcamNote);
  const systemMetrics = useCameraStore((s) => s.systemMetrics);

  const zoneFilter = useCameraStore((s) => s.zoneFilter);
  const setZoneFilter = useCameraStore((s) => s.setZoneFilter);

  const refreshAll = useCameraStore((s) => s.refreshAll);
  const probeWebcams = useCameraStore((s) => s.probeWebcams);
  const addCamera = useCameraStore((s) => s.addCamera);
  const editCamera = useCameraStore((s) => s.editCamera);
  const removeCamera = useCameraStore((s) => s.removeCamera);
  const connectCamera = useCameraStore((s) => s.connectCamera);
  const disconnectCamera = useCameraStore((s) => s.disconnectCamera);

  const cityTimeHours = useEnvironmentStore((s) => s.cityTimeHours);
  const isDay = computeDayNightState(cityTimeHours).isDay;

  const [tab, setTab] = useState<'cameras' | 'events'>('cameras');
  const [formOpen, setFormOpen] = useState(false);
  const [editingCam, setEditingCam] = useState<CameraRecord | null>(null);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [formError, setFormError] = useState<string | null>(null);
  const [formSubmitting, setFormSubmitting] = useState(false);
  const [testResult, setTestResult] = useState<TestConnectionResponse | null>(null);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [rowTestToast, setRowTestToast] = useState<{ id: string; ok: boolean; msg: string } | null>(null);
  const [detailCam, setDetailCam] = useState<CameraRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<CameraRecord | null>(null);

  // Reasonable periodic health refresh (every 10s ONLY while panel open and signed in)
  useEffect(() => {
    if (activeView !== 'manage' || !token || !user) return;
    const id = window.setInterval(() => {
      refreshAll();
    }, 10000);
    return () => window.clearInterval(id);
  }, [activeView, token, user, refreshAll]);

  if (activeView !== 'manage') return null;

  const canManage = user?.role === 'admin' || user?.role === 'operator';
  const canDelete = user?.role === 'admin';
  const canAudit = user?.role === 'admin' || user?.role === 'auditor';

  const filteredCameras = cameras.filter((c) => {
    if (zoneFilter === 'ALL') return true;
    if (zoneFilter === 'UNLOCATED') return !c.zoneId;
    return c.zoneId === zoneFilter;
  });

  const openAddModal = () => {
    setEditingCam(null);
    setForm(EMPTY_FORM);
    setFormError(null);
    setTestResult(null);
    setFormOpen(true);
    if (canManage) probeWebcams();
  };

  const openEditModal = (cam: CameraRecord) => {
    setEditingCam(cam);
    setForm({
      id: cam.id,
      cameraName: cam.cameraName,
      cameraType: cam.cameraType,
      zoneId: cam.zoneId || 'UNLOCATED',
      location: cam.location,
      latitude: cam.latitude !== null ? String(cam.latitude) : '',
      longitude: cam.longitude !== null ? String(cam.longitude) : '',
      cameraSource: '', // Never pre-fill credentials! Leave blank to retain encrypted source.
      edgeDeviceId: cam.edgeDeviceId,
      description: cam.description,
    });
    setFormError(null);
    setTestResult(null);
    setFormOpen(true);
    if (cam.cameraType === 'usb_webcam') probeWebcams();
  };

  const validateAndSubmitForm = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const trimmedId = form.id.trim().toUpperCase();
    const trimmedName = form.cameraName.trim();
    if (!editingCam && !/^[A-Za-z0-9][A-Za-z0-9_-]{2,31}$/.test(trimmedId)) {
      setFormError('Camera ID must be 3–32 characters (letters, numbers, hyphens, underscores).');
      return;
    }
    if (trimmedName.length < 2) {
      setFormError('Camera name must be at least 2 characters.');
      return;
    }
    if (!editingCam && form.cameraType !== 'demo_camera' && !form.cameraSource.trim()) {
      setFormError('Camera source (webcam index or RTSP/HTTP URL) is required.');
      return;
    }
    const hasLat = form.latitude.trim() !== '';
    const hasLon = form.longitude.trim() !== '';
    if (hasLat !== hasLon) {
      setFormError('Enter both Latitude and Longitude, or leave both empty.');
      return;
    }
    const lat = hasLat ? Number(form.latitude) : null;
    const lon = hasLon ? Number(form.longitude) : null;
    if (lat !== null && (Number.isNaN(lat) || lat < -90 || lat > 90)) {
      setFormError('Latitude must be between -90 and 90.');
      return;
    }
    if (lon !== null && (Number.isNaN(lon) || lon < -180 || lon > 180)) {
      setFormError('Longitude must be between -180 and 180.');
      return;
    }

    setFormSubmitting(true);
    try {
      const zoneId = form.zoneId === 'UNLOCATED' ? null : form.zoneId;
      if (editingCam) {
        await editCamera(editingCam.id, {
          cameraName: trimmedName,
          cameraType: form.cameraType,
          zoneId,
          location: form.location.trim(),
          latitude: lat,
          longitude: lon,
          cameraSource: form.cameraSource.trim() ? form.cameraSource.trim() : undefined,
          edgeDeviceId: form.edgeDeviceId.trim(),
          description: form.description.trim(),
        });
      } else {
        await addCamera({
          id: trimmedId,
          cameraName: trimmedName,
          cameraType: form.cameraType,
          zoneId,
          location: form.location.trim(),
          latitude: lat,
          longitude: lon,
          cameraSource: form.cameraType === 'demo_camera' ? '3d-sim://local' : form.cameraSource.trim(),
          edgeDeviceId: form.edgeDeviceId.trim(),
          description: form.description.trim(),
        });
      }
      setFormOpen(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save camera.');
    } finally {
      setFormSubmitting(false);
    }
  };

  const handleTestFormSource = async () => {
    if (!token) return;
    setTestResult(null);
    setFormError(null);
    const src = form.cameraType === 'demo_camera' ? '3d-sim://local' : form.cameraSource.trim();
    if (!src) {
      setFormError('Enter a camera source before testing connection.');
      return;
    }
    setTestingId('__form__');
    try {
      const res = await cameraApi.testUnsavedSource(token, form.cameraType, src);
      setTestResult(res);
    } catch (err) {
      setTestResult({
        ok: false,
        status: 'ERROR',
        message: err instanceof Error ? err.message : 'Connection test failed.',
      });
    } finally {
      setTestingId(null);
    }
  };

  const handleRowTest = async (cam: CameraRecord) => {
    if (!token) return;
    setTestingId(cam.id);
    setRowTestToast(null);
    try {
      const res = await cameraApi.testCamera(token, cam.id);
      setRowTestToast({
        id: cam.id,
        ok: res.ok,
        msg: `${cam.id}: ${res.status} — ${res.message}${res.latencyMs ? ` (${res.latencyMs}ms)` : ''}`,
      });
      await refreshAll();
    } catch (err) {
      setRowTestToast({
        id: cam.id,
        ok: false,
        msg: `${cam.id}: ${err instanceof Error ? err.message : 'Test failed.'}`,
      });
    } finally {
      setTestingId(null);
    }
  };

  const cardBg = isDay ? 'bg-white/50 border-slate-900/10' : 'bg-slate-900/55 border-white/10';
  const inputCls = `w-full h-9 px-3 rounded-xl text-xs border outline-none focus:ring-2 focus:ring-[#2563eb] ${
    isDay
      ? 'bg-white/80 border-slate-900/15 text-slate-900'
      : 'bg-slate-900/80 border-white/15 text-white'
  }`;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      className="pointer-events-auto fixed inset-0 z-[55] flex items-center justify-center p-3 sm:p-5 bg-slate-950/45 backdrop-blur-sm"
    >
      <div
        className={`w-full max-w-6xl max-h-[90vh] rounded-3xl flex flex-col overflow-hidden shadow-2xl ${
          isDay ? 'ref-glass-day' : 'ref-glass-night'
        }`}
      >
        {/* Top Header */}
        <div className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 border-b border-current/10 shrink-0">
          <div className="flex items-center gap-2.5">
            <Camera className="w-5 h-5 text-[#2563eb]" />
            <div>
              <h2 className="text-sm font-bold leading-tight">Camera Management System (Phase 2)</h2>
              <p className="text-[10.5px] opacity-70">
                Real OpenCV Webcam / IP / Authorized RTSP Registry · Encrypted Credentials · SQLite Persistence
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <span
              className={`px-2.5 py-1 rounded-full text-[10px] font-mono font-semibold border ${
                backendOnline
                  ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/35'
                  : 'bg-red-500/15 text-red-700 dark:text-red-300 border-red-500/35'
              }`}
            >
              {backendOnline ? 'BACKEND ONLINE' : 'BACKEND OFFLINE'}
            </span>

            {user ? (
              <div className="flex items-center gap-1.5">
                <span className={`px-2.5 py-1 rounded-full text-[10.5px] font-semibold border ${cardBg}`}>
                  {user.username} · <span className="uppercase">{user.role}</span>
                </span>
                <button
                  onClick={logout}
                  title="Sign Out"
                  className="px-2.5 py-1 rounded-full text-[10.5px] font-semibold border border-current/15 hover:bg-black/10 flex items-center gap-1 transition"
                >
                  <LogOut className="w-3 h-3" />
                  Sign Out
                </button>
              </div>
            ) : (
              <button
                onClick={() => setAuthDialogOpen(true)}
                className="px-3 py-1 rounded-full bg-[#2563eb] hover:bg-blue-700 text-white text-[11px] font-semibold flex items-center gap-1.5 transition"
              >
                <LogIn className="w-3.5 h-3.5" />
                Sign In
              </button>
            )}

            <button
              onClick={() => setActiveView('monitor')}
              className="px-3 py-1 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold flex items-center gap-1.5 transition"
            >
              <Video className="w-3.5 h-3.5" />
              Live CCTV
            </button>

            <button
              onClick={() => setActiveView('none')}
              aria-label="Close Camera Management"
              className="w-8 h-8 rounded-full border border-current/20 flex items-center justify-center hover:bg-black/10 transition"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Phase 4 Privacy Shield Status Banner */}
        <div className="px-5 py-2 bg-emerald-500/12 border-b border-emerald-500/25 flex flex-wrap items-center justify-between gap-2 text-[10.5px]">
          <div className="flex items-center gap-1.5 text-emerald-900 dark:text-emerald-200 font-medium">
            <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
            <span>
              <strong>Privacy Shield (Phase 4): ACTIVE</strong> — Face & number-plate anonymization runs locally
              before frames are buffered or streamed (no recognition, no OCR, fail-safe enabled).
            </span>
          </div>
          {systemMetrics && (
            <span className="font-mono text-[10px] opacity-80">
              OpenCV {systemMetrics.cv2Version || 'N/A'} · Active Streams: {systemMetrics.activeStreams} · RAM Buffer:{' '}
              {systemMetrics.frameBufferMb} MB
              {systemMetrics.cpuPercent !== null ? ` · CPU ${systemMetrics.cpuPercent}%` : ''}
            </span>
          )}
        </div>

        {/* Main Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {!user ? (
            <div className={`rounded-2xl border p-8 text-center space-y-3 ${cardBg}`}>
              <KeyRound className="w-8 h-8 mx-auto text-[#2563eb] opacity-85" />
              <h3 className="text-sm font-bold">Authentication Required</h3>
              <p className="text-xs opacity-75 max-w-md mx-auto">
                Sign in with an authorized account (Admin, Operator, or Auditor) to view, register, test, or monitor
                city cameras. Unauthenticated requests are rejected by the backend.
              </p>
              <button
                onClick={() => setAuthDialogOpen(true)}
                className="px-4 py-2 rounded-full bg-[#2563eb] hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition"
              >
                <LogIn className="w-3.5 h-3.5" />
                Sign In to Continue
              </button>
            </div>
          ) : (
            <>
              {/* Errors / Test Toast */}
              {error && (
                <div className="px-3.5 py-2.5 rounded-xl bg-red-500/15 border border-red-500/35 text-red-800 dark:text-red-200 text-xs flex items-center justify-between gap-2">
                  <span>{error}</span>
                  <button onClick={clearError} className="opacity-70 hover:opacity-100">
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {rowTestToast && (
                <div
                  className={`px-3.5 py-2 rounded-xl border text-xs flex items-center justify-between gap-2 ${
                    rowTestToast.ok
                      ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-800 dark:text-emerald-200'
                      : 'bg-red-500/15 border-red-500/35 text-red-800 dark:text-red-200'
                  }`}
                >
                  <span className="flex items-center gap-1.5">
                    {rowTestToast.ok ? (
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                    ) : (
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    )}
                    {rowTestToast.msg}
                  </span>
                  <button onClick={() => setRowTestToast(null)} className="opacity-70 hover:opacity-100">
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {/* Zone Summary Strip */}
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
                <button
                  onClick={() => setZoneFilter('ALL')}
                  className={`p-2.5 rounded-2xl border text-left transition ${
                    zoneFilter === 'ALL'
                      ? 'bg-[#2563eb] text-white border-[#2563eb]'
                      : `${cardBg} hover:border-[#2563eb]/40`
                  }`}
                >
                  <div className="text-[10px] font-semibold opacity-80">All Zones</div>
                  <div className="text-lg font-bold leading-tight">{cameras.length}</div>
                  <div className="text-[9.5px] opacity-80">
                    {cameras.filter((c) => c.status === 'ONLINE').length} online ·{' '}
                    {cameras.filter((c) => c.status !== 'ONLINE').length} offline
                  </div>
                </button>

                {zoneSummaries.map((zs) => (
                  <button
                    key={zs.zoneId}
                    onClick={() => setZoneFilter(zs.zoneId)}
                    className={`p-2.5 rounded-2xl border text-left transition ${
                      zoneFilter === zs.zoneId
                        ? 'bg-[#2563eb] text-white border-[#2563eb]'
                        : `${cardBg} hover:border-[#2563eb]/40`
                    }`}
                  >
                    <div className="text-[10px] font-semibold opacity-80 truncate">{zs.name}</div>
                    <div className="text-lg font-bold leading-tight">{zs.total}</div>
                    <div className="text-[9.5px] opacity-80">
                      {zs.online} on · {zs.offline} off
                      {zs.error + zs.unauthorized > 0 ? ` · ${zs.error + zs.unauthorized} err` : ''}
                    </div>
                  </button>
                ))}

                {unlocatedSummary && (
                  <button
                    onClick={() => setZoneFilter('UNLOCATED')}
                    className={`p-2.5 rounded-2xl border text-left transition ${
                      zoneFilter === 'UNLOCATED'
                        ? 'bg-[#2563eb] text-white border-[#2563eb]'
                        : `${cardBg} hover:border-[#2563eb]/40`
                    }`}
                  >
                    <div className="text-[10px] font-semibold opacity-80">Unlocated</div>
                    <div className="text-lg font-bold leading-tight">{unlocatedSummary.total}</div>
                    <div className="text-[9.5px] opacity-80">No zone assigned</div>
                  </button>
                )}
              </div>

              {/* Action Toolbar */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() => setTab('cameras')}
                    className={`px-3 py-1.5 rounded-full text-xs font-semibold transition ${
                      tab === 'cameras' ? 'bg-[#2563eb] text-white' : `${cardBg} opacity-80 hover:opacity-100`
                    }`}
                  >
                    Registered Cameras ({filteredCameras.length})
                  </button>
                  {canAudit && (
                    <button
                      onClick={() => setTab('events')}
                      className={`px-3 py-1.5 rounded-full text-xs font-semibold flex items-center gap-1.5 transition ${
                        tab === 'events' ? 'bg-[#2563eb] text-white' : `${cardBg} opacity-80 hover:opacity-100`
                      }`}
                    >
                      <Activity className="w-3.5 h-3.5" />
                      Audit Events ({events.length})
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  {lastRefreshedAt && (
                    <span className="text-[10px] font-mono opacity-65">Updated {lastRefreshedAt}</span>
                  )}
                  <button
                    onClick={() => refreshAll()}
                    disabled={loading}
                    className={`px-3 py-1.5 rounded-full text-xs font-semibold border flex items-center gap-1.5 ${cardBg}`}
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                    Refresh Status
                  </button>
                  {canManage && (
                    <button
                      onClick={openAddModal}
                      className="px-3.5 py-1.5 rounded-full bg-[#2563eb] hover:bg-blue-700 text-white text-xs font-semibold flex items-center gap-1.5 transition"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Add Camera
                    </button>
                  )}
                </div>
              </div>

              {/* Camera Table */}
              {tab === 'cameras' && (
                <div className={`rounded-2xl border overflow-x-auto ${cardBg}`}>
                  <table className="w-full text-left border-collapse min-w-[820px]">
                    <thead>
                      <tr className="border-b border-current/10 text-[10px] uppercase tracking-wider opacity-70">
                        <th className="py-2.5 px-3">ID & Name</th>
                        <th className="py-2.5 px-3">Type</th>
                        <th className="py-2.5 px-3">Zone & Location</th>
                        <th className="py-2.5 px-3">Source (Masked)</th>
                        <th className="py-2.5 px-3">Status & Live</th>
                        <th className="py-2.5 px-3">Last Connected</th>
                        <th className="py-2.5 px-3 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-current/10 text-xs">
                      {filteredCameras.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="py-8 text-center opacity-70">
                            No cameras match this zone filter.
                          </td>
                        </tr>
                      ) : (
                        filteredCameras.map((cam) => (
                          <tr key={cam.id} className="hover:bg-black/5 dark:hover:bg-white/5 transition">
                            <td className="py-2.5 px-3">
                              <div className="font-mono font-bold text-[11px]">{cam.id}</div>
                              <div className="text-[11px] opacity-85">{cam.cameraName}</div>
                              {cam.edgeDeviceId && (
                                <div className="text-[9.5px] font-mono opacity-60">{cam.edgeDeviceId}</div>
                              )}
                            </td>
                            <td className="py-2.5 px-3">
                              <span
                                className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                                  cam.isRealHardware
                                    ? 'bg-blue-500/15 text-blue-700 dark:text-blue-300 border-blue-500/30'
                                    : 'bg-slate-500/15 text-slate-700 dark:text-slate-300 border-slate-500/30'
                                }`}
                              >
                                {cameraTypeLabel(cam.cameraType)}
                              </span>
                            </td>
                            <td className="py-2.5 px-3">
                              <div className="text-[11px] font-semibold">
                                {cam.zoneId ? `Zone ${cam.zoneId}` : 'Unlocated'}
                              </div>
                              <div className="text-[10.5px] opacity-75 flex items-center gap-1">
                                <MapPin className="w-3 h-3 shrink-0 opacity-60" />
                                {cam.location || 'Location not set'}
                              </div>
                              <div className="text-[9.5px] opacity-55">
                                {cam.latitude !== null && cam.longitude !== null
                                  ? `GPS: ${cam.latitude.toFixed(4)}, ${cam.longitude.toFixed(4)}`
                                  : 'No GPS coordinates'}
                              </div>
                            </td>
                            <td className="py-2.5 px-3">
                              <div className="font-mono text-[10.5px] truncate max-w-[190px]" title={cam.streamReferenceMasked}>
                                {cam.streamReferenceMasked || '—'}
                              </div>
                              {cam.hasCredentials && (
                                <span className="inline-flex items-center gap-1 text-[9.5px] text-emerald-700 dark:text-emerald-300 font-semibold">
                                  <KeyRound className="w-2.5 h-2.5" />
                                  Encrypted credentials
                                </span>
                              )}
                            </td>
                            <td className="py-2.5 px-3">
                              <span className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-mono font-bold border ${STATUS_STYLE[cam.status]}`}>
                                {cam.status}
                              </span>
                              {cam.status === 'ONLINE' && (
                                <div className="text-[10px] font-mono opacity-80 mt-0.5">
                                  {cam.live.resolution || '?'} · {cam.live.fps} FPS · {formatDuration(cam.live.streamDurationSeconds)}
                                </div>
                              )}
                              {cam.lastError && (
                                <div className="text-[9.5px] text-red-700 dark:text-red-300 mt-0.5 max-w-[200px] truncate" title={cam.lastError}>
                                  {cam.lastError}
                                </div>
                              )}
                            </td>
                            <td className="py-2.5 px-3 font-mono text-[10px] opacity-75">
                              {cam.lastConnectedAt ? new Date(cam.lastConnectedAt).toLocaleString() : 'Never'}
                            </td>
                            <td className="py-2.5 px-3">
                              <div className="flex items-center justify-end gap-1">
                                <button
                                  onClick={() => setDetailCam(cam)}
                                  title="View Camera Details"
                                  className="w-7 h-7 rounded-full border border-current/15 flex items-center justify-center hover:bg-black/10"
                                >
                                  <Eye className="w-3.5 h-3.5" />
                                </button>
                                {canManage && cam.isRealHardware && (
                                  cam.status === 'ONLINE' || cam.status === 'CONNECTING' ? (
                                    <button
                                      onClick={() => disconnectCamera(cam.id)}
                                      title="Disconnect Camera"
                                      className="w-7 h-7 rounded-full bg-amber-500/20 border border-amber-500/40 text-amber-800 dark:text-amber-300 flex items-center justify-center hover:bg-amber-500/30"
                                    >
                                      <PlugZap className="w-3.5 h-3.5" />
                                    </button>
                                  ) : (
                                    <button
                                      onClick={() => connectCamera(cam.id)}
                                      title="Connect Camera"
                                      className="w-7 h-7 rounded-full bg-emerald-500/20 border border-emerald-500/40 text-emerald-700 dark:text-emerald-300 flex items-center justify-center hover:bg-emerald-500/30"
                                    >
                                      <Plug className="w-3.5 h-3.5" />
                                    </button>
                                  )
                                )}
                                {canManage && (
                                  <>
                                    <button
                                      onClick={() => handleRowTest(cam)}
                                      disabled={testingId === cam.id}
                                      title="Test Connection"
                                      className="px-2 h-7 rounded-full border border-current/15 text-[10px] font-semibold hover:bg-black/10 disabled:opacity-50"
                                    >
                                      {testingId === cam.id ? '…' : 'Test'}
                                    </button>
                                    <button
                                      onClick={() => openEditModal(cam)}
                                      title="Edit Camera"
                                      className="w-7 h-7 rounded-full border border-current/15 flex items-center justify-center hover:bg-black/10"
                                    >
                                      <Pencil className="w-3.5 h-3.5" />
                                    </button>
                                  </>
                                )}
                                {canDelete && (
                                  <button
                                    onClick={() => setDeleteTarget(cam)}
                                    title="Delete Camera (Admin Only)"
                                    className="w-7 h-7 rounded-full border border-red-500/35 text-red-600 dark:text-red-400 flex items-center justify-center hover:bg-red-500/15"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              )}

              {/* Audit Events Log */}
              {tab === 'events' && canAudit && (
                <div className={`rounded-2xl border overflow-x-auto ${cardBg}`}>
                  <table className="w-full text-left border-collapse min-w-[680px]">
                    <thead>
                      <tr className="border-b border-current/10 text-[10px] uppercase tracking-wider opacity-70">
                        <th className="py-2 px-3">Timestamp</th>
                        <th className="py-2 px-3">Event</th>
                        <th className="py-2 px-3">Camera</th>
                        <th className="py-2 px-3">Actor / Role</th>
                        <th className="py-2 px-3">Detail (Sanitized)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-current/10 text-[11px]">
                      {events.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="py-8 text-center opacity-70">
                            No camera audit events recorded yet.
                          </td>
                        </tr>
                      ) : (
                        events.map((ev) => (
                          <tr key={ev.id}>
                            <td className="py-2 px-3 font-mono text-[10px] opacity-75">
                              {new Date(ev.timestamp).toLocaleString()}
                            </td>
                            <td className="py-2 px-3 font-mono text-[10px] font-bold">{ev.eventType}</td>
                            <td className="py-2 px-3 font-mono text-[10px]">{ev.cameraId || '—'}</td>
                            <td className="py-2 px-3 font-mono text-[10px]">
                              {ev.actor} ({ev.role})
                            </td>
                            <td className="py-2 px-3 opacity-85">{ev.detail}</td>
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

      {/* Add / Edit Camera Modal */}
      {formOpen && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm">
          <div className={`w-full max-w-lg rounded-3xl overflow-hidden shadow-2xl ${isDay ? 'ref-glass-day' : 'ref-glass-night'}`}>
            <div className="px-5 py-3.5 flex items-center justify-between border-b border-current/10">
              <h3 className="text-sm font-bold">{editingCam ? `Edit Camera · ${editingCam.id}` : 'Add New Camera'}</h3>
              <button onClick={() => setFormOpen(false)} className="w-7 h-7 rounded-full border border-current/15 flex items-center justify-center">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={validateAndSubmitForm} className="p-5 space-y-3 max-h-[80vh] overflow-y-auto">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-semibold uppercase opacity-75 mb-1">Camera ID *</label>
                  <input
                    type="text"
                    disabled={!!editingCam}
                    value={form.id}
                    onChange={(e) => setForm({ ...form, id: e.target.value })}
                    placeholder="CAM-USB0"
                    className={`${inputCls} disabled:opacity-60 font-mono`}
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-semibold uppercase opacity-75 mb-1">Camera Type *</label>
                  <select
                    value={form.cameraType}
                    onChange={(e) => {
                      const next = e.target.value as CameraType;
                      setForm({
                        ...form,
                        cameraType: next,
                        cameraSource: next === 'usb_webcam' ? '0' : '',
                      });
                      setTestResult(null);
                      if (next === 'usb_webcam') probeWebcams();
                    }}
                    className={inputCls}
                  >
                    <option value="usb_webcam">USB Webcam (Local)</option>
                    <option value="ip_camera">IP Camera (HTTP/MJPEG)</option>
                    <option value="rtsp_camera">RTSP Camera (Authorized)</option>
                    <option value="demo_camera">Demo Camera (3D Sim Only)</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-semibold uppercase opacity-75 mb-1">Camera Name *</label>
                <input
                  type="text"
                  value={form.cameraName}
                  onChange={(e) => setForm({ ...form, cameraName: e.target.value })}
                  placeholder="Laptop Front Webcam / Gate North RTSP"
                  className={inputCls}
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-semibold uppercase opacity-75 mb-1">City Zone</label>
                  <select
                    value={form.zoneId}
                    onChange={(e) => setForm({ ...form, zoneId: e.target.value })}
                    className={inputCls}
                  >
                    {zones.map((z) => (
                      <option key={z.id} value={z.id}>
                        {z.name}
                      </option>
                    ))}
                    <option value="UNLOCATED">Unlocated</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-semibold uppercase opacity-75 mb-1">Edge Device ID</label>
                  <input
                    type="text"
                    value={form.edgeDeviceId}
                    onChange={(e) => setForm({ ...form, edgeDeviceId: e.target.value })}
                    placeholder="EDGE-A01"
                    className={`${inputCls} font-mono`}
                  />
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-semibold uppercase opacity-75 mb-1">Location Description</label>
                <input
                  type="text"
                  value={form.location}
                  onChange={(e) => setForm({ ...form, location: e.target.value })}
                  placeholder="Intersection pole / Lab desk (optional)"
                  className={inputCls}
                />
              </div>

              {form.cameraType !== 'demo_camera' && (
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-[10px] font-semibold uppercase opacity-75">
                      {form.cameraType === 'usb_webcam'
                        ? 'Webcam Device Index *'
                        : form.cameraType === 'rtsp_camera'
                          ? 'RTSP URL (Encrypted on Backend)'
                          : 'IP Stream URL (Encrypted on Backend)'}
                    </label>
                    {form.cameraType === 'usb_webcam' && (
                      <button
                        type="button"
                        onClick={() => probeWebcams()}
                        className="text-[10px] text-[#2563eb] font-semibold hover:underline"
                      >
                        Scan Webcams
                      </button>
                    )}
                  </div>
                  <input
                    type={form.cameraType === 'usb_webcam' ? 'text' : 'password'}
                    value={form.cameraSource}
                    onChange={(e) => setForm({ ...form, cameraSource: e.target.value })}
                    placeholder={
                      editingCam
                        ? 'Leave blank to keep saved encrypted source'
                        : form.cameraType === 'usb_webcam'
                          ? '0'
                          : form.cameraType === 'rtsp_camera'
                            ? 'rtsp://user:pass@192.168.1.50:554/stream1'
                            : 'http://192.168.1.51:8080/video'
                    }
                    className={`${inputCls} font-mono`}
                  />
                  {form.cameraType === 'usb_webcam' && (
                    <div className="mt-1.5 text-[10px] opacity-75">
                      {webcams.length > 0 ? (
                        <div className="flex flex-wrap gap-1.5">
                          {webcams.map((w) => (
                            <button
                              type="button"
                              key={w.index}
                              onClick={() => setForm({ ...form, cameraSource: String(w.index) })}
                              className="px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/35 text-emerald-700 dark:text-emerald-300 font-mono"
                            >
                              Use #{w.index} {w.resolution ? `(${w.resolution})` : ''}
                            </button>
                          ))}
                        </div>
                      ) : (
                        <span>{webcamNote || 'No local USB/laptop webcam detected.'}</span>
                      )}
                    </div>
                  )}
                  {form.cameraType !== 'usb_webcam' && (
                    <p className="mt-1 text-[9.5px] opacity-65">
                      Stream URLs & credentials are Fernet-encrypted before SQLite storage and never returned to the browser.
                    </p>
                  )}
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-semibold uppercase opacity-75 mb-1">Latitude (optional)</label>
                  <input
                    type="text"
                    value={form.latitude}
                    onChange={(e) => setForm({ ...form, latitude: e.target.value })}
                    placeholder="Real GPS only"
                    className={`${inputCls} font-mono`}
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-semibold uppercase opacity-75 mb-1">Longitude (optional)</label>
                  <input
                    type="text"
                    value={form.longitude}
                    onChange={(e) => setForm({ ...form, longitude: e.target.value })}
                    placeholder="Real GPS only"
                    className={`${inputCls} font-mono`}
                  />
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-semibold uppercase opacity-75 mb-1">Description</label>
                <textarea
                  rows={2}
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  placeholder="Optional mounting/purpose notes"
                  className={`w-full p-2.5 rounded-xl text-xs border outline-none focus:ring-2 focus:ring-[#2563eb] ${
                    isDay ? 'bg-white/80 border-slate-900/15 text-slate-900' : 'bg-slate-900/80 border-white/15 text-white'
                  }`}
                />
              </div>

              {formError && (
                <div className="px-3 py-2 rounded-xl bg-red-500/15 border border-red-500/35 text-red-700 dark:text-red-300 text-[11px]">
                  {formError}
                </div>
              )}
              {testResult && (
                <div
                  className={`px-3 py-2 rounded-xl border text-[11px] ${
                    testResult.ok
                      ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-800 dark:text-emerald-200'
                      : 'bg-red-500/15 border-red-500/35 text-red-800 dark:text-red-200'
                  }`}
                >
                  <strong>{testResult.status}:</strong> {testResult.message}
                  {testResult.resolution ? ` · ${testResult.resolution}` : ''}
                  {testResult.latencyMs ? ` · ${testResult.latencyMs}ms` : ''}
                </div>
              )}

              <div className="flex items-center justify-between gap-2 pt-2">
                <button
                  type="button"
                  onClick={handleTestFormSource}
                  disabled={testingId === '__form__'}
                  className={`px-3.5 py-2 rounded-full text-xs font-semibold border ${cardBg} hover:bg-black/10 disabled:opacity-50`}
                >
                  {testingId === '__form__' ? 'Testing…' : 'Test Connection'}
                </button>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setFormOpen(false)}
                    className={`px-3.5 py-2 rounded-full text-xs font-semibold border ${cardBg}`}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={formSubmitting}
                    className="px-4 py-2 rounded-full bg-[#2563eb] hover:bg-blue-700 disabled:opacity-60 text-white text-xs font-semibold"
                  >
                    {formSubmitting ? 'Saving…' : editingCam ? 'Save Changes' : 'Create Camera'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Camera Detail Modal */}
      {detailCam && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm">
          <div className={`w-full max-w-md rounded-3xl overflow-hidden shadow-2xl ${isDay ? 'ref-glass-day' : 'ref-glass-night'}`}>
            <div className="px-5 py-3.5 flex items-center justify-between border-b border-current/10">
              <h3 className="text-sm font-bold font-mono">{detailCam.id}</h3>
              <button onClick={() => setDetailCam(null)} className="w-7 h-7 rounded-full border border-current/15 flex items-center justify-center">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-2 text-xs">
              <div className="flex justify-between"><span className="opacity-70">Name</span><span className="font-semibold">{detailCam.cameraName}</span></div>
              <div className="flex justify-between"><span className="opacity-70">Type</span><span className="font-semibold">{cameraTypeLabel(detailCam.cameraType)}</span></div>
              <div className="flex justify-between"><span className="opacity-70">Zone</span><span>{detailCam.zoneId ? `Zone ${detailCam.zoneId}` : 'Unlocated'}</span></div>
              <div className="flex justify-between"><span className="opacity-70">Location</span><span>{detailCam.location || 'Not configured'}</span></div>
              <div className="flex justify-between"><span className="opacity-70">Edge Device</span><span className="font-mono">{detailCam.edgeDeviceId || '—'}</span></div>
              <div className="flex justify-between"><span className="opacity-70">Masked Source</span><span className="font-mono text-[10.5px]">{detailCam.streamReferenceMasked}</span></div>
              <div className="flex justify-between"><span className="opacity-70">Encrypted Creds</span><span>{detailCam.hasCredentials ? 'Yes (hidden)' : 'No'}</span></div>
              <div className="flex justify-between"><span className="opacity-70">Status</span><span className="font-mono font-bold">{detailCam.status}</span></div>
              <div className="flex justify-between"><span className="opacity-70">Resolution / FPS</span><span className="font-mono">{detailCam.live.resolution || '—'} · {detailCam.live.fps} FPS</span></div>
              <div className="flex justify-between"><span className="opacity-70">Privacy Shield</span><span className="text-emerald-700 dark:text-emerald-300 font-semibold">Active (Phase 4)</span></div>
              {detailCam.lastError && (
                <div className="p-2.5 rounded-xl bg-red-500/15 border border-red-500/30 text-red-700 dark:text-red-300 text-[11px]">
                  <strong>Last Error:</strong> {detailCam.lastError}
                </div>
              )}
              {detailCam.description && (
                <p className="pt-1 text-[11px] opacity-80 border-t border-current/10">{detailCam.description}</p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-[75] flex items-center justify-center p-4 bg-slate-950/65 backdrop-blur-sm">
          <div className={`w-full max-w-sm rounded-3xl overflow-hidden shadow-2xl ${isDay ? 'ref-glass-day' : 'ref-glass-night'}`}>
            <div className="p-5 space-y-3">
              <div className="flex items-center gap-2 text-red-600 dark:text-red-400">
                <Trash2 className="w-5 h-5" />
                <h3 className="text-sm font-bold">Delete Camera?</h3>
              </div>
              <p className="text-xs opacity-85">
                Permanently remove <strong className="font-mono">{deleteTarget.id}</strong> ({deleteTarget.cameraName})
                and disconnect any active stream? This action is audited and cannot be undone.
              </p>
              <div className="flex justify-end gap-2 pt-1">
                <button onClick={() => setDeleteTarget(null)} className={`px-3.5 py-1.5 rounded-full text-xs font-semibold border ${cardBg}`}>
                  Cancel
                </button>
                <button
                  onClick={async () => {
                    const id = deleteTarget.id;
                    setDeleteTarget(null);
                    await removeCamera(id);
                  }}
                  className="px-4 py-1.5 rounded-full bg-red-600 hover:bg-red-700 text-white text-xs font-semibold"
                >
                  Confirm Delete
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>,
    document.body
  );
};
