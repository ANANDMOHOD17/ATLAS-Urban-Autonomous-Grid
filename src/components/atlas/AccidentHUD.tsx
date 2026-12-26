import React from 'react';
import { AlertTriangle, Check, RotateCcw, Video, VideoOff, Volume2, VolumeX } from 'lucide-react';
import { AccidentStageKey, useEventStore } from '../../store/eventStore';
import { useEnvironmentStore } from '../../store/environmentStore';
import { computeDayNightState } from '../../environment/dayNight/dayNightCycle';

const TIMELINE_STEPS: { key: AccidentStageKey; label: string }[] = [
  { key: 'crash', label: 'Crash' },
  { key: 'dispatched', label: 'Ambulance dispatched' },
  { key: 'arrived', label: 'Arrived' },
  { key: 'patientLoaded', label: 'Patient loaded' },
  { key: 'atHospital', label: 'At hospital' },
  { key: 'roadClear', label: 'Road clear' },
];

/**
 * Live Ambulance-Only Accident Alert & Timeline HUD
 * Shows alert details (Zone, Junction/Road point, Timestamp, Crash Type),
 * Siren Mute toggle, Follow / Free Camera toggle, Clear Accident button,
 * and real-time 6-stage progress timeline.
 */
export const AccidentHUD: React.FC = () => {
  const accident = useEventStore((s) => s.accident);
  const toggleSirenMute = useEventStore((s) => s.toggleAccidentSirenMute);
  const toggleFollow = useEventStore((s) => s.toggleAccidentFollowCamera);
  const clearAccident = useEventStore((s) => s.clearAccident);

  const cityTimeHours = useEnvironmentStore((s) => s.cityTimeHours);
  const isDay = computeDayNightState(cityTimeHours).isDay;

  if (!accident.active) return null;

  const glass = isDay ? 'ref-glass-day' : 'ref-glass-night';
  const currentIdx = TIMELINE_STEPS.findIndex((st) => !accident.stages[st.key]);

  return (
    <div
      role="status"
      aria-live="assertive"
      className={`pointer-events-auto fixed bottom-16 md:bottom-4 left-1/2 -translate-x-1/2 z-40 w-[min(95vw,660px)] rounded-2xl border p-3 shadow-2xl ${glass} ${
        isDay ? 'border-red-600/40' : 'border-red-500/45'
      }`}
    >
      {/* Top Alert Row */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-current/12">
        <div className="flex items-center gap-2 min-w-0">
          <span className="w-7 h-7 rounded-full bg-red-600 text-white flex items-center justify-center shrink-0">
            <AlertTriangle className="w-3.5 h-3.5 animate-pulse" />
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-[11px] font-bold uppercase tracking-wider text-red-700 dark:text-red-400">
                Zone {accident.zone} · {accident.junctionId}
              </span>
              <span className="px-1.5 py-0.5 rounded-full bg-red-500/18 border border-red-500/35 font-mono text-[8.5px] font-bold uppercase">
                {accident.collisionType === 'head-on' ? 'Head-On' : 'Side Impact'}
              </span>
              <span className="font-mono text-[9.5px] opacity-70">{accident.startedAt}</span>
              <span className="px-1.5 py-0.5 rounded-full bg-current/10 font-mono text-[8px] font-bold uppercase opacity-70">
                Simulated
              </span>
            </div>
            <p className="text-[10.5px] font-medium truncate opacity-90">{accident.statusText}</p>
          </div>
        </div>

        {/* Action Controls */}
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={toggleSirenMute}
            aria-label={accident.sirenMuted ? 'Unmute Siren' : 'Mute Siren'}
            title={accident.sirenMuted ? 'Unmute Siren' : 'Mute Siren'}
            className={`px-2 py-1 rounded-full border text-[10px] font-semibold flex items-center gap-1 transition ${
              accident.sirenMuted
                ? isDay ? 'border-slate-700/25 bg-slate-500/15' : 'border-white/20 bg-white/10'
                : 'border-amber-500/45 bg-amber-500/20 text-amber-800 dark:text-amber-200'
            }`}
          >
            {accident.sirenMuted ? <VolumeX className="w-3 h-3" /> : <Volume2 className="w-3 h-3" />}
            <span className="hidden sm:inline">{accident.sirenMuted ? 'Muted' : 'Siren'}</span>
          </button>

          <button
            type="button"
            onClick={toggleFollow}
            aria-label={accident.followCamera ? 'Switch to Free Camera' : 'Follow Accident Camera'}
            className={`px-2.5 py-1 rounded-full border text-[10px] font-semibold flex items-center gap-1 transition ${
              accident.followCamera
                ? 'bg-[#2563eb] border-blue-500 text-white'
                : isDay ? 'border-slate-700/25 bg-white/50 hover:bg-white/80' : 'border-white/20 bg-white/10 hover:bg-white/20'
            }`}
          >
            {accident.followCamera ? <Video className="w-3 h-3" /> : <VideoOff className="w-3 h-3" />}
            <span>{accident.followCamera ? 'Follow' : 'Free Cam'}</span>
          </button>

          <button
            type="button"
            onClick={clearAccident}
            className="px-2.5 py-1 rounded-full bg-red-600 hover:bg-red-700 text-white text-[10px] font-bold flex items-center gap-1 transition"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Clear</span>
          </button>
        </div>
      </div>

      {/* Live 6-Stage Timeline */}
      <div className="mt-2 flex items-center gap-1 overflow-x-auto no-scrollbar pb-0.5">
        {TIMELINE_STEPS.map((step, idx) => {
          const done = accident.stages[step.key];
          const activeNow = !done && idx === currentIdx;
          const displayLabel =
            step.key === 'patientLoaded' && (accident.phase === 'loading1' || accident.phase === 'loading2' || accident.patientsLoaded > 0)
              ? `${step.label} (${accident.patientsLoaded}/2)`
              : step.label;
          return (
            <React.Fragment key={step.key}>
              <div
                className={`px-2 py-1 rounded-full text-[9.5px] font-semibold whitespace-nowrap flex items-center gap-1 shrink-0 transition ${
                  done
                    ? 'bg-emerald-600 text-white'
                    : activeNow
                      ? 'bg-amber-500 text-slate-950 animate-pulse'
                      : isDay
                        ? 'bg-slate-900/8 text-slate-700'
                        : 'bg-white/8 text-slate-300'
                }`}
              >
                {done && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                <span>{displayLabel}</span>
              </div>
              {idx < TIMELINE_STEPS.length - 1 && (
                <span className="opacity-40 text-[10px] shrink-0">›</span>
              )}
            </React.Fragment>
          );
        })}
      </div>
    </div>
  );
};
