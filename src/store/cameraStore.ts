import { create } from 'zustand';
import {
  ApiError,
  AuthUser,
  CameraCreatePayload,
  CameraEventRecord,
  CameraRecord,
  CameraUpdatePayload,
  SystemMetricsResponse,
  WebcamDevice,
  ZoneCameraSummary,
  ZoneRecord,
  cameraApi,
} from '../services/cameraApi';

export type CameraPanelView = 'none' | 'manage' | 'monitor';
export type MonitorLayout = 1 | 2 | 4;

const SESSION_KEY = 'atlas_cam_session_token';

function loadSavedToken(): string | null {
  try {
    return typeof window !== 'undefined' ? window.sessionStorage.getItem(SESSION_KEY) : null;
  } catch {
    return null;
  }
}

function saveToken(token: string | null): void {
  try {
    if (typeof window === 'undefined') return;
    if (token) window.sessionStorage.setItem(SESSION_KEY, token);
    else window.sessionStorage.removeItem(SESSION_KEY);
  } catch {
    // ignore storage restriction
  }
}

interface CameraStoreState {
  activeView: CameraPanelView;
  authDialogOpen: boolean;

  token: string | null;
  user: AuthUser | null;
  authError: string | null;
  authLoading: boolean;
  mfaRequired: boolean;
  mfaMessage: string | null;

  backendOnline: boolean;
  loading: boolean;
  error: string | null;
  lastRefreshedAt: string | null;

  zones: ZoneRecord[];
  cameras: CameraRecord[];
  zoneSummaries: ZoneCameraSummary[];
  unlocatedSummary: ZoneCameraSummary | null;
  events: CameraEventRecord[];
  webcams: WebcamDevice[];
  webcamNote: string | null;
  systemMetrics: SystemMetricsResponse | null;

  zoneFilter: string;
  monitorLayout: MonitorLayout;
  monitorSlots: [string, string, string, string];

  // Actions
  setActiveView: (view: CameraPanelView) => void;
  setAuthDialogOpen: (open: boolean) => void;
  setZoneFilter: (zone: string) => void;
  setMonitorLayout: (layout: MonitorLayout) => void;
  setMonitorSlot: (slotIndex: number, cameraId: string) => void;
  clearError: () => void;

  checkBackend: () => Promise<boolean>;
  restoreSession: () => Promise<void>;
  login: (
    username: string,
    password: string,
    totpCode?: string,
    recoveryCode?: string
  ) => Promise<'ok' | 'mfa' | 'error'>;
  resetMfaPrompt: () => void;
  logout: () => Promise<void>;

  refreshAll: () => Promise<void>;
  refreshEvents: () => Promise<void>;
  probeWebcams: () => Promise<void>;
  addCamera: (payload: CameraCreatePayload) => Promise<CameraRecord | null>;
  editCamera: (id: string, payload: CameraUpdatePayload) => Promise<CameraRecord | null>;
  removeCamera: (id: string) => Promise<boolean>;
  connectCamera: (id: string) => Promise<CameraRecord | null>;
  disconnectCamera: (id: string) => Promise<CameraRecord | null>;
}

export const useCameraStore = create<CameraStoreState>((set, get) => ({
  activeView: 'none',
  authDialogOpen: false,

  token: loadSavedToken(),
  user: null,
  authError: null,
  authLoading: false,
  mfaRequired: false,
  mfaMessage: null,

  backendOnline: false,
  loading: false,
  error: null,
  lastRefreshedAt: null,

  zones: [],
  cameras: [],
  zoneSummaries: [],
  unlocatedSummary: null,
  events: [],
  webcams: [],
  webcamNote: null,
  systemMetrics: null,

  zoneFilter: 'ALL',
  monitorLayout: 2,
  monitorSlots: ['', '', '', ''],

  setActiveView: (activeView) => {
    set({ activeView });
    if (activeView !== 'none') {
      const { token, user } = get();
      get().checkBackend();
      if (token && !user) {
        get().restoreSession();
      } else if (token && user) {
        get().refreshAll();
      }
    }
  },
  setAuthDialogOpen: (authDialogOpen) =>
    set({ authDialogOpen, authError: null, mfaRequired: false, mfaMessage: null }),
  resetMfaPrompt: () => set({ mfaRequired: false, mfaMessage: null, authError: null }),
  setZoneFilter: (zoneFilter) => set({ zoneFilter }),
  setMonitorLayout: (monitorLayout) => set({ monitorLayout }),
  setMonitorSlot: (slotIndex, cameraId) =>
    set((s) => {
      const next = [...s.monitorSlots] as [string, string, string, string];
      next[slotIndex] = cameraId;
      return { monitorSlots: next };
    }),
  clearError: () => set({ error: null }),

  checkBackend: async () => {
    try {
      await cameraApi.health();
      set({ backendOnline: true });
      return true;
    } catch {
      set({ backendOnline: false });
      return false;
    }
  },

  restoreSession: async () => {
    const token = get().token;
    if (!token) return;
    try {
      const me = await cameraApi.me(token);
      set({
        backendOnline: true,
        user: {
          username: me.username,
          displayName: me.displayName,
          role: me.role,
          allowedZone: me.allowedZone,
        },
        authError: null,
      });
      await get().refreshAll();
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        saveToken(null);
        set({ token: null, user: null });
      } else if (err instanceof ApiError && err.status === 0) {
        set({ backendOnline: false });
      }
    }
  },

  login: async (username, password, totpCode, recoveryCode) => {
    set({ authLoading: true, authError: null });
    try {
      const res = await cameraApi.login(username.trim(), password, totpCode, recoveryCode);
      if (res.mfaRequired) {
        set({
          authLoading: false,
          mfaRequired: true,
          mfaMessage: res.message || 'Multi-factor authentication code required.',
          authError: null,
        });
        return 'mfa';
      }
      saveToken(res.accessToken);
      set({
        token: res.accessToken,
        user: res.user,
        backendOnline: true,
        authLoading: false,
        authError: null,
        mfaRequired: false,
        mfaMessage: null,
        authDialogOpen: false,
        error: null,
      });
      await get().refreshAll();
      return 'ok';
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Sign-in failed.';
      set({ authLoading: false, authError: msg });
      if (err instanceof ApiError && err.status === 0) {
        set({ backendOnline: false });
      }
      return 'error';
    }
  },

  logout: async () => {
    const token = get().token;
    if (token) {
      try {
        await cameraApi.logout(token);
      } catch {
        // ignore network errors on logout
      }
    }
    saveToken(null);
    set({
      token: null,
      user: null,
      cameras: [],
      zoneSummaries: [],
      unlocatedSummary: null,
      events: [],
      systemMetrics: null,
      error: null,
    });
  },

  refreshAll: async () => {
    const token = get().token;
    if (!token) return;
    set({ loading: true });
    try {
      const [camRes, zoneRes, metricsRes] = await Promise.all([
        cameraApi.listCameras(token),
        cameraApi.listZones(token),
        cameraApi.getSystemMetrics(token),
      ]);
      const nowLabel = new Date().toLocaleTimeString([], {
        hour12: false,
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });

      // Keep existing selected slots valid if cameras were deleted
      const validIds = new Set(camRes.cameras.map((c) => c.id));
      const nextSlots = get().monitorSlots.map((id) => (id && validIds.has(id) ? id : '')) as [
        string,
        string,
        string,
        string,
      ];

      set({
        backendOnline: true,
        cameras: camRes.cameras,
        zoneSummaries: camRes.zoneSummaries,
        unlocatedSummary: camRes.unlocatedSummary,
        zones: zoneRes.zones,
        systemMetrics: metricsRes,
        monitorSlots: nextSlots,
        loading: false,
        error: null,
        lastRefreshedAt: nowLabel,
      });

      // Load audit logs only if role permits
      const role = get().user?.role;
      if (role === 'admin' || role === 'auditor') {
        get().refreshEvents();
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to fetch cameras.';
      if (err instanceof ApiError && err.status === 401) {
        saveToken(null);
        set({ token: null, user: null, loading: false, error: 'Session expired. Please sign in again.' });
        return;
      }
      if (err instanceof ApiError && err.status === 0) {
        set({ backendOnline: false, loading: false, error: msg });
        return;
      }
      set({ loading: false, error: msg });
    }
  },

  refreshEvents: async () => {
    const token = get().token;
    if (!token) return;
    try {
      const res = await cameraApi.listEvents(token, 120);
      set({ events: res.events });
    } catch {
      // non-fatal (auditor/admin only)
    }
  },

  probeWebcams: async () => {
    const token = get().token;
    if (!token) return;
    try {
      const res = await cameraApi.probeWebcams(token);
      set({ webcams: res.devices, webcamNote: res.note });
    } catch (err) {
      set({
        webcams: [],
        webcamNote: err instanceof Error ? err.message : 'Failed to probe local webcams.',
      });
    }
  },

  addCamera: async (payload) => {
    const token = get().token;
    if (!token) return null;
    try {
      const res = await cameraApi.createCamera(token, payload);
      await get().refreshAll();
      return res.camera;
    } catch (err) {
      set({ error: err instanceof Error ? err.message : 'Failed to add camera.' });
      throw err;
    }
  },

  editCamera: async (id, payload) => {
    const token = get().token;
    if (!token) return null;
    try {
      const res = await cameraApi.updateCamera(token, id, payload);
      await get().refreshAll();
      return res.camera;
    } catch (err) {
      set({ error: err instanceof Error ? err.message : 'Failed to update camera.' });
      throw err;
    }
  },

  removeCamera: async (id) => {
    const token = get().token;
    if (!token) return false;
    try {
      await cameraApi.deleteCamera(token, id);
      await get().refreshAll();
      return true;
    } catch (err) {
      set({ error: err instanceof Error ? err.message : 'Failed to delete camera.' });
      return false;
    }
  },

  connectCamera: async (id) => {
    const token = get().token;
    if (!token) return null;
    try {
      const res = await cameraApi.connectCamera(token, id);
      await get().refreshAll();
      // Poll once more after connection thread settles
      window.setTimeout(() => get().refreshAll(), 1400);
      return res.camera;
    } catch (err) {
      set({ error: err instanceof Error ? err.message : 'Failed to connect camera.' });
      return null;
    }
  },

  disconnectCamera: async (id) => {
    const token = get().token;
    if (!token) return null;
    try {
      const res = await cameraApi.disconnectCamera(token, id);
      await get().refreshAll();
      return res.camera;
    } catch (err) {
      set({ error: err instanceof Error ? err.message : 'Failed to disconnect camera.' });
      return null;
    }
  },
}));
