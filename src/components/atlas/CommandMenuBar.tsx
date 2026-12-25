import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  BrainCircuit,
  Camera,
  ChevronLeft,
  ChevronRight,
  Compass,
  Construction,
  GitBranch,
  Layers,
  Map as MapIcon,
  Menu,
  Moon,
  Network,
  Radio,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Siren,
  Sun,
  Video,
  Volume2,
  VolumeX,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import { DrawerId, ROLE_ITEMS, useAtlasStore } from '../../store/atlasStore';
import { useCameraStore } from '../../store/cameraStore';
import { useEdgeAIStore } from '../../store/edgeAiStore';
import { usePrivacyStore } from '../../store/privacyStore';
import { useTrafficMgmtStore } from '../../store/trafficMgmtStore';
import { useEmergencyStore } from '../../store/emergencyStore';
import { useAnomalyStore } from '../../store/anomalyStore';
import { useFLStore } from '../../store/flStore';
import { useMaintenanceStore } from '../../store/maintenanceStore';
import { useSecurityStore } from '../../store/securityStore';
import { useCommandStore } from '../../store/commandStore';
import { useAnalyticsStore } from '../../store/analyticsStore';
import { useTwinStore } from '../../store/twinStore';
import { ManagedModalKey, closeAllPanels } from '../../store/modalManager';
import { AtlasLogo } from './AtlasLogo';
import { useEnvironmentStore, DayNightMode, QualityMode } from '../../store/environmentStore';
import { useEventStore } from '../../store/eventStore';
import { computeDayNightState } from '../../environment/dayNight/dayNightCycle';
import { audioEngine } from '../../audio/ProceduralAudioEngine';

/**
 * Collapsible Floating Top-Left Command Menu Pill -> Expandable Sliding Bar
 * Matches https://aegis-edge-anurag.web.app/ 1:1
 */
export const CommandMenuBar: React.FC = () => {
  const menuOpen = useAtlasStore((s) => s.menuOpen);
  const setMenuOpen = useAtlasStore((s) => s.setMenuOpen);
  const activeDrawer = useAtlasStore((s) => s.activeDrawer);
  const setActiveDrawer = useAtlasStore((s) => s.setActiveDrawer);
  const activeRole = useAtlasStore((s) => s.activeRole);
  const setActiveRole = useAtlasStore((s) => s.setActiveRole);
  const audioEnabled = useAtlasStore((s) => s.audioEnabled);
  const toggleAudio = useAtlasStore((s) => s.toggleAudio);
  const startTour = useAtlasStore((s) => s.startTour);

  const cameraView = useCameraStore((s) => s.activeView);
  const setCameraView = useCameraStore((s) => s.setActiveView);
  const edgeAiOpen = useEdgeAIStore((s) => s.panelOpen);
  const setEdgeAiOpen = useEdgeAIStore((s) => s.setPanelOpen);
  const privacyOpen = usePrivacyStore((s) => s.panelOpen);
  const setPrivacyOpen = usePrivacyStore((s) => s.setPanelOpen);
  const trafficMgmtOpen = useTrafficMgmtStore((s) => s.panelOpen);
  const setTrafficMgmtOpen = useTrafficMgmtStore((s) => s.setPanelOpen);
  const emergencyOpen = useEmergencyStore((s) => s.panelOpen);
  const setEmergencyOpen = useEmergencyStore((s) => s.setPanelOpen);
  const anomalyOpen = useAnomalyStore((s) => s.panelOpen);
  const setAnomalyOpen = useAnomalyStore((s) => s.setPanelOpen);
  const flOpen = useFLStore((s) => s.panelOpen);
  const setFlOpen = useFLStore((s) => s.setPanelOpen);
  const healthOpen = useMaintenanceStore((s) => s.panelOpen);
  const setHealthOpen = useMaintenanceStore((s) => s.setPanelOpen);
  const securityOpen = useSecurityStore((s) => s.panelOpen);
  const setSecurityOpen = useSecurityStore((s) => s.setPanelOpen);
  const commandOpen = useCommandStore((s) => s.panelOpen);
  const setCommandOpen = useCommandStore((s) => s.setPanelOpen);
  const unreadCount = useCommandStore((s) => s.unreadCount);
  const analyticsOpen = useAnalyticsStore((s) => s.panelOpen);
  const setAnalyticsOpen = useAnalyticsStore((s) => s.setPanelOpen);
  const twinOpen = useTwinStore((s) => s.panelOpen);
  const setTwinOpen = useTwinStore((s) => s.setPanelOpen);

  const dayNightMode = useEnvironmentStore((s) => s.dayNightMode);
  const setDayNightMode = useEnvironmentStore((s) => s.setDayNightMode);
  const cityTimeHours = useEnvironmentStore((s) => s.cityTimeHours);
  const setCityTimeHours = useEnvironmentStore((s) => s.setCityTimeHours);
  const qualityMode = useEnvironmentStore((s) => s.qualityMode);
  const setQualityMode = useEnvironmentStore((s) => s.setQualityMode);
  const resolvedQuality = useEnvironmentStore((s) => s.resolvedQuality);
  const fps = useEnvironmentStore((s) => s.fps);

  const roadworks = useEventStore((s) => s.roadworks);
  const gridSurges = useEventStore((s) => s.gridSurges);
  const anySurge = Object.values(gridSurges).some(Boolean);
  const activeRoadworkCount = Object.values(roadworks).filter((r) => r.active).length;

  const isDay = computeDayNightState(cityTimeHours).isDay;
  const scrollRef = useRef<HTMLDivElement>(null);
  const [canLeft, setCanLeft] = useState(false);
  const [canRight, setCanRight] = useState(true);
  const [clockText, setClockText] = useState(() =>
    new Date().toLocaleTimeString([], { hour12: false, hour: '2-digit', minute: '2-digit' })
  );

  useEffect(() => {
    const id = window.setInterval(() => {
      setClockText(new Date().toLocaleTimeString([], { hour12: false, hour: '2-digit', minute: '2-digit' }));
    }, 10000);
    return () => window.clearInterval(id);
  }, []);

  const syncScrollBounds = () => {
    const el = scrollRef.current;
    if (!el) return;
    setCanLeft(el.scrollLeft > 4);
    setCanRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
  };

  useEffect(() => {
    if (menuOpen) {
      window.setTimeout(syncScrollBounds, 60);
    }
  }, [menuOpen]);

  const handleDayNight = (mode: DayNightMode) => {
    setDayNightMode(mode);
    if (mode === 'auto') {
      const now = new Date();
      setCityTimeHours(now.getHours() + now.getMinutes() / 60);
    }
  };

  const handleAudioToggle = () => {
    const next = !audioEnabled;
    if (next) {
      audioEngine.enable();
      audioEngine.updateLevels({
        muted: false,
        masterVolume: 0.35,
        ambient: true,
        weather: false,
        isRaining: false,
        isStorm: false,
      });
    } else {
      audioEngine.updateLevels({
        muted: true,
        masterVolume: 0,
        ambient: false,
        weather: false,
        isRaining: false,
        isStorm: false,
      });
    }
    toggleAudio();
  };

  const openNav = (drawer: DrawerId) => {
    const next = activeDrawer === drawer ? 'none' : drawer;
    if (next !== 'none') closeAllPanels('drawer');
    setActiveDrawer(next);
  };

  const toggleManaged = (key: ManagedModalKey, currentlyOpen: boolean, setOpen: (v: boolean) => void) => {
    if (!currentlyOpen) closeAllPanels(key);
    setOpen(!currentlyOpen);
  };

  if (!menuOpen) {
    return (
      <button
        onClick={() => setMenuOpen(true)}
        aria-label="Open Command Menu"
        className={`pointer-events-auto fixed top-3 left-3 z-40 h-10 px-3.5 rounded-full flex items-center gap-2 text-xs font-semibold transition hover:scale-[1.03] ${
          isDay ? 'ref-glass-day' : 'ref-glass-night'
        }`}
      >
        <Menu className="w-4 h-4" />
        <span>Menu</span>
        {anySurge && (
          <span className="w-2 h-2 rounded-full bg-red-500 animate-pulse shadow-[0_0_8px_#ef4444]" />
        )}
      </button>
    );
  }

  return (
    <div
      className={`pointer-events-auto fixed top-2.5 left-2.5 right-2.5 z-40 h-12 rounded-full flex items-center px-1.5 gap-1 ${
        isDay ? 'ref-glass-day' : 'ref-glass-night'
      }`}
    >
      {/* Scroll Left */}
      <button
        onClick={() => {
          scrollRef.current?.scrollBy({ left: -260, behavior: 'smooth' });
          window.setTimeout(syncScrollBounds, 280);
        }}
        disabled={!canLeft}
        aria-label="Slide menu left"
        className="w-8 h-8 rounded-full shrink-0 flex items-center justify-center border border-current/15 disabled:opacity-30 hover:bg-black/10 transition"
      >
        <ChevronLeft className="w-4 h-4" />
      </button>

      {/* Horizontally Scrollable Command Strip */}
      <div
        ref={scrollRef}
        onScroll={syncScrollBounds}
        className="flex-1 flex items-center gap-2 overflow-x-auto no-scrollbar px-1"
      >
        {/* Brand Identity */}
        <div className="flex items-center gap-2 shrink-0 pr-1.5 px-1 py-0.5 select-none">
          <AtlasLogo size={28} />
          <div className="leading-none text-left">
            <div className="text-[11px] font-extrabold tracking-[0.12em]">ATLAS</div>
            <div className="text-[8.5px] opacity-75">Urban Autonomous Grid</div>
          </div>
        </div>

        {/* Clock + Auto / Day / Night */}
        <div className={`flex items-center gap-1.5 shrink-0 px-2 py-1 rounded-full border ${isDay ? 'border-slate-900/10 bg-white/30' : 'border-white/10 bg-white/5'}`}>
          {isDay ? <Sun className="w-3.5 h-3.5 opacity-75" /> : <Moon className="w-3.5 h-3.5 opacity-80" />}
          <span className="font-mono text-[10.5px] font-medium pr-1">{clockText}</span>
          {(['auto', 'day', 'night'] as DayNightMode[]).map((m) => (
            <button
              key={m}
              onClick={() => handleDayNight(m)}
              className={`px-2 py-0.5 rounded-full text-[10px] font-semibold capitalize transition ${
                dayNightMode === m
                  ? 'bg-[#2563eb] text-white shadow-sm'
                  : 'opacity-75 hover:opacity-100'
              }`}
            >
              {m}
            </button>
          ))}
        </div>

        {/* Node Status Pill + Live FPS & Persistent Quality Selector */}
        <div
          className={`shrink-0 px-2.5 py-1 rounded-full border font-mono text-[10px] font-medium whitespace-nowrap ${
            isDay ? 'border-slate-900/10 bg-white/30' : 'border-white/10 bg-white/5'
          }`}
        >
          4/4 NODES · 5ms
        </div>

        <div
          title={`Graphics Quality (Active: ${resolvedQuality.toUpperCase()})`}
          className={`flex items-center gap-1 shrink-0 px-2 py-1 rounded-full border ${
            isDay ? 'border-slate-900/10 bg-white/30' : 'border-white/10 bg-white/5'
          }`}
        >
          <span
            className={`font-mono text-[10px] font-semibold pr-1 ${
              fps >= 50 ? 'text-emerald-600 dark:text-emerald-400' : fps >= 30 ? 'text-amber-600 dark:text-amber-400' : 'text-red-500'
            }`}
          >
            {fps} FPS
          </span>
          {(['auto', 'low', 'medium', 'high'] as QualityMode[]).map((q) => (
            <button
              key={q}
              onClick={() => setQualityMode(q)}
              className={`px-1.5 py-0.5 rounded-full text-[9.5px] font-semibold capitalize transition ${
                qualityMode === q
                  ? 'bg-[#2563eb] text-white shadow-sm'
                  : 'opacity-75 hover:opacity-100'
              }`}
            >
              {q === 'medium' ? 'Med' : q}
            </button>
          ))}
        </div>

        {/* Primary Navigation Pills */}
        <nav className="flex items-center gap-1 shrink-0">
          <button
            onClick={() => toggleManaged('command', commandOpen, setCommandOpen)}
            className={`px-3 py-1.5 rounded-full text-[11px] font-semibold flex items-center gap-1.5 whitespace-nowrap transition ${
              commandOpen
                ? 'bg-[#2563eb] text-white shadow-sm'
                : 'hover:bg-black/10'
            }`}
          >
            <Radio className="w-3.5 h-3.5" />
            <span>Command Center</span>
            {unreadCount > 0 && (
              <span className="min-w-[16px] h-4 px-1 rounded-full bg-red-500 text-white text-[9px] font-bold flex items-center justify-center">
                {unreadCount}
              </span>
            )}
          </button>

          <button
            onClick={() => toggleManaged('analytics', analyticsOpen, setAnalyticsOpen)}
            className={`px-3 py-1.5 rounded-full text-[11px] font-semibold flex items-center gap-1.5 whitespace-nowrap transition ${
              analyticsOpen
                ? 'bg-[#2563eb] text-white shadow-sm'
                : 'hover:bg-black/10'
            }`}
          >
            <BarChart3 className="w-3.5 h-3.5" />
            <span>Analytics</span>
          </button>

          <button
            onClick={() => toggleManaged('twin', twinOpen, setTwinOpen)}
            className={`px-3 py-1.5 rounded-full text-[11px] font-semibold flex items-center gap-1.5 whitespace-nowrap transition ${
              twinOpen
                ? 'bg-[#2563eb] text-white shadow-sm'
                : 'hover:bg-black/10'
            }`}
          >
            <MapIcon className="w-3.5 h-3.5" />
            <span>Digital Twin</span>
          </button>

          <button
            onClick={() => closeAllPanels()}
            className={`px-3 py-1.5 rounded-full text-[11px] font-semibold flex items-center gap-1.5 whitespace-nowrap transition ${
              activeDrawer === 'none'
                ? 'bg-[#2563eb] text-white shadow-sm'
                : 'hover:bg-black/10'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            3D Overview
          </button>

          <button
            onClick={() => openNav('construction')}
            className={`px-3 py-1.5 rounded-full text-[11px] font-semibold flex items-center gap-1.5 whitespace-nowrap transition ${
              activeDrawer === 'construction'
                ? 'bg-[#2563eb] text-white shadow-sm'
                : 'hover:bg-black/10'
            }`}
          >
            <Construction className="w-3.5 h-3.5" />
            <span>Construction</span>
            <span className="min-w-[16px] h-4 px-1 rounded-full bg-amber-500/85 text-white text-[9px] font-bold flex items-center justify-center">
              {activeRoadworkCount}
            </span>
          </button>

          <button
            onClick={() => openNav('smart-grid')}
            className={`px-3 py-1.5 rounded-full text-[11px] font-semibold flex items-center gap-1.5 whitespace-nowrap transition ${
              activeDrawer === 'smart-grid'
                ? 'bg-[#2563eb] text-white shadow-sm'
                : 'hover:bg-black/10'
            }`}
          >
            <Zap className="w-3.5 h-3.5" />
            Smart Grid
          </button>

          <button
            onClick={() => openNav('federated')}
            className={`px-3 py-1.5 rounded-full text-[11px] font-semibold flex items-center gap-1.5 whitespace-nowrap transition ${
              activeDrawer === 'federated'
                ? 'bg-[#2563eb] text-white shadow-sm'
                : 'hover:bg-black/10'
            }`}
          >
            <Shield className="w-3.5 h-3.5" />
            Federated AI
          </button>

          <button
            onClick={() => {
              const next = cameraView === 'manage' ? 'none' : 'manage';
              if (next !== 'none') closeAllPanels('cameras');
              setCameraView(next);
            }}
            className={`px-3 py-1.5 rounded-full text-[11px] font-semibold flex items-center gap-1.5 whitespace-nowrap transition ${
              cameraView === 'manage'
                ? 'bg-[#2563eb] text-white shadow-sm'
                : 'hover:bg-black/10'
            }`}
          >
            <Camera className="w-3.5 h-3.5" />
            Cameras
          </button>

          <button
            onClick={() => {
              const next = cameraView === 'monitor' ? 'none' : 'monitor';
              if (next !== 'none') closeAllPanels('cameras');
              setCameraView(next);
            }}
            className={`px-3 py-1.5 rounded-full text-[11px] font-semibold flex items-center gap-1.5 whitespace-nowrap transition ${
              cameraView === 'monitor'
                ? 'bg-emerald-600 text-white shadow-sm'
                : 'hover:bg-black/10'
            }`}
          >
            <Video className="w-3.5 h-3.5" />
            Live CCTV
          </button>

          <button
            onClick={() => toggleManaged('edgeAi', edgeAiOpen, setEdgeAiOpen)}
            className={`px-3 py-1.5 rounded-full text-[11px] font-semibold flex items-center gap-1.5 whitespace-nowrap transition ${
              edgeAiOpen
                ? 'bg-emerald-600 text-white shadow-sm'
                : 'hover:bg-black/10'
            }`}
          >
            <BrainCircuit className="w-3.5 h-3.5" />
            Edge AI
          </button>

          <button
            onClick={() => toggleManaged('privacy', privacyOpen, setPrivacyOpen)}
            className={`px-3 py-1.5 rounded-full text-[11px] font-semibold flex items-center gap-1.5 whitespace-nowrap transition ${
              privacyOpen
                ? 'bg-emerald-600 text-white shadow-sm'
                : 'hover:bg-black/10'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            Privacy Shield
          </button>

          <button
            onClick={() => toggleManaged('trafficMgmt', trafficMgmtOpen, setTrafficMgmtOpen)}
            className={`px-3 py-1.5 rounded-full text-[11px] font-semibold flex items-center gap-1.5 whitespace-nowrap transition ${
              trafficMgmtOpen
                ? 'bg-[#2563eb] text-white shadow-sm'
                : 'hover:bg-black/10'
            }`}
          >
            <GitBranch className="w-3.5 h-3.5" />
            Traffic Control
          </button>

          <button
            onClick={() => toggleManaged('emergency', emergencyOpen, setEmergencyOpen)}
            className={`px-3 py-1.5 rounded-full text-[11px] font-semibold flex items-center gap-1.5 whitespace-nowrap transition ${
              emergencyOpen
                ? 'bg-red-600 text-white shadow-sm'
                : 'hover:bg-black/10'
            }`}
          >
            <Siren className="w-3.5 h-3.5" />
            Emergency
          </button>

          <button
            onClick={() => toggleManaged('anomaly', anomalyOpen, setAnomalyOpen)}
            className={`px-3 py-1.5 rounded-full text-[11px] font-semibold flex items-center gap-1.5 whitespace-nowrap transition ${
              anomalyOpen
                ? 'bg-amber-600 text-white shadow-sm'
                : 'hover:bg-black/10'
            }`}
          >
            <AlertTriangle className="w-3.5 h-3.5" />
            Incidents
          </button>

          <button
            onClick={() => toggleManaged('fl', flOpen, setFlOpen)}
            className={`px-3 py-1.5 rounded-full text-[11px] font-semibold flex items-center gap-1.5 whitespace-nowrap transition ${
              flOpen
                ? 'bg-[#2563eb] text-white shadow-sm'
                : 'hover:bg-black/10'
            }`}
          >
            <Network className="w-3.5 h-3.5" />
            FL Lab
          </button>

          <button
            onClick={() => toggleManaged('health', healthOpen, setHealthOpen)}
            className={`px-3 py-1.5 rounded-full text-[11px] font-semibold flex items-center gap-1.5 whitespace-nowrap transition ${
              healthOpen
                ? 'bg-emerald-600 text-white shadow-sm'
                : 'hover:bg-black/10'
            }`}
          >
            <Wrench className="w-3.5 h-3.5" />
            Health
          </button>

          <button
            onClick={() => toggleManaged('security', securityOpen, setSecurityOpen)}
            className={`px-3 py-1.5 rounded-full text-[11px] font-semibold flex items-center gap-1.5 whitespace-nowrap transition ${
              securityOpen
                ? 'bg-[#2563eb] text-white shadow-sm'
                : 'hover:bg-black/10'
            }`}
          >
            <ShieldAlert className="w-3.5 h-3.5" />
            Security
          </button>

          <button
            onClick={startTour}
            className="px-3 py-1.5 rounded-full text-[11px] font-semibold flex items-center gap-1.5 whitespace-nowrap hover:bg-black/10 transition"
          >
            <Compass className="w-3.5 h-3.5" />
            How to Use
          </button>
        </nav>

        {/* Audio Toggle */}
        <button
          onClick={handleAudioToggle}
          aria-label={audioEnabled ? 'Audio Playing — Click to Mute' : 'Audio Muted — Click to Play'}
          className={`shrink-0 px-2.5 py-1.5 rounded-full border text-[11px] font-semibold flex items-center gap-1.5 whitespace-nowrap transition ${
            audioEnabled
              ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
              : isDay
                ? 'border-slate-900/10 bg-white/30'
                : 'border-white/10 bg-white/5'
          }`}
        >
          {audioEnabled ? <Volume2 className="w-3.5 h-3.5 text-emerald-600" /> : <VolumeX className="w-3.5 h-3.5 opacity-70" />}
          <span>Audio</span>
        </button>

        {/* Role Selector (Zero-Trust Privacy Demo) */}
        <div
          className={`flex items-center gap-1 shrink-0 px-2 py-1 rounded-full border ${
            isDay ? 'border-slate-900/10 bg-white/30' : 'border-white/10 bg-white/5'
          }`}
        >
          <Shield
            className={`w-3.5 h-3.5 ml-1 mr-0.5 ${
              activeRole === 'central-admin' ? 'text-emerald-500' : 'opacity-65'
            }`}
          />
          {ROLE_ITEMS.map((r) => (
            <button
              key={r.id}
              onClick={() => setActiveRole(r.id)}
              title={r.title}
              className={`px-2.5 py-0.5 rounded-full text-[10.5px] font-semibold whitespace-nowrap transition ${
                activeRole === r.id
                  ? 'bg-[#2563eb] text-white shadow-sm'
                  : 'opacity-80 hover:opacity-100'
              }`}
            >
              {r.label}
            </button>
          ))}
        </div>
      </div>

      {/* Scroll Right */}
      <button
        onClick={() => {
          scrollRef.current?.scrollBy({ left: 260, behavior: 'smooth' });
          window.setTimeout(syncScrollBounds, 280);
        }}
        disabled={!canRight}
        aria-label="Slide menu right"
        className="w-8 h-8 rounded-full shrink-0 flex items-center justify-center border border-current/15 disabled:opacity-30 hover:bg-black/10 transition"
      >
        <ChevronRight className="w-4 h-4" />
      </button>

      {/* Collapse Menu */}
      <button
        onClick={() => setMenuOpen(false)}
        aria-label="Collapse Menu (Esc)"
        title="Collapse Menu (Esc)"
        className="w-8 h-8 rounded-full shrink-0 flex items-center justify-center border border-current/15 hover:bg-black/10 transition"
      >
        <X className="w-4 h-4" />
      </button>
    </div>
  );
};
