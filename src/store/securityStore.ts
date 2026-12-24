import { create } from 'zustand';

export type SecurityTab = 'overview' | 'users' | 'mfa' | 'sessions' | 'audit' | 'config';

interface SecurityStoreState {
  panelOpen: boolean;
  activeTab: SecurityTab;
  setPanelOpen: (open: boolean) => void;
  setActiveTab: (tab: SecurityTab) => void;
}

export const useSecurityStore = create<SecurityStoreState>((set) => ({
  panelOpen: false,
  activeTab: 'overview',
  setPanelOpen: (panelOpen) => set({ panelOpen }),
  setActiveTab: (activeTab) => set({ activeTab }),
}));
