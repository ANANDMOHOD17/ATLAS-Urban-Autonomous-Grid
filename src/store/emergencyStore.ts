import { create } from 'zustand';
import { EmergencyOverview, emergencyApi } from '../services/emergencyApi';

export type EmergencyTab = 'command' | 'corridor' | 'events' | 'detector';

interface EmergencyStoreState {
  panelOpen: boolean;
  activeTab: EmergencyTab;
  overview: EmergencyOverview | null;
  wsConnected: boolean;
  error: string | null;
  notice: string | null;

  setPanelOpen: (open: boolean) => void;
  setActiveTab: (tab: EmergencyTab) => void;
  setOverview: (data: EmergencyOverview) => void;
  setWsConnected: (ok: boolean) => void;
  setError: (msg: string | null) => void;
  setNotice: (msg: string | null) => void;

  fetchOverview: (token: string) => Promise<void>;
}

export const useEmergencyStore = create<EmergencyStoreState>((set) => ({
  panelOpen: false,
  activeTab: 'command',
  overview: null,
  wsConnected: false,
  error: null,
  notice: null,

  setPanelOpen: (panelOpen) => set({ panelOpen, error: null, notice: null }),
  setActiveTab: (activeTab) => set({ activeTab, notice: null }),
  setOverview: (overview) => set({ overview }),
  setWsConnected: (wsConnected) => set({ wsConnected }),
  setError: (error) => set({ error }),
  setNotice: (notice) => set({ notice }),

  fetchOverview: async (token) => {
    try {
      const data = await emergencyApi.getOverview(token);
      set({ overview: data, error: null });
    } catch (err) {
      set({ error: err instanceof Error ? err.message : 'Unable to load emergency overview.' });
    }
  },
}));
