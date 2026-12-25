import { useEffect } from 'react';
import { create } from 'zustand';
import { API_BASE_URL, isBackendConfigured } from './cameraApi';

export type BackendConnStatus =
  | 'checking'
  | 'starting'
  | 'connected'
  | 'error'
  | 'simulation';

const MAX_WAKE_ATTEMPTS = 6;

interface BackendConnState {
  status: BackendConnStatus;
  apiBaseUrl: string;
  attempt: number;
  maxAttempts: number;
  latencyMs: number | null;
  errorMessage: string | null;
  lastCheckedAt: number | null;
  retrySeq: number;
  setStatePatch: (patch: Partial<BackendConnState>) => void;
  retryNow: () => void;
}

export { isBackendConfigured };

export const useBackendStore = create<BackendConnState>((set) => ({
  status: isBackendConfigured ? 'checking' : 'simulation',
  apiBaseUrl: API_BASE_URL,
  attempt: 0,
  maxAttempts: MAX_WAKE_ATTEMPTS,
  latencyMs: null,
  errorMessage: null,
  lastCheckedAt: null,
  retrySeq: 0,
  setStatePatch: (patch) => set((s) => ({ ...s, ...patch })),
  retryNow: () =>
    set((s) => ({
      status: isBackendConfigured ? 'checking' : 'simulation',
      attempt: 0,
      errorMessage: null,
      retrySeq: s.retrySeq + 1,
    })),
}));

/**
 * Automatically calls GET /health when the site opens.
 * - Shows "Server is starting..." and retries automatically during cloud cold starts (e.g., Render Free).
 * - Shows a clear error + manual Retry button if all wake-up attempts fail.
 * - Stays quietly in 'simulation' mode if VITE_API_BASE_URL is not configured on a static host.
 */
export function useBackendAutoConnect(): void {
  const setStatePatch = useBackendStore((s) => s.setStatePatch);
  const retrySeq = useBackendStore((s) => s.retrySeq);

  useEffect(() => {
    if (!isBackendConfigured) {
      setStatePatch({
        status: 'simulation',
        attempt: 0,
        latencyMs: null,
        errorMessage: null,
        lastCheckedAt: Date.now(),
      });
      return;
    }

    let cancelled = false;
    let timer: number | undefined;
    let attempt = 0;
    let retryDelayMs = 4000;

    const ping = async () => {
      const currentAttempt = attempt + 1;
      const controller = new AbortController();
      const timeout = window.setTimeout(() => controller.abort(), 9000);
      const t0 = performance.now();

      try {
        const res = await fetch(`${API_BASE_URL}/health`, {
          method: 'GET',
          signal: controller.signal,
          cache: 'no-store',
        });
        window.clearTimeout(timeout);
        if (cancelled) return;

        if (res.ok) {
          const latency = Math.round(performance.now() - t0);
          attempt = 0;
          retryDelayMs = 4000;
          setStatePatch({
            status: 'connected',
            attempt: 0,
            latencyMs: latency,
            errorMessage: null,
            lastCheckedAt: Date.now(),
          });
          timer = window.setTimeout(ping, 45000);
          return;
        }
        throw new Error(`Health check returned HTTP ${res.status}`);
      } catch (err) {
        window.clearTimeout(timeout);
        if (cancelled) return;

        attempt = currentAttempt;
        const isTimeout = err instanceof DOMException && err.name === 'AbortError';
        const detail = isTimeout
          ? 'Health check timed out while waiting for the server.'
          : err instanceof Error && err.message
            ? err.message
            : 'Network or CORS error reaching the backend.';

        if (attempt >= MAX_WAKE_ATTEMPTS) {
          setStatePatch({
            status: 'error',
            attempt,
            latencyMs: null,
            errorMessage: `Unable to reach backend at ${API_BASE_URL}. ${detail}`,
            lastCheckedAt: Date.now(),
          });
          return;
        }

        setStatePatch({
          status: 'starting',
          attempt,
          latencyMs: null,
          errorMessage: null,
          lastCheckedAt: Date.now(),
        });
        timer = window.setTimeout(ping, retryDelayMs);
        retryDelayMs = Math.min(20000, Math.round(retryDelayMs * 1.45));
      }
    };

    setStatePatch({ status: 'checking', attempt: 1, errorMessage: null });
    ping();

    return () => {
      cancelled = true;
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [setStatePatch, retrySeq]);
}
