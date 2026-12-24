import { create } from 'zustand';
import { MaintenanceOverview, maintenanceApi } from '../services/maintenanceApi';

export type MaintenanceTab = 'overview' | 'trends' | 'alerts' | 'config';

interface MaintenanceStoreState {
  panelOpen: boolean;
  activeTab: MaintenanceTab;
  overview: MaintenanceOverview | null;
  wsConnected: boolean;
  error: string | null;
  notice: string | null;

  setPanelOpen: (open: boolean) => void;
  setActiveTab: (tab: MaintenanceTab) => void;
  setOverview: (data: MaintenanceOverview) => void;
  setWsConnected: (ok: boolean) => void;
  setError: (msg: string | null) => void;
  setNotice: (msg: string | null) => void;
  fetchOverview: (token: string) => Promise<void>;
}

export const useMaintenanceStore = create<MaintenanceStoreState>((set) => ({
  panelOpen: false,
  activeTab: 'overview',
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
      const data = await maintenanceApi.getOverview(token);
      set({ overview: data, error: null });
    } catch (err) {
      set({ error: err instanceof Error ? err.message : 'Unable to load device health.' });
    }
  },
}));
