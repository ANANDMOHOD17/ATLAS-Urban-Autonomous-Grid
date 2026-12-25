import React, { Suspense, lazy, useEffect } from 'react';
import { Camera, Film, TrafficCone, X } from 'lucide-react';
import { useAtlasStore } from '../../store/atlasStore';
import { useEnvironmentStore } from '../../store/environmentStore';
import { useEventStore } from '../../store/eventStore';
import { useCityStore } from '../../store/useCityStore';
import { computeDayNightState } from '../../environment/dayNight/dayNightCycle';
import { AtlasIntro } from './AtlasIntro';
import { CommandMenuBar } from './CommandMenuBar';
import { BackendStatusBanner } from './BackendStatusBanner';
import { CameraPresetBar } from './CameraPresetBar';
import { ZoneTelemetryPanel } from './ZoneTelemetryPanel';
import { TrafficSignalsPanel } from './TrafficSignalsPanel';
import { SelectedPlaceCard } from './SelectedPlaceCard';
import { CenterDrawers } from './CenterDrawers';
import { GuidedTourCard } from './GuidedTourCard';
import { CameraManagementPanel } from '../cameras/CameraManagementPanel';
import { LiveMonitoringPanel } from '../cameras/LiveMonitoringPanel';
import { CameraAuthDialog } from '../cameras/CameraAuthDialog';
import { EdgeAIPanel } from '../ai/EdgeAIPanel';
import { PrivacyShieldPanel } from '../privacy/PrivacyShieldPanel';
import { TrafficMgmtPanel } from '../traffic/TrafficMgmtPanel';
import { EmergencyPanel } from '../emergency/EmergencyPanel';
import { IncidentsPanel } from '../incidents/IncidentsPanel';
import { FLCoordinatorPanel } from '../federated/FLCoordinatorPanel';
import { MaintenancePanel } from '../maintenance/MaintenancePanel';
import { SecurityPanel } from '../security/SecurityPanel';

// Phase 16 route/panel-level lazy code-splitting for heavy dashboard & Recharts modules
const CommandCenterPanel = lazy(() =>
  import('../command/CommandCenterPanel').then((m) => ({ default: m.CommandCenterPanel }))
);
const AnalyticsPanel = lazy(() =>
  import('../analytics/AnalyticsPanel').then((m) => ({ default: m.AnalyticsPanel }))
);
const DigitalTwinPanel = lazy(() =>
  import('../twin/DigitalTwinPanel').then((m) => ({ default: m.DigitalTwinPanel }))
);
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

/**
 * Frameless Full-Screen ATLAS Shell (Reference 1:1)
 * NO permanent full-width top bar or bottom bar.
 * Floating frosted glassmorphism flips automatically between Daylight and Night.
 */
export const AtlasLayout: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const introActive = useAtlasStore((s) => s.introActive);
  const teaserActive = useAtlasStore((s) => s.teaserActive);
  const setTeaserActive = useAtlasStore((s) => s.setTeaserActive);
  const toggleTeaser = useAtlasStore((s) => s.toggleTeaser);
  const menuOpen = useAtlasStore((s) => s.menuOpen);
  const setMenuOpen = useAtlasStore((s) => s.setMenuOpen);
  const mobileSheet = useAtlasStore((s) => s.mobileSheet);
  const setMobileSheet = useAtlasStore((s) => s.setMobileSheet);
  const tourActive = useAtlasStore((s) => s.tourActive);
  const exitTour = useAtlasStore((s) => s.exitTour);
  const cctvExpanded = useAtlasStore((s) => s.cctvExpanded);
  const setCctvExpanded = useAtlasStore((s) => s.setCctvExpanded);
  const activeDrawer = useAtlasStore((s) => s.activeDrawer);
  const setActiveDrawer = useAtlasStore((s) => s.setActiveDrawer);
  const cameraView = useCameraStore((s) => s.activeView);
  const setCameraView = useCameraStore((s) => s.setActiveView);
  const setAuthDialogOpen = useCameraStore((s) => s.setAuthDialogOpen);
  const authDialogOpen = useCameraStore((s) => s.authDialogOpen);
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
  const analyticsOpen = useAnalyticsStore((s) => s.panelOpen);
  const setAnalyticsOpen = useAnalyticsStore((s) => s.setPanelOpen);
  const twinOpen = useTwinStore((s) => s.panelOpen);
  const setTwinOpen = useTwinStore((s) => s.setPanelOpen);

  const cityTimeHours = useEnvironmentStore((s) => s.cityTimeHours);
  const setCityTimeHours = useEnvironmentStore((s) => s.setCityTimeHours);
  const setDayNightMode = useEnvironmentStore((s) => s.setDayNightMode);
  const isDay = computeDayNightState(cityTimeHours).isDay;

  const setCinematicActive = useCityStore((s) => s.setCinematicActive);
  const selectedObject = useEventStore((s) => s.selectedObject);
  const setSelectedObject = useEventStore((s) => s.setSelectedObject);
  const ambActive = useEventStore((s) => s.ambulance.active);
  const accActive = useEventStore((s) => s.accident.active);

  // Sync Tailwind dark: variant strictly to in-app Day/Night state (never OS dark mode!)
  useEffect(() => {
    document.documentElement.classList.toggle('dark', !isDay);
  }, [isDay]);

  // Sync Auto mode cleanly to user's real local clock & auto-collapse side panels below lg (tablet)
  useEffect(() => {
    const now = new Date();
    setCityTimeHours(now.getHours() + now.getMinutes() / 60);
    setDayNightMode('auto');
    const onResize = () => {
      if (window.innerWidth < 1024) {
        useAtlasStore.getState().setLeftPanelOpen(false);
        useAtlasStore.getState().setRightPanelOpen(false);
      }
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [setCityTimeHours, setDayNightMode]);

  // Keep CameraController cinematic spline in sync with Teaser button
  useEffect(() => {
    setCinematicActive(teaserActive);
  }, [teaserActive, setCinematicActive]);

  // Keyboard shortcuts matching Reference strictly: T (Teaser Mode) & Esc (Exit/Close)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 't' || e.key === 'T') {
        toggleTeaser();
      } else if (e.key === 'Escape') {
        if (authDialogOpen) setAuthDialogOpen(false);
        else if (cctvExpanded) setCctvExpanded(false);
        else if (twinOpen) setTwinOpen(false);
        else if (analyticsOpen) setAnalyticsOpen(false);
        else if (commandOpen) setCommandOpen(false);
        else if (securityOpen) setSecurityOpen(false);
        else if (healthOpen) setHealthOpen(false);
        else if (flOpen) setFlOpen(false);
        else if (anomalyOpen) setAnomalyOpen(false);
        else if (emergencyOpen) setEmergencyOpen(false);
        else if (trafficMgmtOpen) setTrafficMgmtOpen(false);
        else if (privacyOpen) setPrivacyOpen(false);
        else if (edgeAiOpen) setEdgeAiOpen(false);
        else if (cameraView !== 'none') setCameraView('none');
        else if (tourActive) exitTour();
        else if (activeDrawer !== 'none') setActiveDrawer('none');
        else if (selectedObject) setSelectedObject(null);
        else if (mobileSheet !== 'none') setMobileSheet('none');
        else if (teaserActive) setTeaserActive(false);
        else if (menuOpen) setMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    toggleTeaser,
    teaserActive,
    setTeaserActive,
    menuOpen,
    setMenuOpen,
    tourActive,
    exitTour,
    activeDrawer,
    setActiveDrawer,
    cctvExpanded,
    setCctvExpanded,
    selectedObject,
    setSelectedObject,
    mobileSheet,
    setMobileSheet,
    authDialogOpen,
    setAuthDialogOpen,
    cameraView,
    setCameraView,
    edgeAiOpen,
    setEdgeAiOpen,
    privacyOpen,
    setPrivacyOpen,
    trafficMgmtOpen,
    setTrafficMgmtOpen,
    emergencyOpen,
    setEmergencyOpen,
    anomalyOpen,
    setAnomalyOpen,
    flOpen,
    setFlOpen,
    healthOpen,
    setHealthOpen,
    securityOpen,
    setSecurityOpen,
    commandOpen,
    setCommandOpen,
    analyticsOpen,
    setAnalyticsOpen,
    twinOpen,
    setTwinOpen,
  ]);

  return (
    <div className={`w-screen h-screen relative overflow-hidden ${isDay ? 'bg-[#b7cce2]' : 'bg-[#071022]'}`}>
      {/* Full-Bleed Live 3D City Canvas */}
      <div className="fixed inset-0 z-0">{children}</div>

      {/* Intro Sequence (Direct over Live 3D City) */}
      <AtlasIntro />

      {/* Cinematic Teaser Letterbox Overlay */}
      {teaserActive && (
        <>
          <div className="pointer-events-none fixed top-0 left-0 right-0 h-[10vh] bg-black z-50 flex items-center justify-end px-6">
            <button
              onClick={() => setTeaserActive(false)}
              title="Exit Teaser Mode (T / Esc)"
              className="pointer-events-auto px-3 py-1 rounded-full bg-white/10 hover:bg-white/20 border border-white/20 text-white font-mono text-[10px] tracking-wider flex items-center gap-1.5"
            >
              <X className="w-3 h-3" />
              Exit Teaser Mode (T / Esc)
            </button>
          </div>
          <div className="pointer-events-none fixed bottom-0 left-0 right-0 h-[10vh] bg-black z-50 flex items-center justify-end px-6">
            <span className="font-mono text-[11px] sm:text-xs tracking-[0.26em] text-slate-200/90">
              ATLAS // 3D AUTONOMOUS GRID
            </span>
          </div>
        </>
      )}

      {/* Main HUD (Hidden during Intro & Teaser Mode) */}
      {!introActive && !teaserActive && (
        <>
          <CommandMenuBar />
          <BackendStatusBanner />
          {!tourActive && <CameraPresetBar />}
          {!tourActive && <ZoneTelemetryPanel />}
          {!tourActive && <TrafficSignalsPanel />}
          {!tourActive && <SelectedPlaceCard />}
          {!tourActive && <CenterDrawers />}
          <GuidedTourCard />
          <CameraManagementPanel />
          <LiveMonitoringPanel />
          <EdgeAIPanel />
          <PrivacyShieldPanel />
          <TrafficMgmtPanel />
          <EmergencyPanel />
          <IncidentsPanel />
          <FLCoordinatorPanel />
          <MaintenancePanel />
          <SecurityPanel />
          <Suspense fallback={null}>
            {commandOpen && <CommandCenterPanel />}
            {analyticsOpen && <AnalyticsPanel />}
            {twinOpen && <DigitalTwinPanel />}
          </Suspense>
          <CameraAuthDialog />

          {/* Bottom-Center Active Tracking Status Pill (Conditional) */}
          {(ambActive || accActive) && !tourActive && (
            <div className="pointer-events-none fixed bottom-5 left-1/2 -translate-x-1/2 z-30 px-4 py-1.5 rounded-full bg-slate-950/78 backdrop-blur-md border border-white/20 text-white text-[11px] font-medium flex items-center gap-2 shadow-lg whitespace-nowrap">
              <span className="w-2 h-2 rounded-full bg-red-500 animate-pulse" />
              <span>
                {ambActive
                  ? 'Tracking Emergency Ambulance • Drag to Free Camera'
                  : 'Tracking Accident & Rescue Sequence • Drag to Free Camera'}
              </span>
            </div>
          )}

          {/* Mobile Bottom Pill Bar (< 768px) */}
          {!tourActive && (
            <div className="pointer-events-none fixed bottom-3 left-3 right-3 z-30 flex md:hidden items-center justify-between gap-2 pl-11">
              <button
                onClick={() => setMobileSheet(mobileSheet === 'zone' ? 'none' : 'zone')}
                className={`pointer-events-auto flex-1 h-10 px-3 rounded-full flex items-center justify-center gap-1.5 text-xs font-semibold ${
                  isDay ? 'ref-glass-day' : 'ref-glass-night'
                }`}
              >
                <Camera className="w-4 h-4 text-[#2563eb]" />
                Zone & CCTV
              </button>
              <button
                onClick={() => setMobileSheet(mobileSheet === 'signals' ? 'none' : 'signals')}
                className={`pointer-events-auto flex-1 h-10 px-3 rounded-full flex items-center justify-center gap-1.5 text-xs font-semibold ${
                  isDay ? 'ref-glass-day' : 'ref-glass-night'
                }`}
              >
                <TrafficCone className="w-4 h-4 text-emerald-500" />
                Traffic Signals
              </button>
            </div>
          )}

          {/* Mobile Bottom Sheet Drawer */}
          {mobileSheet !== 'none' && (
            <div className="pointer-events-auto fixed inset-0 z-40 flex flex-col justify-end bg-black/35 md:hidden">
              <div className="flex-1" onClick={() => setMobileSheet('none')} />
              <div className="relative">
                <button
                  onClick={() => setMobileSheet('none')}
                  aria-label="Close panel"
                  className="absolute top-3 right-3 z-50 w-7 h-7 rounded-full border border-current/20 bg-white/40 flex items-center justify-center"
                >
                  <X className="w-4 h-4" />
                </button>
                {mobileSheet === 'zone' ? (
                  <ZoneTelemetryPanel mobileDrawer />
                ) : (
                  <TrafficSignalsPanel mobileDrawer />
                )}
              </div>
            </div>
          )}
        </>
      )}

      {/* Bottom-Left Cinematic Teaser Mode Button (hidden during Guided Tour so it never overlaps!) */}
      {!introActive && !tourActive && (
        <button
          onClick={toggleTeaser}
          aria-label="Toggle Cinematic Teaser Mode"
          title="Cinematic Teaser Mode (T)"
          className={`pointer-events-auto fixed bottom-3 left-3 z-50 w-9 h-9 rounded-full flex items-center justify-center transition hover:scale-105 ${
            teaserActive
              ? 'bg-white/20 text-white border border-white/30'
              : isDay
                ? 'ref-glass-day'
                : 'ref-glass-night'
          }`}
        >
          <Film className="w-4 h-4" />
        </button>
      )}
    </div>
  );
};
