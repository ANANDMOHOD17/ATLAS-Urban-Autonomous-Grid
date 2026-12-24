import { create } from 'zustand';
import { JunctionId } from '../sim/traffic/TrafficTypes';
import { ZoneKey } from './atlasStore';

export type EventType = 'ambulance' | 'accident' | 'grid-surge' | 'roadwork' | 'scenario';
export type EventSeverity = 'low' | 'medium' | 'high' | 'critical';
export type EventStatus = 'active' | 'completed' | 'cancelled';

export interface CityEventRecord {
  id: string;
  type: EventType;
  zone: string;
  location: string;
  severity: EventSeverity;
  status: EventStatus;
  startTime: string;
  description: string;
  actionTaken: string;
}

export interface SelectedCityObject {
  id: string;
  name: string;
  category: string;
  district: string;
  position: [number, number, number];
  height?: number;
  floors?: number;
  status: string;
  energyMw: string;
  alerts: string;
}

export interface AdvancedLayers {
  buildings: boolean;
  roads: boolean;
  vehicles: boolean;
  pedestrians: boolean;
  parks: boolean;
  infrastructure: boolean;
  buildingLabels: boolean;
  trafficHeatmap: boolean;
  envHeatmap: boolean;
  energyHeatmap: boolean;
  trafficSignals: boolean;
  cctvIndicators: boolean;
  emergencyVehicles: boolean;
  roadworkLayer: boolean;
  districtLabels: boolean;
}

export interface AmbulanceState {
  active: boolean;
  sourceZone: ZoneKey;
  progress: number; // 0..1
  etaSeconds: number;
  speed: number;
  followCamera: boolean;
  statusText: string;
  priorityJunctions: JunctionId[];
}

export interface AccidentState {
  active: boolean;
  junctionId: JunctionId;
  blockedLaneLabel: string;
}

export interface RoadworkCardState {
  zone: 'A' | 'B' | 'C';
  roadLabel: string;
  description: string;
  etaFinish: string;
  delayEstimate: string;
  active: boolean;
  position: [number, number, number];
  rotY: number;
}

interface EventStoreState {
  selectedObject: SelectedCityObject | null;
  hoveredBuildingName: string | null;
  highlightedDistrict: ZoneKey | null;
  advancedLayers: AdvancedLayers;

  ambulance: AmbulanceState;
  accident: AccidentState;
  gridSurges: Record<ZoneKey, boolean>;
  roadworks: Record<'A' | 'B' | 'C', RoadworkCardState>;
  eventLog: CityEventRecord[];
  eventCounter: number;

  // Selection & layer actions
  setSelectedObject: (obj: SelectedCityObject | null) => void;
  setHoveredBuildingName: (name: string | null) => void;
  setHighlightedDistrict: (zone: ZoneKey | null) => void;
  toggleAdvancedLayer: (key: keyof AdvancedLayers) => void;

  // Emergency & Scenario Actions
  dispatchAmbulance: (sourceZone: ZoneKey) => void;
  updateAmbulanceProgress: (progress: number, etaSeconds: number, statusText?: string) => void;
  completeAmbulance: () => void;
  cancelAmbulance: () => void;
  toggleFollowAmbulance: () => void;

  triggerAccident: (junctionId: JunctionId) => void;
  clearAccident: () => void;

  toggleGridSurge: (zone: ZoneKey) => void;
  clearGridSurge: (zone: ZoneKey) => void;

  deployRoadwork: (zone: 'A' | 'B' | 'C') => void;
  clearRoadwork: (zone: 'A' | 'B' | 'C') => void;

  // Multi-event helper & Idempotent Reset All
  logEvent: (type: EventType, zone: string, location: string, severity: EventSeverity, description: string, actionTaken: string, status?: EventStatus) => void;
  resetAllEvents: () => void;
}

const DEFAULT_ROADWORKS: Record<'A' | 'B' | 'C', RoadworkCardState> = {
  A: {
    zone: 'A',
    roadLabel: 'Downtown Ave · Northbound Lane (J1)',
    description: 'Fiber utility conduit upgrade & smart sensor resurfacing.',
    etaFinish: '~45 min (sim)',
    delayEstimate: '+4 min avg',
    active: false,
    position: [67.2, 0.04, -34],
    rotY: 0,
  },
  B: {
    zone: 'B',
    roadLabel: 'North Grand Blvd · Westbound Lane (J2)',
    description: 'Stormwater grate reinforcement & crosswalk beacon install.',
    etaFinish: '~30 min (sim)',
    delayEstimate: '+2 min avg',
    active: false,
    position: [-34, 0.04, -67.2],
    rotY: Math.PI / 2,
  },
  C: {
    zone: 'C',
    roadLabel: 'Tech Corridor Ave · Eastbound Left Lane (J3 → Mid South)',
    description: 'Subsurface trenching for Zone C Tech Corridor microgrid and redundant 10Gbps V2X backhaul.',
    etaFinish: '4h 20m',
    delayEstimate: '+3.1 min',
    active: true,
    position: [34, 0.04, 67.2],
    rotY: Math.PI / 2,
  },
};

const SOURCE_PRIORITY_JUNCTIONS: Record<ZoneKey, JunctionId[]> = {
  A: ['J1', 'J2', 'J4'],
  B: ['J2', 'J4'],
  C: ['J3', 'J4'],
  D: ['J4'],
};

function nowStamp(): string {
  return new Date().toLocaleTimeString([], { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

export const useEventStore = create<EventStoreState>((set, get) => ({
  selectedObject: null,
  hoveredBuildingName: null,
  highlightedDistrict: null,
  advancedLayers: {
    buildings: true,
    roads: true,
    vehicles: true,
    pedestrians: true,
    parks: true,
    infrastructure: true,
    buildingLabels: true,
    trafficHeatmap: true,
    envHeatmap: false,
    energyHeatmap: false,
    trafficSignals: true,
    cctvIndicators: true,
    emergencyVehicles: true,
    roadworkLayer: true,
    districtLabels: true,
  },

  ambulance: {
    active: false,
    sourceZone: 'A',
    progress: 0,
    etaSeconds: 0,
    speed: 17.5,
    followCamera: false,
    statusText: 'Standby',
    priorityJunctions: [],
  },
  accident: {
    active: false,
    junctionId: 'J3',
    blockedLaneLabel: 'J3 Eastbound Approach',
  },
  gridSurges: { A: false, B: false, C: false, D: false },
  roadworks: DEFAULT_ROADWORKS,
  eventLog: [],
  eventCounter: 1,

  setSelectedObject: (obj) => set({ selectedObject: obj }),
  setHoveredBuildingName: (name) => set({ hoveredBuildingName: name }),
  setHighlightedDistrict: (zone) => set({ highlightedDistrict: zone }),
  toggleAdvancedLayer: (key) =>
    set((s) => ({
      advancedLayers: { ...s.advancedLayers, [key]: !s.advancedLayers[key] },
    })),

  logEvent: (type, zone, location, severity, description, actionTaken, status = 'active') =>
    set((s) => {
      const id = `EVT-${String(s.eventCounter).padStart(3, '0')}`;
      return {
        eventCounter: s.eventCounter + 1,
        eventLog: [
          {
            id,
            type,
            zone,
            location,
            severity,
            status,
            startTime: nowStamp(),
            description,
            actionTaken,
          },
          ...s.eventLog.slice(0, 39),
        ],
      };
    }),

  dispatchAmbulance: (sourceZone) => {
    const jList = SOURCE_PRIORITY_JUNCTIONS[sourceZone];
    set({
      ambulance: {
        active: true,
        sourceZone,
        progress: 0,
        etaSeconds: sourceZone === 'D' ? 8 : sourceZone === 'A' ? 24 : 16,
        speed: 17.5,
        followCamera: false,
        statusText: `En route from Zone ${sourceZone} → Hospital`,
        priorityJunctions: jList,
      },
    });
    get().logEvent(
      'ambulance',
      `Zone ${sourceZone}`,
      jList.join(' → '),
      'critical',
      `Simulated emergency ambulance dispatched from Zone ${sourceZone} to ATLAS Main Hospital.`,
      `Safe Green Wave priority queued on ${jList.join(', ')}`
    );
  },

  updateAmbulanceProgress: (progress, etaSeconds, statusText) =>
    set((s) => ({
      ambulance: {
        ...s.ambulance,
        progress,
        etaSeconds,
        statusText: statusText ?? s.ambulance.statusText,
      },
    })),

  completeAmbulance: () => {
    const { ambulance } = get();
    if (!ambulance.active) return;
    set({
      ambulance: {
        ...ambulance,
        active: false,
        progress: 1,
        etaSeconds: 0,
        followCamera: false,
        statusText: 'Arrived at Hospital',
        priorityJunctions: [],
      },
    });
    get().logEvent(
      'ambulance',
      'Zone D',
      'ATLAS Main Hospital',
      'low',
      'Ambulance arrived safely at Emergency Drop-Off Canopy.',
      'Green Wave priority released; normal signal schedules restored.',
      'completed'
    );
  },

  cancelAmbulance: () => {
    const { ambulance } = get();
    if (!ambulance.active) return;
    set({
      ambulance: {
        ...ambulance,
        active: false,
        progress: 0,
        etaSeconds: 0,
        followCamera: false,
        statusText: 'Cancelled',
        priorityJunctions: [],
      },
    });
    get().logEvent(
      'ambulance',
      `Zone ${ambulance.sourceZone}`,
      'Hospital Route',
      'low',
      'Emergency ambulance dispatch cancelled by operator.',
      'Route overlay cleared and signal priorities released.',
      'cancelled'
    );
  },

  toggleFollowAmbulance: () =>
    set((s) => ({
      ambulance: { ...s.ambulance, followCamera: s.ambulance.active ? !s.ambulance.followCamera : false },
    })),

  triggerAccident: (junctionId) => {
    const label = `${junctionId} Approach Lane`;
    set({ accident: { active: true, junctionId, blockedLaneLabel: label } });
    get().logEvent(
      'accident',
      junctionId,
      label,
      'critical',
      `Controlled simulated collision near ${junctionId}; lane blocked with smoke & hazard lights.`,
      'Traffic detour warning issued; emergency response units alerted.'
    );
  },

  clearAccident: () => {
    const { accident } = get();
    if (!accident.active) return;
    set({ accident: { ...accident, active: false } });
    get().logEvent(
      'accident',
      accident.junctionId,
      accident.blockedLaneLabel,
      'low',
      `Simulated accident cleared at ${accident.junctionId}.`,
      'Blocked lane reopened; smoke and warning markers removed.',
      'completed'
    );
  },

  toggleGridSurge: (zone) => {
    const cur = get().gridSurges[zone];
    if (cur) {
      get().clearGridSurge(zone);
      return;
    }
    set((s) => ({ gridSurges: { ...s.gridSurges, [zone]: true } }));
    get().logEvent(
      'grid-surge',
      `Zone ${zone}`,
      'Distribution Substation',
      'high',
      `Simulated power surge detected in Zone ${zone}; non-critical decorative lighting dimmed.`,
      'Load shedding active; Hospital & Traffic Signals strictly protected.'
    );
  },

  clearGridSurge: (zone) => {
    if (!get().gridSurges[zone]) return;
    set((s) => ({ gridSurges: { ...s.gridSurges, [zone]: false } }));
    get().logEvent(
      'grid-surge',
      `Zone ${zone}`,
      'Distribution Substation',
      'low',
      `Grid surge resolved in Zone ${zone}; non-critical loads gradually restored.`,
      'Normal grid load balanced.',
      'completed'
    );
  },

  deployRoadwork: (zone) => {
    const cur = get().roadworks[zone];
    if (cur.active) return;
    set((s) => ({
      roadworks: {
        ...s.roadworks,
        [zone]: { ...cur, active: true },
      },
    }));
    get().logEvent(
      'roadwork',
      `Zone ${zone}`,
      cur.roadLabel,
      'medium',
      `Roadwork crew deployed on ${cur.roadLabel}.`,
      'Cones, barriers, flashing warning beacons & workers placed in 3D.'
    );
  },

  clearRoadwork: (zone) => {
    const cur = get().roadworks[zone];
    if (!cur.active) return;
    set((s) => ({
      roadworks: {
        ...s.roadworks,
        [zone]: { ...cur, active: false },
      },
    }));
    get().logEvent(
      'roadwork',
      `Zone ${zone}`,
      cur.roadLabel,
      'low',
      `Roadwork cleared on ${cur.roadLabel}.`,
      'Cones, barriers & workers removed; lane reopened.',
      'completed'
    );
  },

  resetAllEvents: () => {
    // Strictly idempotent: clears ONLY active Step 5 temporary events & effects, preserving Steps 1–4!
    set((s) => ({
      ambulance: {
        active: false,
        sourceZone: 'A',
        progress: 0,
        etaSeconds: 0,
        speed: 17.5,
        followCamera: false,
        statusText: 'Standby',
        priorityJunctions: [],
      },
      accident: { ...s.accident, active: false },
      gridSurges: { A: false, B: false, C: false, D: false },
      roadworks: {
        A: { ...s.roadworks.A, active: false },
        B: { ...s.roadworks.B, active: false },
        C: { ...s.roadworks.C, active: false },
      },
      highlightedDistrict: null,
      selectedObject: null,
      eventCounter: s.eventCounter + 1,
      eventLog: [
        {
          id: `EVT-${String(s.eventCounter).padStart(3, '0')}`,
          type: 'scenario',
          zone: 'Citywide',
          location: 'All Systems',
          severity: 'low',
          status: 'completed',
          startTime: nowStamp(),
          description: 'RESET ALL executed — all temporary Step 5 scenarios cleared safely.',
          actionTaken: 'Signals, lanes, power loads, routes & camera follow restored.',
        },
        ...s.eventLog.slice(0, 39),
      ],
    }));
  },
}));
