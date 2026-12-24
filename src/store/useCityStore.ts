import { create } from 'zustand';

export type CameraMode = 'free' | 'flythrough';

export type ExplorationMode = 'overview' | 'freeroam' | 'street' | 'follow-road';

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

// Shared zero-React-re-render mutable joystick input for smooth 60 FPS mobile touch control
export const explorationJoystickInput = {
  moveX: 0, // -1 (left) .. +1 (right)
  moveY: 0, // -1 (back) .. +1 (forward)
  vertical: 0, // -1 (down) .. +1 (up)
};

interface CityState {
  // Loading lifecycle
  isLoaded: boolean;
  loadProgress: number;
  loadStage: string;
  setLoadProgress: (progress: number, stage: string) => void;
  setLoaded: (loaded: boolean) => void;

  // Camera & Open-World Exploration controls
  cameraMode: CameraMode;
  explorationMode: ExplorationMode;
  activePreset: CameraPresetId;
  transitionTrigger: number;
  cinematicActive: boolean;
  cinematicShotLabel: string;
  currentRoadLabel: string;
  showControlGuide: boolean;
  setCameraMode: (mode: CameraMode) => void;
  setExplorationMode: (mode: ExplorationMode) => void;
  cycleExplorationMode: () => void;
  selectPreset: (preset: CameraPresetId) => void;
  resetCameraToOverview: () => void;
  setCinematicActive: (active: boolean) => void;
  setCinematicShotLabel: (label: string) => void;
  setCurrentRoadLabel: (label: string) => void;
  setShowControlGuide: (show: boolean) => void;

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

const MODE_ORDER: ExplorationMode[] = ['overview', 'freeroam', 'street', 'follow-road'];

export const useCityStore = create<CityState>((set) => ({
  isLoaded: false,
  loadProgress: 0,
  loadStage: 'Initializing ATLAS grid coordinates...',
  setLoadProgress: (progress, stage) => set({ loadProgress: progress, loadStage: stage }),
  setLoaded: (loaded) => set({ isLoaded: loaded, loadProgress: loaded ? 100 : 0 }),

  cameraMode: 'free',
  explorationMode: 'overview',
  activePreset: 'city-overview',
  transitionTrigger: 0,
  cinematicActive: false,
  cinematicShotLabel: '',
  currentRoadLabel: 'ATLAS Central Spine',
  showControlGuide: true,
  setCameraMode: (cameraMode) => set({ cameraMode }),
  setExplorationMode: (explorationMode) => set({ explorationMode, cameraMode: 'free' }),
  cycleExplorationMode: () =>
    set((s) => {
      const idx = MODE_ORDER.indexOf(s.explorationMode);
      const next = MODE_ORDER[(idx + 1) % MODE_ORDER.length];
      return { explorationMode: next, cameraMode: 'free' };
    }),
  selectPreset: (preset) =>
    set((s) => ({
      activePreset: preset,
      cameraMode: 'free',
      explorationMode: 'overview',
      transitionTrigger: s.transitionTrigger + 1,
    })),
  resetCameraToOverview: () =>
    set((s) => ({
      activePreset: 'city-overview',
      cameraMode: 'free',
      explorationMode: 'overview',
      cinematicActive: false,
      transitionTrigger: s.transitionTrigger + 1,
    })),
  setCinematicActive: (cinematicActive) => set({ cinematicActive }),
  setCinematicShotLabel: (cinematicShotLabel) => set({ cinematicShotLabel }),
  setCurrentRoadLabel: (currentRoadLabel) => set({ currentRoadLabel }),
  setShowControlGuide: (showControlGuide) => set({ showControlGuide }),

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
