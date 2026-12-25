import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Loader2, RefreshCw, X } from 'lucide-react';
import { useBackendStore } from '../../services/backendConnector';
import { useEnvironmentStore } from '../../store/environmentStore';
import { useAtlasStore } from '../../store/atlasStore';
import { computeDayNightState } from '../../environment/dayNight/dayNightCycle';

/**
 * Compact non-intrusive banner displayed while the cloud backend wakes up (/health),
 * when connection fails after retries, or briefly after connecting.
 */
export const BackendStatusBanner: React.FC = () => {
  const status = useBackendStore((s) => s.status);
  const attempt = useBackendStore((s) => s.attempt);
  const maxAttempts = useBackendStore((s) => s.maxAttempts);
  const latencyMs = useBackendStore((s) => s.latencyMs);
  const errorMessage = useBackendStore((s) => s.errorMessage);
  const retryNow = useBackendStore((s) => s.retryNow);

  const cityTimeHours = useEnvironmentStore((s) => s.cityTimeHours);
  const menuOpen = useAtlasStore((s) => s.menuOpen);
  const isDay = computeDayNightState(cityTimeHours).isDay;

  const [dismissedError, setDismissedError] = useState(false);
  const [showConnectedToast, setShowConnectedToast] = useState(false);
  const [sawStarting, setSawStarting] = useState(false);

  useEffect(() => {
    if (status === 'checking' || status === 'starting') {
      setDismissedError(false);
      setSawStarting(true);
    } else if (status === 'connected' && sawStarting) {
      setShowConnectedToast(true);
      const id = window.setTimeout(() => setShowConnectedToast(false), 3500);
      return () => window.clearTimeout(id);
    }
  }, [status, sawStarting]);

  if (status === 'simulation') return null;
  if (status === 'connected' && !showConnectedToast) return null;
  if (status === 'error' && dismissedError) return null;

  const glass = isDay ? 'ref-glass-day' : 'ref-glass-night';

  return (
    <div
      role="status"
      aria-live="polite"
      className={`pointer-events-auto fixed ${
        menuOpen ? 'top-16' : 'top-14 sm:top-3'
      } left-1/2 -translate-x-1/2 z-50 max-w-[92vw] px-3 py-1.5 rounded-full border shadow-lg flex items-center gap-2 text-[11px] font-medium ${glass}`}
    >
      {(status === 'checking' || status === 'starting') && (
        <>
          <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-400 shrink-0" />
          <span className="truncate">
            Server is starting...
            {attempt > 1 ? ` (retry ${attempt}/${maxAttempts})` : ''}
          </span>
        </>
      )}

      {status === 'connected' && (
        <>
          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          <span className="truncate">
            Backend connected{latencyMs !== null ? ` · ${latencyMs}ms` : ''}
          </span>
        </>
      )}

      {status === 'error' && (
        <>
          <AlertTriangle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
          <span className="truncate max-w-[52vw]" title={errorMessage ?? undefined}>
            {errorMessage || 'Backend connection failed.'}
          </span>
          <button
            type="button"
            onClick={retryNow}
            className={`px-2 py-0.5 rounded-full border flex items-center gap-1 text-[10px] font-semibold shrink-0 transition ${
              isDay
                ? 'bg-rose-500/15 hover:bg-rose-500/25 border-rose-600/40 text-rose-800'
                : 'bg-rose-500/20 hover:bg-rose-500/35 border-rose-400/40 text-rose-200'
            }`}
          >
            <RefreshCw className="w-2.5 h-2.5" />
            Retry
          </button>
          <button
            type="button"
            onClick={() => setDismissedError(true)}
            aria-label="Dismiss backend error"
            className="p-0.5 rounded-full hover:bg-white/15 shrink-0"
          >
            <X className="w-3 h-3" />
          </button>
        </>
      )}
    </div>
  );
};
