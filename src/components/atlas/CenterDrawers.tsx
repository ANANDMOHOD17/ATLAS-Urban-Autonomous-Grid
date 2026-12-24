import React from 'react';
import {
  ChevronDown,
  ChevronUp,
  Clock,
  Construction,
  Eye,
  EyeOff,
  Lock,
  MapPin,
  Play,
  Shield,
  X,
  Zap,
} from 'lucide-react';
import {
  ATLAS_ZONES,
  BASE_SMART_METERS,
  CONSTRUCTION_CARDS,
  ZoneKey,
  isZoneAllowedForRole,
  useAtlasStore,
} from '../../store/atlasStore';
import { useEnvironmentStore } from '../../store/environmentStore';
import { useEventStore } from '../../store/eventStore';
import { useCityStore } from '../../store/useCityStore';
import { computeDayNightState } from '../../environment/dayNight/dayNightCycle';

/**
 * Reference-Matched Center Drawers:
 * 1. Construction & Roadwork Detours
 * 2. Smart Grid & Adaptive Streetlights
 * 3. Federated AI, Edge Cameras & Privacy Audit
 */
export const CenterDrawers: React.FC = () => {
  const activeDrawer = useAtlasStore((s) => s.activeDrawer);
  const setActiveDrawer = useAtlasStore((s) => s.setActiveDrawer);
  const show3DTags = useAtlasStore((s) => s.show3DTags);
  const toggle3DTags = useAtlasStore((s) => s.toggle3DTags);
  const activeRole = useAtlasStore((s) => s.activeRole);
  const smartMeterOpen = useAtlasStore((s) => s.smartMeterOpen);
  const toggleSmartMeterOpen = useAtlasStore((s) => s.toggleSmartMeterOpen);
  const edgeCamOpen = useAtlasStore((s) => s.edgeCamOpen);
  const toggleEdgeCamOpen = useAtlasStore((s) => s.toggleEdgeCamOpen);

  const fedRound = useAtlasStore((s) => s.fedRound);
  const fedAccuracy = useAtlasStore((s) => s.fedAccuracy);
  const fedEpsilon = useAtlasStore((s) => s.fedEpsilon);
  const fedDigest = useAtlasStore((s) => s.fedDigest);
  const fedRunning = useAtlasStore((s) => s.fedRunning);
  const fedZones = useAtlasStore((s) => s.fedZones);
  const runFederatedRound = useAtlasStore((s) => s.runFederatedRound);

  const cityTimeHours = useEnvironmentStore((s) => s.cityTimeHours);
  const isDay = computeDayNightState(cityTimeHours).isDay;

  const roadworks = useEventStore((s) => s.roadworks);
  const deployRoadwork = useEventStore((s) => s.deployRoadwork);
  const clearRoadwork = useEventStore((s) => s.clearRoadwork);
  const gridSurges = useEventStore((s) => s.gridSurges);
  const toggleGridSurge = useEventStore((s) => s.toggleGridSurge);
  const selectPreset = useCityStore((s) => s.selectPreset);

  if (activeDrawer === 'none') return null;

  const isCentralAdmin = activeRole === 'central-admin';
  const anySurge = Object.values(gridSurges).some(Boolean);
  const cumulativeSaved = isDay ? '598.9' : '604.2';

  const renderHeader = (icon: React.ReactNode, title: string) => (
    <div className="px-5 py-3.5 flex items-center justify-between gap-3 border-b border-current/10 shrink-0">
      <div className="flex items-center gap-2.5 min-w-0">
        {icon}
        <h2 className="text-[14.5px] font-bold truncate">{title}</h2>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        <button
          onClick={toggle3DTags}
          className={`px-3 py-1 rounded-full text-[11px] font-semibold flex items-center gap-1.5 transition ${
            show3DTags ? 'bg-[#2563eb] text-white' : 'bg-current/10 opacity-75'
          }`}
        >
          {show3DTags ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
          3D Tags
        </button>
        <button
          onClick={() => setActiveDrawer('none')}
          aria-label="Close drawer"
          className="w-7 h-7 rounded-full border border-current/20 flex items-center justify-center hover:bg-black/10 transition"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );

  return (
    <div
      className={`pointer-events-auto fixed top-[60px] left-3 right-3 md:left-[316px] md:right-[324px] max-h-[calc(100vh-84px)] z-35 rounded-3xl flex flex-col overflow-hidden ${
        isDay ? 'ref-glass-day' : 'ref-glass-night'
      }`}
      style={{ zIndex: 35 }}
    >
      {/* 1. CONSTRUCTION & ROADWORK DETOURS */}
      {activeDrawer === 'construction' && (
        <>
          {renderHeader(
            <Construction className="w-4 h-4 text-amber-600" />,
            'Construction & Roadwork Detours'
          )}
          <div className="flex-1 overflow-y-auto no-scrollbar p-5 space-y-4">
            <div className="space-y-2.5">
              <p className="text-xs opacity-80">
                Active 3D roadwork zones trigger automatic lane-merge signaling and dynamic detour routing.
              </p>
              <button
                onClick={() => {
                  selectPreset('zone-c-work');
                  setActiveDrawer('none');
                }}
                className="px-4 py-1.5 rounded-full bg-[#2563eb] hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition shadow-sm"
              >
                <MapPin className="w-3.5 h-3.5" />
                Focus Roadwork in 3D
              </button>
            </div>

            <div className="grid grid-cols-1 xl:grid-cols-3 gap-3">
              {CONSTRUCTION_CARDS.map((card) => {
                const active = roadworks[card.zone].active;
                return (
                  <div
                    key={card.zone}
                    className={`rounded-2xl p-4 flex flex-col justify-between gap-3 ${
                      isDay ? 'ref-card-day' : 'ref-card-night'
                    }`}
                  >
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-[10px] font-bold opacity-75">
                          ZONE {card.zone}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full font-mono text-[9px] font-bold ${
                            active
                              ? 'bg-amber-500/25 text-amber-700 dark:text-amber-300 border border-amber-500/35'
                              : 'bg-slate-500/15 opacity-70 border border-current/15'
                          }`}
                        >
                          {active ? 'LANE CLOSED' : 'CLEARED'}
                        </span>
                      </div>
                      <h3 className="text-[13px] font-bold leading-snug">{card.title}</h3>
                      <p className="text-[10.5px] font-semibold text-amber-700 dark:text-amber-400 leading-snug">
                        {card.corridor}
                      </p>
                      <p className="text-[11px] opacity-75 leading-relaxed">{card.description}</p>
                    </div>

                    <div className="space-y-2.5">
                      <div className="grid grid-cols-2 gap-2">
                        <div className="rounded-xl p-2 bg-current/5">
                          <div className="text-[9.5px] opacity-65">Finish</div>
                          <div className="text-[11px] font-bold flex items-center gap-1 mt-0.5">
                            <Clock className="w-3 h-3 opacity-60" />
                            {card.finish}
                          </div>
                        </div>
                        <div className="rounded-xl p-2 bg-current/5">
                          <div className="text-[9.5px] opacity-65">Delay</div>
                          <div className="text-[11px] font-bold text-amber-700 dark:text-amber-400 mt-0.5">
                            {card.delay}
                          </div>
                        </div>
                      </div>

                      <button
                        onClick={() => (active ? clearRoadwork(card.zone) : deployRoadwork(card.zone))}
                        className={`w-full py-2 rounded-full text-[11px] font-bold transition ${
                          active
                            ? isDay
                              ? 'bg-white/60 hover:bg-white border border-slate-900/15 text-slate-900'
                              : 'bg-white/15 hover:bg-white/25 text-white border border-white/20'
                            : 'bg-amber-500 hover:bg-amber-600 text-white shadow-sm'
                        }`}
                      >
                        {active ? 'Clear / Reopen Lane' : 'Deploy Roadwork in 3D'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </>
      )}

      {/* 2. SMART GRID & ADAPTIVE STREETLIGHTS */}
      {activeDrawer === 'smart-grid' && (
        <>
          {renderHeader(
            <Zap className="w-4 h-4 text-[#2563eb]" />,
            'Smart Grid & Adaptive Streetlights'
          )}
          <div className="flex-1 overflow-y-auto no-scrollbar p-5 space-y-4">
            {/* 4 Top KPI Cards */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <div className={`rounded-2xl p-3.5 ${isDay ? 'ref-card-day' : 'ref-card-night'}`}>
                <p className="font-mono text-[9.5px] uppercase opacity-65">STREETLIGHTS</p>
                <p className="text-[19px] font-bold mt-1">{isDay ? 'Day OFF' : 'Adaptive'}</p>
                <p className="text-[10.5px] opacity-70 mt-0.5">
                  {isDay ? 'Daylight Harvest' : '3@100% · 7@30%'}
                </p>
              </div>
              <div className={`rounded-2xl p-3.5 ${isDay ? 'ref-card-day' : 'ref-card-night'}`}>
                <p className="font-mono text-[9.5px] uppercase opacity-65">CUMULATIVE SAVED</p>
                <p className="text-[19px] font-bold text-emerald-600 dark:text-emerald-400 mt-1">
                  {cumulativeSaved}
                </p>
                <p className="text-[10.5px] opacity-70 mt-0.5">kWh Saved</p>
              </div>
              <div className={`rounded-2xl p-3.5 ${isDay ? 'ref-card-day' : 'ref-card-night'}`}>
                <p className="font-mono text-[9.5px] uppercase opacity-65">TRANSFORMER BUS</p>
                <p className={`text-[19px] font-bold mt-1 ${anySurge ? 'text-red-500' : 'text-[#2563eb] dark:text-blue-400'}`}>
                  {anySurge ? '214.8' : '230.4'}
                </p>
                <p className="text-[10.5px] opacity-70 mt-0.5">Volts RMS</p>
              </div>
              <div className={`rounded-2xl p-3.5 flex flex-col justify-between ${isDay ? 'ref-card-day' : 'ref-card-night'}`}>
                <p className="font-mono text-[9.5px] uppercase opacity-65">FAULT SIMULATION</p>
                <button
                  onClick={() => toggleGridSurge('A')}
                  className={`mt-2 w-full py-2 rounded-full text-[11px] font-bold text-white transition shadow-sm ${
                    gridSurges.A ? 'bg-red-600 hover:bg-red-700' : 'bg-amber-500 hover:bg-amber-600'
                  }`}
                >
                  {gridSurges.A ? 'Clear Surge' : 'Simulate Surge'}
                </button>
              </div>
            </div>

            {/* Expandable Smart Meter Table */}
            <div className={`rounded-2xl overflow-hidden ${isDay ? 'ref-card-day' : 'ref-card-night'}`}>
              <button
                onClick={toggleSmartMeterOpen}
                className="w-full px-4 py-3 flex items-center justify-between gap-2 text-left border-b border-current/10"
              >
                <span className="text-[12.5px] font-bold flex items-center gap-1.5">
                  Transformer & Smart Meter Telemetry
                  {smartMeterOpen ? <ChevronUp className="w-3.5 h-3.5 opacity-60" /> : <ChevronDown className="w-3.5 h-3.5 opacity-60" />}
                </span>
                <span className="font-mono text-[10px] font-semibold text-emerald-700 dark:text-emerald-300 flex items-center gap-1">
                  <Lock className="w-3 h-3" />
                  {isCentralAdmin ? 'Central Admin: [REDACTED // ON-DEVICE ONLY]' : 'Zone-Scoped Enclave'}
                </span>
              </button>

              {smartMeterOpen && (
                <div className="overflow-x-auto">
                  <table className="w-full text-[11px] text-left">
                    <thead className="font-mono text-[9.5px] uppercase opacity-65 border-b border-current/10">
                      <tr>
                        <th className="py-2.5 px-4">ZONE</th>
                        <th className="py-2.5 px-2">METER ID</th>
                        <th className="py-2.5 px-2">SUBSCRIBER</th>
                        <th className="py-2.5 px-2">LOAD / VOLTAGE</th>
                        <th className="py-2.5 px-4">STATUS</th>
                      </tr>
                    </thead>
                    <tbody>
                      {BASE_SMART_METERS.map((m) => {
                        const allowed = isZoneAllowedForRole(activeRole, m.zone);
                        const surging = gridSurges[m.zone];
                        return (
                          <tr key={m.meterId} className="border-b border-current/8 last:border-b-0">
                            <td className="py-2.5 px-4 font-bold text-[#2563eb] dark:text-blue-400 whitespace-nowrap">
                              Zone {m.zone}
                            </td>
                            <td className="py-2.5 px-2 font-mono text-[10px]">
                              {allowed ? m.meterId : (
                                <span className="text-emerald-700 dark:text-emerald-400">[REDACTED // ON-DEVICE ONLY]</span>
                              )}
                            </td>
                            <td className="py-2.5 px-2">
                              {allowed ? m.subscriber : (
                                <span className="font-mono text-[10px] text-emerald-700 dark:text-emerald-400">[REDACTED // ON-DEVICE ONLY]</span>
                              )}
                            </td>
                            <td className="py-2.5 px-2 font-mono text-[10px] whitespace-nowrap">
                              {(surging ? m.loadKw * 2.1 : m.loadKw).toFixed(1)} kW · {(surging ? m.voltageV - 14.2 : m.voltageV).toFixed(1)} V
                            </td>
                            <td className="py-2.5 px-4">
                              <span
                                className={`px-2 py-0.5 rounded-full font-mono text-[9px] font-bold ${
                                  surging
                                    ? isDay ? 'bg-red-600/18 text-red-900' : 'bg-red-500/22 text-red-300'
                                    : isDay ? 'bg-emerald-600/18 text-emerald-900' : 'bg-emerald-500/22 text-emerald-300'
                                }`}
                              >
                                {surging ? 'SURGE' : 'NORMAL'}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </>
      )}

      {/* 3. FEDERATED AI, EDGE CAMERAS & PRIVACY AUDIT */}
      {activeDrawer === 'federated' && (
        <>
          {renderHeader(
            <Shield className="w-4 h-4 text-emerald-600" />,
            'Federated AI, Edge Cameras & Privacy Audit'
          )}
          <div className="flex-1 overflow-y-auto no-scrollbar p-5 space-y-4">
            {/* Top Summary Bar */}
            <div className={`rounded-2xl p-4 flex flex-wrap items-center justify-between gap-4 ${isDay ? 'ref-card-day' : 'ref-card-night'}`}>
              <div className="flex flex-wrap items-center gap-6">
                <div>
                  <p className="font-mono text-[9.5px] uppercase opacity-65">FEDAVG ACCURACY</p>
                  <p className="text-[22px] font-bold text-emerald-600 dark:text-emerald-400 leading-tight">
                    {fedAccuracy.toFixed(1)}%
                  </p>
                </div>
                <div>
                  <p className="font-mono text-[9.5px] uppercase opacity-65">ROUND</p>
                  <p className="text-[22px] font-bold leading-tight">#{fedRound}</p>
                </div>
                <div>
                  <p className="font-mono text-[9.5px] uppercase opacity-65">PRIVACY BUDGET</p>
                  <p className="text-[22px] font-bold font-mono text-[#2563eb] dark:text-blue-400 leading-tight">
                    ε = {fedEpsilon.toFixed(1)}
                  </p>
                </div>
              </div>
              <button
                onClick={runFederatedRound}
                disabled={fedRunning}
                className="px-4 py-2.5 rounded-full bg-[#2563eb] hover:bg-blue-700 disabled:opacity-60 text-white text-xs font-bold flex items-center gap-2 transition shadow-md"
              >
                <Play className="w-3.5 h-3.5" />
                {fedRunning ? 'Training Round...' : 'Run Federated Learning Round'}
              </button>
            </div>

            {/* 4-Step Pipeline */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
              {[
                { t: '1. Local Edge Training', s: 'On-device zone RAM' },
                { t: '2. Differential Privacy ε=0.8', s: 'Calibrated noise clipping' },
                { t: '3. AES-256 Encryption', s: 'Zero raw images sent' },
                { t: '4. Global FedAvg Sync', s: 'All 4 zones updated' },
              ].map((st) => (
                <div key={st.t} className={`rounded-2xl p-3 ${isDay ? 'ref-card-day' : 'ref-card-night'}`}>
                  <p className="text-[11.5px] font-bold">{st.t}</p>
                  <p className="text-[10px] opacity-70 mt-1">{st.s}</p>
                </div>
              ))}
            </div>

            {/* 4 Zone Stat Cards */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
              {fedZones.map((fz) => (
                <div key={fz.zone} className={`rounded-2xl p-3 ${isDay ? 'ref-card-day' : 'ref-card-night'}`}>
                  <div className="flex items-center justify-between font-mono text-[10px] font-bold">
                    <span className="text-[#2563eb] dark:text-blue-400">ZONE {fz.zone}</span>
                    <span className="text-emerald-600 dark:text-emerald-400">{fz.accuracy.toFixed(1)}%</span>
                  </div>
                  <p className="font-mono text-[11.5px] font-bold mt-1.5">
                    {fz.samples.toLocaleString()} samples
                  </p>
                  <p className="font-mono text-[9.5px] opacity-65 mt-0.5">
                    {fz.payloadKb} KB · σ={fz.sigma}
                  </p>
                </div>
              ))}
            </div>

            {/* Architecture Comparison */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              <div className={`rounded-2xl p-3.5 ${isDay ? 'ref-card-day' : 'ref-card-night'}`}>
                <div className="flex items-center justify-between mb-2">
                  <span className="text-[12px] font-bold">Local Edge RAM</span>
                  <span className={`px-2 py-0.5 rounded-full font-mono text-[8.5px] font-bold ${isDay ? 'bg-amber-500/28 text-amber-950' : 'bg-amber-500/22 text-amber-300'}`}>
                    NEVER LEAVES ZONE
                  </span>
                </div>
                <div className="space-y-1.5 text-[10.5px] font-mono">
                  <div className="flex justify-between gap-2">
                    <span className="opacity-70">4K Optical / Plates</span>
                    <span className="font-semibold">Local RAM (30s TTL)</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="opacity-70">Meter Readings</span>
                    <span className="font-semibold">Zone Enclave Isolated</span>
                  </div>
                </div>
              </div>

              <div className={`rounded-2xl p-3.5 ${isDay ? 'ref-card-day' : 'ref-card-night'}`}>
                <div className="flex items-center justify-between mb-2">
                  <span className="text-[12px] font-bold flex items-center gap-1.5">
                    <Shield className="w-3.5 h-3.5 text-emerald-500" />
                    Central Cloud Server
                  </span>
                  <span className={`px-2 py-0.5 rounded-full font-mono text-[8.5px] font-bold ${isDay ? 'bg-emerald-600/20 text-emerald-900' : 'bg-emerald-500/22 text-emerald-300'}`}>
                    WEIGHTS ONLY
                  </span>
                </div>
                <div className="space-y-1.5 text-[10.5px] font-mono">
                  <div className="flex justify-between gap-2">
                    <span className="opacity-70">Raw Feeds / IDs</span>
                    <span className="text-emerald-700 dark:text-emerald-400 font-semibold">[REDACTED // ON-DEVICE]</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="opacity-70">Weight Digest</span>
                    <span className="text-[#2563eb] dark:text-blue-400 font-semibold">{fedDigest}</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Expandable Edge Camera Enclave Streams */}
            <div className={`rounded-2xl overflow-hidden ${isDay ? 'ref-card-day' : 'ref-card-night'}`}>
              <button
                onClick={toggleEdgeCamOpen}
                className="w-full px-4 py-3 flex items-center justify-between text-left border-b border-current/10"
              >
                <span className="text-[12px] font-bold flex items-center gap-1.5">
                  Edge Camera Enclave Streams
                  {edgeCamOpen ? <ChevronUp className="w-3.5 h-3.5 opacity-60" /> : <ChevronDown className="w-3.5 h-3.5 opacity-60" />}
                </span>
                <span className="text-[10px] opacity-70">Showing live feeds for authorized zone only</span>
              </button>
              {edgeCamOpen && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 p-3.5">
                  {(['A', 'B', 'C', 'D'] as ZoneKey[]).map((z) => {
                    const meta = ATLAS_ZONES[z];
                    const allowed = isZoneAllowedForRole(activeRole, z);
                    return (
                      <div key={z} className="rounded-xl p-2.5 bg-current/5 flex items-center justify-between font-mono text-[10px]">
                        <div>
                          <div className="font-bold">
                            CAM-{meta.junctionId} · Zone {z}
                          </div>
                          <div className="opacity-70 mt-0.5">
                            {allowed ? 'ATL-9412 · Sedan' : '[REDACTED // ON-DEVICE]'}
                          </div>
                        </div>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[8.5px] font-bold ${
                            allowed
                              ? isDay ? 'bg-emerald-600/20 text-emerald-900' : 'bg-emerald-500/22 text-emerald-300'
                              : 'bg-slate-500/20 opacity-75'
                          }`}
                        >
                          {allowed ? 'LOCAL RAM' : 'LOCKED'}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
};
