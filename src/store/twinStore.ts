import { create } from 'zustand';

export type TwinTab = 'map' | 'network' | 'simulation' | 'whatif' | 'routing' | 'history';

interface TwinStoreState {
  panelOpen: boolean;
  activeTab: TwinTab;
  setPanelOpen: (open: boolean) => void;
  setActiveTab: (tab: TwinTab) => void;
}

export const useTwinStore = create<TwinStoreState>((set) => ({
  panelOpen: false,
  activeTab: 'map',
  setPanelOpen: (panelOpen) => set({ panelOpen }),
  setActiveTab: (activeTab) => set({ activeTab }),
}));
