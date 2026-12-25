import React from 'react';
import { Camera, MapPin, TrafficCone, X } from 'lucide-react';
import { useEventStore } from '../../store/eventStore';
import { useTrafficStore } from '../../store/trafficStore';
import { ATLAS_ZONES, ZoneKey, useAtlasStore } from '../../store/atlasStore';
import { closeAllPanels } from '../../store/modalManager';
import { useEnvironmentStore } from '../../store/environmentStore';
import { computeDayNightState } from '../../environment/dayNight/dayNightCycle';
import { JUNCTION_COORDS } from '../../sim/traffic/LaneGraph';
import { JunctionId } from '../../sim/traffic/TrafficTypes';

const JUNCTION_NAMES: Record<JunctionId, { name: string; zone: ZoneKey }> = {
  J1: { name: 'Downtown Junction', zone: 'A' },
  J2: { name: 'Greenview Junction', zone: 'B' },
  J3: { name: 'Tech & Logistics Junction', zone: 'C' },
  J4: { name: 'Medical Junction', zone: 'D' },
};

/**
 * Interactive Inspector Card displayed whenever a user clicks any place
 * (building, Hospital, Greenview Park, Railway Station, Bus Terminal, or Junction).
 * Shows nearby traffic signals (live state + countdown), road congestion, and nearest CCTV!
 */
export const SelectedPlaceCard: React.FC = () => {
  const selected = useEventStore((s) => s.selectedObject);
  const setSelected = useEventStore((s) => s.setSelectedObject);
  const junctions = useTrafficStore((s) => s.junctions);
  const setSelectedZone = useAtlasStore((s) => s.setSelectedZone);
  const setCctvExpanded = useAtlasStore((s) => s.setCctvExpanded);
  const setLeftPanelOpen = useAtlasStore((s) => s.setLeftPanelOpen);
  const ambActive = useEventStore((s) => s.ambulance.active);
  const accActive = useEventStore((s) => s.accident.active);

  const cityTimeHours = useEnvironmentStore((s) => s.cityTimeHours);
  const isDay = computeDayNightState(cityTimeHours).isDay;

  if (!selected || accActive) return null;

  const [sx, , sz] = selected.position;
  const sorted = (Object.keys(JUNCTION_COORDS) as JunctionId[])
    .map((id) => ({
      id,
      dist: Math.hypot(JUNCTION_COORDS[id].x - sx, JUNCTION_COORDS[id].z - sz),
    }))
    .sort((a, b) => a.dist - b.dist);

  const nearestTwo = sorted.slice(0, 2);
  const nearestZoneKey = JUNCTION_NAMES[nearestTwo[0].id].zone;
  const nearestCam = ATLAS_ZONES[nearestZoneKey];

  const colorDot = (state?: string) =>
    state === 'green' ? 'bg-emerald-500' : state === 'yellow' ? 'bg-amber-400' : 'bg-red-500';

  const congBadge = (c?: string) =>
    c === 'heavy'
      ? isDay
        ? 'bg-red-500/15 text-red-700 border-red-600/35'
        : 'bg-red-500/20 text-red-300 border-red-500/35'
      : c === 'moderate'
        ? isDay
          ? 'bg-amber-500/18 text-amber-800 border-amber-600/40'
          : 'bg-amber-500/20 text-amber-300 border-amber-500/35'
        : isDay
          ? 'bg-emerald-500/15 text-emerald-800 border-emerald-600/35'
          : 'bg-emerald-500/20 text-emerald-300 border-emerald-500/35';

  return (
    <div
      className={`pointer-events-auto fixed left-1/2 -translate-x-1/2 z-40 w-[min(94vw,430px)] rounded-2xl border p-3.5 shadow-2xl ${
        ambActive || accActive ? 'bottom-16' : 'bottom-16 md:bottom-4'
      } ${
        isDay ? 'ref-glass-day' : 'ref-glass-night'
      }`}
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-2 pb-2 border-b border-current/10">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-[9.5px] font-mono uppercase opacity-70">
            <MapPin className="w-3 h-3 text-sky-400 shrink-0" />
            <span>{selected.category}</span>
            <span>·</span>
            <span className="truncate">{selected.district}</span>
          </div>
          <h3 className="text-[13.5px] font-bold leading-snug truncate mt-0.5">{selected.name}</h3>
        </div>
        <button
          type="button"
          onClick={() => setSelected(null)}
          aria-label="Close place details"
          className="w-6 h-6 rounded-full hover:bg-white/15 flex items-center justify-center shrink-0"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Nearby Signals & Road Congestion */}
      <div className="mt-2.5 space-y-1.5">
        <div className="flex items-center gap-1 text-[9.5px] font-mono font-bold uppercase opacity-70">
          <TrafficCone className="w-3 h-3 text-emerald-500" />
          <span>Nearby Signals &amp; Road Congestion (Simulation)</span>
        </div>
        {nearestTwo.map(({ id, dist }) => {
          const j = junctions[id];
          const cong = j?.congestion ?? 'low';
          return (
            <div
              key={id}
              className={`rounded-xl px-2.5 py-1.5 flex items-center justify-between gap-2 text-[10.5px] ${
                isDay ? 'ref-card-day' : 'ref-card-night'
              }`}
            >
              <div className="min-w-0">
                <div className="font-semibold truncate">
                  {id} · {JUNCTION_NAMES[id].name}
                  <span className="opacity-60 font-mono text-[9px] ml-1.5">{Math.round(dist)}m</span>
                </div>
                <div className="flex items-center gap-2 font-mono text-[9px] mt-0.5">
                  <span className="inline-flex items-center gap-1">
                    <span className={`w-1.5 h-1.5 rounded-full ${colorDot(j?.nsState)}`} />
                    NS {j?.nsState?.toUpperCase() ?? 'RED'} ({j?.queueNS ?? 0})
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className={`w-1.5 h-1.5 rounded-full ${colorDot(j?.ewState)}`} />
                    EW {j?.ewState?.toUpperCase() ?? 'GREEN'} ({j?.queueEW ?? 0})
                  </span>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <span className={`px-1.5 py-0.5 rounded-full border font-mono text-[8.5px] font-bold uppercase ${congBadge(cong)}`}>
                  {cong === 'moderate' ? 'MOD' : cong}
                </span>
                <span className="font-mono text-[11px] font-bold w-6 text-right">{j?.countdown ?? 0}s</span>
              </div>
            </div>
          );
        })}
      </div>

      {/* Nearest CCTV Action */}
      <div className="mt-2.5 pt-2 border-t border-current/10 flex items-center justify-between gap-2">
        <div className="min-w-0 text-[10px]">
          <div className="opacity-65 font-mono uppercase text-[8.5px]">Nearest CCTV Feed</div>
          <div className="font-semibold truncate">
            {nearestCam.camId} · {nearestCam.fullName}
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            closeAllPanels('cctv');
            setSelectedZone(nearestZoneKey);
            setLeftPanelOpen(true);
            setCctvExpanded(true);
          }}
          className="px-3 py-1 rounded-full bg-[#2563eb] hover:bg-blue-700 text-white text-[10px] font-semibold flex items-center gap-1.5 shrink-0 transition"
        >
          <Camera className="w-3 h-3" />
          Open CCTV
        </button>
      </div>
    </div>
  );
};
