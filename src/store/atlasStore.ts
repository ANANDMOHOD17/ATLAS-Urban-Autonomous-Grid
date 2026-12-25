import { create } from 'zustand';
import { CameraPresetId } from './useCityStore';
import { JunctionId } from '../sim/traffic/TrafficTypes';

export type AtlasRoleId = 'zone-a' | 'zone-b' | 'zone-c' | 'zone-d' | 'central-admin';
export type ZoneKey = 'A' | 'B' | 'C' | 'D';
export type DrawerId = 'none' | 'construction' | 'smart-grid' | 'federated';
export type MobileSheetId = 'none' | 'zone' | 'signals';
export type JunctionControlMode = 'ns' | 'ew' | 'adaptive';

export interface ZoneMetaInfo {
  key: ZoneKey;
  label: string;
  shortTitle: string;
  fullName: string;
  camId: string;
  junctionId: JunctionId;
  junctionName: string;
  edgeId: string;
  baseSavedKwh: number;
  baseGridLoadDay: number;
  baseGridLoadNight: number;
  roleId: AtlasRoleId;
  roleLabel: string;
  presetId: CameraPresetId;
}

export const ATLAS_ZONES: Record<ZoneKey, ZoneMetaInfo> = {
  A: {
    key: 'A',
    label: 'Zone A',
    shortTitle: 'Zone A · Downtown Hub',
    fullName: 'Downtown Junction · J1',
    camId: 'CAM-A01',
    junctionId: 'J1',
    junctionName: 'Downtown Junction',
    edgeId: 'EDGE-A01',
    baseSavedKwh: 142.8,
    baseGridLoadDay: 3.2,
    baseGridLoadNight: 5.2,
    roleId: 'zone-a',
    roleLabel: 'Zone A',
    presetId: 'downtown-j1',
  },
  B: {
    key: 'B',
    label: 'Zone B',
    shortTitle: 'Zone B · Greenview Residential',
    fullName: 'Greenview Junction · J2',
    camId: 'CAM-B02',
    junctionId: 'J2',
    junctionName: 'Greenview Junction',
    edgeId: 'EDGE-B02',
    baseSavedKwh: 168.4,
    baseGridLoadDay: 2.4,
    baseGridLoadNight: 4.1,
    roleId: 'zone-b',
    roleLabel: 'Zone B',
    presetId: 'greenview-park',
  },
  C: {
    key: 'C',
    label: 'Zone C',
    shortTitle: 'Zone C · Tech & Logistics',
    fullName: 'Tech & Logistics Junction · J3',
    camId: 'CAM-C03',
    junctionId: 'J3',
    junctionName: 'Tech & Logistics Junction',
    edgeId: 'EDGE-C03',
    baseSavedKwh: 131.5,
    baseGridLoadDay: 4.8,
    baseGridLoadNight: 6.4,
    roleId: 'zone-c',
    roleLabel: 'Zone C',
    presetId: 'zone-c-work',
  },
  D: {
    key: 'D',
    label: 'Zone D',
    shortTitle: 'Zone D · Medical & Civic',
    fullName: 'Medical Junction · J4',
    camId: 'CAM-D04',
    junctionId: 'J4',
    junctionName: 'Medical Junction',
    edgeId: 'EDGE-D04',
    baseSavedKwh: 156.2,
    baseGridLoadDay: 3.6,
    baseGridLoadNight: 5.0,
    roleId: 'zone-d',
    roleLabel: 'Zone D',
    presetId: 'city-overview',
  },
};

export const ROLE_ITEMS: { id: AtlasRoleId; label: string; title: string }[] = [
  { id: 'zone-a', label: 'Zone A', title: 'Authorized local view of Zone A sensors and meters.' },
  { id: 'zone-b', label: 'Zone B', title: 'Authorized local view of Zone B sensors and meters.' },
  { id: 'zone-c', label: 'Zone C', title: 'Authorized local view of Zone C sensors and meters.' },
  { id: 'zone-d', label: 'Zone D', title: 'Authorized local view of Zone D sensors and meters.' },
  {
    id: 'central-admin',
    label: 'Central Admin',
    title: 'Privacy-preserving aggregate view: raw camera feeds & meter IDs redacted on-device.',
  },
];

export interface SmartMeterRow {
  zone: ZoneKey;
  meterId: string;
  subscriber: string;
  loadKw: number;
  voltageV: number;
  status: 'NORMAL' | 'SURGE';
}

export const BASE_SMART_METERS: SmartMeterRow[] = [
  { zone: 'A', meterId: 'MTR-A-4091', subscriber: 'Tower Plaza #14 (Acct 8821-K)', loadKw: 11.2, voltageV: 230.6, status: 'NORMAL' },
  { zone: 'A', meterId: 'MTR-A-4108', subscriber: 'Commercial EV Depot (Acct 3109)', loadKw: 14.8, voltageV: 230.2, status: 'NORMAL' },
  { zone: 'B', meterId: 'MTR-B-2204', subscriber: 'Greenview Residences #08 (Acct 4412)', loadKw: 3.1, voltageV: 229.9, status: 'NORMAL' },
  { zone: 'C', meterId: 'MTR-C-7715', subscriber: 'Apex Fiber Switch (Acct 9910-T)', loadKw: 18.6, voltageV: 231.0, status: 'NORMAL' },
  { zone: 'C', meterId: 'MTR-C-7820', subscriber: 'Logistics Bay East (Acct 6640)', loadKw: 9.4, voltageV: 230.1, status: 'NORMAL' },
  { zone: 'D', meterId: 'MTR-D-5102', subscriber: 'ATLAS General Hospital (Acct 0001-M)', loadKw: 22.4, voltageV: 230.8, status: 'NORMAL' },
];

export interface ConstructionCardDef {
  zone: 'A' | 'B' | 'C';
  title: string;
  corridor: string;
  description: string;
  finish: string;
  delay: string;
  presetId: CameraPresetId;
}

export const CONSTRUCTION_CARDS: ConstructionCardDef[] = [
  {
    zone: 'C',
    title: 'Solar Microgrid & Fiber Ducting',
    corridor: 'Tech Corridor Ave · Eastbound Left Lane (J3 → Mid South)',
    description: 'Subsurface trenching for Zone C Tech Corridor microgrid and redundant 10Gbps V2X backhaul.',
    finish: '4h 20m',
    delay: '+3.1 min',
    presetId: 'zone-c-work',
  },
  {
    zone: 'B',
    title: 'Greenview Smart Median Upgrade',
    corridor: 'Greenview Ave · Northbound Left Lane (J2 → North Outer)',
    description: 'Installing inductive bicycle & EV sensors along Greenview Northbound avenue.',
    finish: '6h 15m',
    delay: '+2.4 min',
    presetId: 'greenview-park',
  },
  {
    zone: 'A',
    title: 'V2X Commercial Plaza Upgrade',
    corridor: 'Downtown Ave · Westbound Left Lane (Mid North → J1)',
    description: 'Mounting overhead millimeter-wave radar & smart utility conduits in Downtown Hub.',
    finish: '2h 50m',
    delay: '+2 min',
    presetId: 'downtown-j1',
  },
];

export interface GuidedTourStep {
  step: number;
  code: string;
  title: string;
  description: string;
  actionLabel: string;
  color: string;
  presetId: CameraPresetId;
  beaconPos: [number, number, number];
}

export const GUIDED_TOUR_STEPS: GuidedTourStep[] = [
  {
    step: 1,
    code: '01',
    title: '4-Zone Grid & Live Day/Night Sync',
    description:
      'Monitors Zones A–D, the 4-lane Express Highway, Bus Terminal, and Central Railway Station in real time, automatically syncing 3D sunlight and UI contrast to your live clock.',
    actionLabel: 'Toggle Day / Night',
    color: '#2563eb',
    presetId: 'city-overview',
    beaconPos: [-32, 16, -32],
  },
  {
    step: 2,
    code: '02',
    title: 'Roadside CCTV & Edge AI Vision',
    description:
      'Roadside CCTV poles run computer-vision vehicle detection locally in edge RAM across all 4 zones, counting left-hand traffic without sending raw video or faces to the cloud.',
    actionLabel: 'Scan CCTV Vision',
    color: '#10b981',
    presetId: 'downtown-j1',
    beaconPos: [44, 18, -32],
  },
  {
    step: 3,
    code: '03',
    title: 'AI Adaptive Traffic Signals (J1–J4)',
    description:
      'Inductive road sensors across the 4 signalized four-way junctions (J1–J4) measure live queue density and adapt green timers (15s–60s) locally in under 6 ms.',
    actionLabel: 'Force Green Wave',
    color: '#10b981',
    presetId: 'downtown-j1',
    beaconPos: [64, 18, -64],
  },
  {
    step: 4,
    code: '04',
    title: 'Emergency Ambulance Green Corridor',
    description:
      'Dispatching an emergency ambulance triggers an automated green-light corridor across every signalized junction along its path while holding cross-traffic red to ATLAS General Hospital.',
    actionLabel: 'Dispatch Green Corridor',
    color: '#ef4444',
    presetId: 'city-overview',
    beaconPos: [-96, 26, 32],
  },
  {
    step: 5,
    code: '05',
    title: 'Dynamic Roadwork & Lane Detours',
    description:
      'Active Zone C construction zones broadcast lane closures via V2X beacons so approaching left-lane vehicles signal right and merge smoothly around cones.',
    actionLabel: 'Spawn Detour Car',
    color: '#f59e0b',
    presetId: 'zone-c-work',
    beaconPos: [34, 14, 67],
  },
  {
    step: 6,
    code: '06',
    title: 'Smart Adaptive Streetlights',
    description:
      'Greenview and arterial streetlights dim to 30% on empty roads and brighten to 100% as cars approach, cutting municipal power waste across the city.',
    actionLabel: 'Test Dimming (30%)',
    color: '#10b981',
    presetId: 'greenview-park',
    beaconPos: [-64, 16, -64],
  },
  {
    step: 7,
    code: '07',
    title: 'Zero-Trust Privacy & FedAvg Sync',
    description:
      'Zero-trust privacy keeps raw frames and citizen meter logs locked in local edge RAM (redacted in Central Admin view) while syncing encrypted FedAvg weights across all 4 zones.',
    actionLabel: 'Pulse Encrypted Weights',
    color: '#2563eb',
    presetId: 'city-overview',
    beaconPos: [0, 32, 0],
  },
];

export function isZoneAllowedForRole(role: AtlasRoleId, zone: ZoneKey): boolean {
  if (role === 'central-admin') return false;
  return role === `zone-${zone.toLowerCase()}`;
}

export interface CCTVBox {
  id: string;
  label: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

interface FederatedZoneStat {
  zone: ZoneKey;
  accuracy: number;
  samples: number;
  payloadKb: number;
  sigma: number;
}

interface AtlasStoreState {
  // Shell visibility
  introActive: boolean;
  menuOpen: boolean;
  leftPanelOpen: boolean;
  rightPanelOpen: boolean;
  mobileSheet: MobileSheetId;
  activeDrawer: DrawerId;
  teaserActive: boolean;
  show3DTags: boolean;

  // Accordions
  liveMetricsOpen: boolean;
  priorityOpen: boolean;
  adaptiveOpen: boolean;
  smartMeterOpen: boolean;
  edgeCamOpen: boolean;

  // Role, zone & audio
  activeRole: AtlasRoleId;
  selectedZone: ZoneKey;
  audioEnabled: boolean;

  // CCTV live state
  cctvExpanded: boolean;
  cctvLatencyMs: number;
  cctvBoxes: CCTVBox[];
  miniTourCctvOpen: boolean;

  // Per-junction right panel controls
  junctionModes: Record<JunctionId, JunctionControlMode>;
  junctionDurations: Record<JunctionId, number>;

  // Federated AI state (browser-side deterministic simulation)
  fedRound: number;
  fedAccuracy: number;
  fedWaitSavedPct: number;
  fedEpsilon: number;
  fedDigest: string;
  fedRunning: boolean;
  fedZones: FederatedZoneStat[];

  // Guided Tour
  tourActive: boolean;
  tourStep: number;
  tourAuto: boolean;

  // Actions
  dismissIntro: () => void;
  setMenuOpen: (open: boolean) => void;
  toggleMenu: () => void;
  setLeftPanelOpen: (open: boolean) => void;
  setRightPanelOpen: (open: boolean) => void;
  setMobileSheet: (sheet: MobileSheetId) => void;
  setActiveDrawer: (drawer: DrawerId) => void;
  setTeaserActive: (active: boolean) => void;
  toggleTeaser: () => void;
  toggle3DTags: () => void;

  toggleLiveMetrics: () => void;
  togglePriority: () => void;
  toggleAdaptiveOpen: () => void;
  toggleSmartMeterOpen: () => void;
  toggleEdgeCamOpen: () => void;

  setActiveRole: (role: AtlasRoleId) => void;
  setSelectedZone: (zone: ZoneKey) => void;
  setAudioEnabled: (on: boolean) => void;
  toggleAudio: () => void;

  setCctvExpanded: (expanded: boolean) => void;
  setCctvTelemetry: (latencyMs: number, boxes: CCTVBox[]) => void;
  setMiniTourCctvOpen: (open: boolean) => void;

  setJunctionMode: (id: JunctionId, mode: JunctionControlMode) => void;
  setJunctionDuration: (id: JunctionId, sec: number) => void;

  runFederatedRound: () => void;

  startTour: () => void;
  exitTour: () => void;
  setTourStep: (idx: number) => void;
  nextTourStep: () => void;
  prevTourStep: () => void;
  toggleTourAuto: () => void;
}

const HASH_DIGESTS = [
  '0x7E9B4C...10A8F2',
  '0xA3F18D...C4E917',
  '0x5B2D0E...98FA33',
  '0xD14C7A...42B6E1',
  '0x8F6E2B...71C04D',
];

export const useAtlasStore = create<AtlasStoreState>((set, get) => ({
  introActive: true,
  menuOpen: false,
  leftPanelOpen: typeof window !== 'undefined' ? window.innerWidth >= 1024 : true,
  rightPanelOpen: typeof window !== 'undefined' ? window.innerWidth >= 1024 : true,
  mobileSheet: 'none',
  activeDrawer: 'none',
  teaserActive: false,
  show3DTags: true,

  liveMetricsOpen: true,
  priorityOpen: true,
  adaptiveOpen: true,
  smartMeterOpen: true,
  edgeCamOpen: true,

  activeRole: 'zone-a',
  selectedZone: 'A',
  audioEnabled: false,

  cctvExpanded: false,
  cctvLatencyMs: 5.1,
  cctvBoxes: [],
  miniTourCctvOpen: false,

  junctionModes: { J1: 'ew', J2: 'ew', J3: 'ew', J4: 'ew' },
  junctionDurations: { J1: 24, J2: 24, J3: 24, J4: 22 },

  fedRound: 14,
  fedAccuracy: 91.4,
  fedWaitSavedPct: 26,
  fedEpsilon: 0.8,
  fedDigest: HASH_DIGESTS[0],
  fedRunning: false,
  fedZones: [
    { zone: 'A', accuracy: 92.1, samples: 14820, payloadKb: 384, sigma: 0.14 },
    { zone: 'B', accuracy: 90.8, samples: 11240, payloadKb: 312, sigma: 0.14 },
    { zone: 'C', accuracy: 91.3, samples: 16950, payloadKb: 418, sigma: 0.14 },
    { zone: 'D', accuracy: 91.6, samples: 13410, payloadKb: 356, sigma: 0.14 },
  ],

  tourActive: false,
  tourStep: 0,
  tourAuto: false,

  dismissIntro: () => set({ introActive: false }),
  setMenuOpen: (menuOpen) => set({ menuOpen }),
  toggleMenu: () => set((s) => ({ menuOpen: !s.menuOpen })),
  setLeftPanelOpen: (leftPanelOpen) => set({ leftPanelOpen }),
  setRightPanelOpen: (rightPanelOpen) => set({ rightPanelOpen }),
  setMobileSheet: (mobileSheet) => set({ mobileSheet }),
  setActiveDrawer: (activeDrawer) => set({ activeDrawer }),
  setTeaserActive: (teaserActive) => set({ teaserActive }),
  toggleTeaser: () => set((s) => ({ teaserActive: !s.teaserActive })),
  toggle3DTags: () => set((s) => ({ show3DTags: !s.show3DTags })),

  toggleLiveMetrics: () => set((s) => ({ liveMetricsOpen: !s.liveMetricsOpen })),
  togglePriority: () => set((s) => ({ priorityOpen: !s.priorityOpen })),
  toggleAdaptiveOpen: () => set((s) => ({ adaptiveOpen: !s.adaptiveOpen })),
  toggleSmartMeterOpen: () => set((s) => ({ smartMeterOpen: !s.smartMeterOpen })),
  toggleEdgeCamOpen: () => set((s) => ({ edgeCamOpen: !s.edgeCamOpen })),

  setActiveRole: (activeRole) => set({ activeRole }),
  setSelectedZone: (selectedZone) => set({ selectedZone }),
  setAudioEnabled: (audioEnabled) => set({ audioEnabled }),
  toggleAudio: () => set((s) => ({ audioEnabled: !s.audioEnabled })),

  setCctvExpanded: (cctvExpanded) => set({ cctvExpanded }),
  setCctvTelemetry: (cctvLatencyMs, cctvBoxes) => set({ cctvLatencyMs, cctvBoxes }),
  setMiniTourCctvOpen: (miniTourCctvOpen) => set({ miniTourCctvOpen }),

  setJunctionMode: (id, mode) =>
    set((s) => ({ junctionModes: { ...s.junctionModes, [id]: mode } })),
  setJunctionDuration: (id, sec) =>
    set((s) => ({
      junctionDurations: {
        ...s.junctionDurations,
        [id]: Math.max(15, Math.min(60, Math.round(sec))),
      },
    })),

  runFederatedRound: () => {
    if (get().fedRunning) return;
    set({ fedRunning: true });
    window.setTimeout(() => {
      const s = get();
      const nextRound = s.fedRound + 1;
      const nextZones = s.fedZones.map((z, idx) => ({
        ...z,
        samples: z.samples + 320 + idx * 45,
        accuracy: Math.min(99.2, Number((z.accuracy + (nextRound <= 16 ? 1.35 : 0.35)).toFixed(1))),
        payloadKb: z.payloadKb + 4,
      }));
      const avgAcc = Number(
        (nextZones.reduce((acc, z) => acc + z.accuracy, 0) / nextZones.length).toFixed(1)
      );
      set({
        fedRound: nextRound,
        fedAccuracy: Math.min(99.2, Number((Math.max(avgAcc, s.fedAccuracy + (nextRound === 15 ? 5.4 : 0.4))).toFixed(1))),
        fedWaitSavedPct: Math.min(34, s.fedWaitSavedPct + (nextRound === 15 ? 2 : 1)),
        fedDigest: HASH_DIGESTS[(nextRound - 14) % HASH_DIGESTS.length],
        fedZones: nextZones,
        fedRunning: false,
      });
    }, 900);
  },

  startTour: () =>
    set({
      tourActive: true,
      tourStep: 0,
      tourAuto: false,
      activeDrawer: 'none',
      menuOpen: false,
      miniTourCctvOpen: false,
    }),
  exitTour: () => set({ tourActive: false, tourAuto: false, miniTourCctvOpen: false }),
  setTourStep: (idx) =>
    set({
      tourStep: Math.max(0, Math.min(GUIDED_TOUR_STEPS.length - 1, idx)),
      miniTourCctvOpen: idx === 1,
    }),
  nextTourStep: () =>
    set((s) => {
      const next = Math.min(GUIDED_TOUR_STEPS.length - 1, s.tourStep + 1);
      return {
        tourStep: next,
        miniTourCctvOpen: next === 1,
        tourAuto: next === GUIDED_TOUR_STEPS.length - 1 ? false : s.tourAuto,
      };
    }),
  prevTourStep: () =>
    set((s) => {
      const prev = Math.max(0, s.tourStep - 1);
      return { tourStep: prev, miniTourCctvOpen: prev === 1 };
    }),
  toggleTourAuto: () => set((s) => ({ tourAuto: !s.tourAuto })),
}));
