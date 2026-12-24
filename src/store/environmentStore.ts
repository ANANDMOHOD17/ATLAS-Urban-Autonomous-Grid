import { create } from 'zustand';

export type DayNightMode = 'auto' | 'day' | 'night';
export type WeatherMode = 'clear' | 'cloudy' | 'rain' | 'fog' | 'thunderstorm';
export type QualityMode = 'low' | 'medium' | 'high' | 'auto';
export type ResolvedQuality = 'low' | 'medium' | 'high';

interface EnvironmentState {
  // Simulation clock & playback
  isPlaying: boolean;
  simulationSpeed: number; // 0.5, 1, 2, 4
  dayNightMode: DayNightMode;
  cityTimeHours: number; // 0..24 simulated city time (independent from system clock)

  // Weather
  weatherMode: WeatherMode;

  // Performance & Adaptive Quality
  qualityMode: QualityMode;
  resolvedQuality: ResolvedQuality;
  fps: number;

  // Actions
  setPlaying: (playing: boolean) => void;
  togglePlaying: () => void;
  setSimulationSpeed: (speed: number) => void;
  setDayNightMode: (mode: DayNightMode) => void;
  setCityTimeHours: (hours: number) => void;
  advanceCityTime: (deltaHours: number) => void;
  setWeatherMode: (mode: WeatherMode) => void;
  setQualityMode: (mode: QualityMode) => void;
  setResolvedQuality: (quality: ResolvedQuality) => void;
  setFps: (fps: number) => void;
}

const QUALITY_STORAGE_KEY = 'atlas-quality-mode';

function loadSavedQuality(): { mode: QualityMode; resolved: ResolvedQuality } {
  try {
    const raw = typeof window !== 'undefined' ? window.localStorage.getItem(QUALITY_STORAGE_KEY) : null;
    if (raw === 'low' || raw === 'medium' || raw === 'high') return { mode: raw, resolved: raw };
    if (raw === 'auto') return { mode: 'auto', resolved: 'medium' };
  } catch {
    // ignore storage restrictions
  }
  return { mode: 'medium', resolved: 'medium' };
}

const initialQuality = loadSavedQuality();

export const useEnvironmentStore = create<EnvironmentState>((set) => ({
  isPlaying: true,
  simulationSpeed: 1,
  dayNightMode: 'auto',
  cityTimeHours: new Date().getHours() + new Date().getMinutes() / 60,

  weatherMode: 'clear',

  qualityMode: initialQuality.mode,
  resolvedQuality: initialQuality.resolved,
  fps: 60,

  setPlaying: (playing) => set({ isPlaying: playing }),
  togglePlaying: () => set((s) => ({ isPlaying: !s.isPlaying })),
  setSimulationSpeed: (speed) => set({ simulationSpeed: speed }),
  setDayNightMode: (mode) =>
    set((s) => ({
      dayNightMode: mode,
      cityTimeHours:
        mode === 'day' ? 12.5 : mode === 'night' ? 21.75 : s.cityTimeHours,
    })),
  setCityTimeHours: (hours) =>
    set({
      cityTimeHours: ((hours % 24) + 24) % 24,
    }),
  advanceCityTime: (deltaHours) =>
    set((s) => ({
      cityTimeHours: (s.cityTimeHours + deltaHours + 24) % 24,
    })),
  setWeatherMode: (mode) => set({ weatherMode: mode }),
  setQualityMode: (mode) => {
    try {
      window.localStorage.setItem(QUALITY_STORAGE_KEY, mode);
    } catch {
      // ignore storage errors
    }
    set((s) => ({
      qualityMode: mode,
      resolvedQuality: mode === 'auto' ? s.resolvedQuality : mode,
    }));
  },
  setResolvedQuality: (quality) => set({ resolvedQuality: quality }),
  setFps: (fps) => set({ fps }),
}));
