import { create } from 'zustand';
import {
  CongestionLevel,
  EmergencyCategory,
  JunctionId,
  JunctionTelemetry,
  SignalAxis,
  SignalMode,
  TrafficDensityLevel,
  TrainStatus,
  VehicleCategory,
  ZoneTrafficStats,
} from '../sim/traffic/TrafficTypes';

export interface TrafficState {
  // User controls
  densityLevel: TrafficDensityLevel;
  signalMode: SignalMode;
  fixedGreenDuration: number; // 15..60 seconds
  showTrafficOverlay: boolean;
  flyoverDebug: boolean;
  flyoverStats: {
    count: number;
    cap: number;
    avgSpeedKmh: number;
    stoppedCount: number;
    respawnCount: number;
  };
  manualForceRequest: { junctionId: JunctionId; axis: SignalAxis; seq: number } | null;
  emergencyDispatch: { category: EmergencyCategory; seq: number } | null;
  activeEmergencyLabel: string | null;

  // Live simulation snapshot (throttled updates for Step 3 UI & Step 4 preparation!)
  totalActiveVehicles: number;
  averageSpeedKmh: number;
  totalQueuedVehicles: number;
  overallCongestion: CongestionLevel;
  countsByCategory: Record<VehicleCategory, number>;
  junctions: Record<JunctionId, JunctionTelemetry>;
  zones: ZoneTrafficStats[];
  emergencyActiveCount: number;
  pedestrianCount: number;
  trainStatus: TrainStatus;
  activeSignalCount: number;

  // Actions
  setDensityLevel: (level: TrafficDensityLevel) => void;
  stepDensity: (delta: 1 | -1) => void;
  setSignalMode: (mode: SignalMode) => void;
  setFixedGreenDuration: (sec: number) => void;
  toggleTrafficOverlay: () => void;
  toggleFlyoverDebug: () => void;
  setFlyoverStats: (stats: {
    count: number;
    cap: number;
    avgSpeedKmh: number;
    stoppedCount: number;
    respawnCount: number;
  }) => void;
  requestForceGreen: (junctionId: JunctionId, axis: SignalAxis) => void;
  clearForceRequest: () => void;
  activateEmergency: (category: EmergencyCategory) => void;
  setActiveEmergencyLabel: (label: string | null) => void;
  setTrainStatus: (status: TrainStatus) => void;
  setPedestrianCount: (count: number) => void;
  publishTelemetry: (snapshot: {
    totalActiveVehicles: number;
    averageSpeedKmh: number;
    totalQueuedVehicles: number;
    overallCongestion: CongestionLevel;
    countsByCategory: Record<VehicleCategory, number>;
    junctions: Record<JunctionId, JunctionTelemetry>;
    zones: ZoneTrafficStats[];
    emergencyActiveCount: number;
  }) => void;
}

const DEFAULT_COUNTS: Record<VehicleCategory, number> = {
  sedan: 0,
  suv: 0,
  hatchback: 0,
  taxi: 0,
  motorbike: 0,
  van: 0,
  truck: 0,
  bus: 0,
  ambulance: 0,
  police: 0,
  fire: 0,
};

function makeDefaultJunction(id: JunctionId, label: string): JunctionTelemetry {
  return {
    id,
    label,
    phase: id === 'J1' || id === 'J3' ? 'NS_GREEN' : 'EW_GREEN',
    nsState: id === 'J1' || id === 'J3' ? 'green' : 'red',
    ewState: id === 'J1' || id === 'J3' ? 'red' : 'green',
    pedWalkNS: id === 'J1' || id === 'J3',
    pedWalkEW: id === 'J2' || id === 'J4',
    countdown: 22,
    queueNS: 0,
    queueEW: 0,
    adaptiveGreenNS: 22,
    adaptiveGreenEW: 22,
    congestion: 'low',
    manualOverrideActive: false,
    priorityActive: false,
  };
}

const DENSITY_ORDER: TrafficDensityLevel[] = ['low', 'normal', 'rush'];

export const useTrafficStore = create<TrafficState>((set) => ({
  densityLevel: 'normal',
  signalMode: 'adaptive',
  fixedGreenDuration: 22,
  showTrafficOverlay: true,
  flyoverDebug: false,
  flyoverStats: { count: 0, cap: 12, avgSpeedKmh: 0, stoppedCount: 0, respawnCount: 0 },
  manualForceRequest: null,
  emergencyDispatch: null,
  activeEmergencyLabel: null,

  totalActiveVehicles: 0,
  averageSpeedKmh: 0,
  totalQueuedVehicles: 0,
  overallCongestion: 'low',
  countsByCategory: DEFAULT_COUNTS,
  junctions: {
    J1: makeDefaultJunction('J1', 'Downtown Hub'),
    J2: makeDefaultJunction('J2', 'Greenview'),
    J3: makeDefaultJunction('J3', 'Tech & Logistics'),
    J4: makeDefaultJunction('J4', 'Medical & Civic'),
  },
  zones: [
    { zoneId: 'J1', label: 'Zone A · Downtown', activeCount: 0, avgWaitSec: 0, congestion: 'low' },
    { zoneId: 'J2', label: 'Zone B · Greenview', activeCount: 0, avgWaitSec: 0, congestion: 'low' },
    { zoneId: 'J3', label: 'Zone C · Tech/Log', activeCount: 0, avgWaitSec: 0, congestion: 'low' },
    { zoneId: 'J4', label: 'Zone D · Medical', activeCount: 0, avgWaitSec: 0, congestion: 'low' },
  ],
  emergencyActiveCount: 0,
  pedestrianCount: 0,
  trainStatus: 'Boarding',
  activeSignalCount: 4,

  setDensityLevel: (level) => set({ densityLevel: level }),
  stepDensity: (delta) =>
    set((s) => {
      const idx = DENSITY_ORDER.indexOf(s.densityLevel);
      const next = Math.max(0, Math.min(DENSITY_ORDER.length - 1, idx + delta));
      return { densityLevel: DENSITY_ORDER[next] };
    }),
  setSignalMode: (mode) => set({ signalMode: mode }),
  setFixedGreenDuration: (sec) => set({ fixedGreenDuration: Math.max(15, Math.min(60, Math.round(sec))) }),
  toggleTrafficOverlay: () => set((s) => ({ showTrafficOverlay: !s.showTrafficOverlay })),
  toggleFlyoverDebug: () => set((s) => ({ flyoverDebug: !s.flyoverDebug })),
  setFlyoverStats: (flyoverStats) => set({ flyoverStats }),
  requestForceGreen: (junctionId, axis) =>
    set((s) => ({
      manualForceRequest: {
        junctionId,
        axis,
        seq: (s.manualForceRequest?.seq ?? 0) + 1,
      },
    })),
  clearForceRequest: () => set({ manualForceRequest: null }),
  activateEmergency: (category) =>
    set((s) => ({
      emergencyDispatch: {
        category,
        seq: (s.emergencyDispatch?.seq ?? 0) + 1,
      },
      activeEmergencyLabel: `${category.toUpperCase()} DISPATCHED (SIM)`,
    })),
  setActiveEmergencyLabel: (label) => set({ activeEmergencyLabel: label }),
  setTrainStatus: (status) => set({ trainStatus: status }),
  setPedestrianCount: (count) => set({ pedestrianCount: count }),
  publishTelemetry: (snapshot) => set(snapshot),
}));
