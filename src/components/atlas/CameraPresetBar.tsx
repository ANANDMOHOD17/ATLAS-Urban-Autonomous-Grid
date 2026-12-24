import React from 'react';
import { Camera, Compass, Construction, Navigation, Route } from 'lucide-react';
import { CameraPresetId, useCityStore } from '../../store/useCityStore';
import { useAtlasStore } from '../../store/atlasStore';
import { useEnvironmentStore } from '../../store/environmentStore';
import { computeDayNightState } from '../../environment/dayNight/dayNightCycle';

const ROW_1: { id: CameraPresetId; label: string; icon: React.ReactNode }[] = [
  { id: 'city-overview', label: 'City Overview', icon: <Compass className="w-3.5 h-3.5" /> },
  { id: 'greenview-park', label: 'Greenview Park', icon: <Navigation className="w-3.5 h-3.5" /> },
  { id: 'downtown-j1', label: 'Downtown J1', icon: <Camera className="w-3.5 h-3.5" /> },
  { id: 'zone-c-work', label: 'Zone C Work', icon: <Construction className="w-3.5 h-3.5" /> },
];

const ROW_2: { id: CameraPresetId; label: string; icon: React.ReactNode }[] = [
  { id: 'flyover-skyway', label: 'Flyover Skyway', icon: <Route className="w-3.5 h-3.5" /> },
  { id: 'circular-loop', label: 'Circular Loop', icon: <Compass className="w-3.5 h-3.5" /> },
  { id: 'railway-station', label: 'Railway Station', icon: <Navigation className="w-3.5 h-3.5" /> },
];

/**
 * Exact 2-Row Centered Floating Camera Preset Pills (Desktop lg+ only, hidden on Tablet & Mobile)
 */
export const CameraPresetBar: React.FC = () => {
  const activePreset = useCityStore((s) => s.activePreset);
  const selectPreset = useCityStore((s) => s.selectPreset);
  const setMenuOpen = useAtlasStore((s) => s.setMenuOpen);
  const cityTimeHours = useEnvironmentStore((s) => s.cityTimeHours);
  const isDay = computeDayNightState(cityTimeHours).isDay;

  const renderPill = (p: { id: CameraPresetId; label: string; icon: React.ReactNode }) => {
    const active = activePreset === p.id;
    return (
      <button
        key={p.id}
        onClick={() => {
          selectPreset(p.id);
          setMenuOpen(false);
        }}
        className={`pointer-events-auto h-8 px-3 rounded-full flex items-center gap-1.5 text-[11px] font-semibold whitespace-nowrap transition hover:scale-[1.03] ${
          active
            ? 'bg-[#2563eb] text-white shadow-md border border-blue-400/50'
            : isDay
              ? 'ref-glass-day'
              : 'ref-glass-night'
        }`}
      >
        {p.icon}
        <span>{p.label}</span>
      </button>
    );
  };

  return (
    <div className="pointer-events-none hidden lg:flex fixed top-16 left-1/2 -translate-x-1/2 z-30 flex-col items-center gap-1.5">
      <div className="flex items-center gap-1.5">{ROW_1.map(renderPill)}</div>
      <div className="flex items-center gap-1.5">{ROW_2.map(renderPill)}</div>
    </div>
  );
};
