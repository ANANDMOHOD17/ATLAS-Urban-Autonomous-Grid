import {
  CongestionLevel,
  JunctionId,
  JunctionTelemetry,
  SignalAxis,
  SignalColor,
  SignalMode,
  SignalPhase,
} from './TrafficTypes';

/**
 * Headless Safety-First Adaptive Traffic Signal Controller (Zero React imports!)
 * Enforces strict phase sequence with mandatory yellow + all-red safety clearance:
 *   NS_GREEN → NS_YELLOW (3.2s) → ALL_RED_TO_EW (1.8s) → EW_GREEN → EW_YELLOW (3.2s) → ALL_RED_TO_NS (1.8s)
 * Includes a hard emergency-hold cap so NO junction can ever freeze infinitely!
 */

const YELLOW_DURATION = 3.2;
const ALL_RED_DURATION = 1.8;
const MIN_GREEN = 15;
const MAX_GREEN = 60;
const MAX_PRIORITY_HOLD_SEC = 18;

interface InternalJunctionState {
  id: JunctionId;
  label: string;
  phase: SignalPhase;
  timer: number;
  adaptiveGreenNS: number;
  adaptiveGreenEW: number;
  manualOverrideActive: boolean;
  priorityActive: boolean;
  priorityHoldSec: number;
  pendingTargetAxis: SignalAxis | null;
}

export class AdaptiveSignalController {
  private states: Record<JunctionId, InternalJunctionState>;

  constructor() {
    this.states = {
      J1: this.createState('J1', 'Downtown Junction', 'NS_GREEN', 22),
      J2: this.createState('J2', 'Greenview Junction', 'EW_GREEN', 20),
      J3: this.createState('J3', 'Tech & Logistics Junction', 'NS_GREEN', 24),
      J4: this.createState('J4', 'Medical Junction', 'EW_GREEN', 20),
    };
  }

  private createState(
    id: JunctionId,
    label: string,
    phase: SignalPhase,
    initialDuration: number
  ): InternalJunctionState {
    return {
      id,
      label,
      phase,
      timer: initialDuration,
      adaptiveGreenNS: 22,
      adaptiveGreenEW: 22,
      manualOverrideActive: false,
      priorityActive: false,
      priorityHoldSec: 0,
      pendingTargetAxis: null,
    };
  }

  private computeAdaptiveGreen(myQueue: number, otherQueue: number, fixedSec: number, mode: SignalMode): number {
    if (mode === 'fixed') return Math.max(MIN_GREEN, Math.min(MAX_GREEN, fixedSec));
    const effectiveMyQ = myQueue / 1.65;
    const effectiveOtherQ = otherQueue / 1.65;
    const diff = effectiveMyQ - effectiveOtherQ;
    const raw = 19 + effectiveMyQ * 4.2 + diff * 1.5;
    return Math.round(Math.max(MIN_GREEN, Math.min(MAX_GREEN, raw)));
  }

  /**
   * Requests a safe manual Force Green transition.
   * NEVER bypasses yellow or all-red clearance intervals!
   */
  requestForceGreen(junctionId: JunctionId, targetAxis: SignalAxis): void {
    const s = this.states[junctionId];
    if (!s) return;

    s.manualOverrideActive = true;
    s.pendingTargetAxis = targetAxis;

    if (targetAxis === 'ns' && s.phase === 'EW_GREEN') {
      s.phase = 'EW_YELLOW';
      s.timer = YELLOW_DURATION;
    } else if (targetAxis === 'ew' && s.phase === 'NS_GREEN') {
      s.phase = 'NS_YELLOW';
      s.timer = YELLOW_DURATION;
    } else if (targetAxis === 'ns' && s.phase === 'NS_GREEN') {
      s.timer = Math.max(s.timer, 15);
      s.manualOverrideActive = false;
      s.pendingTargetAxis = null;
    } else if (targetAxis === 'ew' && s.phase === 'EW_GREEN') {
      s.timer = Math.max(s.timer, 15);
      s.manualOverrideActive = false;
      s.pendingTargetAxis = null;
    }
  }

  /**
   * Safe emergency vehicle priority request with hard hold cap (prevents infinite 8s freeze!).
   */
  requestEmergencyPriority(junctionId: JunctionId, axis: SignalAxis): void {
    const s = this.states[junctionId];
    if (!s || s.priorityHoldSec >= MAX_PRIORITY_HOLD_SEC) return;
    s.priorityActive = true;
    if (axis === 'ns' && s.phase === 'EW_GREEN') {
      s.phase = 'EW_YELLOW';
      s.timer = Math.min(s.timer, YELLOW_DURATION);
    } else if (axis === 'ew' && s.phase === 'NS_GREEN') {
      s.phase = 'NS_YELLOW';
      s.timer = Math.min(s.timer, YELLOW_DURATION);
    } else if (
      (axis === 'ns' && s.phase === 'NS_GREEN') ||
      (axis === 'ew' && s.phase === 'EW_GREEN')
    ) {
      s.timer = Math.max(s.timer, 6);
    }
  }

  tick(
    deltaSec: number,
    mode: SignalMode,
    fixedGreenDuration: number,
    queues: Record<JunctionId, { ns: number; ew: number }>,
    priorityClear: Record<JunctionId, boolean>,
    fixedPerJunction?: Partial<Record<JunctionId, number>>
  ): void {
    (Object.keys(this.states) as JunctionId[]).forEach((id) => {
      const s = this.states[id];
      const q = queues[id];
      const jFixed = fixedPerJunction?.[id] ?? fixedGreenDuration;
      s.adaptiveGreenNS = this.computeAdaptiveGreen(q.ns, q.ew, jFixed, mode);
      s.adaptiveGreenEW = this.computeAdaptiveGreen(q.ew, q.ns, jFixed, mode);

      if (priorityClear[id]) {
        s.priorityActive = false;
        s.priorityHoldSec = Math.max(0, s.priorityHoldSec - deltaSec * 0.5);
      } else if (s.priorityActive) {
        s.priorityHoldSec += deltaSec;
        if (s.priorityHoldSec >= MAX_PRIORITY_HOLD_SEC) {
          s.priorityActive = false;
        }
      }

      s.timer -= deltaSec;
      if (s.timer > 0) return;

      switch (s.phase) {
        case 'NS_GREEN':
          s.phase = 'NS_YELLOW';
          s.timer = YELLOW_DURATION;
          break;
        case 'NS_YELLOW':
          s.phase = 'ALL_RED_TO_EW';
          s.timer = ALL_RED_DURATION;
          break;
        case 'ALL_RED_TO_EW':
          s.phase = 'EW_GREEN';
          s.timer = s.adaptiveGreenEW;
          if (s.pendingTargetAxis === 'ew') {
            s.manualOverrideActive = false;
            s.pendingTargetAxis = null;
          }
          break;
        case 'EW_GREEN':
          s.phase = 'EW_YELLOW';
          s.timer = YELLOW_DURATION;
          break;
        case 'EW_YELLOW':
          s.phase = 'ALL_RED_TO_NS';
          s.timer = ALL_RED_DURATION;
          break;
        case 'ALL_RED_TO_NS':
          s.phase = 'NS_GREEN';
          s.timer = s.adaptiveGreenNS;
          if (s.pendingTargetAxis === 'ns') {
            s.manualOverrideActive = false;
            s.pendingTargetAxis = null;
          }
          break;
      }
    });
  }

  getAxisState(junctionId: JunctionId, axis: SignalAxis): SignalColor {
    const p = this.states[junctionId].phase;
    if (axis === 'ns') {
      if (p === 'NS_GREEN') return 'green';
      if (p === 'NS_YELLOW') return 'yellow';
      return 'red';
    }
    if (p === 'EW_GREEN') return 'green';
    if (p === 'EW_YELLOW') return 'yellow';
    return 'red';
  }

  getTelemetry(queues: Record<JunctionId, { ns: number; ew: number }>): Record<JunctionId, JunctionTelemetry> {
    const out = {} as Record<JunctionId, JunctionTelemetry>;
    (Object.keys(this.states) as JunctionId[]).forEach((id) => {
      const s = this.states[id];
      const q = queues[id];
      const totalQ = q.ns + q.ew;
      const congestion: CongestionLevel = totalQ >= 7 ? 'heavy' : totalQ >= 3 ? 'moderate' : 'low';
      out[id] = {
        id,
        label: s.label,
        phase: s.phase,
        nsState: this.getAxisState(id, 'ns'),
        ewState: this.getAxisState(id, 'ew'),
        pedWalkNS: s.phase === 'NS_GREEN' && s.timer > 3,
        pedWalkEW: s.phase === 'EW_GREEN' && s.timer > 3,
        countdown: Math.max(0, Math.ceil(s.timer)),
        queueNS: q.ns,
        queueEW: q.ew,
        adaptiveGreenNS: s.adaptiveGreenNS,
        adaptiveGreenEW: s.adaptiveGreenEW,
        congestion,
        manualOverrideActive: s.manualOverrideActive,
        priorityActive: s.priorityActive,
      };
    });
    return out;
  }
}
