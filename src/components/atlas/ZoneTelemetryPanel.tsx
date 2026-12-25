import React from 'react';
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Gauge,
  RotateCcw,
  Send,
  Sun,
} from 'lucide-react';
import { ATLAS_ZONES, ZoneKey, useAtlasStore } from '../../store/atlasStore';
import { useEnvironmentStore } from '../../store/environmentStore';
import { useTrafficStore } from '../../store/trafficStore';
import { useEventStore } from '../../store/eventStore';
import { computeDayNightState } from '../../environment/dayNight/dayNightCycle';
import { ZONE_DEFAULT_LOCATIONS } from '../../sim/accident/roadGraph';
import { CCTVCard } from './CCTVCard';

/**
 * Floating Left Panel — ZONE TELEMETRY (Reference 1:1)
 * Desktop: floating frosted card on left + `<` collapse -> `> Zone A` pill beneath `Menu`.
 * Mobile: renders cleanly inside bottom drawer sheet when `Zone & CCTV` is tapped.
 */
export const ZoneTelemetryPanel: React.FC<{ mobileDrawer?: boolean }> = ({ mobileDrawer = false }) => {
  const leftPanelOpen = useAtlasStore((s) => s.leftPanelOpen);
  const setLeftPanelOpen = useAtlasStore((s) => s.setLeftPanelOpen);
  const selectedZone = useAtlasStore((s) => s.selectedZone);
  const setSelectedZone = useAtlasStore((s) => s.setSelectedZone);
  const liveMetricsOpen = useAtlasStore((s) => s.liveMetricsOpen);
  const toggleLiveMetrics = useAtlasStore((s) => s.toggleLiveMetrics);
  const priorityOpen = useAtlasStore((s) => s.priorityOpen);
  const togglePriority = useAtlasStore((s) => s.togglePriority);

  const cityTimeHours = useEnvironmentStore((s) => s.cityTimeHours);
  const isDay = computeDayNightState(cityTimeHours).isDay;

  const zones = useTrafficStore((s) => s.zones);

  const amb = useEventStore((s) => s.ambulance);
  const dispatchAmbulance = useEventStore((s) => s.dispatchAmbulance);
  const cancelAmbulance = useEventStore((s) => s.cancelAmbulance);
  const accident = useEventStore((s) => s.accident);
  const triggerAccident = useEventStore((s) => s.triggerAccident);
  const clearAccident = useEventStore((s) => s.clearAccident);
  const setCustomAccidentLocation = useEventStore((s) => s.setCustomAccidentLocation);
  const gridSurges = useEventStore((s) => s.gridSurges);
  const toggleGridSurge = useEventStore((s) => s.toggleGridSurge);

  const meta = ATLAS_ZONES[selectedZone];
  const zStat = zones.find((z) => z.zoneId === meta.junctionId);
  const targetAccidentLoc = accident.customLocation ?? ZONE_DEFAULT_LOCATIONS[selectedZone];
  const zoneVeh = zStat?.activeCount ?? 0;
  const densityPct = zoneVeh > 0 ? Math.min(100, Math.round((zoneVeh / 18) * 100)) : 0;
  const speedDisplay =
    zStat && zStat.activeCount > 0 && typeof zStat.avgSpeedKmh === 'number'
      ? Math.max(0, Math.round(zStat.avgSpeedKmh))
      : 0;
  const savedKwh = (meta.baseSavedKwh + (isDay ? 0 : 1.5)).toFixed(1);
  const surgeActive = gridSurges[selectedZone];
  const gridLoadKw = surgeActive
    ? (44.7).toFixed(1)
    : (isDay ? meta.baseGridLoadDay : meta.baseGridLoadNight).toFixed(1);

  if (!mobileDrawer && !leftPanelOpen) {
    return (
      <button
        onClick={() => setLeftPanelOpen(true)}
        className={`pointer-events-auto hidden md:flex fixed top-[60px] left-3 z-30 h-9 px-3 rounded-full items-center gap-1.5 text-xs font-semibold transition hover:scale-[1.03] ${
          isDay ? 'ref-glass-day' : 'ref-glass-night'
        }`}
      >
        <ChevronRight className="w-3.5 h-3.5" />
        <span>{meta.label}</span>
        {gridSurges.A && <span className="w-1.5 h-1.5 rounded-full bg-red-500 animate-pulse" />}
      </button>
    );
  }

  return (
    <aside
      className={`${
        mobileDrawer
          ? 'w-full max-h-[70vh] overflow-y-auto no-scrollbar rounded-t-3xl p-4'
          : 'pointer-events-auto hidden md:flex fixed top-[60px] left-3 bottom-4 z-30 w-[290px] xl:w-[308px] rounded-3xl flex-col overflow-hidden'
      } ${isDay ? 'ref-glass-day' : 'ref-glass-night'}`}
    >
      {/* Header */}
      <div className={`px-4 pt-3.5 pb-2.5 flex items-start justify-between shrink-0 ${mobileDrawer ? 'px-0 pt-0' : ''}`}>
        <div>
          <p className="font-mono text-[9.5px] tracking-[0.2em] uppercase opacity-65">
            ZONE TELEMETRY
          </p>
          <h2 className="text-[14px] font-bold mt-0.5 leading-snug">{meta.shortTitle}</h2>
        </div>
        {!mobileDrawer && (
          <button
            onClick={() => setLeftPanelOpen(false)}
            aria-label="Collapse Zone Panel"
            className="w-7 h-7 rounded-full border border-current/20 flex items-center justify-center hover:bg-black/10 transition shrink-0"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Scrollable Body */}
      <div className={`flex-1 overflow-y-auto no-scrollbar space-y-3 ${mobileDrawer ? '' : 'px-3.5 pb-3.5'}`}>
        {/* Zone Selector Tabs */}
        <div
          className={`flex items-center p-0.5 rounded-full border ${
            isDay ? 'bg-white/30 border-slate-900/12' : 'bg-slate-900/50 border-white/12'
          }`}
        >
          {(['A', 'B', 'C', 'D'] as ZoneKey[]).map((z) => {
            const active = selectedZone === z;
            return (
              <button
                key={z}
                onClick={() => {
                  setSelectedZone(z);
                  if (!accident.active) setCustomAccidentLocation(null);
                }}
                className={`flex-1 py-1 rounded-full text-[11px] font-semibold relative transition ${
                  active ? 'bg-[#2563eb] text-white shadow-sm' : 'opacity-80 hover:opacity-100'
                }`}
              >
                Zone {z}
                {gridSurges[z] && (
                  <span className="absolute top-0.5 right-1 w-1.5 h-1.5 rounded-full bg-red-500 animate-pulse" />
                )}
              </button>
            );
          })}
        </div>

        {/* Live Secondary CCTV Card */}
        <CCTVCard />

        {/* Live Metrics Accordion */}
        <div className="border-t border-current/10 pt-2.5">
          <button
            onClick={toggleLiveMetrics}
            className="w-full flex items-center justify-between text-[12px] font-bold mb-2"
          >
            <span className="flex items-center gap-1.5">
              <span>Metrics</span>
              <span className="font-mono text-[8.5px] font-bold uppercase px-1.5 py-0.5 rounded-full bg-current/10 opacity-70">
                Simulation
              </span>
            </span>
            {liveMetricsOpen ? <ChevronUp className="w-4 h-4 opacity-70" /> : <ChevronDown className="w-4 h-4 opacity-70" />}
          </button>
          {liveMetricsOpen && (
            <div className="grid grid-cols-2 gap-2">
              {/* DENSITY */}
              <div className={`rounded-2xl p-2.5 ${isDay ? 'ref-card-day' : 'ref-card-night'}`}>
                <div className="flex items-center justify-between text-[9.5px] font-mono uppercase opacity-65">
                  <span>DENSITY</span>
                  <Activity className="w-3.5 h-3.5" />
                </div>
                <div className="flex items-baseline justify-between mt-1">
                  <span className="text-[19px] font-bold leading-none">{densityPct}%</span>
                  <span className="font-mono text-[10px] opacity-75">{zoneVeh} veh</span>
                </div>
                <div className="h-1 rounded-full bg-current/15 mt-2 overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all duration-300"
                    style={{
                      width: `${densityPct}%`,
                      backgroundColor: densityPct > 75 ? '#ef4444' : densityPct > 55 ? '#f59e0b' : '#10b981',
                    }}
                  />
                </div>
              </div>

              {/* AVG SPEED */}
              <div className={`rounded-2xl p-2.5 ${isDay ? 'ref-card-day' : 'ref-card-night'}`}>
                <div className="flex items-center justify-between text-[9.5px] font-mono uppercase opacity-65">
                  <span>AVG SPEED</span>
                  <Gauge className="w-3.5 h-3.5" />
                </div>
                <div className="flex items-baseline gap-1 mt-1">
                  <span className="text-[19px] font-bold leading-none">{speedDisplay}</span>
                  <span className="text-[10px] opacity-70">km/h</span>
                </div>
                <div className="flex items-center gap-1 mt-2 text-[9.5px] font-semibold text-emerald-600 dark:text-emerald-400">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                  <span>Flow Synced</span>
                </div>
              </div>

              {/* SAVED */}
              <div className={`rounded-2xl p-2.5 ${isDay ? 'ref-card-day' : 'ref-card-night'}`}>
                <div className="flex items-center justify-between text-[9.5px] font-mono uppercase opacity-65">
                  <span>SAVED</span>
                  <Sun className="w-3.5 h-3.5" />
                </div>
                <div className="flex items-baseline gap-1 mt-1">
                  <span className="text-[19px] font-bold leading-none">{savedKwh}</span>
                  <span className="text-[10px] opacity-70">kWh</span>
                </div>
                <div className="mt-2 font-mono text-[9.5px] opacity-75">
                  {isDay ? 'Daylight: OFF' : '3@100% · 7@30%'}
                </div>
              </div>

              {/* GRID LOAD */}
              <div className={`rounded-2xl p-2.5 ${isDay ? 'ref-card-day' : 'ref-card-night'}`}>
                <div className="flex items-center justify-between text-[9.5px] font-mono uppercase opacity-65">
                  <span>GRID LOAD</span>
                  <AlertTriangle className={`w-3.5 h-3.5 ${surgeActive ? 'text-red-500' : ''}`} />
                </div>
                <div className="flex items-baseline gap-1 mt-1">
                  <span className={`text-[19px] font-bold leading-none ${surgeActive ? 'text-red-500' : ''}`}>
                    {gridLoadKw}
                  </span>
                  <span className="text-[10px] opacity-70">kW</span>
                </div>
                <div
                  className={`mt-2 text-[9.5px] font-semibold ${
                    surgeActive ? 'text-red-500' : 'text-emerald-600 dark:text-emerald-400'
                  }`}
                >
                  {surgeActive ? 'Surge Isolated' : 'Feeder Nominal'}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Priority & Protection Controls Accordion */}
        <div className="border-t border-current/10 pt-2.5">
          <button
            onClick={togglePriority}
            className="w-full flex items-center justify-between text-[12px] font-bold mb-2"
          >
            <span>Priority & Protection Controls</span>
            {priorityOpen ? <ChevronUp className="w-4 h-4 opacity-70" /> : <ChevronDown className="w-4 h-4 opacity-70" />}
          </button>

          {priorityOpen && (
            <div className="space-y-2">
              {/* Button 1: Dispatch Ambulance */}
              {!amb.active ? (
                <button
                  onClick={() => dispatchAmbulance(selectedZone)}
                  disabled={accident.active}
                  className={`w-full h-9 px-3 rounded-full border flex items-center justify-between text-[11px] font-semibold transition ${
                    accident.active
                      ? 'opacity-55 cursor-not-allowed border-current/15'
                      : isDay
                        ? 'bg-white/45 hover:bg-white/70 border-slate-900/15'
                        : 'bg-slate-800/70 hover:bg-slate-700/80 border-white/15'
                  }`}
                >
                  <span className="flex items-center gap-2">
                    <Send className="w-3.5 h-3.5" />
                    {accident.active ? 'Rescue Mission Active' : 'Dispatch Ambulance'}
                  </span>
                  <span className="font-mono text-[9px] tracking-wider uppercase opacity-70">
                    {accident.active ? 'LOCKED' : 'GREEN WAVE'}
                  </span>
                </button>
              ) : (
                <button
                  onClick={cancelAmbulance}
                  className="w-full h-9 px-3 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white flex items-center justify-between text-[11px] font-semibold shadow-sm transition"
                >
                  <span className="flex items-center gap-2">
                    <Send className="w-3.5 h-3.5" />
                    Recall Emergency Z{amb.sourceZone}
                  </span>
                  <span className="font-mono text-[9.5px]">{amb.etaSeconds}s</span>
                </button>
              )}

              {/* Button 2: Simulate Car Accident (with pre-start location preview!) */}
              <div className={`rounded-xl px-2.5 py-1.5 text-[9.5px] font-mono border ${
                isDay ? 'bg-white/40 border-slate-900/12 text-slate-800' : 'bg-white/5 border-white/12 text-slate-200'
              }`}>
                <div className="flex items-center justify-between gap-1">
                  <span className="uppercase opacity-65 text-[8.5px]">Crash Target</span>
                  {accident.customLocation && !accident.active && (
                    <button
                      type="button"
                      onClick={() => setCustomAccidentLocation(null)}
                      className="text-[#2563eb] hover:underline font-bold text-[8.5px]"
                    >
                      Use Zone {selectedZone}
                    </button>
                  )}
                </div>
                <div className="font-bold truncate mt-0.5">{targetAccidentLoc.label}</div>
                {!accident.active && (
                  <div className="opacity-60 text-[8.5px]">Click any road to change site</div>
                )}
              </div>

              <button
                onClick={() => triggerAccident(targetAccidentLoc, selectedZone)}
                disabled={accident.active}
                className={`w-full h-9 px-3 rounded-full border flex items-center justify-between text-[11px] font-semibold transition ${
                  accident.active
                    ? 'opacity-50 cursor-not-allowed border-current/15'
                    : isDay
                      ? 'bg-amber-500/20 hover:bg-amber-500/30 border-amber-600/30 text-slate-900'
                      : 'bg-amber-500/20 hover:bg-amber-500/30 border-amber-400/35 text-amber-100'
                }`}
              >
                <span className="flex items-center gap-2">
                  <AlertCircle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                  {accident.active ? 'Accident In Progress' : 'Simulate Car Accident'}
                </span>
                <span className="font-mono text-[9px] tracking-wider uppercase text-amber-700 dark:text-amber-300 font-bold">
                  {accident.active ? 'LOCKED' : `ZONE ${targetAccidentLoc.zone}`}
                </span>
              </button>

              {accident.active && (
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={clearAccident}
                    className="flex-1 h-9 px-3 rounded-full bg-amber-600 hover:bg-amber-700 text-white flex items-center justify-between text-[11px] font-semibold transition"
                  >
                    <span>Clear Accident</span>
                    <span className="font-mono text-[8.5px] uppercase">RESET ALL</span>
                  </button>
                  <button
                    onClick={clearAccident}
                    title="Reset Car Accident Simulation"
                    aria-label="Reset Car Accident Simulation"
                    className={`w-9 h-9 rounded-full border flex items-center justify-center shrink-0 ${
                      isDay ? 'bg-white/60 border-slate-900/15' : 'bg-slate-800 border-white/20'
                    }`}
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {/* Button 3: Simulate Grid Surge */}
              <button
                onClick={() => toggleGridSurge(selectedZone)}
                className={`w-full h-9 px-3 rounded-full border flex items-center justify-between text-[11px] font-semibold transition ${
                  surgeActive
                    ? 'bg-red-600 hover:bg-red-700 border-red-500 text-white shadow-sm'
                    : isDay
                      ? 'bg-white/45 hover:bg-white/70 border-slate-900/15'
                      : 'bg-slate-800/70 hover:bg-slate-700/80 border-white/15'
                }`}
              >
                <span className="flex items-center gap-2">
                  <AlertTriangle className={`w-3.5 h-3.5 ${surgeActive ? 'text-white' : 'text-amber-600'}`} />
                  {surgeActive ? `Clear Zone ${selectedZone} Surge` : 'Simulate Grid Surge'}
                </span>
                <span className="font-mono text-[9.5px] opacity-85">
                  {surgeActive ? '6.3ms' : '<10ms'}
                </span>
              </button>
            </div>
          )}
        </div>
      </div>
    </aside>
  );
};
