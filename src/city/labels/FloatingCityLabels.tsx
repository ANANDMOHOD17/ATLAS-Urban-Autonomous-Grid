import React from 'react';
import { Html } from '@react-three/drei';
import { useAtlasStore } from '../../store/atlasStore';
import { useTrafficStore } from '../../store/trafficStore';
import { useEventStore } from '../../store/eventStore';
import { JunctionId } from '../../sim/traffic/TrafficTypes';

/**
 * Floating 3D Badges matching Reference exactly:
 * - J1–J4 live signal countdowns (`J1 · 9s`)
 * - Zone labels (`ZONE A · DOWNTOWN`..`ZONE D · MEDICAL`)
 * - Landmarks (`ATLAS GENERAL HOSPITAL`, `RAILWAY STATION`, `BUS TERMINAL`)
 * - Dynamic alerts (`ROADWORK · LANE CLOSED`, `ZONE A GRID SURGE · ISOLATED < 10ms`)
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

  if (!show3DTags || introActive || teaserActive || tourActive) return null;

  const jItems: { id: JunctionId; pos: [number, number, number] }[] = [
    { id: 'J1', pos: [64, 15, -64] },
    { id: 'J2', pos: [-64, 15, -64] },
    { id: 'J3', pos: [64, 15, 64] },
    { id: 'J4', pos: [-64, 15, 64] },
  ];

  return (
    <group name="floating-city-labels">
      {/* Live Junction Countdown Pills */}
      {jItems.map(({ id, pos }) => {
        const j = junctions[id];
        const cd = j?.countdown ?? 9;
        const isGreen = j?.ewState === 'green' || j?.nsState === 'green';
        return (
          <Html key={id} position={pos} center occlude={false}>
            <div className="pointer-events-none whitespace-nowrap px-2.5 py-0.5 rounded-full bg-slate-950/82 backdrop-blur-sm border border-white/15 text-[10.5px] font-mono font-bold text-white flex items-center gap-1.5 shadow-lg">
              <span
                className="w-2 h-2 rounded-full"
                style={{ backgroundColor: isGreen ? '#10b981' : '#ef4444' }}
              />
              <span>
                {id} · {cd}s
              </span>
            </div>
          </Html>
        );
      })}

      {/* Zone Badges */}
      {[
        { id: 'za', text: 'ZONE A · DOWNTOWN', pos: [92, 42, -90] as [number, number, number], dot: '#3b82f6' },
        { id: 'zb', text: 'ZONE B · GREENVIEW', pos: [-84, 24, -84] as [number, number, number], dot: '#10b981' },
        { id: 'zc', text: 'ZONE C · TECH HUB', pos: [88, 22, 92] as [number, number, number], dot: '#f59e0b' },
        { id: 'zd', text: 'ZONE D · MEDICAL', pos: [-88, 20, 92] as [number, number, number], dot: '#ef4444' },
      ].map((z) => (
        <Html key={z.id} position={z.pos} center occlude={false}>
          <div className="pointer-events-none whitespace-nowrap px-2.5 py-0.5 rounded-full bg-slate-950/76 border border-white/15 text-[9px] font-mono font-semibold tracking-wider text-white/95 flex items-center gap-1.5 shadow">
            <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: z.dot }} />
            <span>{z.text}</span>
          </div>
        </Html>
      ))}

      {/* Landmark Tags */}
      <Html position={[-96, 33, 32]} center occlude={false}>
        <div className="pointer-events-none whitespace-nowrap px-2.5 py-0.5 rounded-full bg-slate-950/80 border border-red-400/40 text-[9px] font-mono font-bold text-white flex items-center gap-1 shadow">
          <span className="text-red-400">+</span>
          <span>ATLAS GENERAL HOSPITAL</span>
        </div>
      </Html>
      <Html position={[0, 21, 148]} center occlude={false}>
        <div className="pointer-events-none whitespace-nowrap px-2.5 py-0.5 rounded-full bg-slate-950/76 border border-white/15 text-[9px] font-mono font-semibold text-white shadow">
          RAILWAY STATION
        </div>
      </Html>
      <Html position={[-32, 11, 112.5]} center occlude={false}>
        <div className="pointer-events-none whitespace-nowrap px-2.5 py-0.5 rounded-full bg-slate-950/76 border border-white/15 text-[9px] font-mono font-semibold text-amber-200 flex items-center gap-1 shadow">
          <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
          <span>BUS TERMINAL</span>
        </div>
      </Html>

      {/* Active Roadwork Badges */}
      {(['A', 'B', 'C'] as const).map((zk) => {
        const rw = roadworks[zk];
        if (!rw.active) return null;
        return (
          <Html key={`rw-${zk}`} position={[rw.position[0], 9.5, rw.position[2]]} center occlude={false}>
            <div className="pointer-events-none whitespace-nowrap px-2.5 py-0.5 rounded-full bg-slate-950/88 border border-amber-400/70 text-[9.5px] font-mono font-bold text-amber-300 flex items-center gap-1.5 shadow-lg">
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

      {/* Accident Site Badge */}
      {accident.active && (
        <Html position={[64, 19, 64]} center occlude={false}>
          <div className="pointer-events-none whitespace-nowrap px-2.5 py-0.5 rounded-full bg-red-950/90 border border-red-400 text-[9.5px] font-mono font-bold text-red-200 shadow-lg">
            ACCIDENT SITE • WRONG-WAY CRASH
          </div>
        </Html>
      )}
    </group>
  );
};
