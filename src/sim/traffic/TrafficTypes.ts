export type VehicleCategory =
  | 'sedan'
  | 'suv'
  | 'hatchback'
  | 'taxi'
  | 'motorbike'
  | 'van'
  | 'truck'
  | 'bus'
  | 'ambulance'
  | 'police'
  | 'fire';

export type EmergencyCategory = 'ambulance' | 'police' | 'fire';

export type JunctionId = 'J1' | 'J2' | 'J3' | 'J4';

export type SignalColor = 'green' | 'yellow' | 'red';

export type SignalAxis = 'ns' | 'ew';

export type SignalPhase =
  | 'NS_GREEN'
  | 'NS_YELLOW'
  | 'ALL_RED_TO_EW'
  | 'EW_GREEN'
  | 'EW_YELLOW'
  | 'ALL_RED_TO_NS';

export type TrafficDensityLevel = 'low' | 'normal' | 'rush';

export type SignalMode = 'adaptive' | 'fixed';

export type CongestionLevel = 'low' | 'moderate' | 'heavy';

export type TrainStatus = 'Approaching' | 'Boarding' | 'Departing' | 'En Route';

export interface JunctionTelemetry {
  id: JunctionId;
  label: string;
  phase: SignalPhase;
  nsState: SignalColor;
  ewState: SignalColor;
  pedWalkNS: boolean;
  pedWalkEW: boolean;
  countdown: number; // actual remaining seconds from simulation timer
  queueNS: number;
  queueEW: number;
  adaptiveGreenNS: number;
  adaptiveGreenEW: number;
  congestion: CongestionLevel;
  manualOverrideActive: boolean;
  priorityActive: boolean;
}

export interface ZoneTrafficStats {
  zoneId: string;
  label: string;
  activeCount: number;
  avgSpeedKmh?: number;
  avgWaitSec: number;
  congestion: CongestionLevel;
}

export interface VehicleSpec {
  category: VehicleCategory;
  length: number;
  width: number;
  maxSpeed: number; // world units / sec
  accel: number;
  decel: number;
  minGap: number; // safety headway bumper-to-bumper
}

export const VEHICLE_SPECS: Record<VehicleCategory, VehicleSpec> = {
  sedan: { category: 'sedan', length: 4.0, width: 1.82, maxSpeed: 14.5, accel: 6.2, decel: 10.5, minGap: 2.8 },
  suv: { category: 'suv', length: 4.4, width: 1.98, maxSpeed: 13.8, accel: 5.8, decel: 9.8, minGap: 3.0 },
  hatchback: { category: 'hatchback', length: 3.45, width: 1.72, maxSpeed: 14.0, accel: 6.6, decel: 11.0, minGap: 2.6 },
  taxi: { category: 'taxi', length: 4.05, width: 1.84, maxSpeed: 14.8, accel: 6.4, decel: 10.6, minGap: 2.8 },
  motorbike: { category: 'motorbike', length: 2.1, width: 0.78, maxSpeed: 16.5, accel: 8.5, decel: 12.0, minGap: 2.2 },
  van: { category: 'van', length: 4.9, width: 2.02, maxSpeed: 12.4, accel: 4.8, decel: 8.8, minGap: 3.2 },
  truck: { category: 'truck', length: 7.4, width: 2.25, maxSpeed: 10.5, accel: 3.4, decel: 7.2, minGap: 3.8 },
  bus: { category: 'bus', length: 8.2, width: 2.28, maxSpeed: 11.2, accel: 3.6, decel: 7.5, minGap: 4.0 },
  ambulance: { category: 'ambulance', length: 5.0, width: 2.06, maxSpeed: 17.5, accel: 7.8, decel: 11.5, minGap: 3.2 },
  police: { category: 'police', length: 4.2, width: 1.88, maxSpeed: 18.2, accel: 8.2, decel: 12.0, minGap: 2.8 },
  fire: { category: 'fire', length: 7.2, width: 2.32, maxSpeed: 14.8, accel: 5.2, decel: 9.0, minGap: 3.8 },
};
