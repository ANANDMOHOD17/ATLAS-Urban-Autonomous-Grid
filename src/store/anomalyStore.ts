import { create } from 'zustand';
import { AnomalyOverview, anomalyApi } from '../services/anomalyApi';

export type AnomalyTab = 'dashboard' | 'review' | 'config' | 'audit';

interface AnomalyStoreState {
  panelOpen: boolean;
  activeTab: AnomalyTab;
  selectedIncidentId: string | null;
  overview: AnomalyOverview | null;
  wsConnected: boolean;
  error: string | null;
  notice: string | null;

  setPanelOpen: (open: boolean) => void;
  setActiveTab: (tab: AnomalyTab) => void;
  setSelectedIncidentId: (id: string | null) => void;
  setOverview: (data: AnomalyOverview) => void;
  setWsConnected: (ok: boolean) => void;
  setError: (msg: string | null) => void;
  setNotice: (msg: string | null) => void;

  fetchOverview: (token: string) => Promise<void>;
}

export const useAnomalyStore = create<AnomalyStoreState>((set) => ({
  panelOpen: false,
  activeTab: 'dashboard',
  selectedIncidentId: null,
  overview: null,
  wsConnected: false,
  error: null,
  notice: null,

  setPanelOpen: (panelOpen) => set({ panelOpen, error: null, notice: null }),
  setActiveTab: (activeTab) => set({ activeTab, notice: null }),
  setSelectedIncidentId: (selectedIncidentId) => set({ selectedIncidentId }),
  setOverview: (overview) => set({ overview }),
  setWsConnected: (wsConnected) => set({ wsConnected }),
  setError: (error) => set({ error }),
  setNotice: (notice) => set({ notice }),

  fetchOverview: async (token) => {
    try {
      const data = await anomalyApi.getOverview(token);
      set({ overview: data, error: null });
    } catch (err) {
      set({ error: err instanceof Error ? err.message : 'Unable to load anomaly overview.' });
    }
  },
}));
