import { JunctionId } from './traffic/TrafficTypes';

export interface StrategyOutcome {
  strategy: string;
  avgSpeedKmh: number;
  avgQueue: number;
  avgWaitSec: number;
  throughputPerHour: number;
  congestionLabel: 'LOW' | 'MODERATE' | 'HEAVY';
}

export interface WhatIfResult {
  horizonMinutes: number;
  baselineVehicles: number;
  baselineQueue: number;
  strategies: StrategyOutcome[];
  timeline: { min: string; baseline: number; adaptive: number; fixed: number }[];
  assumptions: string;
}

/**
 * Isolated, deterministic 30-minute discrete-time traffic strategy comparison.
 * Never mutates the live Step 3 simulation state!
 * Compares Current Baseline vs Adaptive Signals vs Fixed Signals using the same starting queues & demand.
 */
export function runWhatIfComparison(
  startVehicles: number,
  startQueue: number,
  fixedGreenSec: number,
  junctionCount: number,
  _junctionIds?: JunctionId[]
): WhatIfResult {
  const veh = Math.max(12, startVehicles);
  const q0 = Math.max(2, startQueue);
  const jCount = Math.max(1, junctionCount);

  const simulate = (name: string, serviceRatePerTick: number): { series: number[]; outcome: StrategyOutcome } => {
    let q = q0;
    const series: number[] = [];
    // Arrival rate scales gently with active vehicle demand
    const arrivalBase = (veh / 56) * 1.45;
    let sumQ = 0;

    for (let step = 0; step < 6; step++) {
      // 6 steps × 5 min = 30 min horizon
      const wave = 1 + 0.14 * Math.sin(step * 0.9);
      const arrivals = arrivalBase * wave;
      q = Math.max(0.5, Math.min(42, q + arrivals - serviceRatePerTick));
      series.push(Number(q.toFixed(1)));
      sumQ += q;
    }

    const avgQ = sumQ / series.length;
    const avgSpeed = Math.max(8, Math.min(54, 46 - avgQ * 1.45));
    const avgWait = Math.max(3, (avgQ / jCount) * 4.2 + 4);
    const throughput = Math.round(veh * (avgSpeed / 22) * 18);
    const cong: StrategyOutcome['congestionLabel'] = avgQ >= 14 ? 'HEAVY' : avgQ >= 7 ? 'MODERATE' : 'LOW';

    return {
      series,
      outcome: {
        strategy: name,
        avgSpeedKmh: Number(avgSpeed.toFixed(1)),
        avgQueue: Number(avgQ.toFixed(1)),
        avgWaitSec: Number(avgWait.toFixed(1)),
        throughputPerHour: throughput,
        congestionLabel: cong,
      },
    };
  };

  // Fixed strategy service penalty if timing deviates from balanced 24–32s window
  const fixedPenalty = Math.abs(fixedGreenSec - 28) * 0.012;
  const baseSim = simulate('Current Baseline', 1.15);
  const adaptSim = simulate('Adaptive Signals', 1.52);
  const fixedSim = simulate(`Fixed (${fixedGreenSec}s)`, Math.max(0.82, 1.18 - fixedPenalty));

  const timeline = [5, 10, 15, 20, 25, 30].map((m, i) => ({
    min: `+${m}m`,
    baseline: baseSim.series[i],
    adaptive: adaptSim.series[i],
    fixed: fixedSim.series[i],
  }));

  return {
    horizonMinutes: 30,
    baselineVehicles: veh,
    baselineQueue: q0,
    strategies: [baseSim.outcome, adaptSim.outcome, fixedSim.outcome],
    timeline,
    assumptions: `Isolated discrete-time queuing model initialized at ${veh} vehicles and ${q0} queued across ${jCount} junctions. Simulation-based estimate, not guaranteed real-world outcome.`,
  };
}
