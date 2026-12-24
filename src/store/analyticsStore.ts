import { create } from 'zustand';
import { AnalyticsPeriod } from '../services/analyticsApi';

export type AnalyticsTab =
  | 'overview'
  | 'historical'
  | 'forecast'
  | 'intersections'
  | 'incidents'
  | 'maintenance'
  | 'models'
  | 'security'
  | 'insights';

interface AnalyticsStoreState {
  panelOpen: boolean;
  activeTab: AnalyticsTab;
  period: AnalyticsPeriod;
  setPanelOpen: (open: boolean) => void;
  setActiveTab: (tab: AnalyticsTab) => void;
  setPeriod: (period: AnalyticsPeriod) => void;
}

export const useAnalyticsStore = create<AnalyticsStoreState>((set) => ({
  panelOpen: false,
  activeTab: 'overview',
  period: '7d',
  setPanelOpen: (panelOpen) => set({ panelOpen }),
  setActiveTab: (activeTab) => set({ activeTab }),
  setPeriod: (period) => set({ period }),
}));
