<script lang="ts">
  import type { Game } from './game.svelte'
  import { PALETTES, STYLES, startLook, type Look, type PaletteId, type Params, type StyleId } from './render/looks'
  import { SOUNDS, type SoundSettings } from './sound'

  let { game, look = $bindable(), onclose }: { game: Game; look: Look; onclose: () => void } = $props()
  const keys = <T extends object>(o: T) => Object.keys(o) as (keyof T)[]
  const GROUPS: [key: keyof typeof SOUNDS, label: string][] = [['balls', 'Balls'], ['pots', 'Pots'], ['air', 'Background']]
  const VOLUMES: [key: 'fx' | 'airLevel', label: string][] = [['fx', 'Effects volume'], ['airLevel', 'Background volume']]
  const SLIDERS: [key: keyof Params, label: string, max: number, step: number][] = [
    ['line', 'Outlines', 3, 0.1], ['steps', 'Shadow bands', 5, 1], ['shade', 'Shadow depth', 1, 0.05], ['grain', 'Paper grain', 1, 0.05], ['blur', 'Distance blur', 1, 0.05],
  ]
  let copied = $state('')

  const pick = (id: StyleId) => (look = startLook(id))
  async function copy() {
    try { await navigator.clipboard.writeText(JSON.stringify({ look, sound: game.setup.sound }, null, 2)); copied = 'Copied' } catch { copied = 'The browser blocked copying' }
    setTimeout(() => (copied = ''), 2000)
  }
</script>

{#snippet range(label: string, value: number, max: number, step: number, set: (v: number) => void, done = () => {})}
  <label class="mb-2 block text-sm">{label}<input class="block w-full accent-teal" type="range" min="0" {max} {step} {value} oninput={e => set(+e.currentTarget.value)} onchange={done} /></label>
{/snippet}

<section class="card fixed inset-y-3 right-3 z-10 flex w-72 flex-col p-4" aria-label="Settings">
  <div class="mb-3 flex items-center justify-between"><h2 class="text-2xl font-semibold">Settings</h2><button class="button px-3 py-1" onclick={onclose}>Close</button></div>
  <div class="-mr-2 min-h-0 flex-1 overflow-y-auto pr-2">
    {#each VOLUMES as [key, label] (key)}{@render range(label, game.setup.sound[key], 1, 0.05, v => game.setSound({ [key]: v }), () => key === 'fx' && game.sound.click(3))}{/each}
    {#each GROUPS as [key, label] (key)}
      <h3 class="mt-3 mb-1 text-sm">{label}</h3>
      <div class="grid grid-cols-2 gap-1.5">
        {#each Object.entries(SOUNDS[key]) as [id, name] (id)}
          <button class="choice text-sm" aria-pressed={game.setup.sound[key] === id} onclick={() => game.setSound({ [key]: id } as Partial<SoundSettings>, true)}>{name}</button>
        {/each}
      </div>
    {/each}

    <details class="mt-5">
      <summary class="cursor-pointer text-sm">Art</summary>
      <div class="my-2 grid gap-1.5">
        {#each keys(STYLES) as id (id)}<button class="choice text-sm" aria-pressed={look.style === id} onclick={() => pick(id)}>{STYLES[id].name} <span class="opacity-75">{STYLES[id].from}</span></button>{/each}
      </div>
      <div class="mb-3 grid grid-cols-3 gap-1.5">
        {#each keys(PALETTES) as id (id)}
          <button class="choice overflow-hidden !p-0 text-sm" aria-pressed={look.palette === id} onclick={() => (look = { ...look, palette: id as PaletteId })}>
            <span class="flex h-6">{#each ['top', 'low', 'cloth', 'ground', 'accent'] as const as role (role)}<i class="flex-1" style:background={PALETTES[id].colours[role]}></i>{/each}</span>
            <span class="block truncate px-1.5 py-1">{PALETTES[id].name}</span>
          </button>
        {/each}
      </div>
      {@render range('Sun position', look.sun, 1, 0.01, sun => (look = { ...look, sun }))}
      {#each SLIDERS as [key, label, max, step] (key)}{@render range(label, look.params[key], max, step, v => (look = { ...look, params: { ...look.params, [key]: v } }))}{/each}
      <button class="text-sm underline" onclick={() => pick(look.style)}>Reset style</button>
    </details>
  </div>
  <div class="mt-3 flex justify-between text-sm">
    <button class="underline disabled:opacity-45" disabled={!game.tour && !game.canTour} onclick={() => (game.tour ? game.endTour() : game.startTour())}>{game.tour ? 'Stop demo' : 'Play demo'}</button>
    <button class="underline" onclick={copy}>{copied || 'Copy settings'}</button>
  </div>
</section>
