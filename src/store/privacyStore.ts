import { create } from 'zustand';
import {
  PrivacyAuditEvent,
  PrivacyConfigRecord,
  PrivacyStatusPayload,
  privacyApi,
} from '../services/privacyApi';

export type PrivacyTab = 'overview' | 'config' | 'audit';

interface PrivacyStoreState {
  panelOpen: boolean;
  activeTab: PrivacyTab;
  status: PrivacyStatusPayload | null;
  wsConnected: boolean;
  configScope: string;
  editingConfig: PrivacyConfigRecord | null;
  auditEvents: PrivacyAuditEvent[];
  saving: boolean;
  notice: string | null;
  error: string | null;

  setPanelOpen: (open: boolean) => void;
  setActiveTab: (tab: PrivacyTab) => void;
  setStatus: (data: PrivacyStatusPayload) => void;
  setWsConnected: (ok: boolean) => void;
  setConfigScope: (scope: string) => void;
  setEditingConfig: (cfg: PrivacyConfigRecord | null) => void;
  setError: (msg: string | null) => void;
  setNotice: (msg: string | null) => void;

  fetchStatus: (token: string) => Promise<void>;
  loadConfig: (token: string, scope: string) => Promise<void>;
  saveConfig: (token: string, cfg: PrivacyConfigRecord) => Promise<boolean>;
  fetchAudit: (token: string, eventType?: string) => Promise<void>;
}

export const usePrivacyStore = create<PrivacyStoreState>((set) => ({
  panelOpen: false,
  activeTab: 'overview',
  status: null,
  wsConnected: false,
  configScope: 'GLOBAL',
  editingConfig: null,
  auditEvents: [],
  saving: false,
  notice: null,
  error: null,

  setPanelOpen: (panelOpen) => set({ panelOpen, error: null, notice: null }),
  setActiveTab: (activeTab) => set({ activeTab, notice: null }),
  setStatus: (status) => set({ status }),
  setWsConnected: (wsConnected) => set({ wsConnected }),
  setConfigScope: (configScope) => set({ configScope, notice: null }),
  setEditingConfig: (editingConfig) => set({ editingConfig }),
  setError: (error) => set({ error }),
  setNotice: (notice) => set({ notice }),

  fetchStatus: async (token) => {
    try {
      const data = await privacyApi.getStatus(token);
      set({ status: data, error: null });
    } catch (err) {
      set({ error: err instanceof Error ? err.message : 'Unable to load Privacy Shield status.' });
    }
  },

  loadConfig: async (token, scope) => {
    try {
      const res = await privacyApi.getConfig(token, scope);
      set({ editingConfig: res.config, error: null });
    } catch (err) {
      set({ error: err instanceof Error ? err.message : 'Unable to load privacy config.' });
    }
  },

  saveConfig: async (token, cfg) => {
    set({ saving: true, notice: null, error: null });
    try {
      const res = await privacyApi.saveConfig(token, {
        scopeId: cfg.scopeId,
        faceEnabled: cfg.faceEnabled,
        plateEnabled: cfg.plateEnabled,
        method: cfg.method,
        blurStrength: cfg.blurStrength,
        faceConfThreshold: cfg.faceConfThreshold,
        plateConfThreshold: cfg.plateConfThreshold,
        failSafeEnabled: cfg.failSafeEnabled,
      });
      set({ editingConfig: res.config, saving: false, notice: 'Privacy configuration saved and applied immediately.' });
      return true;
    } catch (err) {
      set({ saving: false, error: err instanceof Error ? err.message : 'Failed to save privacy configuration.' });
      return false;
    }
  },

  fetchAudit: async (token, eventType = 'ALL') => {
    try {
      const res = await privacyApi.getAudit(token, 120, eventType);
      set({ auditEvents: res.events });
    } catch (err) {
      set({ error: err instanceof Error ? err.message : 'Unable to load privacy audit events.' });
    }
  },
}));
