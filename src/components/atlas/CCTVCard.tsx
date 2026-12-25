import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Grid2x2, Lock, Maximize2, Minimize2, Video, X } from 'lucide-react';
import {
  ATLAS_ZONES,
  ZoneKey,
  isZoneAllowedForRole,
  useAtlasStore,
} from '../../store/atlasStore';
import { useEnvironmentStore } from '../../store/environmentStore';
import { computeDayNightState } from '../../environment/dayNight/dayNightCycle';
import { cctvBridge } from '../../city/cctv/cctvBridge';
import { closeAllPanels } from '../../store/modalManager';

/**
 * Live Secondary CCTV Feed Card + Big Size Theater View Modal
 * Properly re-binds canvas refs whenever role/zone/expanded changes!
 */
export const CCTVCard: React.FC<{ compactMini?: boolean }> = ({ compactMini = false }) => {
  const selectedZone = useAtlasStore((s) => s.selectedZone);
  const setSelectedZone = useAtlasStore((s) => s.setSelectedZone);
  const activeRole = useAtlasStore((s) => s.activeRole);
  const cctvExpanded = useAtlasStore((s) => s.cctvExpanded);
  const setCctvExpanded = useAtlasStore((s) => s.setCctvExpanded);
  const latencyMs = useAtlasStore((s) => s.cctvLatencyMs);
  const boxes = useAtlasStore((s) => s.cctvBoxes);
  const cityTimeHours = useEnvironmentStore((s) => s.cityTimeHours);
  const isDay = computeDayNightState(cityTimeHours).isDay;

  const allowed = isZoneAllowedForRole(activeRole, selectedZone);
  const meta = ATLAS_ZONES[selectedZone];
  const smallRef = useRef<HTMLCanvasElement>(null);
  const largeRef = useRef<HTMLCanvasElement>(null);
  const quadRefs = useRef<Record<ZoneKey, HTMLCanvasElement | null>>({ A: null, B: null, C: null, D: null });
  const [quadMode, setQuadMode] = useState(false);

  const [clockText, setClockText] = useState(() =>
    new Date().toLocaleTimeString([], { hour12: false, hour: '2-digit', minute: '2-digit' })
  );

  useEffect(() => {
    const id = window.setInterval(() => {
      setClockText(new Date().toLocaleTimeString([], { hour12: false, hour: '2-digit', minute: '2-digit' }));
    }, 10000);
    return () => window.clearInterval(id);
  }, []);

  // Critical fix: re-bind canvas refs whenever allowed or zone changes!
  useEffect(() => {
    if (allowed && smallRef.current) {
      cctvBridge.smallCanvas = smallRef.current;
    } else if (!compactMini) {
      cctvBridge.smallCanvas = null;
    }
    return () => {
      if (cctvBridge.smallCanvas === smallRef.current) {
        cctvBridge.smallCanvas = null;
      }
    };
  }, [allowed, selectedZone, compactMini]);

  useEffect(() => {
    if (cctvExpanded && !quadMode && allowed && largeRef.current) {
      cctvBridge.largeCanvas = largeRef.current;
    } else {
      cctvBridge.largeCanvas = null;
    }
    return () => {
      if (cctvBridge.largeCanvas === largeRef.current) {
        cctvBridge.largeCanvas = null;
      }
    };
  }, [cctvExpanded, quadMode, allowed, selectedZone]);

  // Bind all 4 zones simultaneously when "All 4 Zones" quad mode is toggled in Theater View
  useEffect(() => {
    if (!cctvExpanded || !quadMode) return;
    const keys: { z: ZoneKey; id: string }[] = [
      { z: 'A', id: 'QUAD-A' },
      { z: 'B', id: 'QUAD-B' },
      { z: 'C', id: 'QUAD-C' },
      { z: 'D', id: 'QUAD-D' },
    ];
    keys.forEach(({ z, id }) => {
      const el = quadRefs.current[z];
      if (el && isZoneAllowedForRole(activeRole, z)) {
        cctvBridge.multiCanvases.set(id, { canvas: el, zoneId: z });
      }
    });
    return () => {
      keys.forEach(({ id }) => cctvBridge.multiCanvases.delete(id));
    };
  }, [cctvExpanded, quadMode, activeRole]);

  const renderBoxes = () => (
    <div className="pointer-events-none absolute inset-0 overflow-hidden">
      {boxes.map((b) => (
        <div
          key={b.id}
          className="absolute border border-emerald-400"
          style={{
            left: `${b.x * 100}%`,
            top: `${b.y * 100}%`,
            width: `${b.w * 100}%`,
            height: `${b.h * 100}%`,
          }}
        >
          <span className="absolute -top-3.5 left-0 px-1 text-[7.5px] font-mono font-bold leading-tight bg-emerald-500 text-slate-950 whitespace-nowrap">
            {b.label}
          </span>
        </div>
      ))}
    </div>
  );

  const openExpanded = () => {
    closeAllPanels('cctv');
    setCctvExpanded(true);
  };

  const displayLatency = latencyMs > 0 ? latencyMs.toFixed(1) : '—';

  return (
    <>
      <div
        className={`rounded-2xl p-2.5 border ${
          isDay ? 'bg-white/45 border-slate-900/12' : 'bg-slate-900/60 border-white/12'
        }`}
      >
        {/* Header Row */}
        <div className="flex items-center justify-between mb-2">
          <div className="flex items-center gap-1.5 font-mono text-[10px] font-semibold">
            <span
              className={`w-2 h-2 rounded-full ${
                allowed ? 'bg-red-500 animate-pulse' : 'bg-slate-400'
              }`}
            />
            <span>{allowed ? `REC · ${meta.camId}` : `LOCKED · ${meta.camId}`}</span>
          </div>
          <button
            onClick={openExpanded}
            aria-label="Open Big Size Theater View"
            className="px-2.5 py-0.5 rounded-full bg-[#2563eb] hover:bg-blue-700 text-white text-[10px] font-semibold flex items-center gap-1 transition"
          >
            <Maximize2 className="w-2.5 h-2.5" />
            Big Size
          </button>
        </div>

        {/* Feed Viewport */}
        <button
          onClick={openExpanded}
          className="relative w-full aspect-video rounded-xl overflow-hidden bg-[#0a1324] block text-left"
        >
          {allowed ? (
            <>
              <canvas ref={smallRef} width={640} height={360} className="w-full h-full block object-cover" />
              {renderBoxes()}
              {/* Top-left REC LIVE */}
              <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded-full bg-black/65 text-white font-mono text-[8px] font-semibold flex items-center gap-1">
                <span className="w-1.5 h-1.5 rounded-full bg-red-500 animate-pulse" />
                SIM · LIVE
              </span>
              {/* Top-right clock + inference ms */}
              <span className="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded-full bg-black/65 text-white font-mono text-[8px]">
                {clockText} · {displayLatency}ms
              </span>
              {/* Bottom-left junction */}
              <span className="absolute bottom-1.5 left-1.5 px-1.5 py-0.5 rounded-full bg-black/65 text-white font-mono text-[8px] flex items-center gap-1">
                <Video className="w-2.5 h-2.5" />
                {meta.fullName}
              </span>
              {/* Bottom-right RAM ONLY */}
              <span className="absolute bottom-1.5 right-1.5 px-1.5 py-0.5 rounded-full bg-black/65 text-emerald-300 font-mono text-[8px] font-semibold flex items-center gap-1">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                RAM ONLY
              </span>
            </>
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center p-3 text-center bg-[#0b1323] text-white">
              <div className="w-9 h-9 rounded-full border border-white/25 bg-white/5 flex items-center justify-center mb-2">
                <Lock className="w-4 h-4 text-slate-200" />
              </div>
              <p className="font-mono text-[9.5px] font-bold tracking-wider uppercase">
                FEED REDACTED // PRIVACY ENFORCED
              </p>
              <p className="font-mono text-[8.5px] text-slate-300/80 mt-0.5">
                {meta.edgeId} Encrypted Weights Only
              </p>
            </div>
          )}
        </button>
      </div>

      {/* Big Size Theater View Modal (portaled to body to escape backdrop-filter containing block) */}
      {cctvExpanded && !compactMini && typeof document !== 'undefined' && createPortal(
        <div
          role="dialog"
          aria-modal="true"
          className="pointer-events-auto fixed inset-0 z-[60] flex items-center justify-center p-4 bg-slate-900/55 backdrop-blur-md"
        >
          <div
            className={`w-full max-w-4xl rounded-3xl overflow-hidden border shadow-2xl ${
              isDay
                ? 'border-slate-900/15 bg-slate-100/95 text-slate-900'
                : 'border-white/20 bg-slate-900/95 text-white'
            }`}
          >
            {/* Modal Header */}
            <div
              className={`px-4 py-2.5 flex items-center justify-between gap-2 flex-wrap border-b ${
                isDay ? 'border-slate-900/12 bg-white/80' : 'border-white/12 bg-slate-900/85'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span
                  className={`px-2 py-0.5 rounded-full font-mono text-[9.5px] font-bold flex items-center gap-1.5 shrink-0 ${
                    allowed
                      ? isDay ? 'bg-red-600/15 text-red-800 border border-red-600/35' : 'bg-red-500/20 text-red-300 border border-red-500/35'
                      : isDay ? 'bg-slate-500/15 text-slate-700 border border-slate-500/30' : 'bg-white/10 text-slate-300 border border-white/20'
                  }`}
                >
                  <span className={`w-1.5 h-1.5 rounded-full ${allowed ? 'bg-red-500 animate-pulse' : 'bg-slate-400'}`} />
                  {allowed ? 'SIM' : 'LOCKED'}
                </span>
                <div className="min-w-0">
                  <div className="text-xs font-bold truncate">
                    {meta.camId} · {meta.shortTitle}
                  </div>
                  <div className="font-mono text-[9.5px] opacity-70 truncate">
                    {meta.fullName} · 720p Sim · {clockText} · {displayLatency}ms
                  </div>
                </div>
              </div>

              {/* Minimize Button */}
              <button
                type="button"
                onClick={() => setCctvExpanded(false)}
                className={`px-3 py-1 rounded-full text-[11px] font-semibold flex items-center gap-1.5 border shrink-0 whitespace-nowrap transition ${
                  isDay ? 'border-slate-900/20 bg-white/70 hover:bg-white' : 'border-white/20 bg-white/10 hover:bg-white/20'
                }`}
              >
                <Minimize2 className="w-3.5 h-3.5" />
                <span>Minimize</span>
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Camera List / Fixed Pole Switcher */}
            <div
              className={`px-4 py-2 flex items-center gap-1.5 overflow-x-auto no-scrollbar border-b ${
                isDay ? 'border-slate-900/10 bg-slate-200/50' : 'border-white/10 bg-slate-950/60'
              }`}
            >
              <button
                type="button"
                onClick={() => setQuadMode((q) => !q)}
                className={`px-2.5 py-1 rounded-full text-[10.5px] font-semibold flex items-center gap-1 shrink-0 whitespace-nowrap transition ${
                  quadMode
                    ? 'bg-emerald-600 text-white'
                    : isDay
                      ? 'bg-white/70 hover:bg-white text-slate-800 border border-slate-900/12'
                      : 'bg-white/10 hover:bg-white/20 text-white border border-white/12'
                }`}
              >
                <Grid2x2 className="w-3 h-3" />
                All 4 Zones
              </button>
              {(['A', 'B', 'C', 'D'] as ZoneKey[]).map((z) => {
                const zMeta = ATLAS_ZONES[z];
                const zAllowed = isZoneAllowedForRole(activeRole, z);
                return (
                  <button
                    key={z}
                    type="button"
                    onClick={() => {
                      setQuadMode(false);
                      setSelectedZone(z);
                    }}
                    className={`px-2.5 py-1 rounded-full text-[10.5px] font-semibold flex items-center gap-1.5 shrink-0 whitespace-nowrap transition ${
                      !quadMode && selectedZone === z
                        ? 'bg-[#2563eb] text-white'
                        : isDay
                          ? 'bg-white/70 hover:bg-white text-slate-800 border border-slate-900/12'
                          : 'bg-white/10 hover:bg-white/20 text-white border border-white/12'
                    }`}
                  >
                    <span className={`w-1.5 h-1.5 rounded-full ${zAllowed ? 'bg-emerald-400' : 'bg-slate-400'}`} />
                    <span>{zMeta.camId}</span>
                    <span className="opacity-70 font-normal hidden sm:inline">· {zMeta.junctionId}</span>
                  </button>
                );
              })}
            </div>

            {/* Modal Video Stage */}
            {quadMode ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 p-2.5 bg-[#080f1d]">
                {(['A', 'B', 'C', 'D'] as ZoneKey[]).map((z) => {
                  const zMeta = ATLAS_ZONES[z];
                  const zAllowed = isZoneAllowedForRole(activeRole, z);
                  return (
                    <div key={z} className="relative aspect-video rounded-xl overflow-hidden bg-slate-950 border border-white/15">
                      {zAllowed ? (
                        <>
                          <canvas
                            ref={(el) => { quadRefs.current[z] = el; }}
                            width={640}
                            height={360}
                            className="w-full h-full block object-cover"
                          />
                          <span className="absolute top-2 left-2 px-2 py-0.5 rounded-full bg-black/70 text-white font-mono text-[9.5px] font-bold flex items-center gap-1">
                            <span className="w-1.5 h-1.5 rounded-full bg-red-500 animate-pulse" />
                            {zMeta.camId} · Zone {z}
                          </span>
                          <span className="absolute bottom-2 left-2 px-2 py-0.5 rounded-full bg-black/70 text-slate-200 font-mono text-[9px]">
                            {zMeta.fullName}
                          </span>
                        </>
                      ) : (
                        <div className="w-full h-full flex flex-col items-center justify-center text-white p-3 text-center">
                          <Lock className="w-5 h-5 mb-1 opacity-75" />
                          <span className="font-mono text-[10px] font-bold">ZONE {z} REDACTED</span>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="relative aspect-video bg-[#080f1d]">
              {allowed ? (
                <>
                  <canvas ref={largeRef} width={1280} height={720} className="w-full h-full block object-contain" />
                  {renderBoxes()}
                  <div className="pointer-events-none absolute inset-x-2.5 sm:inset-x-3 bottom-2.5 sm:bottom-3 flex items-center justify-between gap-2">
                    <span className="min-w-0 truncate px-2.5 sm:px-3 py-1 rounded-full bg-black/70 text-white font-mono text-[9px] sm:text-[10px] font-semibold flex items-center gap-1.5 border border-white/15">
                      <Video className="w-3 h-3 shrink-0" />
                      <span className="truncate">
                        {meta.fullName}
                        <span className="hidden sm:inline"> · SIMULATED FEED</span>
                      </span>
                    </span>
                    <span className="shrink-0 whitespace-nowrap px-2.5 sm:px-3 py-1 rounded-full bg-black/70 text-emerald-300 font-mono text-[9px] sm:text-[10px] font-semibold flex items-center gap-1.5 border border-emerald-400/30">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" />
                      <span>
                        RAM ONLY
                        <span className="hidden sm:inline"> · ZERO CLOUD VIDEO</span>
                      </span>
                    </span>
                  </div>
                </>
              ) : (
                <div className="w-full h-full flex flex-col items-center justify-center text-white p-6 text-center">
                  <div className="w-14 h-14 rounded-full border border-white/25 bg-white/5 flex items-center justify-center mb-3">
                    <Lock className="w-6 h-6" />
                  </div>
                  <p className="font-mono text-sm font-bold tracking-widest uppercase">
                    FEED REDACTED // PRIVACY ENFORCED
                  </p>
                  <p className="font-mono text-xs text-slate-300 mt-1">
                    {meta.edgeId} Encrypted Weights Only · Switch to Authorized Zone Role to view raw camera feed
                  </p>
                </div>
              )}
              </div>
            )}
          </div>
        </div>,
        document.body
      )}
    </>
  );
};
