import { useEffect } from 'react';
import { create } from 'zustand';
import { API_BASE_URL } from './cameraApi';

export type BackendConnStatus = 'checking' | 'connected' | 'reconnecting' | 'simulation';

interface BackendConnState {
  status: BackendConnStatus;
  apiBaseUrl: string;
  latencyMs: number | null;
  lastCheckedAt: number | null;
  setStatus: (status: BackendConnStatus, latencyMs?: number | null) => void;
}

const isLocalHost =
  typeof window !== 'undefined' &&
  (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');

export const isBackendConfigured = Boolean(import.meta.env.VITE_API_BASE_URL) || isLocalHost;

export const useBackendStore = create<BackendConnState>((set) => ({
  status: isBackendConfigured ? 'checking' : 'simulation',
  apiBaseUrl: API_BASE_URL,
  latencyMs: null,
  lastCheckedAt: null,
  setStatus: (status, latencyMs = null) =>
    set({ status, latencyMs, lastCheckedAt: Date.now() }),
}));

/**
 * Automatically connects & keeps reconnecting the ATLAS frontend to the configured
 * FastAPI backend whenever any visitor opens the site.
 * - On localhost or when VITE_API_BASE_URL is set: pings GET /api/health with retry backoff
 *   (waking sleeping cloud containers automatically without blocking the 3D city).
 * - On a static-only host without VITE_API_BASE_URL: stays cleanly in 'simulation' mode
 *   with zero failing network errors.
 */
export function useBackendAutoConnect(): void {
  const setStatus = useBackendStore((s) => s.setStatus);

  useEffect(() => {
    if (!isBackendConfigured) {
      setStatus('simulation', null);
      return;
    }

    let cancelled = false;
    let timer: number | undefined;
    let retryDelayMs = 4000;

    const ping = async () => {
      const controller = new AbortController();
      const timeout = window.setTimeout(() => controller.abort(), 5500);
      const t0 = performance.now();

      try {
        const res = await fetch(`${API_BASE_URL}/api/health`, {
          method: 'GET',
          signal: controller.signal,
          cache: 'no-store',
        });
        window.clearTimeout(timeout);
        if (cancelled) return;

        if (res.ok) {
          const latency = Math.round(performance.now() - t0);
          setStatus('connected', latency);
          retryDelayMs = 4000;
          timer = window.setTimeout(ping, 25000);
        } else {
          setStatus('reconnecting', null);
          timer = window.setTimeout(ping, retryDelayMs);
          retryDelayMs = Math.min(30000, retryDelayMs * 1.6);
        }
      } catch {
        window.clearTimeout(timeout);
        if (cancelled) return;
        setStatus('reconnecting', null);
        timer = window.setTimeout(ping, retryDelayMs);
        retryDelayMs = Math.min(30000, retryDelayMs * 1.6);
      }
    };

    ping();

    return () => {
      cancelled = true;
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [setStatus]);
}
