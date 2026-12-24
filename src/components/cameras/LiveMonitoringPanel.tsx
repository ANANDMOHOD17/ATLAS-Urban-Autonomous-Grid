import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Camera,
  Eye,
  LogIn,
  Maximize2,
  Minimize2,
  Plug,
  PlugZap,
  RefreshCw,
  Settings2,
  ShieldAlert,
  VideoOff,
  X,
} from 'lucide-react';
import {
  CameraRecord,
  StreamInfoResponse,
  cameraApi,
  cameraTypeLabel,
  formatDuration,
} from '../../services/cameraApi';
import { cctvBridge } from '../../city/cctv/cctvBridge';
import { useCameraStore } from '../../store/cameraStore';
import { useEnvironmentStore } from '../../store/environmentStore';
import { computeDayNightState } from '../../environment/dayNight/dayNightCycle';

const STATUS_BADGE: Record<string, string> = {
  ONLINE: 'bg-emerald-500/20 text-emerald-300 border-emerald-400/40',
  OFFLINE: 'bg-slate-500/25 text-slate-200 border-slate-400/30',
  CONNECTING: 'bg-blue-500/25 text-blue-200 border-blue-400/40',
  ERROR: 'bg-red-500/25 text-red-200 border-red-400/40',
  UNAUTHORIZED: 'bg-amber-500/25 text-amber-200 border-amber-400/40',
};

const CameraFeedCard: React.FC<{
  cam: CameraRecord;
  isDay: boolean;
  onEnlarge: (cam: CameraRecord) => void;
  onInspect: (cam: CameraRecord) => void;
}> = ({ cam, isDay, onEnlarge, onInspect }) => {
  const token = useCameraStore((s) => s.token);
  const user = useCameraStore((s) => s.user);
  const connectCamera = useCameraStore((s) => s.connectCamera);
  const disconnectCamera = useCameraStore((s) => s.disconnectCamera);

  const [streamInfo, setStreamInfo] = useState<StreamInfoResponse | null>(null);
  const [streamErr, setStreamErr] = useState<string | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const cardRef = useRef<HTMLDivElement>(null);
  const simCanvasRef = useRef<HTMLCanvasElement>(null);
  const canControl = user?.role === 'admin' || user?.role === 'operator';

  // Register configured 3D simulation camera canvas into multi-zone cctvBridge
  useEffect(() => {
    const canvas = simCanvasRef.current;
    if (cam.isRealHardware || !canvas) return;
    cctvBridge.multiCanvases.set(cam.id, { canvas, zoneId: cam.zoneId });
    return () => {
      const reg = cctvBridge.multiCanvases.get(cam.id);
      if (reg?.canvas === canvas) {
        cctvBridge.multiCanvases.delete(cam.id);
      }
    };
  }, [cam.id, cam.zoneId, cam.isRealHardware]);

  // Fetch short-lived stream ticket ONLY for genuine ONLINE hardware cameras
  useEffect(() => {
    let active = true;
    setStreamErr(null);
    if (!token || !cam.isRealHardware || cam.status !== 'ONLINE' || !canControl) {
      setStreamInfo(null);
      return;
    }
    const fetchInfo = async () => {
      try {
        const info = await cameraApi.getStreamInfo(token, cam.id);
        if (active) setStreamInfo(info);
      } catch (err) {
        if (active) {
          setStreamInfo(null);
          setStreamErr(err instanceof Error ? err.message : 'Stream unavailable.');
        }
      }
    };
    fetchInfo();
    const renewId = window.setInterval(fetchInfo, 240000);
    return () => {
      active = false;
      window.clearInterval(renewId);
    };
  }, [token, cam.id, cam.status, cam.isRealHardware, canControl]);

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(document.fullscreenElement === cardRef.current);
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const toggleFullscreen = async () => {
    const el = cardRef.current;
    if (!el) return;
    if (document.fullscreenElement === el) {
      await document.exitFullscreen();
    } else if (el.requestFullscreen) {
      await el.requestFullscreen();
    }
  };

  const absoluteStreamUrl = streamInfo?.streamUrl
    ? cameraApi.buildAbsoluteStreamUrl(streamInfo.streamUrl)
    : null;

  const cardBg = isDay ? 'bg-white/60 border-slate-900/12' : 'bg-slate-900/60 border-white/12';
  const unconfigured = cam.isRealHardware && !cam.streamReferenceMasked;

  return (
    <div ref={cardRef} className={`rounded-2xl border overflow-hidden flex flex-col ${cardBg}`}>
      {/* Card Top Bar */}
      <div className="px-3 py-2 flex items-center justify-between gap-2 border-b border-current/10">
        <div className="min-w-0">
          <div className="text-xs font-bold truncate">{cam.cameraName}</div>
          <div className="font-mono text-[10px] opacity-70 truncate">
            {cam.id} · {cam.zoneId ? `Zone ${cam.zoneId}` : 'Unlocated'}
          </div>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {canControl && cam.isRealHardware && (
            cam.status === 'ONLINE' || cam.status === 'CONNECTING' ? (
              <button
                onClick={() => disconnectCamera(cam.id)}
                title="Stop Camera"
                className="px-2 h-6 rounded-full bg-amber-500/20 border border-amber-500/40 text-amber-800 dark:text-amber-200 text-[10px] font-semibold flex items-center gap-1"
              >
                <PlugZap className="w-3 h-3" />
                Stop
              </button>
            ) : (
              <button
                onClick={() => connectCamera(cam.id)}
                title="Start Camera"
                className="px-2 h-6 rounded-full bg-emerald-500/20 border border-emerald-500/40 text-emerald-700 dark:text-emerald-200 text-[10px] font-semibold flex items-center gap-1"
              >
                <Plug className="w-3 h-3" />
                Start
              </button>
            )
          )}
          <button
            onClick={() => onInspect(cam)}
            title="Camera Details"
            className="w-6 h-6 rounded-full border border-current/15 flex items-center justify-center hover:bg-black/10"
          >
            <Eye className="w-3 h-3" />
          </button>
          <button
            onClick={() => onEnlarge(cam)}
            title="Larger View"
            className="w-6 h-6 rounded-full border border-current/15 flex items-center justify-center hover:bg-black/10"
          >
            <Maximize2 className="w-3 h-3" />
          </button>
        </div>
      </div>

      {/* Video Stage */}
      <div className="relative aspect-video bg-[#080f1d] flex items-center justify-center overflow-hidden">
        {!cam.isRealHardware ? (
          <>
            <canvas
              ref={simCanvasRef}
              width={640}
              height={360}
              onClick={() => onEnlarge(cam)}
              className="w-full h-full object-cover cursor-pointer"
            />
            <span className="absolute top-2 left-2 px-2 py-0.5 rounded-full bg-black/70 text-amber-200 border border-amber-400/40 font-mono text-[9px] font-bold">
              DEMO · 3D SIM
            </span>
            <span className="absolute top-2 right-2 px-2 py-0.5 rounded-full bg-black/70 text-emerald-300 border border-emerald-400/35 font-mono text-[9px]">
              {cam.id}
            </span>
          </>
        ) : !canControl ? (
          <div className="text-center text-amber-200 p-4 space-y-1">
            <ShieldAlert className="w-6 h-6 mx-auto opacity-80" />
            <div className="text-xs font-semibold">Authorization Required</div>
            <div className="text-[10px] opacity-80">Admin or Operator role needed for live CCTV stream.</div>
          </div>
        ) : unconfigured ? (
          <div className="text-center text-slate-200 p-4 space-y-1">
            <Settings2 className="w-6 h-6 mx-auto text-amber-400 opacity-85" />
            <div className="font-mono text-[11px] font-bold">REQUIRES STREAM CONFIGURATION</div>
            <div className="text-[10px] opacity-75">Configure USB device index or RTSP/IP URL in Manage Cameras.</div>
          </div>
        ) : cam.status === 'ONLINE' && absoluteStreamUrl && !streamErr ? (
          <>
            <img
              src={absoluteStreamUrl}
              alt={`${cam.id} live stream`}
              onClick={() => onEnlarge(cam)}
              onError={() => setStreamErr('Stream connection interrupted or camera disconnected.')}
              className="w-full h-full object-contain bg-black cursor-pointer"
            />
            <span className="absolute top-2 left-2 px-2 py-0.5 rounded-full bg-black/70 text-white font-mono text-[9px] font-bold flex items-center gap-1 border border-white/15">
              <span className="w-1.5 h-1.5 rounded-full bg-red-500 animate-pulse" />
              LIVE HARDWARE
            </span>
            <span className="absolute top-2 right-2 px-2 py-0.5 rounded-full bg-black/70 text-emerald-300 font-mono text-[9px] border border-emerald-400/35">
              PRIVACY SHIELD
            </span>
          </>
        ) : (
          <div className="text-center text-slate-200 p-4 space-y-1">
            <VideoOff className="w-6 h-6 mx-auto text-red-400 opacity-85" />
            <div className={`inline-block px-2 py-0.5 rounded-full border font-mono text-[10px] font-bold ${STATUS_BADGE[cam.status] || STATUS_BADGE.OFFLINE}`}>
              {cam.status === 'OFFLINE'
                ? 'CAMERA OFFLINE'
                : cam.status === 'UNAUTHORIZED'
                  ? 'AUTHENTICATION FAILED'
                  : cam.status === 'ERROR'
                    ? 'CONNECTION ERROR'
                    : cam.status}
            </div>
            <div className="text-[10px] opacity-80 max-w-[240px] mx-auto">
              {streamErr || cam.lastError || 'Stream unavailable. Click Start to connect real hardware.'}
            </div>
          </div>
        )}

        <button
          onClick={toggleFullscreen}
          title={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}
          className="absolute bottom-2 right-2 w-7 h-7 rounded-full bg-black/65 hover:bg-black/85 text-white border border-white/20 flex items-center justify-center"
        >
          {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
        </button>
      </div>

      {/* Card Footer */}
      <div className="px-3 py-1.5 border-t border-current/10 flex items-center justify-between gap-2 text-[10px] opacity-80">
        <span className="truncate font-medium">{cam.location || 'Configured Location N/A'}</span>
        <span className="font-mono whitespace-nowrap">
          {!cam.isRealHardware
            ? '3D Sim · Active'
            : cam.status === 'ONLINE'
              ? `${cam.live.resolution || '?'} · ${cam.live.fps} FPS`
              : cameraTypeLabel(cam.cameraType)}
        </span>
      </div>
    </div>
  );
};

export const LiveMonitoringPanel: React.FC = () => {
  const activeView = useCameraStore((s) => s.activeView);
  const setActiveView = useCameraStore((s) => s.setActiveView);
  const setAuthDialogOpen = useCameraStore((s) => s.setAuthDialogOpen);
  const token = useCameraStore((s) => s.token);
  const user = useCameraStore((s) => s.user);
  const cameras = useCameraStore((s) => s.cameras);
  const zones = useCameraStore((s) => s.zones);
  const zoneSummaries = useCameraStore((s) => s.zoneSummaries);
  const unlocatedSummary = useCameraStore((s) => s.unlocatedSummary);
  const zoneFilter = useCameraStore((s) => s.zoneFilter);
  const setZoneFilter = useCameraStore((s) => s.setZoneFilter);
  const loading = useCameraStore((s) => s.loading);
  const refreshAll = useCameraStore((s) => s.refreshAll);

  const cityTimeHours = useEnvironmentStore((s) => s.cityTimeHours);
  const isDay = computeDayNightState(cityTimeHours).isDay;

  const [enlargedCam, setEnlargedCam] = useState<CameraRecord | null>(null);
  const [enlargedStreamUrl, setEnlargedStreamUrl] = useState<string | null>(null);
  const [detailCam, setDetailCam] = useState<CameraRecord | null>(null);
  const enlargedSimCanvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    let active = true;
    setEnlargedStreamUrl(null);
    if (!enlargedCam || !enlargedCam.isRealHardware || enlargedCam.status !== 'ONLINE' || !token) return;
    cameraApi
      .getStreamInfo(token, enlargedCam.id)
      .then((info) => {
        if (active && info.streamUrl) {
          setEnlargedStreamUrl(cameraApi.buildAbsoluteStreamUrl(info.streamUrl));
        }
      })
      .catch(() => {
        if (active) setEnlargedStreamUrl(null);
      });
    return () => {
      active = false;
    };
  }, [enlargedCam, token]);

  useEffect(() => {
    if (activeView !== 'monitor' || !token || !user) return;
    const id = window.setInterval(() => refreshAll(), 6000);
    return () => window.clearInterval(id);
  }, [activeView, token, user, refreshAll]);

  useEffect(() => {
    const el = enlargedSimCanvasRef.current;
    if (!enlargedCam || enlargedCam.isRealHardware || !el) return;
    const key = `${enlargedCam.id}::ENLARGED`;
    cctvBridge.multiCanvases.set(key, { canvas: el, zoneId: enlargedCam.zoneId });
    return () => {
      cctvBridge.multiCanvases.delete(key);
    };
  }, [enlargedCam]);

  if (activeView !== 'monitor') return null;

  const totalConfigured = cameras.length;
  const onlineHardware = cameras.filter((c) => c.isRealHardware && c.status === 'ONLINE').length;
  const offlineCount = cameras.filter((c) => c.isRealHardware && c.status === 'OFFLINE').length;
  const errorCount = cameras.filter((c) => c.status === 'ERROR' || c.status === 'UNAUTHORIZED').length;

  const zoneSections = [
    ...zones.map((z) => ({
      id: z.id,
      title: z.name,
      subtitle: z.description || z.defaultLocation,
      items: cameras.filter((c) => c.zoneId === z.id),
    })),
    ...(cameras.some((c) => !c.zoneId)
      ? [{ id: 'UNLOCATED', title: 'Unlocated Cameras', subtitle: 'Assign to Zone A, B, C, or D in Camera Management', items: cameras.filter((c) => !c.zoneId) }]
      : []),
  ].filter((sec) => zoneFilter === 'ALL' || sec.id === zoneFilter);

  const cardBg = isDay ? 'bg-white/60 border-slate-900/10' : 'bg-slate-900/55 border-white/10';

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      className="pointer-events-auto fixed inset-0 z-[55] flex items-center justify-center p-2 sm:p-4 bg-slate-950/55 backdrop-blur-sm"
    >
      <div
        className={`w-full max-w-7xl h-[93vh] rounded-3xl flex flex-col overflow-hidden shadow-2xl ${
          isDay ? 'ref-glass-day' : 'ref-glass-night'
        }`}
      >
        {/* Header */}
        <div className="px-5 py-3 flex flex-wrap items-center justify-between gap-2.5 border-b border-current/10 shrink-0">
          <div className="flex items-center gap-2.5">
            <Camera className="w-5 h-5 text-emerald-500" />
            <div>
              <h2 className="text-sm font-bold leading-tight">Centralized CCTV Monitoring · All Zones (A, B, C & D)</h2>
              <p className="text-[10.5px] opacity-70">
                Real hardware feeds + configured 3D simulation viewpoints · Privacy Shield Active
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {user && (
              <button
                onClick={() => refreshAll()}
                className="h-8 px-3 rounded-full border border-current/15 text-[11px] font-semibold flex items-center gap-1 hover:bg-black/10"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                Refresh
              </button>
            )}
            <button
              onClick={() => setActiveView('manage')}
              className="h-8 px-3.5 rounded-full bg-[#2563eb] hover:bg-blue-700 text-white text-[11px] font-semibold"
            >
              Manage / Assign Cameras
            </button>
            <button
              onClick={() => setActiveView('none')}
              aria-label="Close Centralized CCTV Monitoring"
              className="w-8 h-8 rounded-full border border-current/20 flex items-center justify-center hover:bg-black/10"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Summary Stats & Zone Filter Bar */}
        {user && (
          <div className="px-5 py-2.5 border-b border-current/10 flex flex-wrap items-center justify-between gap-3 shrink-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <button
                onClick={() => setZoneFilter('ALL')}
                className={`px-3 py-1 rounded-full text-[11px] font-semibold transition ${
                  zoneFilter === 'ALL' ? 'bg-[#2563eb] text-white' : 'border border-current/15 hover:bg-black/10'
                }`}
              >
                All Zones ({totalConfigured})
              </button>
              {zoneSummaries.map((zs) => (
                <button
                  key={zs.zoneId}
                  onClick={() => setZoneFilter(zs.zoneId)}
                  className={`px-3 py-1 rounded-full text-[11px] font-semibold transition ${
                    zoneFilter === zs.zoneId ? 'bg-[#2563eb] text-white' : 'border border-current/15 hover:bg-black/10'
                  }`}
                >
                  Zone {zs.zoneId} ({zs.total})
                </button>
              ))}
              {unlocatedSummary && unlocatedSummary.total > 0 && (
                <button
                  onClick={() => setZoneFilter('UNLOCATED')}
                  className={`px-3 py-1 rounded-full text-[11px] font-semibold transition ${
                    zoneFilter === 'UNLOCATED' ? 'bg-[#2563eb] text-white' : 'border border-current/15 hover:bg-black/10'
                  }`}
                >
                  Unlocated ({unlocatedSummary.total})
                </button>
              )}
            </div>

            <div className="flex items-center gap-2 text-[10.5px] font-mono">
              <span className={`px-2 py-0.5 rounded-full border ${cardBg}`}>Total: {totalConfigured}</span>
              <span className="px-2 py-0.5 rounded-full border border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
                Real Online: {onlineHardware}
              </span>
              <span className={`px-2 py-0.5 rounded-full border ${cardBg}`}>Hardware Offline: {offlineCount}</span>
              <span className={`px-2 py-0.5 rounded-full border ${errorCount > 0 ? 'border-red-500/40 bg-red-500/15 text-red-600' : cardBg}`}>
                Errors: {errorCount}
              </span>
            </div>
          </div>
        )}

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-5">
          {!user ? (
            <div className="py-12 text-center space-y-3">
              <VideoOff className="w-8 h-8 mx-auto opacity-55" />
              <h3 className="text-sm font-bold">Sign In Required for Centralized CCTV Monitoring</h3>
              <p className="text-xs opacity-75 max-w-md mx-auto">
                Multi-zone camera inventory and stream endpoints require backend authentication and RBAC.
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
            zoneSections.map((sec) => (
              <section key={sec.id} className="space-y-2.5">
                <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-current/10 pb-1.5">
                  <div>
                    <h3 className="text-xs font-bold uppercase tracking-wider">
                      {sec.title} · CCTV Monitoring
                    </h3>
                    <p className="text-[10.5px] opacity-70">{sec.subtitle}</p>
                  </div>
                  <span className="font-mono text-[10px] opacity-75">{sec.items.length} camera(s) configured</span>
                </div>

                {sec.items.length === 0 ? (
                  <div className={`p-5 rounded-2xl border text-center text-xs opacity-75 ${cardBg}`}>
                    No cameras assigned to {sec.title}. Add or assign cameras via Manage Cameras.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
                    {sec.items.map((cam) => (
                      <CameraFeedCard
                        key={cam.id}
                        cam={cam}
                        isDay={isDay}
                        onEnlarge={setEnlargedCam}
                        onInspect={setDetailCam}
                      />
                    ))}
                  </div>
                )}
              </section>
            ))
          )}
        </div>

        {/* Enlarged Camera Modal */}
        {enlargedCam && (
          <div className="fixed inset-0 z-[70] bg-slate-950/75 backdrop-blur-md flex items-center justify-center p-4">
            <div className="w-full max-w-4xl rounded-3xl overflow-hidden border border-white/20 bg-slate-900 text-white shadow-2xl">
              <div className="px-5 py-3 flex items-center justify-between border-b border-white/15">
                <div>
                  <div className="text-sm font-bold">{enlargedCam.cameraName} ({enlargedCam.id})</div>
                  <div className="text-[11px] opacity-75">
                    Zone {enlargedCam.zoneId || 'Unlocated'} · {enlargedCam.location}
                  </div>
                </div>
                <button
                  onClick={() => setEnlargedCam(null)}
                  className="w-8 h-8 rounded-full border border-white/20 flex items-center justify-center hover:bg-white/10"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="relative aspect-video bg-black flex items-center justify-center">
                {!enlargedCam.isRealHardware ? (
                  <>
                    <canvas ref={enlargedSimCanvasRef} width={1280} height={720} className="w-full h-full object-contain" />
                    <span className="absolute top-3 left-3 px-2.5 py-1 rounded-full bg-black/75 text-amber-200 border border-amber-400/40 font-mono text-[10px] font-bold">
                      DEMO · 3D CITY SIMULATION CAMERA
                    </span>
                  </>
                ) : enlargedCam.status === 'ONLINE' && enlargedStreamUrl ? (
                  <>
                    <img src={enlargedStreamUrl} alt={`${enlargedCam.id} enlarged live`} className="w-full h-full object-contain bg-black" />
                    <span className="absolute top-3 left-3 px-2.5 py-1 rounded-full bg-black/75 text-white font-mono text-[10px] font-bold border border-white/15">
                      LIVE HARDWARE · {enlargedCam.id}
                    </span>
                  </>
                ) : (
                  <div className="text-center p-6 space-y-2">
                    <VideoOff className="w-8 h-8 mx-auto opacity-70" />
                    <div className="font-mono text-xs font-bold">{enlargedCam.status}</div>
                    <div className="text-xs opacity-75">{enlargedCam.lastError || 'Connect real hardware stream in tile view.'}</div>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Camera Details Drawer/Modal */}
        {detailCam && (
          <div className="fixed inset-0 z-[70] bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4">
            <div className={`w-full max-w-md rounded-2xl p-5 shadow-2xl space-y-2.5 text-xs ${isDay ? 'ref-glass-day' : 'ref-glass-night'}`}>
              <div className="flex items-center justify-between border-b border-current/10 pb-2">
                <span className="font-bold text-sm">Camera Details · {detailCam.id}</span>
                <button onClick={() => setDetailCam(null)} className="w-7 h-7 rounded-full border border-current/20 flex items-center justify-center">
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div><b>Name:</b> {detailCam.cameraName}</div>
              <div><b>Zone:</b> {detailCam.zoneId ? `Zone ${detailCam.zoneId}` : 'Unlocated'}</div>
              <div><b>Location:</b> {detailCam.location}</div>
              <div><b>Type:</b> {cameraTypeLabel(detailCam.cameraType)}</div>
              <div><b>Status:</b> {detailCam.status}</div>
              <div><b>Edge Node:</b> {detailCam.edgeDeviceId || 'N/A'}</div>
              <div><b>Last Connected:</b> {detailCam.lastConnectedAt || 'Never'}</div>
              <div><b>Stream Duration:</b> {formatDuration(detailCam.live.streamDurationSeconds)}</div>
              <div><b>Description:</b> {detailCam.description}</div>
              <div className="pt-2 flex justify-end">
                <button
                  onClick={() => { setDetailCam(null); setActiveView('manage'); }}
                  className="h-8 px-4 rounded-full bg-[#2563eb] text-white font-semibold"
                >
                  Edit / Change Zone
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Bottom Honest Notice */}
        <div className="px-5 py-2 border-t border-current/10 flex flex-wrap items-center justify-between gap-2 text-[10px] opacity-80 shrink-0">
          <span>
            Real USB/IP/RTSP feeds require connected hardware and display honest Offline/Error states otherwise. 3D Sim cameras are explicitly badged DEMO · 3D SIM.
          </span>
          <span className="font-mono text-emerald-700 dark:text-emerald-300 font-semibold">
            Privacy Shield: Phase 4 Active
          </span>
        </div>
      </div>
    </div>,
    document.body
  );
};
