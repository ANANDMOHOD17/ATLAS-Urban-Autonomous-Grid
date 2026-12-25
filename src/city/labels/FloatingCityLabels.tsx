import React from 'react';
import { Html } from '@react-three/drei';
import { useAtlasStore } from '../../store/atlasStore';
import { useTrafficStore } from '../../store/trafficStore';
import { useEventStore } from '../../store/eventStore';
import { JunctionId } from '../../sim/traffic/TrafficTypes';
import { ZONE_DEFAULT_LOCATIONS } from '../../sim/accident/roadGraph';

/**
 * Floating 3D Badges (all clickable to focus camera + show nearby signals, congestion & CCTV!):
 * - J1–J4 live signal countdowns (`J1 · 9s`)
 * - Zone labels (`ZONE A · DOWNTOWN`..`ZONE D · MEDICAL`)
 * - Landmarks (`ATLAS GENERAL HOSPITAL`, `GREENVIEW PARK`, `RAILWAY STATION`, `BUS TERMINAL`)
 * - Dynamic alerts (`ROADWORK · LANE CLOSED`, `ZONE A GRID SURGE`, `ACCIDENT SITE` anchored to actual junction!)
 */
export const FloatingCityLabels: React.FC = () => {
  const show3DTags = useAtlasStore((s) => s.show3DTags);
  const introActive = useAtlasStore((s) => s.introActive);
  const teaserActive = useAtlasStore((s) => s.teaserActive);
  const tourActive = useAtlasStore((s) => s.tourActive);

  const junctions = useTrafficStore((s) => s.junctions);
  const roadworks = useEventStore((s) => s.roadworks);
  const gridSurges = useEventStore((s) => s.gridSurges);
  const accident = useEventStore((s) => s.accident);
  const setSelectedObject = useEventStore((s) => s.setSelectedObject);

  if (!show3DTags || introActive || teaserActive || tourActive) return null;

  const jItems: { id: JunctionId; name: string; district: string; pos: [number, number, number] }[] = [
    { id: 'J1', name: 'Downtown Junction', district: 'Zone A – Downtown Hub', pos: [64, 15, -64] },
    { id: 'J2', name: 'Greenview Junction', district: 'Zone B – Greenview Residential', pos: [-64, 15, -64] },
    { id: 'J3', name: 'Tech & Logistics Junction', district: 'Zone C – Tech & Logistics', pos: [64, 15, 64] },
    { id: 'J4', name: 'Medical Junction', district: 'Zone D – Medical & Civic', pos: [-64, 15, 64] },
  ];

  const selectPlace = (
    id: string,
    name: string,
    category: string,
    district: string,
    pos: [number, number, number],
    height = 14
  ) =>
    setSelectedObject({
      id,
      name,
      category,
      district,
      position: pos,
      height,
      status: 'Active (Simulation)',
      energyMw: 'N/A',
      alerts: 'None',
    });

  const accCoord = accident.location ?? ZONE_DEFAULT_LOCATIONS[accident.zone] ?? ZONE_DEFAULT_LOCATIONS.B;
  const previewCustom = !accident.active ? accident.customLocation : null;

  return (
    <group name="floating-city-labels">
      {/* Live Junction Countdown Pills (clickable!) */}
      {jItems.map(({ id, name, district, pos }) => {
        const j = junctions[id];
        const cd = j?.countdown ?? 9;
        const isGreen = j?.ewState === 'green' || j?.nsState === 'green';
        const isYellow = j?.ewState === 'yellow' || j?.nsState === 'yellow';
        return (
          <Html key={id} position={pos} center occlude={false}>
            <button
              type="button"
              onClick={() => selectPlace(`junc-${id}`, `${id} · ${name}`, 'JUNCTION', district, [pos[0], 4, pos[2]], 10)}
              className="pointer-events-auto cursor-pointer whitespace-nowrap px-2.5 py-0.5 rounded-full bg-slate-950/90 hover:bg-slate-900 backdrop-blur-sm border border-white/20 hover:border-sky-400/60 text-[10.5px] font-mono font-bold text-white flex items-center gap-1.5 shadow-lg transition"
            >
              <span
                className="w-2 h-2 rounded-full"
                style={{ backgroundColor: isGreen ? '#10b981' : isYellow ? '#f59e0b' : '#ef4444' }}
              />
              <span>
                {id} · {cd}s
              </span>
            </button>
          </Html>
        );
      })}

      {/* Zone Badges */}
      {[
        { id: 'za', text: 'ZONE A · DOWNTOWN', dist: 'Zone A – Downtown Hub', pos: [92, 42, -90] as [number, number, number], dot: '#3b82f6' },
        { id: 'zb', text: 'ZONE B · GREENVIEW', dist: 'Zone B – Greenview Residential', pos: [-84, 24, -84] as [number, number, number], dot: '#10b981' },
        { id: 'zc', text: 'ZONE C · TECH HUB', dist: 'Zone C – Tech & Logistics', pos: [88, 22, 92] as [number, number, number], dot: '#f59e0b' },
        { id: 'zd', text: 'ZONE D · MEDICAL', dist: 'Zone D – Medical & Civic', pos: [-88, 20, 92] as [number, number, number], dot: '#ef4444' },
      ].map((z) => (
        <Html key={z.id} position={z.pos} center occlude={false}>
          <button
            type="button"
            onClick={() => selectPlace(z.id, z.text, 'DISTRICT', z.dist, [z.pos[0], 4, z.pos[2]], 22)}
            className="pointer-events-auto cursor-pointer whitespace-nowrap px-2.5 py-0.5 rounded-full bg-slate-950/80 hover:bg-slate-900 backdrop-blur-sm border border-white/20 hover:border-sky-400/50 text-[9px] font-mono font-semibold tracking-wider text-white flex items-center gap-1.5 shadow transition"
          >
            <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: z.dot }} />
            <span>{z.text}</span>
          </button>
        </Html>
      ))}

      {/* Clickable Landmark Tags (Hospital, Greenview Park, Railway Station, Bus Terminal) */}
      <Html position={[-96, 33, 32]} center occlude={false}>
        <button
          type="button"
          onClick={() => selectPlace('landmark-hospital', 'ATLAS General Hospital', 'HOSPITAL', 'Zone D – Medical & Civic', [-96, 4, 32], 26)}
          className="pointer-events-auto cursor-pointer whitespace-nowrap px-2.5 py-0.5 rounded-full bg-slate-950/80 hover:bg-slate-900 border border-red-400/40 hover:border-red-300 text-[9px] font-mono font-bold text-white flex items-center gap-1 shadow transition"
        >
          <span className="text-red-400">+</span>
          <span>ATLAS GENERAL HOSPITAL</span>
        </button>
      </Html>
      <Html position={[-32, 9.5, -34]} center occlude={false}>
        <button
          type="button"
          onClick={() => selectPlace('landmark-park', 'Greenview Central Park', 'PARK', 'Zone B – Greenview Residential', [-32, 2.5, -34], 12)}
          className="pointer-events-auto cursor-pointer whitespace-nowrap px-2.5 py-0.5 rounded-full bg-slate-950/80 hover:bg-slate-900 border border-emerald-400/40 hover:border-emerald-300 text-[9px] font-mono font-semibold text-emerald-200 flex items-center gap-1 shadow transition"
        >
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
          <span>GREENVIEW PARK</span>
        </button>
      </Html>
      <Html position={[0, 18.8, 148]} center occlude={false}>
        <button
          type="button"
          onClick={() => selectPlace('landmark-station', 'Central Railway Station', 'TRANSIT', 'South Corridor', [0, 4, 159], 16)}
          className="pointer-events-auto cursor-pointer whitespace-nowrap px-2.5 py-0.5 rounded-full bg-slate-950/80 hover:bg-slate-900 backdrop-blur-sm border border-white/20 hover:border-sky-400/50 text-[9px] font-mono font-semibold text-white shadow transition"
        >
          RAILWAY STATION
        </button>
      </Html>
      <Html position={[-32, 11, 112.5]} center occlude={false}>
        <button
          type="button"
          onClick={() => selectPlace('landmark-bus', 'Metro Bus Terminal', 'TRANSIT', 'Zone D – Medical & Civic', [-32, 4, 112.5], 10)}
          className="pointer-events-auto cursor-pointer whitespace-nowrap px-2.5 py-0.5 rounded-full bg-slate-950/80 hover:bg-slate-900 backdrop-blur-sm border border-white/20 hover:border-amber-300/60 text-[9px] font-mono font-semibold text-amber-200 flex items-center gap-1 shadow transition"
        >
          <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
          <span>BUS TERMINAL</span>
        </button>
      </Html>

      {/* Active Roadwork Badges */}
      {(['A', 'B', 'C'] as const).map((zk) => {
        const rw = roadworks[zk];
        if (!rw.active) return null;
        return (
          <Html key={`rw-${zk}`} position={[rw.position[0], 9.5, rw.position[2]]} center occlude={false}>
            <div className="pointer-events-none whitespace-nowrap px-2.5 py-0.5 rounded-full bg-slate-950/90 backdrop-blur-sm border border-amber-400/70 text-[9.5px] font-mono font-bold text-amber-300 flex items-center gap-1.5 shadow-lg">
              <span className="w-2 h-2 rounded-full bg-amber-400" />
              <span>ROADWORK · LANE CLOSED</span>
            </div>
          </Html>
        );
      })}

      {/* Active Grid Surge Banner */}
      {(['A', 'B', 'C', 'D'] as const).map((zk) => {
        if (!gridSurges[zk]) return null;
        const pos: [number, number, number] =
          zk === 'A' ? [64, 52, -64] : zk === 'B' ? [-64, 28, -64] : zk === 'C' ? [64, 28, 64] : [-64, 28, 64];
        return (
          <Html key={`surge-${zk}`} position={pos} center occlude={false}>
            <div className="pointer-events-none whitespace-nowrap px-3 py-1 rounded-full bg-red-950/90 border border-red-400 text-[9.5px] font-mono font-bold text-red-100 flex items-center gap-1.5 shadow-xl">
              <span className="w-2 h-2 rounded-full bg-red-500 animate-pulse" />
              <span>ZONE {zk} GRID SURGE · ISOLATED &lt; 10ms</span>
            </div>
          </Html>
        );
      })}

      {/* Pre-Start Custom Clicked Road Point Pin */}
      {previewCustom && (
        <Html position={[previewCustom.x, 4.5, previewCustom.z]} center occlude={false}>
          <div className="pointer-events-none whitespace-nowrap px-2.5 py-0.5 rounded-full bg-amber-950/90 border border-amber-400 text-[9px] font-mono font-bold text-amber-200 flex items-center gap-1.5 shadow-lg">
            <span className="w-2 h-2 rounded-full bg-amber-400 animate-pulse" />
            <span>CRASH TARGET · {previewCustom.label}</span>
          </div>
        </Html>
      )}

      {/* Accident Site Badge (anchored dynamically to the EXACT crash point!) */}
      {accident.active && (
        <Html position={[accCoord.x, 19, accCoord.z]} center occlude={false}>
          <div className="pointer-events-none whitespace-nowrap px-2.5 py-0.5 rounded-full bg-red-950/90 border border-red-400 text-[9.5px] font-mono font-bold text-red-200 shadow-lg flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-red-500 animate-pulse" />
            <span>
              ACCIDENT ({accident.zone} · {accident.junctionId}) • {accident.collisionType === 'head-on' ? 'HEAD-ON' : 'SIDE IMPACT'}
            </span>
          </div>
        </Html>
      )}
    </group>
  );
};
