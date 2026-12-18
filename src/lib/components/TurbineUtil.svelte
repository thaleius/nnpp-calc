<script lang="ts">
  import Display from "./Display.svelte";
  import { getTurbineDamageInfo } from "$lib/calc-telemetry";

  let {
    fr = $bindable(),
    frv = $bindable(),
    rpm = $bindable(),
    output = $bindable(),
    vibration,
    frEdit = $bindable(),
    frvEdit = $bindable(),
    outEdit = $bindable(),
    onEdit
  }: {
    fr: {
      value: number,
      uncertainty: number
    },
    frv: {
      value: number,
      uncertainty: number
    },
    rpm: {
      value: number,
      uncertainty: number
    },
    output: {
      value: number,
      uncertainty: number
    },
    vibration: {
      value: number,
      uncertainty: number
    },
    frEdit: boolean,
    frvEdit: boolean,
    outEdit: boolean,
    onEdit?: () => void
  } = $props();

  let damage = $derived(getTurbineDamageInfo(fr.value, vibration.value));

  let frvWrapperClass = $derived(frv.value > 100 ? 'text-red-400!' : '');
  let vibWrapperClass = $derived(
    damage.severity === 'danger'
      ? 'text-red-400!'
      : damage.severity === 'warn'
        ? 'text-amber-300!'
        : ''
  );
  let wearTextClass = $derived(
    damage.severity === 'danger'
      ? 'text-red-400'
      : damage.severity === 'warn'
        ? 'text-amber-300'
        : 'text-emerald-400'
  );
</script>

<div class="flex flex-col gap-y-1">
  <Display onEdit={onEdit} name="Flow Rate Valve" bind:value={frv.value} uncertainty={frv.uncertainty} bind:edit={frvEdit} decimals={1} unit="%" inputClass="w-16" wrapperClass={frvWrapperClass} compact={true} />
  <Display onEdit={onEdit} name="Flow Rate" bind:value={fr.value} uncertainty={fr.uncertainty} bind:edit={frEdit} decimals={2} unit="m³/s" inputClass="w-16" compact={true} />
  <Display onEdit={onEdit} name="Power Output" bind:value={output.value} uncertainty={output.uncertainty} bind:edit={outEdit} decimals={1} unit="kW" inputClass="w-24" compact={true} />
  <Display name="RPM (unsynced)" value={rpm.value} uncertainty={rpm.uncertainty} decimals={0} unit="" inputClass="w-15" compact={true} />
  <Display name="Vibration" value={vibration.value} uncertainty={vibration.uncertainty} decimals={0} unit="µm" inputClass="w-12" wrapperClass={vibWrapperClass} compact={true} />
  <div class="flex items-center justify-between gap-1 bg-[#0A0A0A] border border-neutral-800 px-2.5 py-1.5 text-[11px]">
    <span class={wearTextClass}>
      Wear: <strong class="font-bold">{damage.wearInterval}</strong>
    </span>
    <span class="px-1.5 py-0.5 rounded bg-[#161616] border border-[#3b3b3b] text-gray-400">
      {damage.regime === 'idle' ? 'Idle' : damage.regime === 'sqrt' ? '√FR' : '> 9 m³/s'}
    </span>
  </div>
</div>
