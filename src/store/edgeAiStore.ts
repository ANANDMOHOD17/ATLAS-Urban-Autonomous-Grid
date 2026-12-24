import { create } from 'zustand';
import {
  AIAnalyticsPayload,
  CameraAIConfig,
  edgeAiApi,
} from '../services/edgeAiApi';

export type EdgeAITab = 'live' | 'analytics' | 'config' | 'edge';

interface EdgeAIStoreState {
  panelOpen: boolean;
  activeTab: EdgeAITab;
  selectedCameraId: string;
  analytics: AIAnalyticsPayload | null;
  wsConnected: boolean;
  loading: boolean;
  error: string | null;
  editingConfig: CameraAIConfig | null;
  configSaving: boolean;
  configNotice: string | null;

  setPanelOpen: (open: boolean) => void;
  setActiveTab: (tab: EdgeAITab) => void;
  setSelectedCameraId: (id: string) => void;
  setAnalytics: (data: AIAnalyticsPayload) => void;
  setWsConnected: (ok: boolean) => void;
  setError: (msg: string | null) => void;
  setEditingConfig: (cfg: CameraAIConfig | null) => void;
  setConfigNotice: (msg: string | null) => void;

  fetchOnce: (token: string) => Promise<void>;
  loadConfig: (token: string, cameraId: string) => Promise<void>;
  saveConfig: (token: string, cameraId: string, cfg: CameraAIConfig) => Promise<boolean>;
  startSample: (token: string) => Promise<void>;
  stopSample: (token: string) => Promise<void>;
  startCamera: (token: string, cameraId: string) => Promise<void>;
  stopCamera: (token: string, cameraId: string) => Promise<void>;
  resetCounts: (token: string, cameraId: string) => Promise<void>;
}

export const useEdgeAIStore = create<EdgeAIStoreState>((set, get) => ({
  panelOpen: false,
  activeTab: 'live',
  selectedCameraId: 'SAMPLE-TEST-01',
  analytics: null,
  wsConnected: false,
  loading: false,
  error: null,
  editingConfig: null,
  configSaving: false,
  configNotice: null,

  setPanelOpen: (panelOpen) => set({ panelOpen, error: null }),
  setActiveTab: (activeTab) => set({ activeTab, configNotice: null }),
  setSelectedCameraId: (selectedCameraId) => set({ selectedCameraId, configNotice: null }),
  setAnalytics: (analytics) => set({ analytics }),
  setWsConnected: (wsConnected) => set({ wsConnected }),
  setError: (error) => set({ error }),
  setEditingConfig: (editingConfig) => set({ editingConfig }),
  setConfigNotice: (configNotice) => set({ configNotice }),

  fetchOnce: async (token) => {
    set({ loading: true });
    try {
      const data = await edgeAiApi.getAnalytics(token);
      set({ analytics: data, loading: false, error: null });
    } catch (err) {
      set({ loading: false, error: err instanceof Error ? err.message : 'Failed to load Edge AI analytics.' });
    }
  },

  loadConfig: async (token, cameraId) => {
    try {
      const res = await edgeAiApi.getConfig(token, cameraId);
      set({ editingConfig: res.config, error: null });
    } catch (err) {
      set({ error: err instanceof Error ? err.message : 'Failed to load camera AI config.' });
    }
  },

  saveConfig: async (token, cameraId, cfg) => {
    set({ configSaving: true, configNotice: null, error: null });
    try {
      const res = await edgeAiApi.saveConfig(token, cameraId, {
        enabledClasses: cfg.enabledClasses,
        confidenceThreshold: cfg.confidenceThreshold,
        iouThreshold: cfg.iouThreshold,
        countingLine: cfg.countingLine,
        roiPolygon: cfg.roiPolygon,
        densityThresholds: cfg.densityThresholds,
        targetFps: cfg.targetFps,
      });
      set({ editingConfig: res.config, configSaving: false, configNotice: 'Configuration saved and synced to Edge AI worker.' });
      return true;
    } catch (err) {
      set({ configSaving: false, error: err instanceof Error ? err.message : 'Failed to save configuration.' });
      return false;
    }
  },

  startSample: async (token) => {
    set({ error: null });
    try {
      await edgeAiApi.startSample(token);
      set({ selectedCameraId: 'SAMPLE-TEST-01' });
      await get().fetchOnce(token);
    } catch (err) {
      set({ error: err instanceof Error ? err.message : 'Unable to start sample video AI.' });
    }
  },

  stopSample: async (token) => {
    set({ error: null });
    try {
      await edgeAiApi.stopSample(token);
      await get().fetchOnce(token);
    } catch (err) {
      set({ error: err instanceof Error ? err.message : 'Unable to stop sample video AI.' });
    }
  },

  startCamera: async (token, cameraId) => {
    set({ error: null });
    try {
      await edgeAiApi.startCamera(token, cameraId);
      set({ selectedCameraId: cameraId });
      await get().fetchOnce(token);
    } catch (err) {
      set({ error: err instanceof Error ? err.message : 'Unable to start camera AI.' });
    }
  },

  stopCamera: async (token, cameraId) => {
    set({ error: null });
    try {
      await edgeAiApi.stopCamera(token, cameraId);
      await get().fetchOnce(token);
    } catch (err) {
      set({ error: err instanceof Error ? err.message : 'Unable to stop camera AI.' });
    }
  },

  resetCounts: async (token, cameraId) => {
    set({ error: null });
    try {
      await edgeAiApi.resetCounts(token, cameraId);
      await get().fetchOnce(token);
    } catch (err) {
      set({ error: err instanceof Error ? err.message : 'Unable to reset counts.' });
    }
  },
}));
