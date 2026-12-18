/**
 * Operational telemetry helpers for the main NNPP reactor & turbine calculator
 * matching NNPP Reactor Research (Sections 2.5, 2.8-2.12).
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

export const RAD_HAZMAT_WITH_FW_K = 3020;
export const RAD_LETHAL_WITH_FW_K = 3120;
export const RAD_HAZMAT_NO_FW_K = 2520;
export const RAD_LETHAL_NO_FW_K = 2640;
export const RAD_ZERO_FLOW_TESTED_MAX_K = 8000;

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

export interface RadiationHazardInfo {
  status: 'safe' | 'zero-flow' | 'fw-hazmat' | 'fw-lethal' | 'hazmat' | 'lethal';
  label: string;
  detail: string;
  severity: Severity;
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

/**
 * Evaluates control-room and turbine-room radiation hazard thresholds (Table 2.12).
 */
export function getRadiationHazard(tempK: number, hasSteamFlow: boolean): RadiationHazardInfo {
  const safeTemp = Number.isFinite(tempK) ? tempK : 0;

  if (!hasSteamFlow) {
    if (safeTemp <= RAD_ZERO_FLOW_TESTED_MAX_K) {
      return {
        status: 'zero-flow',
        label: 'No lethal rad. (0 m³/s flow)',
        detail: `Tested up to ${RAD_ZERO_FLOW_TESTED_MAX_K} K at 100% FW with no steam flow`,
        severity: 'safe'
      };
    }

    return {
      status: 'zero-flow',
      label: `Untested (> ${RAD_ZERO_FLOW_TESTED_MAX_K} K)`,
      detail: `Zero-flow safety only tested up to ${RAD_ZERO_FLOW_TESTED_MAX_K} K (at 100% FW)`,
      severity: 'warn'
    };
  }

  if (safeTemp >= RAD_LETHAL_WITH_FW_K) {
    return {
      status: 'lethal',
      label: 'Lethal (≥ 3120 K)',
      detail: 'Lethal radiation with active turbine steam flow',
      severity: 'danger'
    };
  }

  if (safeTemp >= RAD_HAZMAT_WITH_FW_K) {
    return {
      status: 'hazmat',
      label: 'Hazmat Req. (≥ 3020 K)',
      detail: 'Hazmat suit required with active steam flow',
      severity: 'warn'
    };
  }

  if (safeTemp >= RAD_LETHAL_NO_FW_K) {
    return {
      status: 'fw-lethal',
      label: 'Safe w/ FW',
      detail: 'Lethal (≥ 2640 K) if feedwater is lost',
      severity: 'warn'
    };
  }

  if (safeTemp >= RAD_HAZMAT_NO_FW_K) {
    return {
      status: 'fw-hazmat',
      label: 'Safe w/ FW',
      detail: 'Hazmat (≥ 2520 K) if feedwater is lost',
      severity: 'info'
    };
  }

  return {
    status: 'safe',
    label: 'Safe',
    detail: 'Below radiation hazard thresholds',
    severity: 'safe'
  };
}
