<script lang="ts">
  import LZString from 'lz-string';
  import Checkbox from "$lib/components/Checkbox.svelte";
  import Display from "$lib/components/Display.svelte";
  import TurbineUtil from "$lib/components/TurbineUtil.svelte";
  import { dExc, dFR, dFRV, dT, excess_unc, FR, FR_power, FR_power_unc, FR_unc, FRV, FRV_unc, fw_flow, fw_flow_unc, fw_flow_util, fw_flow_util_unc, fw_util, fw_util_unc, power, power_unc, pressure, pressure_unc, rpm, rpm_unc, T, T_fwFlow, T_fwFlow_unc, T_unc, vibration, vibration_unc } from "$lib/functions";
  import { page } from '$app/state';
  import { BottomNav, BottomNavItem, Clipboard } from "flowbite-svelte";
  import { resolve } from '$app/paths';
  import { goto } from '$app/navigation';
  import { notesPre } from '$lib/api';
  import { emptyCalc, Socket, type CalcResult } from '$lib/socket';
  import Chart from '$lib/components/Chart.svelte';
  import { untrack } from 'svelte';
  import Stack from '$lib/components/Stack.svelte';
  import TurbineSim from '$lib/components/TurbineSim.svelte';
  import TemperatureCalculator from '$lib/components/TemperatureCalculator.svelte';
  import {
    EXTERNAL_GRID_SUPPLY_KW,
    getFeedwaterPumpTelemetry,
    getRadiationHazard,
    getTurbineDamageInfo,
    RV_BACKUP_MAX_TEMP_K,
    SINGLE_FWP_SAFE_TEMP_K,
    type CalcNote
  } from '$lib/calc-telemetry';

  let temp = $state({
    value: 423,
    uncertainty: 0
  });
  let pres = $derived(pressure(temp.value));
  let pres_unc = $state(0);

  let flowRate1 = $state({
    value: 0,
    uncertainty: 0
  });
  let flowRate2 = $state({
    value: 0,
    uncertainty: 0
  });

  let flowRateValve1 = $state({
    value: 0,
    uncertainty: 0
  });
  let flowRateValve2 = $state({
    value: 0,
    uncertainty: 0
  });

  let powerOutput1 = $state({
    value: 0,
    uncertainty: 0
  });
  let powerOutput2 = $state({
    value: 0,
    uncertainty: 0
  });

  let rpm1 = $derived({
    value: rpm(flowRate1.value),
    uncertainty: rpm_unc(flowRate1.uncertainty)
  });
  let rpm2 = $derived({
    value: rpm(flowRate2.value),
    uncertainty: rpm_unc(flowRate2.uncertainty)
  });

  let vibration1 = $derived({
    value: vibration(flowRate1.value),
    uncertainty: vibration_unc(flowRate1.value, flowRate1.uncertainty)
  });

  let vibration2 = $derived({
    value: vibration(flowRate2.value),
    uncertainty: vibration_unc(flowRate2.value, flowRate2.uncertainty)
  });

  let turbsToPrimary = $state(false);
  let singleFWpump = $state(false);
  
  let excess = $state({
    value: 0,
    uncertainty: 0
  });

  let feedwater_flow = $state({
    value: fw_flow(temp.value),
    uncertainty: fw_flow_unc(temp.value, temp.uncertainty)
  })
  let feedwater_util = $state({
    value: fw_util(feedwater_flow.value),
    uncertainty: fw_util_unc(feedwater_flow.value, feedwater_flow.uncertainty)
  })

  let preset = $state(-1);

  let notes: CalcNote[] = $state([]);

  let fwpTelemetry = $derived(
    getFeedwaterPumpTelemetry(feedwater_util.value, singleFWpump, temp.value)
  );
  let hasSteamFlow = $derived(flowRate1.value > 0.001 || flowRate2.value > 0.001);
  let radiationHazard = $derived(getRadiationHazard(temp.value, hasSteamFlow));

  const Temp = 1;
  const Excess = 2;
  const FlowRateValve = 3;
  const FlowRate = 4;
  const Output = 5;
  const FWFlow = 6;
  const FWUtil = 7;

  const combinations = [
    [1, 3],    // temp & flow rate valve
    [1, 4],    // temp & flow rate

    [1, 5],    // temp & power output

    [2, 3],    // excess & frv

    [1, 2],    // temp & excess
    [1, 2, 3], // temp & excess & frv

    [6, 2, 3], // fw flow & excess & frv
    [7, 2, 3], // fw util & excess & frv
  ];

  let checked: Record<string, boolean> = $state({
    tempEdit: false,
    excEdit: false,
    frEdit: false,
    frvEdit: false,
    outEdit: false,
    fwFlowEdit: false,
    fwUtilEdit: false
  });

  let lastEdited: 0|1|2 = 0;

  const handleEdit = (v: 1|2) => {
    lastEdited = v;
  }

  const getPath = () => page.params.path?.replace(/\//g, '') as profileType || 'calc';

  $effect(() => {
    let currentNotes: CalcNote[] = [];
    if (checked.tempEdit) {
      temp.uncertainty = 0;
      pres_unc = pressure_unc(temp.value, 0);
    } else {
      pres_unc = pressure_unc(temp.value, temp.uncertainty);
    }
    if (checked.fwFlowEdit && !checked.tempEdit) {
      temp.value = T_fwFlow(feedwater_flow.value);
      temp.uncertainty = T_fwFlow_unc(feedwater_flow.value);

      feedwater_util.value = fw_util(feedwater_flow.value, singleFWpump);
      feedwater_util.uncertainty = fw_util_unc(feedwater_flow.value, feedwater_flow.uncertainty, singleFWpump);
    } else if (checked.fwUtilEdit && !checked.tempEdit) {
      const
        fwFlow = fw_flow_util(feedwater_util.value, singleFWpump),
        fwFlow_unc = fw_flow_util_unc(feedwater_util.value, feedwater_util.uncertainty, singleFWpump);

      feedwater_flow.value = fwFlow;
      feedwater_flow.uncertainty = fwFlow_unc;

      temp.value = T_fwFlow(fwFlow);
      temp.uncertainty = T_fwFlow_unc(fwFlow);
    }
    if ((checked.tempEdit || checked.fwFlowEdit || checked.fwUtilEdit) && checked.excEdit) {
      excess.uncertainty = 0;

      if (lastEdited === 0 || !checked.frvEdit) {
        const fr = excess.value == 0 ? 0 : FR_power((excess.value + (turbsToPrimary ? 30000 : 0))/2);
        const fr_unc = fr == 0 ? 0 : FR_power_unc(0);
        const frv = FRV(temp.value, fr);
        const frv_unc = FRV_unc(temp.value, dT, fr, fr_unc);

        flowRate1.value = fr;
        flowRate2.value = fr;
        flowRate1.uncertainty = fr_unc;
        flowRate2.uncertainty = fr_unc;
        flowRateValve1.value = frv;
        flowRateValve2.value = frv;
        flowRateValve1.uncertainty = frv_unc;
        flowRateValve2.uncertainty = frv_unc;
        powerOutput1.value = power(fr);
        powerOutput2.value = power(fr);
        powerOutput1.uncertainty = power_unc(fr_unc);
        powerOutput2.uncertainty = power_unc(fr_unc);
      } else {
        let fr1, fr2;
        let fr1_unc = 0, fr2_unc = 0;
        if (lastEdited === 1) {
          fr1 = FR(temp.value, flowRateValve1.value);
          fr1_unc = FR_unc(temp.value, dT, flowRateValve1.value, dFRV);
          fr2 = FR_power(excess.value - power(fr1) + (turbsToPrimary ? 30000 : 0));
          fr2 = fr2 < 3.61 ? 0 : fr2;
          fr2_unc = fr2 == 0 ? 0 : FR_power_unc(dExc);

          const frv2 = FRV(temp.value, fr2);
          flowRateValve2.value = frv2;
          
          const frv2_unc = FRV_unc(temp.value, dT, fr2, fr2_unc);
          flowRateValve2.uncertainty = frv2_unc;
        } else if (lastEdited === 2) {
          fr2 = FR(temp.value, flowRateValve2.value);
          fr2_unc = FR_unc(temp.value, dT, flowRateValve2.value, dFRV);
          fr1 = FR_power(excess.value - power(fr2) + (turbsToPrimary ? 30000 : 0));
          fr1 = fr1 < 3.61 ? 0 : fr1;
          fr1_unc = fr1 == 0 ? 0 : FR_power_unc(dExc);

          const frv1 = FRV(temp.value, fr1)
          flowRateValve1.value = frv1;
          
          const frv1_unc = FRV_unc(temp.value, dT, fr1, fr1_unc);
          flowRateValve1.uncertainty = frv1_unc;
        }
        
        flowRate1.value = fr1!;
        flowRate2.value = fr2!;
        flowRate1.uncertainty = fr1_unc;
        flowRate2.uncertainty = fr2_unc;

        const po1 = power(fr1!);
        const po2 = power(fr2!);
        powerOutput1.value = po1;
        powerOutput2.value = po2;

        powerOutput1.uncertainty = power_unc(fr1_unc);
        powerOutput2.uncertainty = power_unc(fr2_unc);
      }
    } else {
      if (checked.frvEdit && checked.excEdit) {
        flowRateValve1.uncertainty = 0;
        flowRateValve2.uncertainty = 0;
        excess.uncertainty = 0;

        let fr = FR_power((excess.value + (turbsToPrimary ? 30000 : 0))) + 3.61;
        let frv1 = flowRateValve1.value;
        let frv2 = flowRateValve2.value;
        let frv = frv1+frv2;
        let newTemp = T(frv, fr);
        newTemp = isFinite(newTemp) ? newTemp : 323;
        
        let fr1 = FR(newTemp, frv1);
        let fr2 = FR(newTemp, frv2);
        
        if (fr1 <= 3.61 || fr2 <= 3.61) {
          fr = FR_power(excess.value + (turbsToPrimary ? 30000 : 0));
          frv = Math.max(frv1, frv2);
          newTemp = T(frv, fr);
          newTemp = isFinite(newTemp) ? newTemp : 323;
          
          fr1 = FR(newTemp, frv1);
          fr2 = FR(newTemp, frv2);
        }
        
        let temp_unc = T_unc(frv, dFRV, fr, dFR);
        let po1 = power(fr1);
        let po2 = power(fr2);

        currentNotes.push({
          text: 'This combination yields accurate results only if the resulting temperature is above 423\u202fK.',
          severity: 'info'
        });
        if (newTemp < 423) {
          currentNotes.push({
            text: `The temperature is currently ${newTemp.toFixed(1)}\u202fK.`,
            severity: 'danger'
          });
        }
        
        temp.value = newTemp;
        temp.uncertainty = temp_unc;
        pres_unc = pressure_unc(newTemp, temp_unc);

        flowRate1.value = fr1;
        flowRate2.value = fr2;

        const
          fr1_unc = fr1 == 0 ? 0 : FR_unc(newTemp, temp_unc, frv1, dFRV),
          fr2_unc = fr2 == 0 ? 0 : FR_unc(newTemp, temp_unc, frv2, dFRV);

        flowRate1.uncertainty = fr1_unc;
        flowRate2.uncertainty = fr2_unc;
        
        powerOutput1.value = po1;
        powerOutput2.value = po2;
        powerOutput1.uncertainty = po1 == 0 ? 0 : power_unc(fr1_unc);
        powerOutput2.uncertainty = po2 == 0 ? 0 : power_unc(fr2_unc);
      } else if (checked.tempEdit && checked.outEdit) {
        powerOutput1.uncertainty = 0;
        powerOutput2.uncertainty = 0;

        const po1 = powerOutput1.value;
        const po2 = powerOutput2.value;

        const fr1 = FR_power(po1);
        const fr2 = FR_power(po2);
        flowRate1.value = fr1;
        flowRate2.value = fr2;

        const fr1_unc = FR_power_unc(0);
        const fr2_unc = FR_power_unc(0);
        flowRate1.uncertainty = fr1_unc;
        flowRate2.uncertainty = fr2_unc;
        
        flowRateValve1.value = FRV(temp.value, fr1);
        flowRateValve2.value = FRV(temp.value, fr2);
        flowRateValve1.uncertainty = FRV_unc(temp.value, dT, fr1, fr1_unc);
        flowRateValve2.uncertainty = FRV_unc(temp.value, dT, fr2, fr2_unc);

        excess.value = po1 + po2 - (turbsToPrimary ? 30000 : 0);
        excess.uncertainty = 0;
      } else if (checked.frvEdit) {
        flowRateValve1.uncertainty = 0;
        flowRateValve2.uncertainty = 0;

        const temp_unc = checked.tempEdit ? 0 : temp.uncertainty;
        const fr1 = FR(temp.value, flowRateValve1.value);
        const fr2 = FR(temp.value, flowRateValve2.value);
        const fr1_unc = FR_unc(temp.value, temp_unc, flowRateValve1.value, dFRV);
        const fr2_unc = FR_unc(temp.value, temp_unc, flowRateValve2.value, dFRV);
        
        const out1 = power(fr1);
        const out2 = power(fr2);

        flowRate1.value = fr1;
        flowRate2.value = fr2;
        flowRate1.uncertainty = fr1_unc;
        flowRate2.uncertainty = fr2_unc;
        
        powerOutput1.value = out1;
        powerOutput2.value = out2;
        powerOutput1.uncertainty = power_unc(fr1_unc);
        powerOutput2.uncertainty = power_unc(fr2_unc);

        pres_unc = pressure_unc(temp.value, temp_unc);

        excess.value = out1 + out2 - (turbsToPrimary ? 30000 : 0);
        excess.uncertainty = excess_unc(fr1_unc, fr2_unc);
      } else if (checked.excEdit) {
        // do nothing
      } else {
        flowRate1.uncertainty = 0;
        flowRate2.uncertainty = 0;
        powerOutput1.uncertainty = 0;
        powerOutput2.uncertainty = 0;
        excess.uncertainty = 0;

        flowRateValve1.value = FRV(temp.value, flowRate1.value);
        flowRateValve2.value = FRV(temp.value, flowRate2.value);
        flowRateValve1.uncertainty = FRV_unc(temp.value, temp.uncertainty, flowRate1.value, dFR);
        flowRateValve2.uncertainty = FRV_unc(temp.value, temp.uncertainty, flowRate2.value, dFR);
        
        const out1 = power(flowRate1.value);
        const out2 = power(flowRate2.value);

        powerOutput1.value = out1;
        powerOutput2.value = out2;

        excess.value = out1 + out2 - (turbsToPrimary ? 30000 : 0);
      }
    }

    if (!(checked.fwFlowEdit && !checked.tempEdit) && !(checked.fwUtilEdit && !checked.tempEdit)) {
      const fwFlowVal = fw_flow(temp.value);
      const fwFlowUncVal = fw_flow_unc(temp.value, temp.uncertainty);
      feedwater_flow.value = fwFlowVal;
      feedwater_flow.uncertainty = fwFlowUncVal;

      feedwater_util.value = fw_util(fwFlowVal, singleFWpump);
      feedwater_util.uncertainty = fw_util_unc(fwFlowVal, fwFlowUncVal, singleFWpump);
    }

    const activeFwp = getFeedwaterPumpTelemetry(feedwater_util.value, singleFWpump, temp.value);
    if (activeFwp.cavitating) {
      currentNotes.push({
        text: `Feedwater pump${singleFWpump ? '' : 's'} cavitating at ${feedwater_util.value.toFixed(1)}% (${activeFwp.rpm.toFixed(0)} RPM) — ${activeFwp.wearInterval.replace(' / pt', '')} per 1 pt. damage.`,
        severity: activeFwp.wearSeverity === 'danger' ? 'danger' : 'warn'
      });
    }

    if (singleFWpump && temp.value > SINGLE_FWP_SAFE_TEMP_K) {
      currentNotes.push({
        text: `Single feedwater pump exceeds the ~${SINGLE_FWP_SAFE_TEMP_K}\u202fK (0.92\u202fm³/s) non-cavitating limit.`,
        severity: 'warn'
      });
    }

    if (temp.value > 20000) {
      currentNotes.push({
        text: 'Temperatures higher than 20000\u202fK cannot be achieved.',
        severity: 'danger'
      });
    }

    if (temp.value < 323) {
      currentNotes.push({
        text: 'Temperatures lower than 323\u202fK cannot be achieved.',
        severity: 'danger'
      });
    }

    if (temp.value <= 370) {
      currentNotes.push({
        text: 'Keep in mind that the temperature must be higher than 370\u202fK for flow to occur.',
        severity: 'info'
      });
    } else if (temp.value < 423) {
      currentNotes.push({
        text: '370–423\u202fK quadratic pressure regime: pressure and steam flow grow quadratically before turning linear above 423\u202fK.',
        severity: 'info'
      });
    }

    if (excess.value > 50000) {
      currentNotes.push({
        text: 'Excess higher than 50000\u202fkW cannot be achieved.',
        severity: 'danger'
      });
    }

    if (flowRateValve1.value > 100 || flowRateValve2.value > 100) {
      currentNotes.push({
        text: 'At least one of the turbines is operating at more than 100% capacity.',
        severity: 'danger'
      });
    }

    const activeSteamFlow = flowRate1.value > 0.001 || flowRate2.value > 0.001;
    if (activeSteamFlow && temp.value >= 3120) {
      currentNotes.push({
        text: 'Lethal radiation hazard (≥ 3120\u202fK) with active turbine steam flow.',
        severity: 'danger'
      });
    } else if (activeSteamFlow && temp.value >= 3020) {
      currentNotes.push({
        text: 'Hazmat suit required (≥ 3020\u202fK) while steam flows through the turbines.',
        severity: 'warn'
      });
    }

    const dmg1 = getTurbineDamageInfo(flowRate1.value, vibration1.value);
    const dmg2 = getTurbineDamageInfo(flowRate2.value, vibration2.value);
    if (
      (flowRate1.value > 0.001 && vibration1.value >= 100) ||
      (flowRate2.value > 0.001 && vibration2.value >= 100)
    ) {
      const peakVib = Math.max(vibration1.value, vibration2.value);
      const worstWear =
        vibration1.value >= vibration2.value ? dmg1.wearInterval : dmg2.wearInterval;
      currentNotes.push({
        text: `High turbine vibration (~${peakVib.toFixed(0)}\u202fµm, ${worstWear.replace(' / pt', '')} per 1 pt. damage). Vibration depends only on flow rate, not core temperature.`,
        severity: peakVib >= 140 ? 'danger' : 'warn'
      });
    }

    if (flowRate1.value < 2 || flowRate2.value < 2 || flowRate1.value > 10.55 || flowRate2.value > 10.55) {
      const lower = flowRate1.value < 2.00 || flowRate2.value < 2.00 ? 'lower than 2.00\u00a0m³/s' : '';
      const higher = flowRate1.value > 10.55 || flowRate2.value > 10.55 ? 'higher than 10.55\u00a0m³/s' : '';

      let s = 'Turbine vibrations have not been researched for Flow Rates ';

      if (lower && higher)
        s += `${lower} and ${higher}.`;
      else
        s += `${lower + higher}.`;

      currentNotes.push({ text: s, severity: 'info' });
    }
    
    notes = currentNotes;
  });

  const KEY_TO_ID: Record<keyof typeof checked, number> = {
    tempEdit: Temp,
    excEdit: Excess,
    frEdit: FlowRate,
    frvEdit: FlowRateValve,
    outEdit: Output,
    fwFlowEdit: FWFlow,
    fwUtilEdit: FWUtil
  };

  let activeEditIds = $derived(
    Object.entries(checked)
      .filter(([, isChecked]) => isChecked)
      .map(([key]) => KEY_TO_ID[key as keyof typeof checked])
  );

  let combinableEditIds = $derived.by(() => {
    if (activeEditIds.length === 0) return new Set<number>();
    const matchingCombos = combinations.filter(combo =>
      activeEditIds.every(id => combo.includes(id))
    );
    return new Set(
      matchingCombos.flat().filter(id => !activeEditIds.includes(id))
    );
  });

  function isCombinable(key: keyof typeof checked) {
    return !checked[key] && combinableEditIds.has(KEY_TO_ID[key]);
  }

  function isDimmed(key: keyof typeof checked) {
    return activeEditIds.length > 0 && !checked[key] && !combinableEditIds.has(KEY_TO_ID[key]);
  }

  function updateSelection(changedKey: keyof typeof checked, newValue: boolean) {
    checked[changedKey] = newValue;

    if (!newValue) return; 

    const activeIds = Object.entries(checked)
      .filter(([, isChecked]) => isChecked)
      .map(([key]) => KEY_TO_ID[key as keyof typeof checked]);

    const isValidSubset = combinations.some(combo =>
      activeIds.every(id => combo.includes(id))
    );

    if (!isValidSubset) {
      const changedId = KEY_TO_ID[changedKey];
      const matchingCombos = combinations.filter(combo => combo.includes(changedId));

      if (matchingCombos.length === 0) {
        (Object.keys(checked) as Array<keyof typeof checked>).forEach(key => {
          if (key !== changedKey) checked[key] = false;
        });
        return;
      }

      let bestCombo = matchingCombos[0];
      let maxOverlap = -1;

      for (const combo of matchingCombos) {
        const overlap = activeIds.filter(id => combo.includes(id)).length;
        if (overlap > maxOverlap) {
          maxOverlap = overlap;
          bestCombo = combo;
        }
      }

      (Object.keys(checked) as Array<keyof typeof checked>).forEach(key => {
        const id = KEY_TO_ID[key];
        if (!bestCombo.includes(id)) {
          checked[key] = false;
        }
      });
    }
  }

  let shareLink = $state({} as Record<profileType, string>);
  let shareLinkCopied = $state(false);
  $effect(() => {
    const shareData = untrack(() => page.url.searchParams.get('s'));

    if (shareData) {
      try {
        const sharedConfig = LZString.decompressFromEncodedURIComponent(shareData);
        if (sharedConfig) {
          const json = JSON.parse(sharedConfig);
          if (getPath() === 'scram') {
            socketUrl = json.server;
            localStorage.setItem('socketUrl', socketUrl);
            sessionCode = json.code;
            localStorage.setItem('sessionCode', sessionCode);

            connectShared();
          } else {
            if (json.temp)
              temp.value = json.temp;
            if (json.excess)
              excess.value = json.excess;
            if (json.lastFrv)
              lastEdited = json.lastFrv;
            if (json.frv1)
              flowRateValve1.value = json.frv1;
            if (json.frv2)
              flowRateValve2.value = json.frv2;
            if (json.fr1)
              flowRate1.value = json.fr1;
            if (json.fr2)
              flowRate2.value = json.fr2;
            if (json.po1)
              powerOutput1.value = json.po1;
            if (json.po2)
              powerOutput2.value = json.po2;
            if (json.t2p)
              turbsToPrimary = json.t2p;
            if (json.fwFlow)
              feedwater_flow.value = json.fwFlow;
            if (json.fwUtil)
              feedwater_util.value = json.fwUtil;
            if (json.sFW)
              singleFWpump = json.sFW;
            if (json.preset)
              preset = json.preset;

            if (json.checked) {
              checked.tempEdit = !!json.checked.tempEdit;
              checked.excEdit = !!json.checked.excEdit;
              checked.frEdit = !!json.checked.frEdit;
              checked.frvEdit = !!json.checked.frvEdit;
              checked.outEdit = !!json.checked.outEdit;
              checked.fwFlowEdit = !!json.checked.fwFlowEdit;
              checked.fwUtilEdit = !!json.checked.fwUtilEdit;
              
              if (json.checked.tempEdit) {
                temp.uncertainty = 0;
              }
              if (json.checked.excEdit) {
                excess.uncertainty = 0;
              }
              if (json.checked.frEdit) {
                flowRate1.uncertainty = 0;
                flowRate2.uncertainty = 0;
              }
              if (json.checked.frvEdit) {
                flowRateValve1.uncertainty = 0;
                flowRateValve2.uncertainty = 0;
              }
              if (json.checked.outEdit) {
                powerOutput1.uncertainty = 0;
                powerOutput2.uncertainty = 0;
              }
              if (json.checked.fwFlowEdit) {
                feedwater_flow.uncertainty = 0;
              }
              if (json.checked.fwUtilEdit) {
                feedwater_util.uncertainty = 0;
              }
            }
          }
        }
      } catch (error) {
        console.error('Error while decompressing share data:', error);
      }
    }
  });

  const activeClass = "bg-orange-300/10 border border-orange-300 text-orange-300";
  const inactiveClass = "bg-[#161616] border border-[#3b3b3b] text-gray-400 hover:text-gray-200 hover:border-gray-500 hover:bg-[#252525] focus:outline-none";

  function resetChecked() {
    checked.tempEdit = false;
    checked.excEdit = false;
    checked.frEdit = false;
    checked.frvEdit = false;
    checked.outEdit = false;
    checked.fwFlowEdit = false;
    checked.fwUtilEdit = false;

    turbsToPrimary = false;
    singleFWpump = false;
  }

  function selectPreset(id: number) {
    if (preset === id) {
      preset = -1;
      handleModify(true);
      return;
    }

    preset = id;
    resetChecked();
    lastEdited = 0;

    if (id === 1) {
      checked.tempEdit = true;
      checked.excEdit = true;
      temp.value = 1420;
      excess.value = 20000;
    } else if (id === 2) {
      checked.tempEdit = true;
      checked.excEdit = true;
      temp.value = 2150;
      excess.value = 38000;
    } else if (id === 3) {
      checked.tempEdit = true;
      checked.excEdit = true;
      turbsToPrimary = true;
      temp.value = 1420;
      excess.value = 20000;
    } else if (id === 4) {
      checked.tempEdit = true;
      checked.excEdit = true;
      turbsToPrimary = true;
      temp.value = 2150;
      excess.value = 38000;
    } else if (id === 5) {
      checked.tempEdit = true;
      checked.excEdit = true;
      singleFWpump = true;
      temp.value = 1750;
      excess.value = 20000;
    }

    handleModify(true);
  }

  function resetCalculator() {
    preset = -1;
    resetChecked();
    lastEdited = 0;
    temp.value = 423;
    temp.uncertainty = 0;
    excess.value = 0;
    excess.uncertainty = 0;
    flowRate1.value = 0;
    flowRate2.value = 0;
    flowRateValve1.value = 0;
    flowRateValve2.value = 0;
    powerOutput1.value = 0;
    powerOutput2.value = 0;
    handleModify();
  }

  function clearEditSelection() {
    checked.tempEdit = false;
    checked.excEdit = false;
    checked.frEdit = false;
    checked.frvEdit = false;
    checked.outEdit = false;
    checked.fwFlowEdit = false;
    checked.fwUtilEdit = false;
    lastEdited = 0;
    handleModify();
  }

  let canMirrorTurbine = $derived(
    (checked.frEdit || checked.frvEdit || checked.outEdit) &&
      (Math.abs(flowRate1.value - flowRate2.value) > 1e-3 ||
        Math.abs(flowRateValve1.value - flowRateValve2.value) > 0.05 ||
        Math.abs(powerOutput1.value - powerOutput2.value) > 0.5)
  );

  function mirrorTurbine1To2() {
    if (checked.frEdit) {
      flowRate2.value = flowRate1.value;
    }
    if (checked.frvEdit) {
      flowRateValve2.value = flowRateValve1.value;
    }
    if (checked.outEdit) {
      powerOutput2.value = powerOutput1.value;
    }
    lastEdited = 0;
    handleModify();
  }

  function handleModify(preservePreset = false) {
    if (!preservePreset) {
      preset = -1;
    }

    const c = {
      tempEdit: checked.tempEdit ? true : undefined,
      excEdit: checked.excEdit ? true : undefined,
      frEdit: checked.frEdit ? true : undefined,
      frvEdit: checked.frvEdit ? true : undefined,
      outEdit: checked.outEdit ? true : undefined,
      fwFlowEdit: checked.fwFlowEdit ? true : undefined,
      fwUtilEdit: checked.fwUtilEdit ? true : undefined
    };
    const json = {
      temp: temp.value === 423 ? undefined : temp.value,
      excess: excess.value === 0 ? undefined : excess.value,
      lastFrv: lastEdited === 0 ? undefined : lastEdited,
      frv1: flowRateValve1.value === 0 ? undefined : flowRateValve1.value,
      frv2: flowRateValve2.value === 0 ? undefined : flowRateValve2.value,
      fr1: flowRate1.value === 0 ? undefined : flowRate1.value,
      fr2: flowRate2.value === 0 ? undefined : flowRate2.value,
      po1: powerOutput1.value === 0 ? undefined : powerOutput1.value,
      po2: powerOutput2.value === 0 ? undefined : powerOutput2.value,
      t2p: turbsToPrimary ? true : undefined,
      fwFlow: temp.value === 423 ? undefined : feedwater_flow.value,
      fwUtil: temp.value === 423 ? undefined : feedwater_util.value,
      checked: Object.values(c).some((e) => e) ? c : undefined,
      sFW: singleFWpump ? true : undefined,
      preset: preset === -1 ? undefined : preset,
    };

    const jsonString = JSON.stringify(json);
    const targetPath = resolve('/calc/');
    const url = new URL(targetPath, window.location.origin);

    if (jsonString !== '{}') {
      url.searchParams.set('s', LZString.compressToEncodedURIComponent(jsonString));
      shareLink['calc'] = url.toString();
    } else {
      shareLink['calc'] = '';
    }
    
    goto(targetPath + url.search, { 
      replaceState: true, 
      keepFocus: true, 
      noScroll: true 
    });
  }

  // SCRAM calculator
  let audioUnlocked = $state(false);
  let connectionStatus = $state(false);
  
  let socketUrl = $state(localStorage.getItem('socketUrl') ? localStorage.getItem('socketUrl')! : '');
  // svelte-ignore state_referenced_locally
  let inputUrl = $state(socketUrl);

  let authUrl = $state('');
  let socket = $derived(new Socket(socketUrl));
  let id = $state(localStorage.getItem('id'));
  let sessionCode = $state(sessionStorage.getItem('sessionCode') || '');
  let isOwner = $state(true);
  let isAuthed = $state(false);

  let scramTemp = $state(3120);

  let props: CalcResult = $state(emptyCalc);

  let shareLinkScram = $state('');
  let shareLinkScramCopied = $state(false);

  let userList: string[] = $state([]);

  async function loadData() {
    if (isOwner) {
      const res = await socket.io.emitWithAck('session', id, scramTemp, noFuel, sessionCode);
      sessionCode = res.code;
      sessionStorage.setItem('sessionCode', sessionCode);

      currentSimTime = res.startTime;

      update();

      const json = {
        server: socketUrl,
        code: sessionCode
      }

      const url = new URL(window.location.origin + window.location.pathname);

      const jsonString = JSON.stringify(json);
      const compressed = LZString.compressToEncodedURIComponent(jsonString);
      url.searchParams.append('s', compressed);

      shareLinkScram = url.toString();

      props = res.data;
    
      currentSimTime = startTime;
    } else {
      const res = await socket.io.emitWithAck('joinSession', localStorage.getItem('id'), sessionCode);
      props = res.data;
      if (res.isPlaying) {
        const newTime = res.simTime.time + (Date.now() - res.simTime.at) / 1000;
        currentSimTime = Math.round(newTime * 10) / 10;
      } else {
        currentSimTime = res.simTime.time
      }
      isPlaying = res.isPlaying;
      scramTemp = res.scramTemp;
    }
  }

  const reset = () => {
    userList = [];
    if (!isOwner){
      inputUrl = '';
      socketUrl = '';
      localStorage.removeItem('socketUrl');
      props = emptyCalc;
      scramTemp = 3120;
      startTime = 0;
      currentSimTime = 0;
      temp.value = 423;
      isOwner = true;
    }
    sessionCode = '';
    localStorage.removeItem('sessionCode');
    shared = false;
  }

  function connect() {
    socket.io.connect();

    socket.io.on('connect', async () => {
      connectionStatus = true;
      if (isOwner) {
        loadData();
      }
    });

    socket.io.emit('newAuth', id);

    socket.io.on('auth', ({ id, url }: {id: string, url: string }) => {
      localStorage.setItem('id', id);
      authUrl = url;

      if (shared)
        isAuthed = true;
    });

    socket.io.on('authed', (success) => {
      isAuthed = true;
      console.log('Authorized:', success);
    });

    socket.io.on('sessionUpdate', (data) => {
      if (data.data) props = data.data;
      if (data.scramTemp) scramTemp = data.scramTemp;
      currentSimTime = data.simTime.time;
      isPlaying = data.isPlaying;
    })

    socket.io.on('disconnect', () => {
      reset();
      connectionStatus = false;
    });

    socket.io.on('userList', (users) => userList = users);

    return () => {
      socket.io.disconnect();
    };
  }

  let noFuel = $state(false);

  let isConnecting = false;
  let shared = $state(false);

  const connectShared = () => {
    shared = true;
    isOwner = false;
    if (isAuthed) {
      loadData();
    } else if (!isConnecting && !connectionStatus) {
      isConnecting = true;
      connect();
    }
  }

  $effect(() => {
    const code = localStorage.getItem('sessionCode');
    if (code) {
      sessionCode = code;
      connectShared();
    }
  })

  let { meltdownTime, scramTime, startTime, endTime, endTemp, data } = $derived(props);

  let isPlaying = $state(false);
  // svelte-ignore state_referenced_locally
  let currentSimTime = $state(startTime);

  const update = () => {
    socket.io.emit('sessionUpdate', id, sessionCode, {
      scramTemp: scramTemp,
      noFuel,
      isPlaying,
      simTime: {
        time: currentSimTime,
        at: Date.now()
      }
    });
  }
  
  let announcements = $derived.by(() => {
    const result = [
      { id: 0, triggerTime: -10, text: 'Insert control rods' },
      { id: 1, triggerTime: Math.floor(50 / 9 - 10), text: 'Open feedwater valves' }
    ];

    if (meltdownTime === 50) {
      result.push({ id: 2, triggerTime: 50 - 10, text: 'Meltdown imminent, activate all coolant systems' });
    } else {
      result.push({ id: 3, triggerTime: meltdownTime - 10, text: 'Meltdown' });
      
      if (scramTime === 50) {
        result.push({ id: 4, triggerTime: 50 - 10, text: 'Scram and activate all coolant systems' });
      } else {
        result.push(
          { id: 5, triggerTime: 50 - 10, text: 'Activate all coolant systems' },
          { id: 6, triggerTime: scramTime - 10, text: 'Scram' }
        );
      }
    }

    result.push(
      { id: 7, triggerTime: 50 + 100 - 10, text: 'Open all releave valves' },
      { id: 8, triggerTime: 50 + 200 - 10, text: 'Open all releave valves' }
    );

    return result;
  });

  let activeAnnouncements = $derived(
		announcements
			.filter((a) => {
        return currentSimTime !== 0 && a.triggerTime <= currentSimTime && a.triggerTime + 10 - currentSimTime + 5 > 0;
      })
			.map((a) => {
				const targetTime = a.triggerTime + 10;
				const secondsLeft = Math.max(0, targetTime - currentSimTime);

				return {
					id: a.id,
					secondsLeft,
					text: a.text
				};
			})
	);

  let currentUtterance: SpeechSynthesisUtterance | null = null;
  let voices: SpeechSynthesisVoice[] = $state([]);
  let targetLang = $state('en-GB');

  function loadVoices() {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      voices = window.speechSynthesis.getVoices();
    }
  }

  $effect(() => {
    loadVoices();
    if (window.speechSynthesis) {
      window.speechSynthesis.onvoiceschanged = loadVoices;
    }
  });

  function playAnnouncement(text: string) {
    if (!('speechSynthesis' in window)) return;

    if (!isOwner && !audioUnlocked) return;

    window.speechSynthesis.cancel();

    currentUtterance = new SpeechSynthesisUtterance(text);
    currentUtterance.lang = targetLang;

    const cleanTarget = targetLang.toLowerCase().replace('_', '-'); // e.g., "en-gb"
  const langFamily = cleanTarget.split('-')[0]; // e.g., "en"

  // 2. Cascade matching strategy
  const matchingVoice = 
    voices.find(v => v.lang.toLowerCase().replace('_', '-') === cleanTarget) ||
    voices.find(v => v.lang.toLowerCase().replace('_', '-').startsWith(cleanTarget)) ||
    voices.find(v => v.lang.toLowerCase().startsWith(langFamily)) ||
    voices.find(v => v.default);
    
    if (matchingVoice) {
      currentUtterance.voice = matchingVoice;
    } else {
      console.warn(`No native voice found on this device for language: ${targetLang}`);
    }

    currentUtterance.onend = () => { currentUtterance = null; };

    window.speechSynthesis.speak(currentUtterance);
  }
  
  const playedAnnouncements = new Set<number>();

  $effect(() => {
    for (const announcement of activeAnnouncements) {
      if (!playedAnnouncements.has(announcement.id)) {
        playedAnnouncements.add(announcement.id);
        playAnnouncement(announcement.text + ' in 10 seconds.');
      }
    }
  });

  // turbine sync sim
  let turbineSimIsPlaying = $state(false);
  let turbineSimCurrentSimTime = $state(-15);
  let currentRpm = $state(0);
  let targetRpm = $state(2995);
  let optimalSwitchTime = $state(0);
  let turbineSimValveEndTime = $state(0);
  let frvState = $state<'++' | '+' | '0' | '-' | '--'>('0');
  let currentFR = $state(0);
  // svelte-ignore non_reactive_update
  // svelte-ignore state_referenced_locally
  let turbineInputTime = turbineSimCurrentSimTime;
  
  let turbineAnnouncements = $derived.by(() => {
    const result = [
      { id: 0, triggerTime: -10, targetTime: 0, text: `Set flow rate valve to "++" in ${Math.ceil(-turbineSimCurrentSimTime+0)} Seconds` },
      { id: 1, triggerTime: -3, targetTime: 0, text: '3', hide: true },
      { id: 2, triggerTime: -2, targetTime: 0, text: '2', hide: true },
      { id: 3, triggerTime: -1, targetTime: 0, text: '1', hide: true },
      { id: 4, triggerTime: 0, targetTime: 0, text: '0', hide: true },
      { id: 5, triggerTime: optimalSwitchTime-10, targetTime: optimalSwitchTime, text: `Set flow rate valve to "−−" in ${Math.ceil(-turbineSimCurrentSimTime+optimalSwitchTime)} Seconds` },
      { id: 6, triggerTime: optimalSwitchTime-3, targetTime: optimalSwitchTime, text: '3', hide: true },
      { id: 7, triggerTime: optimalSwitchTime-2, targetTime: optimalSwitchTime, text: '2', hide: true },
      { id: 8, triggerTime: optimalSwitchTime-1, targetTime: optimalSwitchTime, text: '1', hide: true },
      { id: 9, triggerTime: optimalSwitchTime, targetTime: optimalSwitchTime, text: '0', hide: true },
      { id: 10, triggerTime: turbineSimValveEndTime-10, targetTime: turbineSimValveEndTime, text: `Set flow rate valve to neutral in ${Math.ceil(-turbineSimCurrentSimTime+turbineSimValveEndTime)} Seconds` },
      { id: 11, triggerTime: turbineSimValveEndTime-3, targetTime: turbineSimValveEndTime, text: '3', hide: true },
      { id: 12, triggerTime: turbineSimValveEndTime-2, targetTime: turbineSimValveEndTime, text: '2', hide: true },
      { id: 13, triggerTime: turbineSimValveEndTime-1, targetTime: turbineSimValveEndTime, text: '1', hide: true },
      { id: 14, triggerTime: turbineSimValveEndTime, targetTime: turbineSimValveEndTime, text: '0', hide: true },
    ];

    return result;
  });

  let activeTurbineAnnouncements = $derived(
		turbineAnnouncements
			.filter((a) => {
        return turbineSimCurrentSimTime !== 0 && a.triggerTime - .35 <= turbineSimCurrentSimTime && a.targetTime - turbineSimCurrentSimTime > 0;
      })
			.map((a) => {
				const targetTime = a.targetTime;
				const secondsLeft = Math.max(0, targetTime - turbineSimCurrentSimTime);

				return {
					id: a.id,
					secondsLeft,
					text: a.text,
          hide: a.hide
				};
			})
	);

  const playedTurbineAnnouncements = new Set<number>();

  $effect(() => {
    for (const announcement of activeTurbineAnnouncements) {
      if (!playedTurbineAnnouncements.has(announcement.id)) {
        playedTurbineAnnouncements.add(announcement.id);
        playAnnouncement(announcement.text);
      }
    }
  });

  type profileType = 'calc' | 'scram' | 'sync' | 'temp';
  let profile = $state<profileType>(getPath() || 'calc');
  
  $effect(() => {
    localStorage.setItem('profile', profile);
  });

  function handleProfileChange(newProfile: profileType) {
    profile = newProfile;
    goto(resolve(`/${profile}/`), { 
      replaceState: true, 
      keepFocus: true, 
      noScroll: true 
    });
  }
</script>

<div class="flex flex-col w-screen h-screen overflow-hidden md:justify-center md:items-center">
  <div class="relative flex flex-1 min-h-0 w-full">
    <div id="calc" class="absolute overflow-y-auto w-full h-full flex flex-col md:flex-row md:flex-wrap gap-4 md:justify-center md:items-center p-4 md:px-16 md:pb-16 transition-transform duration-500 ease-in-out" style="transform: translateX({profile === 'calc' ? 0 : profile === 'sync' ? 100 : -100}%);">
      <div class="flex flex-col gap-y-4 w-full md:w-88">
        <div class="flex flex-col gap-y-2 bg-[#1e1e1e] box">
          <div class="title">Instructions</div>
          <div class="flex flex-col gap-y-2 text-sm text-gray-300">
            <p>Select one or more options in <span class="font-bold text-orange-300">EDIT</span> to unlock fields; compatible combinations highlight automatically.</p>
            <p>Or choose a reference configuration from <span class="font-bold text-orange-300">Calculation Presets</span> below.</p>
          </div>
        </div>
        <div class="flex flex-col gap-y-2 bg-[#1e1e1e] box">
          <div class="flex items-center justify-between gap-2">
            <div class="title mb-0!">Calculation Presets</div>
            <button
              type="button"
              onclick={resetCalculator}
              class="px-2 py-0.5 rounded border border-[#3b3b3b] text-[11px] text-gray-300 hover:border-orange-300 hover:text-orange-300 transition-colors cursor-pointer"
            >
              Reset
            </button>
          </div>
          <div class="grid grid-cols-2 gap-2.5 text-sm">
            <button type="button" class={`flex flex-col items-start p-2.5 rounded transition-colors text-left cursor-pointer ${preset === 1 ? activeClass : inactiveClass}`} onclick={() => selectPreset(1)}>
              <span class="text-[11px] uppercase opacity-75">Preset 01</span>
              <span class="font-bold mt-0.5">Standard</span>
              <span class="text-[11px] opacity-65 mt-0.5">1420 K · 20 MW</span>
            </button>

            <button type="button" class={`flex flex-col items-start p-2.5 rounded transition-colors text-left cursor-pointer ${preset === 2 ? activeClass : inactiveClass}`} onclick={() => selectPreset(2)}>
              <span class="text-[11px] uppercase opacity-75">Preset 02</span>
              <span class="font-bold mt-0.5">POEA</span>
              <span class="text-[11px] opacity-65 mt-0.5">2150 K · 38 MW</span>
            </button>

            <button type="button" class={`flex flex-col items-start p-2.5 rounded transition-colors text-left cursor-pointer ${preset === 3 ? activeClass : inactiveClass}`} onclick={() => selectPreset(3)}>
              <span class="text-[11px] uppercase opacity-75">Preset 03</span>
              <span class="font-bold mt-0.5">Turbines</span>
              <span class="text-[11px] opacity-65 mt-0.5">1420 K · 20 MW + Prim.</span>
            </button>

            <button type="button" class={`flex flex-col items-start p-2.5 rounded transition-colors text-left cursor-pointer ${preset === 4 ? activeClass : inactiveClass}`} onclick={() => selectPreset(4)}>
              <span class="text-[11px] uppercase opacity-75">Preset 04</span>
              <span class="font-bold mt-0.5">POEA &amp; Turbines</span>
              <span class="text-[11px] opacity-65 mt-0.5">2150 K · 38 MW + Prim.</span>
            </button>

            <button type="button" class={`col-span-2 flex flex-col items-start p-2.5 rounded transition-colors text-left cursor-pointer ${preset === 5 ? activeClass : inactiveClass}`} onclick={() => selectPreset(5)}>
              <span class="text-[11px] uppercase opacity-75">Preset 05 · Single Pump Limit</span>
              <span class="font-bold mt-0.5">Single FWP Max</span>
              <span class="text-[11px] opacity-65 mt-0.5">1750 K · 20 MW · 1 FW Pump</span>
            </button>
          </div>
        </div>

        <div class="flex flex-col gap-y-2 bg-[#1e1e1e] box text-xs">
          <div class="title mb-0!">Plant &amp; Safety Telemetry</div>
          <div class="flex justify-between gap-2">
            <span class="text-gray-400">FWP Speed</span>
            <span class="font-bold {fwpTelemetry.cavitating ? 'text-red-400' : 'text-gray-200'}">
              {fwpTelemetry.rpm.toFixed(0)} RPM
            </span>
          </div>
          <div class="flex justify-between gap-2">
            <span class="text-gray-400">FWP Wear</span>
            <span class="font-bold {fwpTelemetry.wearSeverity === 'danger' ? 'text-red-400' : fwpTelemetry.wearSeverity === 'warn' ? 'text-amber-300' : 'text-emerald-400'}">
              {fwpTelemetry.wearInterval}
            </span>
          </div>
          <div class="flex justify-between gap-2">
            <span class="text-gray-400">FWP Power</span>
            <span class="font-bold text-gray-200">
              {fwpTelemetry.totalFwpPowerKW.toFixed(0)} kW ({fwpTelemetry.powerPerPumpKW.toFixed(0)} × {fwpTelemetry.pumpCount})
            </span>
          </div>
          <div class="flex justify-between gap-2">
            <span class="text-gray-400">Plant Demand</span>
            <span class="font-bold {fwpTelemetry.externalGridMarginKW < 0 ? 'text-red-400' : 'text-gray-200'}">
              {fwpTelemetry.totalPlantDemandKW.toFixed(0)} / {EXTERNAL_GRID_SUPPLY_KW.toLocaleString()} kW
              ({fwpTelemetry.externalGridMarginKW >= 0 ? `+${fwpTelemetry.externalGridMarginKW.toFixed(0)}` : fwpTelemetry.externalGridMarginKW.toFixed(0)})
            </span>
          </div>
          <div class="flex items-start justify-between gap-2 pt-1.5 border-t border-[#3b3b3b]">
            <span class="text-gray-400 shrink-0">Radiation</span>
            <div class="flex flex-col items-end text-right">
              <span class="font-bold {radiationHazard.severity === 'danger' ? 'text-red-400' : radiationHazard.severity === 'warn' ? 'text-amber-300' : radiationHazard.severity === 'info' ? 'text-orange-300' : 'text-emerald-400'}">
                {radiationHazard.label}
              </span>
              <span class="text-[11px] text-gray-500">{radiationHazard.detail}</span>
            </div>
          </div>
          <div class="flex justify-between gap-2">
            <span class="text-gray-400">4× RV Backup</span>
            <span class="font-bold {fwpTelemetry.rvBackupCapable ? 'text-emerald-400' : 'text-amber-300'}">
              {fwpTelemetry.rvBackupCapable ? `Covers FW (≤ ${RV_BACKUP_MAX_TEMP_K} K)` : `Insufficient (> ${RV_BACKUP_MAX_TEMP_K} K)`}
            </span>
          </div>
        </div>
      </div>

      <div class="flex flex-col gap-y-4 max-w-full md:w-116 bg-[#1e1e1e] box md:max-h-full md:overflow-y-auto">
        <div class="flex flex-col gap-y-1">
          <div class="flex flex-row gap-x-1">
            <Display name="Temperature" min={0} max={20000} bind:value={temp.value} uncertainty={temp.uncertainty} bind:edit={checked.tempEdit} decimals={1} unit="K" inputClass="w-22" wrapperClass="w-full {temp.value < 323 || temp.value > 20000 || (hasSteamFlow && temp.value >= 3120) ? 'text-red-400!' : ''}" compact onEdit={() => handleModify()} />
            <Display name="Pressure" min={101.3} max={101.3 + 6.53421059705648 * (20000 - 323)} bind:value={pres} uncertainty={pres_unc} decimals={1} unit="kPa" inputClass="w-24" wrapperClass="w-full" compact onEdit={() => handleModify()} />
          </div>
          <Display name="Excess" min={0} max={2 * 5499 * (1/10 * Math.sqrt(6.53421059705648 * (20000 - 323)) - 3.61)} bind:value={excess.value} uncertainty={excess.uncertainty} bind:edit={checked.excEdit} decimals={1} unit="kW" inputClass="w-26" compact onEdit={() => handleModify()} />
          <div class="flex flex-row gap-x-1">
            <Display name="Feedwater Demand" min={0} max={1/10 * Math.sqrt(6.53421059705648 * (20000 - 323))} bind:value={feedwater_flow.value} uncertainty={feedwater_flow.uncertainty} bind:edit={checked.fwFlowEdit} decimals={2} unit="m³/s" inputClass="w-12" wrapperClass="w-full" compact onEdit={() => handleModify()} />
            <Display name="Feedwater Utilization" min={0} max={100} bind:value={feedwater_util.value} uncertainty={feedwater_util.uncertainty} bind:edit={checked.fwUtilEdit} decimals={1} unit="%" inputClass="w-16" wrapperClass="w-full {fwpTelemetry.cavitating ? 'text-red-400!' : ''}" compact onEdit={() => handleModify()} />
          </div>
        </div>
        <div class="flex flex-col gap-y-2">
          {#if checked.frEdit || checked.frvEdit || checked.outEdit}
            <div class="flex justify-end">
              <button
                type="button"
                onclick={mirrorTurbine1To2}
                disabled={!canMirrorTurbine}
                class="px-2.5 py-0.5 rounded border border-[#3b3b3b] text-[11px] text-orange-300 hover:border-orange-300 transition-colors cursor-pointer disabled:opacity-35 disabled:cursor-default"
              >
                Mirror T1 → T2
              </button>
            </div>
          {/if}
          <div class="flex gap-x-1 [&>div]:w-1/2">
            <div>
              <div class="title text-center">Turbine 1</div>
              <TurbineUtil onEdit={() => { handleModify(); handleEdit(1); }} bind:fr={flowRate1} bind:frEdit={checked.frEdit} bind:frv={flowRateValve1} bind:frvEdit={checked.frvEdit} bind:rpm={rpm1} bind:output={powerOutput1} vibration={vibration1} bind:outEdit={checked.outEdit} />
            </div>
            <div>
              <div class="title text-center">Turbine 2</div>
              <TurbineUtil onEdit={() => { handleModify(); handleEdit(2); }} bind:fr={flowRate2} bind:frEdit={checked.frEdit} bind:frv={flowRateValve2} bind:frvEdit={checked.frvEdit} bind:rpm={rpm2} bind:output={powerOutput2} vibration={vibration2} bind:outEdit={checked.outEdit} />
            </div>
          </div>
        </div>
      </div>
      <div class="flex flex-col justify-center gap-y-4 w-full md:w-72 md:h-full md:overflow-y-auto">
        <div class="flex flex-col bg-[#1e1e1e] box">
          <div class="flex flex-col gap-y-2">
            <Checkbox text="Turbines powering Primary grid?" labelClass="leading-none" bind:checked={turbsToPrimary} onchange={() => handleModify() } />
            <Checkbox text="One feedwater pump unavailable?" labelClass="leading-none" bind:checked={singleFWpump} onchange={() => handleModify() }  />
          </div>
        </div>

        <div class="flex flex-col bg-[#1e1e1e] box">
          <div class="flex items-center justify-between gap-2 mb-2">
            <div class="title mb-0!">Edit</div>
            {#if activeEditIds.length > 0}
              <button
                type="button"
                onclick={clearEditSelection}
                class="px-2 py-0.5 rounded border border-[#3b3b3b] text-[11px] text-gray-300 hover:border-orange-300 hover:text-orange-300 transition-colors cursor-pointer"
              >
                Clear
              </button>
            {/if}
          </div>
          <div class="flex flex-col gap-y-4 leading-none">
            <Checkbox text="Temperature" bind:checked={checked.tempEdit} highlight={isCombinable('tempEdit')} dimmed={isDimmed('tempEdit')} onchange={(e) => { updateSelection('tempEdit', e.currentTarget.checked); handleModify(); }} />
            <Checkbox text="Excess" bind:checked={checked.excEdit} highlight={isCombinable('excEdit')} dimmed={isDimmed('excEdit')} onchange={(e) => { updateSelection('excEdit', e.currentTarget.checked); handleModify(); }} />
            <Checkbox text="Feedwater Demand" bind:checked={checked.fwFlowEdit} highlight={isCombinable('fwFlowEdit')} dimmed={isDimmed('fwFlowEdit')} onchange={(e) => { updateSelection('fwFlowEdit', e.currentTarget.checked); handleModify(); }} />
            <Checkbox text="Feedwater Util." bind:checked={checked.fwUtilEdit} highlight={isCombinable('fwUtilEdit')} dimmed={isDimmed('fwUtilEdit')} onchange={(e) => { updateSelection('fwUtilEdit', e.currentTarget.checked); handleModify(); }} />
            <Checkbox text="Flow Rate Valve" bind:checked={checked.frvEdit} highlight={isCombinable('frvEdit')} dimmed={isDimmed('frvEdit')} onchange={(e) => { updateSelection('frvEdit', e.currentTarget.checked); handleModify(); }} />
            <Checkbox text="Flow Rate" bind:checked={checked.frEdit} highlight={isCombinable('frEdit')} dimmed={isDimmed('frEdit')} onchange={(e) => { updateSelection('frEdit', e.currentTarget.checked); handleModify(); }} />
            <Checkbox text="Power Output" bind:checked={checked.outEdit} highlight={isCombinable('outEdit')} dimmed={isDimmed('outEdit')} onchange={(e) => { updateSelection('outEdit', e.currentTarget.checked); handleModify(); }} />
          </div>
          {#if activeEditIds.length > 0}
            <p class="mt-3 pt-2 border-t border-[#3b3b3b] text-[11px] text-gray-500">
              <span class="text-orange-300">Highlighted</span> = combinable
            </p>
          {/if}
        </div>

        {#if (notes.length > 0 || notesPre.length > 0)}
          <div class="flex flex-col bg-[#1e1e1e] box md:overflow-y-auto">
            <div class="title">Notes</div>
            <div class="flex flex-col gap-y-2 text-xs leading-relaxed">
              {#each notesPre as note, idx (idx)}
                <p class="border-l-2 border-orange-300/60 pl-2.5 text-gray-300">{note}</p>
              {/each}
              {#each notes as note, idx (idx)}
                <p
                  class="border-l-2 pl-2.5 {note.severity === 'danger'
                    ? 'border-red-400 text-red-300'
                    : note.severity === 'warn'
                      ? 'border-amber-300 text-amber-200'
                      : 'border-orange-300/60 text-gray-300'}"
                >
                  {note.text}
                </p>
              {/each}
            </div>
          </div>
        {/if}
      </div>
    </div>

    <div id="temp" class="absolute inset-0 w-full h-full flex transition-transform duration-500 ease-in-out" style="transform: translateX({profile === 'temp' ? 0 : profile === 'scram' ? -100 : 100}%);">
      <TemperatureCalculator bind:shareLink={shareLink['temp']} activeProfile={profile} />
    </div>

    <div id="scram" class="absolute inset-0 flex justify-center items-center transition-transform duration-500 ease-in-out overflow-x-hidden p-4" style="transform: translateX({profile === 'scram' ? 0 : 100}%);">
      <div class="flex justify-center items-center box px-4 py-2 text-orange-300">
        Currently unavailable
      </div>
      <!-- <div class="flex flex-row gap-4 justify-center items-center">
        <div class="self-start">
          <Stack items={activeAnnouncements} />
        </div>

        <div class="box">
          <Chart {props} bind:isPlaying={isPlaying} bind:currentSimTime={currentSimTime} bind:currentTemp={temp.value} class="w-200 h-150" />
        </div>

        <div class="flex flex-col gap-y-4 w-80">
          {#if isOwner}
          <div class="box">
            <div class="title">
              Session
            </div>
            <div class="flex flex-col gap-2">
              <div class="flex items-center gap-2">
                <PenSolid class="shrink-0 h-6 w-6 text-orange-300" /><input type="url" placeholder="Server" bind:value={inputUrl} />
              </div>
              <button onclick={() => {
                if (connectionStatus) {
                  socket.io.disconnect();
                } else {
                  if (inputUrl) {
                    socketUrl = inputUrl;
                  }
                  if (socketUrl) {
                    localStorage.setItem('socketUrl', socketUrl);
                    socket = new Socket(socketUrl);
                    connect();
                  }
                }
              }} class="button w-full">
                {#if connectionStatus}Disconnect{:else}Connect{/if}
              </button>
              {#if connectionStatus && authUrl !== ''}
              <div>
                <a class="button w-full" about="_blank" href={authUrl}>
                  Authorize
                </a>
              </div>
              {/if}
            </div>
          </div>
          {/if}

          <div class="box flex flex-col">
            <div class="title">
              Animation
            </div>
            <div class="flex flex-col gap-2 items-center">
              {#if isOwner}<Checkbox text="No fuel" bind:checked={noFuel} />{/if}
              <div class="flex flex-row gap-2 w-full">
                <Display name="SCRAM temp" compact showUncertainty={false} edit={isOwner} bind:value={scramTemp} decimals={0} unit="K" inputClass="w-12" wrapperClass="text-orange-300 w-full" />
                {#if isOwner}<button onclick={loadData} class="button w-full">Confirm</button>{/if}
              </div>
              <div class="flex flex-row gap-2 w-full">
                <Display name="Current temp" compact showUncertainty={false} edit={false} value={temp.value} decimals={1} unit="K" inputClass="w-18" wrapperClass="text-orange-300 w-full" />
                <Display name="Time" compact showUncertainty={false} edit={isOwner} bind:value={currentSimTime} decimals={1} unit="s" inputClass="w-18" wrapperClass="text-orange-300 w-full" />
              </div>
              {#if isOwner}
              <div class="flex flex-row gap-2 w-full">
                <button onclick={() => {
                  if (currentSimTime < endTime) {
                    isPlaying = !isPlaying;
                    update();
                  }
                }} class="button w-full">
                  {isPlaying ? 'Pause' : currentSimTime > startTime ? 'Continue' : 'Start'}
                </button>
                
                <button onclick={() => { {
                  isPlaying = false;
                  currentSimTime = startTime;

                  playedAnnouncements.clear();
                  window.speechSynthesis.cancel();

                  update();
                }}} class="button w-full">
                  Reset
                </button>
              </div>
              {/if}
            </div>
          </div>
          {#if shareLinkScram}
            <Clipboard class="button focusring w-full" bind:value={shareLinkScram} bind:success={shareLinkScramCopied}>
              {#if shareLinkScramCopied}Link copied to Clipboard{:else}Share configuration{/if}
            </Clipboard>
          {/if}
          {#if userList.length > 0}
          <div class="flex flex-col box">
            <div class="title">Users</div>
            <div class="flex flex-col gap-2">
              {#each userList as user}
              <span>{user}</span>
              {/each}
            </div>
          </div>
          {/if}
          {#if !isOwner && !audioUnlocked}
          <div class="box flex flex-col">
            <div class="title">Audio</div>
            <button onclick={() => {
              audioUnlocked = true;
              window.speechSynthesis.speak(new SpeechSynthesisUtterance(''));
            }} class="button w-full">
              Sprachausgabe aktivieren
            </button>
          </div>
          {/if}
          {#if shared}
          <div class="box flex flex-col">
            <div class="title">Share</div>
            <button onclick={() => {
              socket.io.disconnect();

              reset();
              loadData();
            }} class="button w-full">
              Reset
            </button>
          </div>
          {/if}
        </div>
      </div> -->
    </div>

    <div id="sync" class="absolute inset-0 flex flex-row flex-wrap gap-4 justify-center items-center transition-transform duration-500 ease-in-out md:overflow-y-hidden overflow-x-hidden p-4" style="transform: translateX({profile === 'sync' ? 0 : -100}%);">
      <div class="flex flex-row gap-4 justify-center items-center max-w-full overflow-x-auto">
        <div class="self-start">
          <Stack items={activeTurbineAnnouncements} />
        </div>
        <div class="flex flex-col gap-y-2 box">
          <TurbineSim temp={temp.value} bind:currentRpm={currentRpm} bind:currentFR={currentFR} bind:currentFRVState={frvState} targetRpm={targetRpm} bind:optimalSwitchTime={optimalSwitchTime} bind:currentSimTime={turbineSimCurrentSimTime} bind:valveEndTime={turbineSimValveEndTime} bind:isPlaying={turbineSimIsPlaying}  class="w-200 h-150" />
        </div>
        <div class="flex flex-col gap-y-4">
          <div class="flex flex-col gap-y-2 bg-[#1e1e1e] box">
            <div class="title">Instructions</div>
            <div class="flex flex-col gap-y-2 w-64">
              <p>To enter your desired temperature and RPM, click the input fields below and replace the values.</p>
              <p>"Opt. Switch Time" is the time at which the flow rate valve should be set to <span class="text-nowrap">"--"</span>.</p>
            </div>
          </div>
          <div class="box flex flex-col">
            <div class="title">
              Animation
            </div>
            <div class="flex flex-col gap-2 items-center w-64">
              <div class="flex flex-row gap-2 w-full">
                <Display name="Temperature" min={0} max={3119} bind:value={temp.value} uncertainty={temp.uncertainty} showUncertainty={false} edit={true} decimals={1} unit="K" inputClass="w-18" wrapperClass="text-orange-300 w-full" compact onEdit={() => { if (!checked.tempEdit) checked.tempEdit = true; updateSelection('tempEdit', checked.tempEdit); }} />
                <Display name="Target RPM" min={0} max={4999} bind:value={targetRpm} edit={true} showUncertainty={false} decimals={0} unit="" inputClass="w-12" wrapperClass="text-orange-300 w-full" compact={true} />
              </div>
              <div class="flex flex-row gap-2 w-full">
                <Display onEdit={() => turbineInputTime = turbineSimCurrentSimTime} name="Time" compact showUncertainty={false} edit={true} bind:value={turbineSimCurrentSimTime} decimals={1} unit="s" inputClass="w-18" wrapperClass="text-orange-300 w-full" />
              </div>
              <div class="flex flex-row gap-2 w-full">
                <button onclick={() => {
                  if (turbineSimCurrentSimTime < turbineSimValveEndTime + 10) {
                    turbineSimIsPlaying = !turbineSimIsPlaying;
                  }
                }} class="button w-full">
                  {turbineSimIsPlaying ? 'Pause' : turbineSimCurrentSimTime > turbineInputTime ? 'Continue' : 'Start'}
                </button>
                
                <button onclick={() => { {
                  turbineSimIsPlaying = false;
                  turbineSimCurrentSimTime = turbineInputTime > 0 ? -15 : turbineInputTime;

                  playedTurbineAnnouncements.clear();
                  window.speechSynthesis.cancel();
                }}} class="button w-full">
                  Reset
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>

    {#if profile === 'calc' || profile === 'sync' || profile === 'temp'}
      <!-- right button -->
      <button 
        class={`absolute top-1/2 right-8 translate-x-1/2 rotate-90 -translate-y-1/2 whitespace-nowrap z-50 px-6 py-2 button font-bold shadow-lg hidden md:block`}
        onclick={() => handleProfileChange(profile === 'calc' ? 'temp' : profile === 'temp' ? 'scram' : 'calc')}
      >
        {profile === 'calc' ? 'Temperature Calculator' : profile === 'temp' ? 'Scram Calculator' : 'Calculator'}
      </button>
      {/if}
      {#if profile === 'calc' || profile === 'scram' || profile === 'temp'}
      <!-- left button -->
      <button 
        class={`absolute top-1/2 left-8 -translate-x-1/2 -rotate-90 -translate-y-1/2 whitespace-nowrap z-50 px-6 py-2 button font-bold shadow-lg hidden md:block`}
        onclick={() => handleProfileChange(profile === 'calc' ? 'sync' : profile === 'scram' ? 'temp' : 'calc')}
      >
        {profile === 'calc' ? 'Turbine Sync Calculator' : profile === 'scram' ? 'Temperature Calculator' : 'Calculator'}
      </button>
    {/if}
  </div>
  {#if shareLink[profile]}
    <div class="p-2 pt-0 md:p-0 w-full md:w-80 md:absolute md:bottom-4">
      <Clipboard class="button w-full focusring" bind:value={shareLink[profile]} bind:success={shareLinkCopied}>
        {#if shareLinkCopied}Link copied to Clipboard{:else}Share configuration{/if}
      </Clipboard>
    </div>
  {/if}
  <div class="block md:hidden">
    <BottomNav class="border-[#3b3b3b] dark:border-[#3b3b3b] border-t-2 relative" classes={{ inner: "grid-cols-4 text-wrap text-center bg-[#1e1e1e]" }} activeClass="font-bold text-orange-300 hover:text-green-900 dark:hover:text-green-700">
      <BottomNavItem active={profile === 'sync'} onclick={() => handleProfileChange('sync')}>Turbine Sync</BottomNavItem>
      <BottomNavItem active={profile === 'calc'} onclick={() => handleProfileChange('calc')}>Turbine Calc</BottomNavItem>
      <BottomNavItem active={profile === 'temp'} onclick={() => handleProfileChange('temp')}>Temp</BottomNavItem>
      <BottomNavItem active={profile === 'scram'} onclick={() => handleProfileChange('scram')}>SCRAM Calc</BottomNavItem>
    </BottomNav>
  </div>
</div>

<style lang="postcss">
  @reference "tailwindcss";

  #scram, #sync {
    input {
      @apply bg-[#1e1e1e] border-orange-300 text-orange-300;
    }

    button, .button {
      @apply px-4 py-2;
    }

    a.button {
      @apply block text-center;
    }
  }

  @keyframes slideInFromBottom {
  from {
    transform: translateY(100%);
    opacity: 0;
  }
  to {
    transform: translateY(0);
    opacity: 1;
  }
}

.animate-slide-in {
  animation: slideInFromBottom 0.3s ease-out forwards;
}
</style>
