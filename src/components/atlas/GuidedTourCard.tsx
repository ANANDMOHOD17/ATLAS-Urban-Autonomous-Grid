import React, { useEffect, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Pause,
  Play,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { GUIDED_TOUR_STEPS, useAtlasStore } from '../../store/atlasStore';
import { useEnvironmentStore } from '../../store/environmentStore';
import { useCityStore } from '../../store/useCityStore';
import { useTrafficStore } from '../../store/trafficStore';
import { useEventStore } from '../../store/eventStore';
import { computeDayNightState } from '../../environment/dayNight/dayNightCycle';
import { CCTVCard } from './CCTVCard';

/**
 * Floating Bottom-Left 7-Step Interactive Guided Tour Card (Reference 1:1)
 * Includes typewriter text, progress dots, Auto Tour, EQ Audio button, and Step 2 mini CCTV preview.
 */
export const GuidedTourCard: React.FC = () => {
  const tourActive = useAtlasStore((s) => s.tourActive);
  const tourStep = useAtlasStore((s) => s.tourStep);
  const tourAuto = useAtlasStore((s) => s.tourAuto);
  const toggleTourAuto = useAtlasStore((s) => s.toggleTourAuto);
  const nextTourStep = useAtlasStore((s) => s.nextTourStep);
  const prevTourStep = useAtlasStore((s) => s.prevTourStep);
  const setTourStep = useAtlasStore((s) => s.setTourStep);
  const exitTour = useAtlasStore((s) => s.exitTour);
  const audioEnabled = useAtlasStore((s) => s.audioEnabled);
  const toggleAudio = useAtlasStore((s) => s.toggleAudio);
  const miniTourCctvOpen = useAtlasStore((s) => s.miniTourCctvOpen);
  const setMiniTourCctvOpen = useAtlasStore((s) => s.setMiniTourCctvOpen);

  const cityTimeHours = useEnvironmentStore((s) => s.cityTimeHours);
  const setDayNightMode = useEnvironmentStore((s) => s.setDayNightMode);
  const selectPreset = useCityStore((s) => s.selectPreset);
  const requestForceGreen = useTrafficStore((s) => s.requestForceGreen);
  const dispatchAmbulance = useEventStore((s) => s.dispatchAmbulance);
  const deployRoadwork = useEventStore((s) => s.deployRoadwork);
  const runFederatedRound = useAtlasStore((s) => s.runFederatedRound);

  const isDay = computeDayNightState(cityTimeHours).isDay;
  const def = GUIDED_TOUR_STEPS[tourStep];
  const [typedLen, setTypedLen] = useState(0);

  // Focus matching camera preset cleanly on step change
  useEffect(() => {
    if (!tourActive || !def) return;
    selectPreset(def.presetId);
    setTypedLen(0);
    const id = window.setInterval(() => {
      setTypedLen((n) => {
        if (n >= def.description.length) {
          window.clearInterval(id);
          return n;
        }
        return n + 3;
      });
    }, 22);
    return () => window.clearInterval(id);
  }, [tourActive, tourStep, def, selectPreset]);

  // Auto-advance timer
  useEffect(() => {
    if (!tourActive || !tourAuto) return;
    const id = window.setTimeout(() => nextTourStep(), 6000);
    return () => window.clearTimeout(id);
  }, [tourActive, tourAuto, tourStep, nextTourStep]);

  if (!tourActive || !def) return null;

  const handleAction = () => {
    if (def.step === 1) {
      setDayNightMode(isDay ? 'night' : 'day');
    } else if (def.step === 2) {
      setMiniTourCctvOpen(true);
    } else if (def.step === 3) {
      requestForceGreen('J1', 'ew');
    } else if (def.step === 4) {
      dispatchAmbulance('A');
    } else if (def.step === 5) {
      deployRoadwork('C');
      selectPreset('zone-c-work');
    } else if (def.step === 6) {
      setDayNightMode('night');
    } else if (def.step === 7) {
      runFederatedRound();
    }
  };

  return (
    <>
      {/* Optional Mini CCTV Preview in Top-Right on Step 2 */}
      {miniTourCctvOpen && (
        <div
          className={`pointer-events-auto fixed top-16 right-4 z-40 w-[260px] rounded-2xl p-2 shadow-2xl ${
            isDay ? 'ref-glass-day' : 'ref-glass-night'
          }`}
        >
          <CCTVCard compactMini />
        </div>
      )}

      {/* Main Floating Bottom-Left Tour Card */}
      <div
        className={`pointer-events-auto fixed bottom-4 left-4 right-4 sm:right-auto sm:w-[430px] z-40 rounded-3xl p-4 shadow-2xl ${
          isDay ? 'ref-glass-day' : 'ref-glass-night'
        }`}
        style={{ borderColor: `${def.color}66` }}
      >
        {/* Row 1: Step Badge + Dots */}
        <div className="flex items-center gap-2.5 mb-2.5">
          <span
            className="px-2 py-0.5 rounded-full font-mono text-[10px] font-bold text-white"
            style={{ backgroundColor: def.color }}
          >
            {def.code}/07
          </span>
          <div className="flex items-center gap-1.5">
            {GUIDED_TOUR_STEPS.map((st, idx) => (
              <button
                key={st.code}
                onClick={() => setTourStep(idx)}
                aria-label={`Go to step ${st.code}`}
                className="h-1.5 rounded-full transition-all"
                style={{
                  width: idx === tourStep ? 20 : 6,
                  backgroundColor: idx === tourStep ? def.color : 'rgba(100,116,139,0.4)',
                }}
              />
            ))}
          </div>
        </div>

        {/* Row 2: Controls Bar */}
        <div className="flex flex-wrap items-center gap-1.5 mb-3">
          <button
            onClick={toggleTourAuto}
            className="px-2.5 py-1 rounded-full border border-current/15 bg-current/5 text-[10.5px] font-semibold flex items-center gap-1.5 hover:bg-current/10 transition"
          >
            {tourAuto ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
            {tourAuto ? 'Pause' : 'Auto Tour'}
          </button>

          <button
            onClick={toggleAudio}
            className={`px-2.5 py-1 rounded-full border text-[10.5px] font-semibold flex items-center gap-1.5 transition ${
              audioEnabled
                ? 'border-emerald-500/45 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                : 'border-current/15 bg-current/5'
            }`}
          >
            {audioEnabled ? <Volume2 className="w-3 h-3" /> : <VolumeX className="w-3 h-3" />}
            {audioEnabled && (
              <span className="inline-flex items-end gap-[2px] h-3">
                <span className="w-[2px] bg-emerald-500 eq-bar-1 rounded-full" />
                <span className="w-[2px] bg-blue-500 eq-bar-2 rounded-full" />
                <span className="w-[2px] bg-emerald-500 eq-bar-3 rounded-full" />
              </span>
            )}
            Audio
          </button>

          <div className="flex items-center gap-1 ml-1">
            <button
              onClick={prevTourStep}
              disabled={tourStep === 0}
              aria-label="Previous step"
              className="w-7 h-7 rounded-full border border-current/15 flex items-center justify-center disabled:opacity-30 hover:bg-current/10 transition"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={nextTourStep}
              disabled={tourStep === GUIDED_TOUR_STEPS.length - 1}
              aria-label="Next step"
              className="w-7 h-7 rounded-full border border-current/15 flex items-center justify-center disabled:opacity-30 hover:bg-current/10 transition"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <button
            onClick={exitTour}
            className="ml-auto px-2.5 py-1 rounded-full border border-current/15 bg-current/5 text-[10.5px] font-semibold flex items-center gap-1 hover:bg-current/10 transition"
          >
            <X className="w-3 h-3" />
            Exit
          </button>
        </div>

        {/* Row 3: Step Title + Action CTA */}
        <div className="flex items-center justify-between gap-3 mb-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: def.color }} />
            <h3 className="text-[13px] font-bold leading-snug">{def.title}</h3>
          </div>
          <button
            onClick={handleAction}
            className="px-3 py-1.5 rounded-full text-white text-[10.5px] font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 shadow-sm transition hover:brightness-110"
            style={{ backgroundColor: def.color }}
          >
            <Play className="w-3 h-3 fill-white" />
            {def.actionLabel}
          </button>
        </div>

        {/* Row 4: Typewriter Description */}
        <p className="text-[11.5px] leading-relaxed opacity-85 min-h-[46px]">
          {def.description.slice(0, typedLen)}
          {typedLen < def.description.length && <span className="opacity-60"> |</span>}
        </p>
      </div>
    </>
  );
};
