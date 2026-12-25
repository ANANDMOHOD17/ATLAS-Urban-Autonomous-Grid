import { useAtlasStore } from './atlasStore';
import { useCameraStore } from './cameraStore';
import { useEdgeAIStore } from './edgeAiStore';
import { usePrivacyStore } from './privacyStore';
import { useTrafficMgmtStore } from './trafficMgmtStore';
import { useEmergencyStore } from './emergencyStore';
import { useAnomalyStore } from './anomalyStore';
import { useFLStore } from './flStore';
import { useMaintenanceStore } from './maintenanceStore';
import { useSecurityStore } from './securityStore';
import { useCommandStore } from './commandStore';
import { useAnalyticsStore } from './analyticsStore';
import { useTwinStore } from './twinStore';

export type ManagedModalKey =
  | 'drawer'
  | 'cctv'
  | 'cameras'
  | 'edgeAi'
  | 'privacy'
  | 'trafficMgmt'
  | 'emergency'
  | 'anomaly'
  | 'fl'
  | 'health'
  | 'security'
  | 'command'
  | 'analytics'
  | 'twin';

/**
 * Ensures only ONE major modal/drawer/theater panel stays open at a time
 * so overlapping overlays never stack on desktop or mobile.
 */
export function closeAllPanels(except?: ManagedModalKey): void {
  if (except !== 'drawer') useAtlasStore.getState().setActiveDrawer('none');
  if (except !== 'cctv') useAtlasStore.getState().setCctvExpanded(false);
  if (except !== 'cameras') useCameraStore.getState().setActiveView('none');
  if (except !== 'edgeAi') useEdgeAIStore.getState().setPanelOpen(false);
  if (except !== 'privacy') usePrivacyStore.getState().setPanelOpen(false);
  if (except !== 'trafficMgmt') useTrafficMgmtStore.getState().setPanelOpen(false);
  if (except !== 'emergency') useEmergencyStore.getState().setPanelOpen(false);
  if (except !== 'anomaly') useAnomalyStore.getState().setPanelOpen(false);
  if (except !== 'fl') useFLStore.getState().setPanelOpen(false);
  if (except !== 'health') useMaintenanceStore.getState().setPanelOpen(false);
  if (except !== 'security') useSecurityStore.getState().setPanelOpen(false);
  if (except !== 'command') useCommandStore.getState().setPanelOpen(false);
  if (except !== 'analytics') useAnalyticsStore.getState().setPanelOpen(false);
  if (except !== 'twin') useTwinStore.getState().setPanelOpen(false);
}
