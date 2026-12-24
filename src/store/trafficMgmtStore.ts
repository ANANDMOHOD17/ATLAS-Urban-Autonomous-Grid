import { create } from 'zustand';
import { TrafficMgmtOverview, trafficMgmtApi } from '../services/trafficMgmtApi';

export type TrafficMgmtTab = 'live' | 'alerts' | 'config' | 'events';

interface TrafficMgmtStoreState {
  panelOpen: boolean;
  activeTab: TrafficMgmtTab;
  selectedId: string;
  overview: TrafficMgmtOverview | null;
  wsConnected: boolean;
  error: string | null;
  notice: string | null;

  setPanelOpen: (open: boolean) => void;
  setActiveTab: (tab: TrafficMgmtTab) => void;
  setSelectedId: (id: string) => void;
  setOverview: (data: TrafficMgmtOverview) => void;
  setWsConnected: (ok: boolean) => void;
  setError: (msg: string | null) => void;
  setNotice: (msg: string | null) => void;

  fetchOverview: (token: string) => Promise<void>;
  overrideAxis: (token: string, id: string, axis: 'NS' | 'EW' | 'PED' | 'ALL_RED', reason?: string) => Promise<void>;
  requestEmergency: (token: string, id: string, axis: 'NS' | 'EW', ref: string) => Promise<void>;
  approveEmergency: (token: string, id: string) => Promise<void>;
  ackAlert: (token: string, alertId: number) => Promise<void>;
}

export const useTrafficMgmtStore = create<TrafficMgmtStoreState>((set, get) => ({
  panelOpen: false,
  activeTab: 'live',
  selectedId: 'J1',
  overview: null,
  wsConnected: false,
  error: null,
  notice: null,

  setPanelOpen: (panelOpen) => set({ panelOpen, error: null, notice: null }),
  setActiveTab: (activeTab) => set({ activeTab, notice: null }),
  setSelectedId: (selectedId) => set({ selectedId, notice: null }),
  setOverview: (overview) => set({ overview }),
  setWsConnected: (wsConnected) => set({ wsConnected }),
  setError: (error) => set({ error }),
  setNotice: (notice) => set({ notice }),

  fetchOverview: async (token) => {
    try {
      const data = await trafficMgmtApi.getOverview(token);
      set({ overview: data, error: null });
    } catch (err) {
      set({ error: err instanceof Error ? err.message : 'Unable to load traffic management overview.' });
    }
  },

  overrideAxis: async (token, id, axis, reason) => {
    set({ error: null, notice: null });
    try {
      await trafficMgmtApi.override(token, id, axis, reason);
      set({ notice: `Safe transition initiated for ${id} → ${axis} (YELLOW/ALL-RED enforced).` });
      await get().fetchOverview(token);
    } catch (err) {
      set({ error: err instanceof Error ? err.message : 'Override failed.' });
    }
  },

  requestEmergency: async (token, id, axis, ref) => {
    set({ error: null, notice: null });
    try {
      await trafficMgmtApi.requestEmergency(token, id, axis, ref);
      set({ notice: `Emergency priority requested for ${id} (${axis}). Awaiting explicit approval.` });
      await get().fetchOverview(token);
    } catch (err) {
      set({ error: err instanceof Error ? err.message : 'Emergency request failed.' });
    }
  },

  approveEmergency: async (token, id) => {
    set({ error: null, notice: null });
    try {
      await trafficMgmtApi.approveEmergency(token, id);
      set({ notice: `Emergency priority approved for ${id}. Safe clearance active.` });
      await get().fetchOverview(token);
    } catch (err) {
      set({ error: err instanceof Error ? err.message : 'Emergency approval failed.' });
    }
  },

  ackAlert: async (token, alertId) => {
    try {
      await trafficMgmtApi.ackAlert(token, alertId);
      await get().fetchOverview(token);
    } catch (err) {
      set({ error: err instanceof Error ? err.message : 'Unable to acknowledge alert.' });
    }
  },
}));
