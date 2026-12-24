import React from 'react';
import * as THREE from 'three';
import { VehicleCategory } from '../../sim/traffic/TrafficTypes';
import { Vehicle } from './Vehicle';

export interface VehicleLightRefs {
  brakeLeft: THREE.Mesh | null;
  brakeRight: THREE.Mesh | null;
  blinkerLeft: THREE.Mesh | null;
  blinkerRight: THREE.Mesh | null;
  headLeft: THREE.Mesh | null;
  headRight: THREE.Mesh | null;
  headBeam?: THREE.Mesh | null;
  emergencyBarA: THREE.Mesh | null;
  emergencyBarB: THREE.Mesh | null;
}

interface ProceduralVehicleProps {
  category: VehicleCategory;
  color: string;
  onLightsRef?: (refs: VehicleLightRefs) => void;
}

/**
 * Unified Dispatcher for all 14 Reference-Matched Stylized 3D Vehicles (+Z = forward).
 * Routes every category cleanly to the shared-geometry <Vehicle /> component.
 */
export const ProceduralVehicleModel: React.FC<ProceduralVehicleProps> = ({
  category,
  color,
  onLightsRef,
}) => {
  return (
    <Vehicle
      type={category}
      colour={color}
      onLightsRef={onLightsRef}
      showShadow
    />
  );
};
