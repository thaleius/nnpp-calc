/**
 * Operational telemetry helpers for the main NNPP reactor & turbine calculator
 * matching NNPP Reactor Research (Sections 2.5, 2.8-2.11).
 */

export const EXTERNAL_GRID_SUPPLY_KW = 26000;
export const AUX_GENERATORS_SUPPLY_KW = 17000;
export const COOLANT_PUMPS_DEMAND_KW = 12000;
export const DC_BUS_DEMAND_KW = 5000;

export const FWP_CAVITATION_UTIL_PCT = 80;
export const FWP_CAVITATION_RPM = 2559;
export const SINGLE_FWP_SAFE_TEMP_K = 1750;
export const RV_BACKUP_MAX_TEMP_K = 2180;
export const RV_BACKUP_TOTAL_FLOW_M3_S = 1.2;

export type Severity = 'safe' | 'info' | 'warn' | 'danger';

export interface CalcNote {
  text: string;
  severity: 'info' | 'warn' | 'danger';
}

export interface FeedwaterPumpTelemetry {
  rpm: number;
  powerPerPumpKW: number;
  pumpCount: 1 | 2;
  totalFwpPowerKW: number;
  totalPlantDemandKW: number;
  externalGridMarginKW: number;
  cavitating: boolean;
  wearInterval: string;
  wearSeverity: Severity;
  rvBackupCapable: boolean;
}

export interface TurbineDamageInfo {
  wearInterval: string;
  severity: Severity;
  regime: 'idle' | 'sqrt' | 'rational';
}

/**
 * Feedwater pump RPM from utilisation percentage (Eq. 2.1).
 */
export function feedwaterPumpRpm(utilPct: number): number {
  if (!Number.isFinite(utilPct)) return 0;
  return Math.max(0, utilPct) * 32;
}

/**
 * Single feedwater pump electrical power demand in kW from utilisation percentage (Eq. 2.2).
 */
export function feedwaterPumpPowerKW(utilPct: number): number {
  if (!Number.isFinite(utilPct)) return 0;
  const u = Math.max(0, utilPct);
  return u * u * 0.5;
}

/**
 * Computes feedwater pump speed, cavitation wear, electrical power demand, and 4x RV backup capability.
 */
export function getFeedwaterPumpTelemetry(
  utilPct: number,
  singlePump: boolean,
  tempK: number
): FeedwaterPumpTelemetry {
  const safeUtil = Number.isFinite(utilPct) ? Math.max(0, utilPct) : 0;
  const safeTemp = Number.isFinite(tempK) ? tempK : 0;

  const rpm = feedwaterPumpRpm(safeUtil);
  const powerPerPumpKW = feedwaterPumpPowerKW(safeUtil);
  const pumpCount: 1 | 2 = singlePump ? 1 : 2;
  const totalFwpPowerKW = powerPerPumpKW * pumpCount;
  const totalPlantDemandKW = COOLANT_PUMPS_DEMAND_KW + DC_BUS_DEMAND_KW + totalFwpPowerKW;
  const externalGridMarginKW = EXTERNAL_GRID_SUPPLY_KW - totalPlantDemandKW;
  const cavitating = safeUtil >= 79.95;
  const rvBackupCapable = safeTemp <= RV_BACKUP_MAX_TEMP_K;

  let wearInterval: string;
  let wearSeverity: Severity;

  if (safeUtil <= FWP_CAVITATION_UTIL_PCT) {
    wearInterval = '10 s / pt';
    wearSeverity = 'safe';
  } else if (safeUtil <= 82) {
    wearInterval = '~4 s / pt';
    wearSeverity = 'warn';
  } else if (safeUtil <= 85) {
    wearInterval = '~2.2 s / pt';
    wearSeverity = 'warn';
  } else if (safeUtil <= 87) {
    wearInterval = '~1.7 s / pt';
    wearSeverity = 'warn';
  } else if (safeUtil <= 90) {
    wearInterval = '~1.26 s / pt';
    wearSeverity = 'danger';
  } else if (safeUtil <= 92) {
    wearInterval = '~1.05 s / pt';
    wearSeverity = 'danger';
  } else if (safeUtil <= 95) {
    wearInterval = '~0.875 s / pt';
    wearSeverity = 'danger';
  } else if (safeUtil <= 97) {
    wearInterval = '~0.775 s / pt';
    wearSeverity = 'danger';
  } else {
    wearInterval = '~0.675 s / pt';
    wearSeverity = 'danger';
  }

  return {
    rpm,
    powerPerPumpKW,
    pumpCount,
    totalFwpPowerKW,
    totalPlantDemandKW,
    externalGridMarginKW,
    cavitating,
    wearInterval,
    wearSeverity,
    rvBackupCapable
  };
}

/**
 * Computes turbine vibration damage interval and flow-rate regime from Table 2.9.
 */
export function getTurbineDamageInfo(flowRate: number, vibrationUm: number): TurbineDamageInfo {
  const safeFr = Number.isFinite(flowRate) ? Math.max(0, flowRate) : 0;
  const safeVib = Number.isFinite(vibrationUm) ? Math.max(0, vibrationUm) : 0;

  if (safeFr <= 0.001) {
    return { wearInterval: 'Idle', severity: 'safe', regime: 'idle' };
  }

  const regime: 'sqrt' | 'rational' = safeFr < 9 ? 'sqrt' : 'rational';

  let wearInterval: string;
  let severity: Severity;

  if (safeVib < 100 && safeFr < 10.17) {
    wearInterval = '10 s / pt';
    severity = 'safe';
  } else if (safeVib < 115) {
    wearInterval = '~4 s / pt';
    severity = 'warn';
  } else if (safeVib < 125) {
    wearInterval = '~2.5 s / pt';
    severity = 'warn';
  } else if (safeVib < 135) {
    wearInterval = '~2 s / pt';
    severity = 'warn';
  } else if (safeVib < 145) {
    wearInterval = '~1.4 s / pt';
    severity = 'danger';
  } else if (safeVib < 155) {
    wearInterval = '~1.25 s / pt';
    severity = 'danger';
  } else if (safeVib < 165) {
    wearInterval = '~1 s / pt';
    severity = 'danger';
  } else if (safeVib < 200) {
    wearInterval = '~0.9 s / pt';
    severity = 'danger';
  } else {
    wearInterval = '< 0.5 s / pt';
    severity = 'danger';
  }

  return { wearInterval, severity, regime };
}
