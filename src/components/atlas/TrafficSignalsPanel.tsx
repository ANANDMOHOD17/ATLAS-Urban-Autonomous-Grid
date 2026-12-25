import React from 'react';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Cpu,
  TrafficCone,
} from 'lucide-react';
import { useAtlasStore } from '../../store/atlasStore';
import { useEnvironmentStore } from '../../store/environmentStore';
import { useTrafficStore } from '../../store/trafficStore';
import { useEventStore } from '../../store/eventStore';
import { computeDayNightState } from '../../environment/dayNight/dayNightCycle';
import { CongestionLevel, JunctionId, SignalColor } from '../../sim/traffic/TrafficTypes';

const JUNCTIONS: { id: JunctionId; name: string; district: string; pos: [number, number, number] }[] = [
  { id: 'J1', name: 'Downtown Junction', district: 'Zone A – Downtown Hub', pos: [64, 4, -64] },
  { id: 'J2', name: 'Greenview Junction', district: 'Zone B – Greenview Residential', pos: [-64, 4, -64] },
  { id: 'J3', name: 'Tech & Logistics Junction', district: 'Zone C – Tech & Logistics', pos: [64, 4, 64] },
  { id: 'J4', name: 'Medical Junction', district: 'Zone D – Medical & Civic', pos: [-64, 4, 64] },
];

const congestionPill = (lvl: CongestionLevel, isDay: boolean) => {
  if (lvl === 'heavy') {
    return isDay
      ? 'bg-red-600/18 text-red-900 border-red-700/30'
      : 'bg-red-500/20 text-red-300 border-red-500/35';
  }
  if (lvl === 'moderate') {
    return isDay
      ? 'bg-amber-500/25 text-amber-950 border-amber-700/30'
      : 'bg-amber-500/20 text-amber-300 border-amber-500/35';
  }
  return isDay
    ? 'bg-emerald-600/16 text-emerald-900 border-emerald-700/25'
    : 'bg-emerald-500/18 text-emerald-300 border-emerald-500/30';
};

const SignalPoleIcon: React.FC<{ active: SignalColor }> = ({ active }) => (
  <div className="w-5 py-1 px-0.5 rounded-full bg-slate-900 border border-slate-700/80 flex flex-col items-center gap-1 shrink-0 shadow-inner">
    <span
      className="w-2.5 h-2.5 rounded-full"
      style={{
        backgroundColor: active === 'red' ? '#ef4444' : '#3b1818',
        boxShadow: active === 'red' ? '0 0 8px #ef4444' : 'none',
      }}
    />
    <span
      className="w-2.5 h-2.5 rounded-full"
      style={{
        backgroundColor: active === 'yellow' ? '#f59e0b' : '#3b2e16',
        boxShadow: active === 'yellow' ? '0 0 8px #f59e0b' : 'none',
      }}
    />
    <span
      className="w-2.5 h-2.5 rounded-full"
      style={{
        backgroundColor: active === 'green' ? '#10b981' : '#133326',
        boxShadow: active === 'green' ? '0 0 8px #10b981' : 'none',
      }}
    />
  </div>
);

const CountdownRing: React.FC<{ seconds: number; max: number; active: SignalColor }> = ({
  seconds,
  max,
  active,
}) => {
  const r = 18;
  const circ = 2 * Math.PI * r;
  const pct = Math.max(0, Math.min(1, seconds / Math.max(1, max)));
  const color = active === 'green' ? '#10b981' : active === 'yellow' ? '#f59e0b' : '#ef4444';
  const word = active === 'green' ? 'GO' : active === 'yellow' ? 'YEL' : 'STOP';

  return (
    <div className="relative w-11 h-11 shrink-0 flex items-center justify-center">
      <svg width="44" height="44" className="absolute inset-0 -rotate-90">
        <circle cx="22" cy="22" r={r} fill="none" stroke="rgba(100,116,139,0.28)" strokeWidth="3.5" />
        <circle
          cx="22"
          cy="22"
          r={r}
          fill="none"
          stroke={color}
          strokeWidth="3.5"
          strokeDasharray={circ}
          strokeDashoffset={circ * (1 - pct)}
          strokeLinecap="round"
        />
      </svg>
      <div className="flex flex-col items-center leading-none">
        <span className="text-[12px] font-bold font-mono">{seconds}</span>
        <span className="text-[7px] font-bold opacity-70 mt-0.5">{word}</span>
      </div>
    </div>
  );
};

/**
 * Floating Right Panel — TRAFFIC SIGNALS / AI Adaptive Control
 */
export const TrafficSignalsPanel: React.FC<{ mobileDrawer?: boolean }> = ({ mobileDrawer = false }) => {
  const rightPanelOpen = useAtlasStore((s) => s.rightPanelOpen);
  const setRightPanelOpen = useAtlasStore((s) => s.setRightPanelOpen);
  const adaptiveOpen = useAtlasStore((s) => s.adaptiveOpen);
  const toggleAdaptiveOpen = useAtlasStore((s) => s.toggleAdaptiveOpen);
  const junctionDurations = useAtlasStore((s) => s.junctionDurations);
  const setJunctionDuration = useAtlasStore((s) => s.setJunctionDuration);
  const setJunctionMode = useAtlasStore((s) => s.setJunctionMode);
  const fedWaitSavedPct = useAtlasStore((s) => s.fedWaitSavedPct);

  const cityTimeHours = useEnvironmentStore((s) => s.cityTimeHours);
  const isDay = computeDayNightState(cityTimeHours).isDay;

  const signalMode = useTrafficStore((s) => s.signalMode);
  const setSignalMode = useTrafficStore((s) => s.setSignalMode);
  const flyoverDebug = useTrafficStore((s) => s.flyoverDebug);
  const toggleFlyoverDebug = useTrafficStore((s) => s.toggleFlyoverDebug);
  const flyoverStats = useTrafficStore((s) => s.flyoverStats);
  const setFixedGreenDuration = useTrafficStore((s) => s.setFixedGreenDuration);
  const requestForceGreen = useTrafficStore((s) => s.requestForceGreen);
  const junctions = useTrafficStore((s) => s.junctions);
  const ambActive = useEventStore((s) => s.ambulance.active);
  const selectedId = useEventStore((s) => s.selectedObject?.id);
  const setSelectedObject = useEventStore((s) => s.setSelectedObject);

  if (!mobileDrawer && !rightPanelOpen) {
    return (
      <button
        onClick={() => setRightPanelOpen(true)}
        aria-label="Expand Traffic Signals Panel"
        className={`pointer-events-auto hidden md:flex fixed right-0 top-1/2 -translate-y-1/2 z-30 py-4 px-2 rounded-l-2xl flex-col items-center gap-2 transition hover:pr-2.5 ${
          isDay ? 'ref-glass-day' : 'ref-glass-night'
        }`}
      >
        <ChevronLeft className="w-3.5 h-3.5" />
        <TrafficCone className="w-4 h-4 text-emerald-500" />
        <span
          className="font-mono text-[10px] font-bold tracking-[0.2em] uppercase"
          style={{ writingMode: 'vertical-rl' }}
        >
          SIGNALS
        </span>
      </button>
    );
  }

  const adaptiveOn = signalMode === 'adaptive';

  return (
    <div className={mobileDrawer ? 'w-full' : 'pointer-events-none fixed right-3 top-[60px] bottom-4 z-30 hidden md:flex items-center'}>
      {!mobileDrawer && (
        <button
          onClick={() => setRightPanelOpen(false)}
          aria-label="Collapse Traffic Signals Panel"
          className={`pointer-events-auto w-6 h-12 rounded-l-xl flex items-center justify-center border-r-0 mr-[-1px] z-10 transition hover:bg-black/10 ${
            isDay ? 'ref-glass-day' : 'ref-glass-night'
          }`}
        >
          <ChevronRight className="w-3.5 h-3.5" />
        </button>
      )}

      <aside
        className={`${
          mobileDrawer
            ? 'w-full max-h-[72vh] overflow-y-auto no-scrollbar rounded-t-3xl p-4'
            : 'pointer-events-auto w-[300px] xl:w-[318px] h-full rounded-3xl flex flex-col overflow-hidden'
        } ${isDay ? 'ref-glass-day' : 'ref-glass-night'}`}
      >
        {/* Header */}
        <div className={`px-4 pt-3.5 pb-2.5 flex items-center justify-between shrink-0 ${mobileDrawer ? 'px-0 pt-0' : ''}`}>
          <div className="flex items-center gap-2.5">
            <TrafficCone className="w-5 h-5 text-emerald-500 shrink-0" />
            <div>
              <p className={`font-mono text-[9.5px] font-bold tracking-[0.18em] uppercase ${isDay ? 'text-[#1d4ed8]' : 'text-blue-400'}`}>
                TRAFFIC SIGNALS
              </p>
              <h2 className="text-[14px] font-bold leading-snug">
                {adaptiveOn ? 'AI Adaptive Control' : 'Manual Fixed Control'}
              </h2>
            </div>
          </div>
          <span
            className={`px-2 py-0.5 rounded-full border font-mono text-[10px] font-bold ${
              adaptiveOn
                ? isDay
                  ? 'border-emerald-700/35 bg-emerald-600/15 text-emerald-900'
                  : 'border-emerald-500/45 bg-emerald-500/12 text-emerald-300'
                : isDay
                  ? 'border-slate-700/30 bg-slate-500/15 text-slate-900'
                  : 'border-white/20 bg-white/10 text-slate-300'
            }`}
          >
            {adaptiveOn ? '4/4 AI' : '0/4 AI'}
          </span>
        </div>

        {/* Scrollable Content */}
        <div className={`flex-1 overflow-y-auto no-scrollbar space-y-2.5 ${mobileDrawer ? '' : 'px-3 pb-3.5'}`}>
          {/* AI Adaptive Timing Master Accordion */}
          <div className={`rounded-2xl p-3 border-b border-current/10 ${isDay ? 'ref-card-day' : 'ref-card-night'}`}>
            <div className="flex items-center justify-between gap-2">
              <button onClick={toggleAdaptiveOpen} className="flex items-center gap-2 text-left flex-1">
                <div className={`w-7 h-7 rounded-full text-white flex items-center justify-center shrink-0 ${adaptiveOn ? 'bg-[#2563eb]' : 'bg-slate-600'}`}>
                  <Cpu className="w-3.5 h-3.5" />
                </div>
                <div>
                  <div className="flex items-center gap-1 text-[11.5px] font-bold">
                    <span>AI Adaptive Timing</span>
                    {adaptiveOpen ? <ChevronUp className="w-3.5 h-3.5 opacity-60" /> : <ChevronDown className="w-3.5 h-3.5 opacity-60" />}
                  </div>
                  <p className="font-mono text-[8.5px] tracking-wider uppercase opacity-65">
                    {adaptiveOn ? 'ACTIVE · SIMULATION' : 'MANUAL FIXED TIMING'}
                  </p>
                </div>
              </button>

              <button
                role="switch"
                aria-checked={adaptiveOn}
                aria-label="Toggle AI Adaptive Timing"
                onClick={() => setSignalMode(adaptiveOn ? 'fixed' : 'adaptive')}
                className={`w-10 h-5 rounded-full p-0.5 transition shrink-0 ${
                  adaptiveOn ? 'bg-emerald-500' : 'bg-slate-500/50'
                }`}
              >
                <span
                  className={`block w-4 h-4 rounded-full bg-white shadow transition-transform ${
                    adaptiveOn ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            {adaptiveOpen && (
              <div className="space-y-1.5 mt-2.5 pt-2 border-t border-current/10 font-mono text-[10px]">
                <div className="flex items-center justify-between">
                  <span className="opacity-75">{adaptiveOn ? '4 Synced' : 'Fixed Cycle'}</span>
                  <span className={`font-bold ${adaptiveOn ? (isDay ? 'text-emerald-800' : 'text-emerald-400') : 'opacity-70'}`}>
                    Wait -{adaptiveOn ? fedWaitSavedPct : 0}%
                  </span>
                  <span className="opacity-75">{adaptiveOn ? 'Adaptive' : 'Manual'}</span>
                </div>
                <div className="flex items-center justify-between gap-1.5 pt-1 border-t border-current/10">
                  <button
                    type="button"
                    onClick={toggleFlyoverDebug}
                    className={`px-2 py-0.5 rounded-full text-[9px] font-bold transition ${
                      flyoverDebug
                        ? 'bg-sky-600 text-white'
                        : 'bg-current/10 opacity-75 hover:opacity-100'
                    }`}
                  >
                    {flyoverDebug ? 'Flyover Debug: ON' : 'Flyover Debug'}
                  </button>
                  <span className="text-[9px] opacity-80">
                    {flyoverStats.count}/{flyoverStats.cap} · {flyoverStats.avgSpeedKmh}km/h · {flyoverStats.stoppedCount} stop
                  </span>
                </div>
                {flyoverDebug && (
                  <div className="text-[8.5px] opacity-75 flex items-center justify-between">
                    <span>Respawns (&gt;10s): {flyoverStats.respawnCount}</span>
                    <span>Target: 0 stuck</span>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Junction Cards J1–J4 */}
          {JUNCTIONS.map((cfg) => {
            const j = junctions[cfg.id];
            const ns = j?.nsState ?? 'red';
            const ew = j?.ewState ?? 'green';
            const qNS = j?.queueNS ?? 0;
            const qEW = j?.queueEW ?? 0;
            const congestion = j?.congestion ?? 'low';
            const countdown = j?.countdown ?? 12;
            const duration = junctionDurations[cfg.id];
            const totalQ = Math.max(1, qNS + qEW);
            const activeColor: SignalColor =
              ew === 'green' || ns === 'green' ? 'green' : ew === 'yellow' || ns === 'yellow' ? 'yellow' : 'red';
            const activeAxis: 'ns' | 'ew' | 'none' =
              ns === 'green' || ns === 'yellow' ? 'ns' : ew === 'green' || ew === 'yellow' ? 'ew' : 'none';
            const isHighlighted = selectedId === `junc-${cfg.id}`;

            const reason = j?.priorityActive || ambActive
              ? 'Emergency Green Corridor'
              : ns === 'yellow'
                ? 'NS Yellow · Cross Held Red'
                : ew === 'yellow'
                  ? 'EW Yellow · Cross Held Red'
                  : activeAxis === 'none'
                    ? 'All-Red Safety Buffer'
                    : !adaptiveOn
                      ? `Fixed Cycle (${duration}s green)`
                      : qNS !== qEW
                        ? `Adaptive · Queue N-S ${qNS} / E-W ${qEW}`
                        : 'Adaptive · Balanced Flow';

            // Always target the axis that is NOT currently green or clearing yellow
            const forceAxis: 'ns' | 'ew' = ew === 'green' || ew === 'yellow' ? 'ns' : 'ew';
            const forceLabel = forceAxis === 'ew' ? 'Force EW Green' : 'Force NS Green';

            return (
              <div
                key={cfg.id}
                className={`rounded-2xl p-3 border transition ${
                  isHighlighted
                    ? 'border-[#2563eb] shadow-[0_0_0_1px_rgba(37,99,235,0.28)]'
                    : isDay
                      ? 'border-slate-900/12'
                      : 'border-white/12'
                } ${isDay ? 'ref-card-day' : 'ref-card-night'}`}
              >
                {/* Title Row (clickable to focus camera on junction + inspect nearby CCTV) */}
                <button
                  type="button"
                  onClick={() =>
                    setSelectedObject({
                      id: `junc-${cfg.id}`,
                      name: `${cfg.id} · ${cfg.name}`,
                      category: 'JUNCTION',
                      district: cfg.district,
                      position: cfg.pos,
                      status: `NS ${ns.toUpperCase()} / EW ${ew.toUpperCase()}`,
                      energyMw: `Sim Queue: ${qNS + qEW}`,
                      alerts: j?.priorityActive ? 'Emergency Priority' : 'None',
                    })
                  }
                  className="w-full flex items-center justify-between gap-2 mb-2 text-left hover:opacity-90"
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className={`px-1.5 py-0.5 rounded-md font-mono text-[10px] font-bold shrink-0 ${isDay ? 'bg-blue-600/15 text-blue-900' : 'bg-blue-500/20 text-blue-300'}`}>
                      {cfg.id}
                    </span>
                    <span className="text-[11.5px] font-bold truncate">{cfg.name}</span>
                  </div>
                  <span className={`px-1.5 py-0.5 rounded-full border font-mono text-[8.5px] font-bold uppercase shrink-0 ${congestionPill(congestion, isDay)}`}>
                    {congestion === 'moderate' ? 'MOD' : congestion}
                  </span>
                </button>

                {/* Live NS / EW Active Axis & Adaptive/Manual Pill */}
                <div className="flex items-center gap-1.5 mb-2.5">
                  <div className="inline-flex p-0.5 rounded-full bg-current/10">
                    {(['ns', 'ew'] as const).map((ax) => (
                      <button
                        key={ax}
                        onClick={() => {
                          setJunctionMode(cfg.id, ax);
                          requestForceGreen(cfg.id, ax);
                        }}
                        className={`px-2 py-0.5 rounded-full text-[9.5px] font-bold uppercase transition ${
                          activeAxis === ax ? 'bg-[#2563eb] text-white' : 'opacity-70 hover:opacity-100'
                        }`}
                      >
                        {ax}
                      </button>
                    ))}
                  </div>
                  <button
                    onClick={() => {
                      setJunctionMode(cfg.id, 'adaptive');
                      setSignalMode(adaptiveOn ? 'fixed' : 'adaptive');
                    }}
                    className={`px-2.5 py-0.5 rounded-full text-[9.5px] font-semibold transition ${
                      adaptiveOn
                        ? isDay
                          ? 'bg-emerald-600/18 text-emerald-900 border border-emerald-700/30'
                          : 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/35'
                        : 'bg-current/10 opacity-80 border border-current/15'
                    }`}
                  >
                    {adaptiveOn ? 'Adaptive' : 'Manual'}
                  </button>
                </div>

                {/* Main Lamp + Ring + Queues Row */}
                <div className="flex items-center gap-2.5">
                  <SignalPoleIcon active={activeColor} />
                  <CountdownRing seconds={countdown} max={duration} active={activeColor} />
                  <div className="flex-1 min-w-0 space-y-1">
                    <div className="flex items-center justify-between font-mono text-[11px]">
                      <span>
                        <span className="opacity-65 text-[9.5px]">N-S</span>{' '}
                        <strong className="text-[13px]">{qNS}</strong>
                      </span>
                      <span>
                        <strong className="text-[13px]">{qEW}</strong>{' '}
                        <span className="opacity-65 text-[9.5px]">E-W</span>
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-1 font-mono text-[8.5px] font-bold">
                      <span
                        className={`px-1.5 py-0.5 rounded-full ${
                          ns === 'green'
                            ? isDay ? 'bg-emerald-600/18 text-emerald-900' : 'bg-emerald-500/22 text-emerald-300'
                            : ns === 'yellow'
                              ? isDay ? 'bg-amber-500/28 text-amber-950' : 'bg-amber-500/25 text-amber-300'
                              : isDay ? 'bg-red-600/15 text-red-900' : 'bg-red-500/22 text-red-300'
                        }`}
                      >
                        N-S: {ns.toUpperCase()}
                      </span>
                      <span
                        className={`px-1.5 py-0.5 rounded-full ${
                          ew === 'green'
                            ? isDay ? 'bg-emerald-600/18 text-emerald-900' : 'bg-emerald-500/22 text-emerald-300'
                            : ew === 'yellow'
                              ? isDay ? 'bg-amber-500/28 text-amber-950' : 'bg-amber-500/25 text-amber-300'
                              : isDay ? 'bg-red-600/15 text-red-900' : 'bg-red-500/22 text-red-300'
                        }`}
                      >
                        E-W: {ew.toUpperCase()}
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full overflow-hidden flex bg-current/10">
                      <div
                        className="h-full bg-red-500 transition-all duration-300"
                        style={{ width: `${(qNS / totalQ) * 100}%` }}
                      />
                      <div
                        className="h-full bg-emerald-500 transition-all duration-300"
                        style={{ width: `${(qEW / totalQ) * 100}%` }}
                      />
                    </div>
                    <p className="text-[9.5px] opacity-75 leading-tight">{reason}</p>
                  </div>
                </div>

                {/* Bottom Action Row: Force Opposite Axis Green + Per-Junction Green Duration Slider */}
                <div className="flex items-center gap-2.5 mt-2.5 pt-2 border-t border-current/10">
                  <button
                    onClick={() => requestForceGreen(cfg.id, forceAxis)}
                    className="px-3 py-1 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-bold whitespace-nowrap shadow-sm transition shrink-0"
                  >
                    {forceLabel}
                  </button>
                  <input
                    type="range"
                    aria-label={`${cfg.id} green duration seconds`}
                    min={15}
                    max={60}
                    value={duration}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      setJunctionDuration(cfg.id, val);
                      setFixedGreenDuration(val);
                    }}
                    className="ref-slider flex-1 min-w-[48px]"
                  />
                  <span className="font-mono text-[10.5px] font-semibold w-7 text-right shrink-0">
                    {duration}s
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </aside>
    </div>
  );
};
