import { create } from 'zustand';

export type CommandTab =
  | 'overview'
  | 'notifications'
  | 'incidents'
  | 'map'
  | 'cameras'
  | 'emergency'
  | 'health'
  | 'reports';

export type WsStatus = 'DISCONNECTED' | 'CONNECTING' | 'LIVE' | 'RECONNECTING';

interface CommandStoreState {
  panelOpen: boolean;
  activeTab: CommandTab;
  wsStatus: WsStatus;
  unreadCount: number;
  setPanelOpen: (open: boolean) => void;
  setActiveTab: (tab: CommandTab) => void;
  setWsStatus: (status: WsStatus) => void;
  setUnreadCount: (count: number) => void;
}

export const useCommandStore = create<CommandStoreState>((set) => ({
  panelOpen: false,
  activeTab: 'overview',
  wsStatus: 'DISCONNECTED',
  unreadCount: 0,
  setPanelOpen: (panelOpen) => set({ panelOpen }),
  setActiveTab: (activeTab) => set({ activeTab }),
  setWsStatus: (wsStatus) => set({ wsStatus }),
  setUnreadCount: (unreadCount) => set({ unreadCount }),
}));
