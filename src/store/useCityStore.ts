import { create } from 'zustand';

export type CameraMode = 'free' | 'flythrough';

export type CameraPresetId =
  | 'city-overview'
  | 'greenview-park'
  | 'downtown-j1'
  | 'zone-c-work'
  | 'flyover-skyway'
  | 'circular-loop'
  | 'hospital'
  | 'railway-station';

export type DistrictId = 'downtown' | 'greenview' | 'tech-logistics' | 'medical-civic' | 'railway';

interface CityState {
  // Loading lifecycle
  isLoaded: boolean;
  loadProgress: number;
  loadStage: string;
  setLoadProgress: (progress: number, stage: string) => void;
  setLoaded: (loaded: boolean) => void;

  // Camera controls
  cameraMode: CameraMode;
  activePreset: CameraPresetId;
  transitionTrigger: number;
  cinematicActive: boolean;
  cinematicShotLabel: string;
  setCameraMode: (mode: CameraMode) => void;
  selectPreset: (preset: CameraPresetId) => void;
  resetCameraToOverview: () => void;
  setCinematicActive: (active: boolean) => void;
  setCinematicShotLabel: (label: string) => void;

  // Selection state
  selectedDistrict: DistrictId | null;
  selectedLandmark: string | null;
  setSelectedDistrict: (district: DistrictId | null) => void;
  setSelectedLandmark: (landmark: string | null) => void;

  // Scene settings
  timeOfDay: 'night' | 'day';
  setTimeOfDay: (mode: 'night' | 'day') => void;
  showLabels: boolean;
  toggleLabels: () => void;
  infoPanelOpen: boolean;
  toggleInfoPanel: () => void;
}

export const useCityStore = create<CityState>((set) => ({
  isLoaded: false,
  loadProgress: 0,
  loadStage: 'Initializing ATLAS grid coordinates...',
  setLoadProgress: (progress, stage) => set({ loadProgress: progress, loadStage: stage }),
  setLoaded: (loaded) => set({ isLoaded: loaded, loadProgress: loaded ? 100 : 0 }),

  cameraMode: 'free',
  activePreset: 'city-overview',
  transitionTrigger: 0,
  cinematicActive: false,
  cinematicShotLabel: '',
  setCameraMode: (cameraMode) => set({ cameraMode }),
  selectPreset: (preset) =>
    set((s) => ({
      activePreset: preset,
      cameraMode: 'free',
      transitionTrigger: s.transitionTrigger + 1,
    })),
  resetCameraToOverview: () =>
    set((s) => ({
      activePreset: 'city-overview',
      cameraMode: 'free',
      cinematicActive: false,
      transitionTrigger: s.transitionTrigger + 1,
    })),
  setCinematicActive: (cinematicActive) => set({ cinematicActive }),
  setCinematicShotLabel: (cinematicShotLabel) => set({ cinematicShotLabel }),

  selectedDistrict: null,
  selectedLandmark: null,
  setSelectedDistrict: (selectedDistrict) => set({ selectedDistrict }),
  setSelectedLandmark: (selectedLandmark) => set({ selectedLandmark }),

  timeOfDay: 'night',
  setTimeOfDay: (timeOfDay) => set({ timeOfDay }),
  showLabels: true,
  toggleLabels: () => set((s) => ({ showLabels: !s.showLabels })),
  infoPanelOpen: false,
  toggleInfoPanel: () => set((s) => ({ infoPanelOpen: !s.infoPanelOpen })),
}));
