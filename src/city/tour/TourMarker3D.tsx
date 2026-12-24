import React from 'react';
import { Html } from '@react-three/drei';
import { GUIDED_TOUR_STEPS, useAtlasStore } from '../../store/atlasStore';

/**
 * 7 Numbered Glowing 3D Beacons (`01`–`07`) during Guided Tour (Reference 1:1)
 */
export const TourMarker3D: React.FC = () => {
  const tourActive = useAtlasStore((s) => s.tourActive);
  const tourStep = useAtlasStore((s) => s.tourStep);
  const setTourStep = useAtlasStore((s) => s.setTourStep);

  if (!tourActive) return null;

  return (
    <group name="tour-beacons">
      {GUIDED_TOUR_STEPS.map((st, idx) => {
        const active = idx === tourStep;
        return (
          <group key={st.code} position={st.beaconPos}>
            <Html center occlude={false}>
              <button
                onClick={() => setTourStep(idx)}
                className="pointer-events-auto px-2.5 py-1 rounded-full font-mono text-[10px] font-bold flex items-center gap-1.5 shadow-xl border transition hover:scale-110"
                style={{
                  backgroundColor: active ? st.color : 'rgba(226,232,240,0.88)',
                  color: active ? '#ffffff' : '#0f172a',
                  borderColor: active ? '#ffffff' : st.color,
                  boxShadow: active ? `0 0 18px ${st.color}` : '0 4px 12px rgba(0,0,0,0.2)',
                }}
              >
                <span
                  className="w-2 h-2 rounded-full"
                  style={{ backgroundColor: active ? '#ffffff' : st.color }}
                />
                <span>{st.code}</span>
              </button>
            </Html>
          </group>
        );
      })}
    </group>
  );
};
