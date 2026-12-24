import React, { useEffect, useState } from 'react';
import { SkipForward } from 'lucide-react';
import { AtlasLogo } from './AtlasLogo';
import { useCityStore } from '../../store/useCityStore';
import { useAtlasStore } from '../../store/atlasStore';
import { useEnvironmentStore } from '../../store/environmentStore';
import { computeDayNightState, formatCityClock } from '../../environment/dayNight/dayNightCycle';

/**
 * Floating Intro directly over the live 3D Daylight/Night city (Reference 1:1)
 */
export const AtlasIntro: React.FC = () => {
  const introActive = useAtlasStore((s) => s.introActive);
  const dismissIntro = useAtlasStore((s) => s.dismissIntro);
  const isLoaded = useCityStore((s) => s.isLoaded);
  const cityTimeHours = useEnvironmentStore((s) => s.cityTimeHours);
  const [localTime, setLocalTime] = useState(() =>
    new Date().toLocaleTimeString([], { hour12: false, hour: '2-digit', minute: '2-digit' })
  );

  useEffect(() => {
    const id = window.setInterval(() => {
      setLocalTime(new Date().toLocaleTimeString([], { hour12: false, hour: '2-digit', minute: '2-digit' }));
    }, 10000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (!introActive || !isLoaded) return;
    const t = window.setTimeout(() => dismissIntro(), 3800);
    return () => window.clearTimeout(t);
  }, [introActive, isLoaded, dismissIntro]);

  if (!introActive) return null;

  const dn = computeDayNightState(cityTimeHours);
  const lightingLabel = dn.isDay ? 'DAYLIGHT' : 'NIGHT';
  const clockLabel = localTime || formatCityClock(cityTimeHours);

  return (
    <div className="pointer-events-none fixed inset-0 z-50 flex flex-col justify-between p-5 sm:p-8 select-none">
      {/* Top-Center Floating Identity */}
      <div className="flex flex-col items-center text-center mt-2 sm:mt-4">
        <div className="mb-2.5 drop-shadow-[0_0_24px_rgba(56,189,248,0.45)]">
          <AtlasLogo size={48} />
        </div>
        <p className="font-mono text-[10px] sm:text-[11px] tracking-[0.26em] uppercase text-emerald-600 dark:text-emerald-400 font-semibold drop-shadow-sm">
          OPTICAL LOCK // 3D LIDAR MESH SYNCED
        </p>
        <h1 className="mt-1.5 font-sans text-2xl sm:text-4xl md:text-[42px] leading-tight tracking-[0.2em] uppercase drop-shadow-sm">
          <span
            className="font-extrabold"
            style={{ color: dn.isDay ? '#0f172a' : '#f8fafc' }}
          >
            ATLAS
          </span>
          <span
            className="font-light block sm:inline"
            style={{ color: dn.isDay ? 'rgba(15,23,42,0.72)' : 'rgba(226,232,240,0.78)' }}
          >
            {' '}– URBAN AUTONOMOUS GRID
          </span>
        </h1>
        <p
          className="mt-1.5 font-mono text-[10px] sm:text-[11px] tracking-[0.2em] uppercase"
          style={{ color: dn.isDay ? 'rgba(15,23,42,0.72)' : 'rgba(226,232,240,0.75)' }}
        >
          37.7749° N · 122.4194° W · {lightingLabel} · {clockLabel}
        </p>
      </div>

      {/* Bottom-Right Skip Intro Pill */}
      <div className="flex justify-end">
        <button
          onClick={dismissIntro}
          className="pointer-events-auto flex items-center gap-2 px-4 py-2 rounded-full text-xs font-medium backdrop-blur-md border transition shadow-lg hover:scale-[1.03]"
          style={
            dn.isDay
              ? {
                  backgroundColor: 'rgba(255,255,255,0.68)',
                  borderColor: 'rgba(15,23,42,0.22)',
                  color: '#0f172a',
                }
              : {
                  backgroundColor: 'rgba(15,23,42,0.72)',
                  borderColor: 'rgba(255,255,255,0.22)',
                  color: '#f8fafc',
                }
          }
        >
          <span>Skip Intro</span>
          <SkipForward className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};
