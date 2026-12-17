<script lang="ts">
  import LZString from "lz-string";
  import Checkbox from "./Checkbox.svelte";
  import Display from "./Display.svelte";
  import { Toggle } from "flowbite-svelte";
  import { page } from "$app/state";
  import { goto } from "$app/navigation";
  import { resolve } from "$app/paths";
  import { untrack } from "svelte";
  import {
    calculateTemperatureBreakdown,
    COOLANT_RUNUP_DEFICIT_PER_PUMP_K,
    COOLANT_RUNUP_TIME_SEC,
    getTemperatureNotes,
    solveRodInsertionForRate
  } from "$lib/temperature";

  let { shareLink = $bindable(), activeProfile }: { shareLink: string, activeProfile: string } = $props();

  let controlRodInsertion = $state(100);
  let fuelLevel = $state(100);
  let feedwaterLevel = $state(100);
  let feedwaterValves = $state(true);
  let coolantValves = $state({
    alpha: true,
    beta: true
  });
  let reliefValves = $state({
    1: false,
    2: false,
    3: false,
    4: false
  });
  let meltdown = $state(false);
  let scram = $state(false);
  let tempBelow500 = $state(false);

  let openRVCount = $derived(
    (reliefValves['1'] ? 1 : 0) +
    (reliefValves['2'] ? 1 : 0) +
    (reliefValves['3'] ? 1 : 0) +
    (reliefValves['4'] ? 1 : 0)
  );

  let calcInput = $derived({
    controlRodInsertion,
    fuelLevel,
    feedwaterLevel,
    tempBelow500,
    feedwaterValves,
    coolantAlpha: coolantValves.alpha,
    coolantBeta: coolantValves.beta,
    openReliefValves: openRVCount,
    meltdown,
    scram
  });

  let breakdown = $derived(calculateTemperatureBreakdown(calcInput));
  let tempROC = $derived(breakdown.netRate);
  let notes = $derived(getTemperatureNotes(calcInput, breakdown));

  const formatSigned = (val: number, decimals = 2) => {
    if (Math.abs(val) < 0.0005) return (0).toFixed(decimals);
    return (val > 0 ? '+' : '−') + Math.abs(val).toFixed(decimals);
  };

  type PresetId = 'nominal' | 'min-fw' | 'low-fuel' | 'no-fuel' | 'scram';

  let activePreset = $derived.by((): PresetId | null => {
    if (openRVCount !== 0 || tempBelow500 || !feedwaterValves) return null;
    if (
      fuelLevel === 100 &&
      controlRodInsertion === 55 &&
      feedwaterLevel === 100 &&
      coolantValves.alpha &&
      coolantValves.beta &&
      !meltdown &&
      !scram
    ) {
      return 'nominal';
    }
    if (
      fuelLevel === 100 &&
      controlRodInsertion === 100 &&
      feedwaterLevel === 32 &&
      coolantValves.alpha &&
      coolantValves.beta &&
      !meltdown &&
      !scram
    ) {
      return 'min-fw';
    }
    if (
      fuelLevel === 45 &&
      controlRodInsertion === 0 &&
      feedwaterLevel === 100 &&
      coolantValves.alpha &&
      coolantValves.beta &&
      !meltdown &&
      !scram
    ) {
      return 'low-fuel';
    }
    if (
      fuelLevel === 0 &&
      controlRodInsertion === 0 &&
      feedwaterLevel === 0 &&
      !coolantValves.alpha &&
      !coolantValves.beta &&
      !meltdown &&
      !scram
    ) {
      return 'no-fuel';
    }
    if (
      fuelLevel === 100 &&
      controlRodInsertion === 100 &&
      feedwaterLevel === 100 &&
      coolantValves.alpha &&
      coolantValves.beta &&
      meltdown &&
      scram
    ) {
      return 'scram';
    }
    return null;
  });

  function applyPreset(preset: PresetId) {
    tempBelow500 = false;
    feedwaterValves = true;
    reliefValves['1'] = false;
    reliefValves['2'] = false;
    reliefValves['3'] = false;
    reliefValves['4'] = false;

    if (preset === 'nominal') {
      fuelLevel = 100;
      controlRodInsertion = 55;
      feedwaterLevel = 100;
      coolantValves.alpha = true;
      coolantValves.beta = true;
      meltdown = false;
      scram = false;
    } else if (preset === 'min-fw') {
      fuelLevel = 100;
      controlRodInsertion = 100;
      feedwaterLevel = 32;
      coolantValves.alpha = true;
      coolantValves.beta = true;
      meltdown = false;
      scram = false;
    } else if (preset === 'low-fuel') {
      fuelLevel = 45;
      controlRodInsertion = 0;
      feedwaterLevel = 100;
      coolantValves.alpha = true;
      coolantValves.beta = true;
      meltdown = false;
      scram = false;
    } else if (preset === 'no-fuel') {
      fuelLevel = 0;
      controlRodInsertion = 0;
      feedwaterLevel = 0;
      coolantValves.alpha = false;
      coolantValves.beta = false;
      meltdown = false;
      scram = false;
    } else {
      fuelLevel = 100;
      controlRodInsertion = 100;
      feedwaterLevel = 100;
      coolantValves.alpha = true;
      coolantValves.beta = true;
      meltdown = true;
      scram = true;
    }
  }

  function setAllReliefValves(open: boolean) {
    reliefValves['1'] = open;
    reliefValves['2'] = open;
    reliefValves['3'] = open;
    reliefValves['4'] = open;
  }

  const getPath = () => page.params.path?.replace(/\//g, '');
  $effect(() => {
    const shareData = untrack(() => page.url.searchParams.get('s'));

    if (shareData) {
      try {
        const sharedConfig = LZString.decompressFromEncodedURIComponent(shareData);
        if (sharedConfig) {
          const json = JSON.parse(sharedConfig);
          if (getPath() === 'temp') {
            if (Object.hasOwn(json, 'cr'))
              controlRodInsertion = json.cr;
            if (Object.hasOwn(json, 'fuel'))
              fuelLevel = json.fuel;
            if (Object.hasOwn(json, 'fw'))
              feedwaterLevel = json.fw;
            if (Object.hasOwn(json, 'temp500'))
              tempBelow500 = json.temp500;
            if (Object.hasOwn(json, 'fwv'))
              feedwaterValves = json.fwv;
            if (Object.hasOwn(json, 'cv1'))
              coolantValves.alpha = json.cv1;
            if (Object.hasOwn(json, 'cv2'))
              coolantValves.beta = json.cv2;
            if (Object.hasOwn(json, 'md'))
              meltdown = json.md;
            if (Object.hasOwn(json, 'scram'))
              scram = json.scram;
            if (Object.hasOwn(json, 'rv1'))
              reliefValves['1'] = json.rv1;
            if (Object.hasOwn(json, 'rv2'))
              reliefValves['2'] = json.rv2;
            if (Object.hasOwn(json, 'rv3'))
              reliefValves['3'] = json.rv3;
            if (Object.hasOwn(json, 'rv4'))
              reliefValves['4'] = json.rv4;
          }
        }
      } catch (error) {
        console.error('Error while decompressing share data:', error);
      }
    }
  });

  $effect(() => {
    if (activeProfile !== 'temp') return;

    const json = {
      cr: controlRodInsertion === 100 ? undefined : controlRodInsertion,
      fuel: fuelLevel === 100 ? undefined : fuelLevel,
      fw: feedwaterLevel === 100 ? undefined : feedwaterLevel,
      temp500: tempBelow500 === false ? undefined : true,
      fwv: feedwaterValves === true ? undefined : false,
      cv1: coolantValves.alpha === true ? undefined : false,
      cv2: coolantValves.beta === true ? undefined : false,
      md: meltdown === false ? undefined : true,
      scram: scram === false ? undefined : true,
      rv1: reliefValves['1'] ? true : undefined,
      rv2: reliefValves['2'] ? true : undefined,
      rv3: reliefValves['3'] ? true : undefined,
      rv4: reliefValves['4'] ? true : undefined
    };

    const jsonString = JSON.stringify(json);
    const targetPath = resolve('/temp/');
    const url = new URL(targetPath, window.location.origin);

    if (jsonString !== '{}') {
      url.searchParams.set('s', LZString.compressToEncodedURIComponent(jsonString));
      shareLink = url.toString();
    } else {
      shareLink = '';
    }

    goto(targetPath + url.search, {
      replaceState: true,
      keepFocus: true,
      noScroll: true
    });
  });

  const activeClass = "bg-orange-300/10 border border-orange-300 text-orange-300";
  const inactiveClass = "bg-[#161616] border border-[#3b3b3b] text-gray-400 hover:text-gray-200 hover:border-gray-500 hover:bg-[#252525] focus:outline-none";

  let rocColorClass = $derived(
    breakdown.netRate > 0.005
      ? 'text-red-400!'
      : breakdown.netRate < -0.005
        ? 'text-emerald-400!'
        : ''
  );
</script>

<div class="flex flex-col md:flex-row gap-4 md:justify-center md:items-center md:flex-wrap w-full overflow-y-auto p-4 md:px-16 md:pb-16">
  <!-- Left Column: Instructions, Presets, Notes -->
  <div class="flex flex-col gap-y-4 w-full md:w-80">
    <div class="flex flex-col gap-y-2 bg-[#1e1e1e] box">
      <div class="title">Instructions</div>
      <div class="flex flex-col gap-y-2 text-sm text-gray-300">
        <p>Adjust the sliders, numeric displays, or coolant toggles to compute the net core rate <span class="font-bold text-orange-300">dT/dt</span>.</p>
        <p>Edit <span class="font-bold text-orange-300">Temperature Rate of Change</span> directly (when fuel &gt; 0%) to solve for the required control rod insertion.</p>
        <p>Use <span class="font-bold text-orange-300">Presets</span> below for standard NNPP reference states.</p>
      </div>
    </div>

    <div class="flex flex-col gap-y-2 bg-[#1e1e1e] box">
      <div class="title">Presets</div>
      <div class="grid grid-cols-2 gap-2.5 text-sm">
        <button
          type="button"
          class={`flex flex-col items-start p-2.5 rounded transition-colors text-left cursor-pointer ${activePreset === 'nominal' ? activeClass : inactiveClass}`}
          onclick={() => applyPreset('nominal')}
        >
          <span class="text-[11px] uppercase opacity-70">100% Fuel</span>
          <span class="font-bold mt-0.5">Nominal (55%)</span>
        </button>

        <button
          type="button"
          class={`flex flex-col items-start p-2.5 rounded transition-colors text-left cursor-pointer ${activePreset === 'min-fw' ? activeClass : inactiveClass}`}
          onclick={() => applyPreset('min-fw')}
        >
          <span class="text-[11px] uppercase opacity-70">100% Rods</span>
          <span class="font-bold mt-0.5">Min FW (32%)</span>
        </button>

        <button
          type="button"
          class={`flex flex-col items-start p-2.5 rounded transition-colors text-left cursor-pointer ${activePreset === 'low-fuel' ? activeClass : inactiveClass}`}
          onclick={() => applyPreset('low-fuel')}
        >
          <span class="text-[11px] uppercase opacity-70">Valves Open</span>
          <span class="font-bold mt-0.5">Low Fuel (45%)</span>
        </button>

        <button
          type="button"
          class={`flex flex-col items-start p-2.5 rounded transition-colors text-left cursor-pointer ${activePreset === 'no-fuel' ? activeClass : inactiveClass}`}
          onclick={() => applyPreset('no-fuel')}
        >
          <span class="text-[11px] uppercase opacity-70">−3.00 K/s</span>
          <span class="font-bold mt-0.5">No Fuel (0%)</span>
        </button>

        <button
          type="button"
          class={`col-span-2 flex flex-col items-start p-2.5 rounded transition-colors text-left cursor-pointer ${activePreset === 'scram' ? activeClass : inactiveClass}`}
          onclick={() => applyPreset('scram')}
        >
          <span class="text-[11px] uppercase opacity-70">Emergency (+18 / −21 K/s)</span>
          <span class="font-bold mt-0.5">Meltdown + SCRAM</span>
        </button>
      </div>
    </div>

    {#if notes.length > 0}
      <div class="flex flex-col bg-[#1e1e1e] box">
        <div class="title">Notes</div>
        <div class="flex flex-col gap-y-2 text-xs text-gray-300 leading-relaxed">
          {#each notes as note, idx (idx)}
            <p class="border-l-2 border-orange-300/60 pl-2.5">{note}</p>
          {/each}
        </div>
      </div>
    {/if}
  </div>

  <!-- Center Column: Reactor Parameters & Thermal Rate Breakdown -->
  <div class="flex flex-col gap-y-4 w-full md:w-104">
    <div class="flex flex-col gap-y-3 bg-[#1e1e1e] box">
      <div class="title mb-0!">Reactor Parameters</div>

      <div class="flex flex-col gap-y-1.5">
        <Display
          name="Control Rod insertion"
          bind:value={controlRodInsertion}
          min={0}
          max={100}
          compact
          decimals={1}
          edit={true}
          showUncertainty={false}
          unit="%"
          inputClass="w-16"
        />
        <input
          aria-label="Control Rod insertion slider"
          type="range"
          min="0"
          max="100"
          step="0.5"
          bind:value={controlRodInsertion}
          class="w-full accent-orange-300 cursor-pointer"
        />
        <div class="flex items-center justify-between gap-2 text-xs text-gray-400">
          {#if breakdown.equilibrium.status === 'achievable' && breakdown.equilibrium.requiredRodPct !== null}
            {@const eqRod = breakdown.equilibrium.requiredRodPct}
            <span>
              Equilibrium (0 K/s): <strong class="text-orange-300">{eqRod.toFixed(1)}%</strong>
            </span>
            <button
              type="button"
              onclick={() => (controlRodInsertion = Number(eqRod.toFixed(1)))}
              disabled={Math.abs(controlRodInsertion - Number(eqRod.toFixed(1))) < 0.05}
              class="px-2 py-0.5 rounded border border-orange-300/60 text-orange-300 hover:bg-orange-300 hover:text-[#1e1e1e] transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-default disabled:hover:bg-transparent disabled:hover:text-orange-300"
            >
              Stabilize
            </button>
          {:else if breakdown.equilibrium.status === 'no-fuel'}
            <span class="text-amber-300/90">Equilibrium unavailable at 0% fuel (rods = 0 K/s)</span>
          {:else if breakdown.equilibrium.status === 'too-cold'}
            <span class="text-emerald-400/90">
              Max rate {formatSigned(breakdown.equilibrium.boundaryRateKPerS ?? 0)} K/s at 0% rods
            </span>
          {:else}
            <span class="text-red-400/90">
              Min rate {formatSigned(breakdown.equilibrium.boundaryRateKPerS ?? 0)} K/s at 100% rods
            </span>
          {/if}
        </div>
      </div>

      <div class="flex flex-col gap-y-1.5">
        <Display
          name="Fuel level"
          bind:value={fuelLevel}
          min={0}
          max={100}
          compact
          decimals={1}
          edit={true}
          showUncertainty={false}
          unit="%"
          inputClass="w-16"
        />
        <input
          aria-label="Fuel level slider"
          type="range"
          min="0"
          max="100"
          step="1"
          bind:value={fuelLevel}
          class="w-full accent-orange-300 cursor-pointer"
        />
        <div class="flex justify-between text-[11px] text-gray-500">
          <span>≤ 75%: linear heating &amp; rod scaling</span>
          <span>0%: −3 K/s baseline</span>
        </div>
      </div>

      <div class="flex flex-col gap-y-1.5">
        <Display
          name="Feedwater level"
          bind:value={feedwaterLevel}
          min={0}
          max={100}
          compact
          decimals={1}
          edit={true}
          showUncertainty={false}
          unit="%"
          inputClass="w-16"
        />
        <input
          aria-label="Feedwater level slider"
          type="range"
          min="0"
          max="100"
          step="1"
          bind:value={feedwaterLevel}
          class="w-full accent-orange-300 cursor-pointer"
        />
        <div class="flex justify-between text-[11px] text-gray-500">
          <span>≤ 80%: linear cooling efficiency</span>
          <span>32%: min stable (&gt;75% fuel)</span>
        </div>
      </div>

      <div class="flex flex-col gap-y-1">
        <Display
          name="Temperature Rate of Change"
          bind:value={tempROC}
          min={breakdown.minAchievableRate}
          max={breakdown.maxAchievableRate}
          compact
          decimals={2}
          edit={fuelLevel > 0}
          showUncertainty={false}
          unit="K/s"
          inputClass="w-22"
          wrapperClass={rocColorClass}
          onEdit={() => {
            const solved = solveRodInsertionForRate(tempROC, breakdown);
            if (solved !== null) {
              controlRodInsertion = solved;
            }
          }}
        />
        <div class="flex justify-between text-[11px] text-gray-500">
          <span>Rod span (0%–100%):</span>
          <span>
            {formatSigned(breakdown.minAchievableRate)} to {formatSigned(breakdown.maxAchievableRate)} K/s
          </span>
        </div>
      </div>
    </div>

    <div class="flex flex-col gap-y-2.5 bg-[#1e1e1e] box">
      <div class="flex items-baseline justify-between gap-2">
        <div class="title mb-0!">Rate Breakdown</div>
        <span
          class="text-lg font-bold {breakdown.netRate > 0.005
            ? 'text-red-400'
            : breakdown.netRate < -0.005
              ? 'text-emerald-400'
              : 'text-[#aae28d]'}"
        >
          {formatSigned(breakdown.netRate)} K/s
        </span>
      </div>
      <div class="flex justify-between text-xs text-gray-400 border-b border-[#3b3b3b] pb-2">
        <span>Heating: <strong class="text-red-400">+{breakdown.totalHeating.toFixed(2)} K/s</strong></span>
        <span>Cooling: <strong class="text-emerald-400">{formatSigned(breakdown.totalCooling)} K/s</strong></span>
      </div>
      <div class="flex flex-col gap-y-1.5">
        {#each breakdown.terms as term (term.id)}
          <div class="flex items-center justify-between gap-2 text-xs">
            <div class="flex flex-col">
              <span class="text-gray-200 font-bold">{term.label}</span>
              <span class="text-[11px] text-gray-500">{term.condition}</span>
            </div>
            <span
              class="font-bold whitespace-nowrap {term.rate > 0.005
                ? 'text-red-400'
                : term.rate < -0.005
                  ? 'text-emerald-400'
                  : 'text-gray-400'}"
            >
              {formatSigned(term.rate)} K/s
            </span>
          </div>
        {/each}
      </div>
    </div>
  </div>

  <!-- Right Column: Temperature, Coolants, Relief Valves, Meltdown -->
  <div class="flex flex-col gap-y-4 w-full md:w-76">
    <div class="flex flex-col box w-full">
      <div class="title">Temperature</div>
      <div class="flex items-center justify-between gap-2">
        <Toggle bind:checked={tempBelow500} class="text-md cursor-pointer">
          Lower than 500&#8239;K?
        </Toggle>
        <span class="text-xs font-bold {tempBelow500 ? 'text-emerald-400' : 'text-gray-500'}">
          {tempBelow500 ? '−1.00 K/s' : '0.00 K/s'}
        </span>
      </div>
    </div>

    <div class="flex flex-col box w-full">
      <div class="flex items-baseline justify-between gap-2 mb-2">
        <div class="title mb-0!">Coolants</div>
        <span class="text-xs text-gray-400">
          Eff: <strong class="text-orange-300">{(breakdown.fwEfficiency * 100).toFixed(0)}%</strong>
        </span>
      </div>
      <div class="flex flex-col gap-y-2">
        <div class="flex items-center justify-between gap-2">
          <Toggle bind:checked={feedwaterValves} class="text-md cursor-pointer">Feedwater valve</Toggle>
          <span class="text-xs font-bold {feedwaterValves && breakdown.singleCoolingUnitRate < 0 ? 'text-emerald-400' : 'text-gray-500'}">
            {feedwaterValves ? `${formatSigned(breakdown.singleCoolingUnitRate)} K/s` : 'Closed'}
          </span>
        </div>

        <div class="flex items-center justify-between gap-2 transition-opacity {feedwaterValves ? '' : 'opacity-45'}">
          <Toggle bind:checked={coolantValves.alpha} class="text-md cursor-pointer">Coolant Alpha</Toggle>
          <span class="text-xs font-bold {feedwaterValves && coolantValves.alpha && breakdown.singleCoolingUnitRate < 0 ? 'text-emerald-400' : 'text-gray-500'}">
            {feedwaterValves && coolantValves.alpha ? `${formatSigned(breakdown.singleCoolingUnitRate)} K/s` : '0.00 K/s'}
          </span>
        </div>

        <div class="flex items-center justify-between gap-2 transition-opacity {feedwaterValves ? '' : 'opacity-45'}">
          <Toggle bind:checked={coolantValves.beta} class="text-md cursor-pointer">Coolant Beta</Toggle>
          <span class="text-xs font-bold {feedwaterValves && coolantValves.beta && breakdown.singleCoolingUnitRate < 0 ? 'text-emerald-400' : 'text-gray-500'}">
            {feedwaterValves && coolantValves.beta ? `${formatSigned(breakdown.singleCoolingUnitRate)} K/s` : '0.00 K/s'}
          </span>
        </div>
      </div>
      <p class="mt-2.5 pt-2 border-t border-[#3b3b3b] text-[11px] text-gray-500 leading-snug">
        Pump run-up: {COOLANT_RUNUP_TIME_SEC}&#8239;s to 2500&#8239;RPM (−{COOLANT_RUNUP_DEFICIT_PER_PUMP_K}&#8239;K deficit/pump at &gt;80% FW).
      </p>
    </div>

    <div class="flex flex-col box w-full">
      <div class="flex items-center justify-between gap-2 mb-1">
        <div class="title mb-0!">Relief Valves</div>
        <div class="flex items-center gap-2">
          <span class="text-xs text-gray-400">{openRVCount}/4</span>
          <button
            type="button"
            onclick={() => setAllReliefValves(openRVCount < 4)}
            class="px-2 py-0.5 rounded border border-[#3b3b3b] text-[11px] text-gray-300 hover:border-orange-300 hover:text-orange-300 transition-colors cursor-pointer"
          >
            {openRVCount < 4 ? 'Open All' : 'Close All'}
          </button>
        </div>
      </div>
      <p class="text-[11px] text-gray-500 mb-2.5">
        −7.5&#8239;K/s each · 10&#8239;s open · 90&#8239;s cooldown
      </p>
      <div class="grid grid-cols-2 gap-2.5 text-sm">
        <button
          type="button"
          class={`flex flex-col items-start p-2.5 rounded transition-colors cursor-pointer ${reliefValves['1'] ? activeClass : inactiveClass}`}
          onclick={() => (reliefValves['1'] = !reliefValves['1'])}
        >
          <span class="text-s uppercase opacity-80 text-center w-full font-bold">RV 1</span>
        </button>

        <button
          type="button"
          class={`flex flex-col items-start p-2.5 rounded transition-colors cursor-pointer ${reliefValves['2'] ? activeClass : inactiveClass}`}
          onclick={() => (reliefValves['2'] = !reliefValves['2'])}
        >
          <span class="text-s uppercase opacity-80 text-center w-full font-bold">RV 2</span>
        </button>

        <button
          type="button"
          class={`flex flex-col items-start p-2.5 rounded transition-colors cursor-pointer ${reliefValves['3'] ? activeClass : inactiveClass}`}
          onclick={() => (reliefValves['3'] = !reliefValves['3'])}
        >
          <span class="text-s uppercase opacity-80 text-center w-full font-bold">RV 3</span>
        </button>

        <button
          type="button"
          class={`flex flex-col items-start p-2.5 rounded transition-colors cursor-pointer ${reliefValves['4'] ? activeClass : inactiveClass}`}
          onclick={() => (reliefValves['4'] = !reliefValves['4'])}
        >
          <span class="text-s uppercase opacity-80 text-center w-full font-bold">RV 4</span>
        </button>
      </div>
      {#if openRVCount > 0}
        <div class="mt-2.5 pt-2 border-t border-[#3b3b3b] flex flex-col gap-y-0.5 text-[11px] text-emerald-400">
          <span>
            Pulse: {formatSigned(breakdown.reliefPulse.instantRateKPerS, 1)}&#8239;K/s → {formatSigned(breakdown.reliefPulse.totalCoolingPerPulseK, 0)}&#8239;K over {breakdown.reliefPulse.openDurationSec}&#8239;s
          </span>
          <span class="text-gray-400">
            Cycle avg: {formatSigned(breakdown.reliefPulse.sustainedAvgRateKPerS, 2)}&#8239;K/s · +{breakdown.reliefPulse.fwReplenishPct}% FW ({breakdown.reliefPulse.fwFlowM3PerS.toFixed(1)}&#8239;m³/s)
          </span>
        </div>
      {/if}
    </div>

    <div class="flex flex-col box w-full">
      <div class="title">Meltdown</div>
      <div class="flex flex-col gap-y-2.5">
        <Checkbox
          text="Meltdown (+18 K/s)"
          bind:checked={meltdown}
          onchange={() => {
            if (!meltdown) {
              scram = false;
            }
          }}
        />
        <Checkbox
          text="SCRAM (−21 K/s)"
          bind:checked={scram}
          dimmed={!meltdown}
          onchange={() => {
            if (scram) {
              meltdown = true;
            }
          }}
        />
      </div>
    </div>
  </div>
</div>
