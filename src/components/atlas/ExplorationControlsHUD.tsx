import React, { useRef, useState } from 'react';
import {
  Compass,
  Footprints,
  HelpCircle,
  MapPin,
  Move,
  RotateCcw,
  Route,
  X,
} from 'lucide-react';
import {
  explorationJoystickInput,
  useCityStore,
  type ExplorationMode,
} from '../../store/useCityStore';
import { useEnvironmentStore } from '../../store/environmentStore';
import { computeDayNightState } from '../../environment/dayNight/dayNightCycle';

const MODES: {
  id: ExplorationMode;
  label: string;
  short: string;
  icon: React.ReactNode;
}[] = [
  { id: 'overview', label: 'Overview', short: 'Aerial Orbit', icon: <Compass className="w-3.5 h-3.5" /> },
  { id: 'freeroam', label: 'Free-Roam', short: 'Open Fly/Walk', icon: <Move className="w-3.5 h-3.5" /> },
  { id: 'street', label: 'Street-Level', short: 'Eye Level 1.8m', icon: <Footprints className="w-3.5 h-3.5" /> },
  { id: 'follow-road', label: 'Follow-Road', short: 'Lane Cruise', icon: <Route className="w-3.5 h-3.5" /> },
];

/**
 * Compact Open-World Exploration HUD + Mobile Touch Joystick
 * Allows switching between City Overview, Free-Roam, Street-Level, and Follow-Road,
 * resetting the camera, viewing desktop key hints, and navigating via touch joystick.
 */
export const ExplorationControlsHUD: React.FC = () => {
  const explorationMode = useCityStore((s) => s.explorationMode);
  const setExplorationMode = useCityStore((s) => s.setExplorationMode);
  const resetCameraToOverview = useCityStore((s) => s.resetCameraToOverview);
  const currentRoadLabel = useCityStore((s) => s.currentRoadLabel);
  const showControlGuide = useCityStore((s) => s.showControlGuide);
  const setShowControlGuide = useCityStore((s) => s.setShowControlGuide);

  const cityTimeHours = useEnvironmentStore((s) => s.cityTimeHours);
  const isDay = computeDayNightState(cityTimeHours).isDay;

  const [knobPos, setKnobPos] = useState({ x: 0, y: 0 });
  const padRef = useRef<HTMLDivElement>(null);
  const activePointerId = useRef<number | null>(null);

  const updateJoystickFromPointer = (clientX: number, clientY: number) => {
    const pad = padRef.current;
    if (!pad) return;
    const rect = pad.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const maxR = rect.width * 0.38;
    let dx = clientX - cx;
    let dy = clientY - cy;
    const dist = Math.hypot(dx, dy);
    if (dist > maxR) {
      dx = (dx / dist) * maxR;
      dy = (dy / dist) * maxR;
    }
    setKnobPos({ x: dx, y: dy });
    explorationJoystickInput.moveX = dx / maxR;
    explorationJoystickInput.moveY = -dy / maxR; // screen up = forward (+1)
  };

  const resetJoystick = () => {
    activePointerId.current = null;
    setKnobPos({ x: 0, y: 0 });
    explorationJoystickInput.moveX = 0;
    explorationJoystickInput.moveY = 0;
  };

  return (
    <>
      {/* Bottom-Center Exploration Mode Bar (leaves left/right drawers & mobile bottom sheet clear) */}
      <div className="pointer-events-none fixed bottom-16 lg:bottom-4 left-1/2 -translate-x-1/2 z-30 flex flex-col items-center gap-1.5 max-w-[96vw]">
        {/* Location / Key Hint Strip when in active exploration modes */}
        {explorationMode !== 'overview' && showControlGuide && (
          <div
            className={`pointer-events-auto px-3 py-1.5 rounded-xl border text-[10.5px] flex flex-wrap items-center gap-2.5 shadow-lg ${
              isDay ? 'ref-glass-day' : 'ref-glass-night'
            }`}
          >
            <span className="flex items-center gap-1 font-semibold text-sky-400">
              <MapPin className="w-3 h-3" />
              {currentRoadLabel}
            </span>
            <span className="hidden sm:inline opacity-40">|</span>
            <span className="hidden sm:inline opacity-85">
              <b>WASD/Arrows</b> Move · <b>Drag</b> Look · <b>Shift</b> Fast ·{' '}
              {explorationMode === 'follow-road'
                ? 'A/D Turn @ Junctions'
                : 'Space/Q Up/Down'}{' '}
              · <b>C</b> Mode · <b>R</b> Reset
            </span>
            <button
              onClick={() => setShowControlGuide(false)}
              className="p-0.5 rounded hover:bg-black/15 opacity-70 hover:opacity-100"
              aria-label="Hide controls guide"
            >
              <X className="w-3 h-3" />
            </button>
          </div>
        )}

        {/* Mode Switcher Pill */}
        <div
          className={`pointer-events-auto p-1 rounded-full border flex items-center gap-1 shadow-xl ${
            isDay ? 'ref-glass-day' : 'ref-glass-night'
          }`}
        >
          {MODES.map((m) => {
            const active = explorationMode === m.id;
            return (
              <button
                key={m.id}
                onClick={() => setExplorationMode(m.id)}
                title={`${m.label} (${m.short})`}
                className={`h-7 px-2.5 sm:px-3 rounded-full text-[10.5px] sm:text-[11px] font-semibold flex items-center gap-1.5 whitespace-nowrap transition ${
                  active
                    ? 'bg-[#2563eb] text-white shadow'
                    : 'hover:bg-black/10 opacity-85 hover:opacity-100'
                }`}
              >
                {m.icon}
                <span>{m.label}</span>
              </button>
            );
          })}

          <div className="w-px h-4 bg-current opacity-15 mx-0.5" />

          <button
            onClick={resetCameraToOverview}
            title="Reset Camera to City Overview (R)"
            className="h-7 px-2.5 rounded-full text-[10.5px] font-semibold flex items-center gap-1 hover:bg-black/10 transition"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Reset</span>
          </button>

          {explorationMode !== 'overview' && !showControlGuide && (
            <button
              onClick={() => setShowControlGuide(true)}
              title="Show Keyboard Controls"
              className="h-7 w-7 rounded-full flex items-center justify-center hover:bg-black/10 transition"
            >
              <HelpCircle className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Touch / On-Screen Virtual Joystick (shown when in Free-Roam, Street-Level, or Follow-Road) */}
      {explorationMode !== 'overview' && (
        <div className="fixed bottom-28 left-4 sm:bottom-6 sm:left-16 z-30 flex items-end gap-2 lg:hidden">
          <div
            ref={padRef}
            onPointerDown={(e) => {
              e.stopPropagation();
              activePointerId.current = e.pointerId;
              (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
              updateJoystickFromPointer(e.clientX, e.clientY);
            }}
            onPointerMove={(e) => {
              if (activePointerId.current !== e.pointerId) return;
              updateJoystickFromPointer(e.clientX, e.clientY);
            }}
            onPointerUp={(e) => {
              if (activePointerId.current === e.pointerId) resetJoystick();
            }}
            onPointerCancel={resetJoystick}
            className={`w-24 h-24 rounded-full border backdrop-blur-md flex items-center justify-center touch-none select-none shadow-xl ${
              isDay
                ? 'bg-white/60 border-slate-400/50'
                : 'bg-slate-900/70 border-white/20'
            }`}
          >
            <div
              className="w-10 h-10 rounded-full bg-[#2563eb] border-2 border-white/80 shadow-lg pointer-events-none"
              style={{
                transform: `translate(${knobPos.x}px, ${knobPos.y}px)`,
              }}
            />
          </div>
        </div>
      )}
    </>
  );
};
