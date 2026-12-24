import { create } from 'zustand';
import { FLOverview, flApi } from '../services/flApi';

export type FLTab = 'overview' | 'clients' | 'models' | 'audit';

interface FLStoreState {
  panelOpen: boolean;
  activeTab: FLTab;
  overview: FLOverview | null;
  loading: boolean;
  runningRound: boolean;
  error: string | null;
  notice: string | null;

  setPanelOpen: (open: boolean) => void;
  setActiveTab: (tab: FLTab) => void;
  setError: (msg: string | null) => void;
  setNotice: (msg: string | null) => void;
  fetchOverview: (token: string) => Promise<void>;
  runRound: (token: string) => Promise<void>;
}

export const useFLStore = create<FLStoreState>((set, get) => ({
  panelOpen: false,
  activeTab: 'overview',
  overview: null,
  loading: false,
  runningRound: false,
  error: null,
  notice: null,

  setPanelOpen: (panelOpen) => set({ panelOpen, error: null, notice: null }),
  setActiveTab: (activeTab) => set({ activeTab, notice: null }),
  setError: (error) => set({ error }),
  setNotice: (notice) => set({ notice }),

  fetchOverview: async (token) => {
    set({ loading: true });
    try {
      const data = await flApi.getOverview(token);
      set({ overview: data, loading: false, error: null });
    } catch (err) {
      set({ loading: false, error: err instanceof Error ? err.message : 'Unable to load FL coordinator.' });
    }
  },

  runRound: async (token) => {
    set({ runningRound: true, error: null, notice: null });
    try {
      const res = await flApi.runRound(token);
      set({
        runningRound: false,
        notice: `Round ${res.round.roundNumber} completed -> CANDIDATE ${res.candidateModel.version} (Acc=${res.candidateModel.accuracy}%, F1=${res.candidateModel.macroF1}%). Approval required before deploy.`,
      });
      await get().fetchOverview(token);
    } catch (err) {
      set({ runningRound: false, error: err instanceof Error ? err.message : 'Training round failed.' });
    }
  },
}));
