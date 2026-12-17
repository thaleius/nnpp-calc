/**
 * NNPP Reactor temperature rate of change (dT/dt) physics equations
 * matching Formulas_table.tex, Sections 2.3-2.7, and 4x relief valve dynamics.
 */

export const RELIEF_VALVE_COUNT = 4;
export const RELIEF_VALVE_COOLING_RATE_K_PER_S = -7.5;
export const RELIEF_VALVE_OPEN_DURATION_SEC = 10;
export const RELIEF_VALVE_COOLDOWN_SEC = 90;
export const RELIEF_VALVE_FW_REPLENISH_PCT = 10;
export const RELIEF_VALVE_FW_FLOW_M3_PER_S = 0.3;
export const COOLANT_RUNUP_TIME_SEC = 25;
export const COOLANT_RUNUP_DEFICIT_PER_PUMP_K = 62.5;

export interface TemperatureInput {
  controlRodInsertion: number;
  fuelLevel: number;
  feedwaterLevel: number;
  tempBelow500: boolean;
  feedwaterValves: boolean;
  coolantAlpha: boolean;
  coolantBeta: boolean;
  openReliefValves: number;
  meltdown: boolean;
  scram: boolean;
}

export interface RateTerm {
  id: string;
  category: 'Heating' | 'Cooling';
  label: string;
  rate: number;
  condition: string;
}

export interface ReliefValvePulseSummary {
  activeValves: number;
  instantRateKPerS: number;
  totalCoolingPerPulseK: number;
  openDurationSec: number;
  cooldownSec: number;
  cycleSec: number;
  sustainedAvgRateKPerS: number;
  fwReplenishPct: number;
  fwFlowM3PerS: number;
}

export interface EquilibriumInfo {
  status: 'achievable' | 'too-cold' | 'too-hot' | 'no-fuel';
  requiredRodPct: number | null;
  boundaryRateKPerS?: number;
}

export interface TemperatureBreakdown {
  terms: RateTerm[];
  totalHeating: number;
  totalCooling: number;
  netRate: number;
  nonRodRate: number;
  maxRodCoolingMagnitude: number;
  minAchievableRate: number;
  maxAchievableRate: number;
  fwEfficiency: number;
  singleCoolingUnitRate: number;
  reliefPulse: ReliefValvePulseSummary;
  equilibrium: EquilibriumInfo;
}

function clampPct(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(100, Math.max(0, value));
}

function clampReliefValves(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(RELIEF_VALVE_COUNT, Math.max(0, Math.round(value)));
}

/**
 * Evaluates all active heating and cooling terms and returns the full dT/dt breakdown.
 */
export function calculateTemperatureBreakdown(input: TemperatureInput): TemperatureBreakdown {
  const rodPct = clampPct(input.controlRodInsertion);
  const fuelPct = clampPct(input.fuelLevel);
  const fwPct = clampPct(input.feedwaterLevel);

  const rodDec = rodPct / 100;
  const fuelDec = fuelPct / 100;
  const fwDec = fwPct / 100;
  const rvCount = clampReliefValves(input.openReliefValves);

  const terms: RateTerm[] = [];

  // Fuel Heating
  const fuelRate = fuelDec > 0.75 ? 26 : 6 + 20 * fuelDec;
  terms.push({
    id: 'fuel-heating',
    category: 'Heating',
    label: 'Fuel Heating',
    rate: fuelRate,
    condition: fuelDec > 0.75 ? '[Fuel level] > 75%' : '[Fuel level] ≤ 75%'
  });

  // Meltdown Heating
  if (input.meltdown) {
    terms.push({
      id: 'meltdown-heating',
      category: 'Heating',
      label: 'Meltdown',
      rate: 18,
      condition: 'Meltdown active'
    });
  }

  // Control Rods
  const maxRodCoolingMagnitude =
    fuelDec <= 0 ? 0 : fuelDec > 0.75 ? 20 : 4 + 16 * fuelDec;
  const rodRate = -maxRodCoolingMagnitude * rodDec;
  terms.push({
    id: 'rod-cooling',
    category: 'Cooling',
    label: 'Control Rods',
    rate: rodRate,
    condition:
      fuelDec <= 0
        ? '[Fuel level] = 0%'
        : fuelDec > 0.75
          ? '[Fuel level] > 75%'
          : '0% < [Fuel level] ≤ 75%'
  });

  // Feedwater & Coolant Pumps
  const fwEfficiency = fwDec > 0.8 ? 1 : fwDec / 0.8;
  const singleCoolingUnitRate = -5 * fwEfficiency;
  const fwCondition = fwDec > 0.8 ? '[Feedwater level] > 80%' : '[Feedwater level] ≤ 80%';

  if (input.feedwaterValves) {
    terms.push({
      id: 'feedwater-cooling',
      category: 'Cooling',
      label: 'Feedwater Level',
      rate: singleCoolingUnitRate,
      condition: fwCondition
    });

    const pumpCount = (input.coolantAlpha ? 1 : 0) + (input.coolantBeta ? 1 : 0);
    if (pumpCount > 0) {
      const pumpLabel =
        input.coolantAlpha && input.coolantBeta
          ? 'Coolant Alpha & Beta'
          : input.coolantAlpha
            ? 'Coolant Alpha'
            : 'Coolant Beta';
      terms.push({
        id: 'coolant-pumps',
        category: 'Cooling',
        label: pumpLabel,
        rate: singleCoolingUnitRate * pumpCount,
        condition: fwCondition
      });
    }
  } else {
    terms.push({
      id: 'feedwater-closed',
      category: 'Cooling',
      label: 'Feedwater & Coolants',
      rate: 0,
      condition: 'Feedwater valve closed'
    });
  }

  // Low Temperature (< 500 K) — additive even at 0% fuel
  if (input.tempBelow500) {
    terms.push({
      id: 'low-temperature',
      category: 'Cooling',
      label: 'Low Temperature',
      rate: -1,
      condition: '[Temperature] < 500 K'
    });
  }

  // No Fuel (= 0%)
  if (fuelDec <= 0) {
    terms.push({
      id: 'no-fuel',
      category: 'Cooling',
      label: 'No Fuel',
      rate: -9,
      condition: '[Fuel level] = 0%'
    });
  }

  // SCRAM (requires Meltdown)
  if (input.meltdown && input.scram) {
    terms.push({
      id: 'scram',
      category: 'Cooling',
      label: 'SCRAM (Meltdown)',
      rate: -21,
      condition: 'SCRAM active during Meltdown'
    });
  }

  // Relief Valves
  if (rvCount > 0) {
    terms.push({
      id: 'relief-valves',
      category: 'Cooling',
      label: rvCount === 1 ? 'Relief Valve (×1 open)' : `Relief Valves (×${rvCount} stacked)`,
      rate: RELIEF_VALVE_COOLING_RATE_K_PER_S * rvCount,
      condition: '10 s open · 90 s cooldown'
    });
  }

  let totalHeating = 0;
  let totalCooling = 0;
  for (const term of terms) {
    if (term.rate >= 0) {
      totalHeating += term.rate;
    } else {
      totalCooling += term.rate;
    }
  }

  const netRate = totalHeating + totalCooling;
  const nonRodRate = netRate - rodRate;
  const minAchievableRate = nonRodRate - maxRodCoolingMagnitude;
  const maxAchievableRate = nonRodRate;

  let equilibrium: EquilibriumInfo;
  if (fuelDec <= 0) {
    equilibrium = { status: 'no-fuel', requiredRodPct: null };
  } else {
    const raw = (nonRodRate / maxRodCoolingMagnitude) * 100;
    if (raw < -1e-9) {
      equilibrium = {
        status: 'too-cold',
        requiredRodPct: null,
        boundaryRateKPerS: nonRodRate
      };
    } else if (raw > 100 + 1e-9) {
      equilibrium = {
        status: 'too-hot',
        requiredRodPct: null,
        boundaryRateKPerS: nonRodRate - maxRodCoolingMagnitude
      };
    } else {
      equilibrium = {
        status: 'achievable',
        requiredRodPct: Math.min(100, Math.max(0, raw))
      };
    }
  }

  const instantRateKPerS = RELIEF_VALVE_COOLING_RATE_K_PER_S * rvCount;
  const totalCoolingPerPulseK = instantRateKPerS * RELIEF_VALVE_OPEN_DURATION_SEC;
  const cycleSec = RELIEF_VALVE_OPEN_DURATION_SEC + RELIEF_VALVE_COOLDOWN_SEC;
  const reliefPulse: ReliefValvePulseSummary = {
    activeValves: rvCount,
    instantRateKPerS,
    totalCoolingPerPulseK,
    openDurationSec: RELIEF_VALVE_OPEN_DURATION_SEC,
    cooldownSec: RELIEF_VALVE_COOLDOWN_SEC,
    cycleSec,
    sustainedAvgRateKPerS: totalCoolingPerPulseK / cycleSec,
    fwReplenishPct: RELIEF_VALVE_FW_REPLENISH_PCT * rvCount,
    fwFlowM3PerS: RELIEF_VALVE_FW_FLOW_M3_PER_S * rvCount
  };

  return {
    terms,
    totalHeating,
    totalCooling,
    netRate,
    nonRodRate,
    maxRodCoolingMagnitude,
    minAchievableRate,
    maxAchievableRate,
    fwEfficiency,
    singleCoolingUnitRate,
    reliefPulse,
    equilibrium
  };
}

/**
 * Solves for the required control rod insertion (%) to achieve a target dT/dt (K/s).
 * Returns null when fuel level is 0% (control rods have 0 K/s effect).
 */
export function solveRodInsertionForRate(
  targetRate: number,
  breakdown: TemperatureBreakdown
): number | null {
  if (breakdown.maxRodCoolingMagnitude <= 0 || !Number.isFinite(targetRate)) {
    return null;
  }
  const raw = ((breakdown.nonRodRate - targetRate) / breakdown.maxRodCoolingMagnitude) * 100;
  return Math.min(100, Math.max(0, Number(raw.toFixed(1))));
}

/**
 * Generates concise contextual reactor notes and warnings based on NNPP research findings.
 */
export function getTemperatureNotes(
  input: TemperatureInput,
  breakdown: TemperatureBreakdown
): string[] {
  const notes: string[] = [];

  if (input.fuelLevel <= 0) {
    notes.push(
      'At 0% fuel, control rods have no effect (0 K/s) and baseline cooling is −3 K/s (−4 K/s below 500 K) — temperature cannot be stabilized.'
    );
  } else if (input.fuelLevel <= 75) {
    notes.push(
      'Fuel ≤ 75%: fuel heating and rod cooling scale linearly. In-game displays round to 1 decimal (e.g., 75.04% displays as 75.0%).'
    );
  }

  if (
    input.fuelLevel > 0 &&
    input.fuelLevel < 45 &&
    input.feedwaterValves &&
    input.coolantAlpha &&
    input.coolantBeta &&
    input.feedwaterLevel >= 80 &&
    !input.meltdown
  ) {
    notes.push(
      'Below ~45% fuel with coolant valves open, equilibrium cannot be reached — close coolant valves to stabilize.'
    );
  }

  if (!input.feedwaterValves) {
    notes.push(
      'Feedwater valve is closed: both feedwater cooling and coolant pump cooling are disabled (0 K/s).'
    );
  } else if (input.feedwaterLevel <= 80) {
    const effPct = (breakdown.fwEfficiency * 100).toFixed(0);
    notes.push(
      `Feedwater ≤ 80%: feedwater & coolant pump cooling efficiency is reduced to ${effPct}% (${breakdown.singleCoolingUnitRate.toFixed(2)} K/s per unit).`
    );
  }

  if (
    input.fuelLevel > 75 &&
    input.feedwaterValves &&
    input.feedwaterLevel < 32 &&
    !input.meltdown &&
    input.openReliefValves === 0
  ) {
    notes.push(
      'Feedwater < 32%: below the minimum feedwater threshold required to stabilize > 75% fuel even at 100% rod insertion.'
    );
  }

  if (input.meltdown && !input.scram) {
    notes.push(
      'Meltdown active (+18 K/s). SCRAM (−21 K/s) is available for a combined −3 K/s net modifier.'
    );
  }

  return notes;
}
