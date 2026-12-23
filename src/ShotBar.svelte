<script lang="ts">
  import { MediaQuery } from 'svelte/reactivity'
  import { MAX_LIFT, MISCUE, type Game, type Touch } from './game.svelte'

  let { game }: { game: Game } = $props()
  const mark = $derived<Touch | null>(game.marks[game.state.turn])
  const deg = (r: number) => Math.round(r * 180 / Math.PI)
  const live = $derived(game.mine)
  const dim = $derived(live ? '' : 'opacity-45')

  /** Calls back with the pointer's place in the control, 0 to 1 each way, while it is held down. */
  const drag = (move: (x: number, y: number) => void) => (node: Element) => {
    const at = (e: PointerEvent) => { const b = node.getBoundingClientRect(); move((e.clientX - b.left) / b.width, (e.clientY - b.top) / b.height) }
    const down = (e: Event) => { node.setPointerCapture((e as PointerEvent).pointerId); at(e as PointerEvent) }
    const go = (e: Event) => { if (node.hasPointerCapture((e as PointerEvent).pointerId)) at(e as PointerEvent) }
    node.addEventListener('pointerdown', down)
    node.addEventListener('pointermove', go)
    return () => { node.removeEventListener('pointerdown', down); node.removeEventListener('pointermove', go) }
  }
  const keys = (act: Record<string, () => void>) => (e: KeyboardEvent) => { if (act[e.key]) { act[e.key](); e.preventDefault(); e.stopPropagation() } }

  // The cue dial: the cue swings from flat, pointing left, to upright.
  const swing = (x: number, y: number) => game.set({ lift: Math.atan2(0.84 - y, 0.86 - x) })
  const tip = (lift: number, r: number) => `${86 - Math.cos(lift) * r} ${84 - Math.sin(lift) * r}`
  // The control zooms in on the middle of the ball: the dashed ring is as far out as a tip can hit without slipping.
  const RING = 40, zoom = RING / MISCUE
  const touchAt = (x: number, y: number) => game.set({ side: (x - 0.5) * 100 / zoom, top: (0.5 - y) * 100 / zoom })
  /** A phone on its side has the controls left and right of the table, and an upright power bar. */
  const flanked = new MediaQuery('(max-height: 560px) and (min-width: 40rem)')
  const power = (x: number, y: number) => game.set({ power: flanked.current ? 1 - y : x })

  /** One tap on an arrow, in radians: under a millimetre at the far end of a seven-foot table. */
  const FINE = 0.0005
  let timer: ReturnType<typeof setInterval> | undefined
  /** Turns the aim a little, and keeps going while the button is held. */
  function nudge(by: number) {
    let n = 0
    game.turn(by)
    timer = setInterval(() => { if (++n > 8) game.turn(by * Math.min(6, n / 8)) }, 40)
  }
  const stop = () => clearInterval(timer)
</script>

<svelte:window onpointerup={stop} onpointercancel={stop} />

<section class="bar {flanked.current ? 'flanked' : 'card pointer-events-auto p-2'}" aria-label="Shot controls">
  <div style:grid-area="lift" class="well relative w-20 touch-none max-[22rem]:w-15 sm:w-24 {dim}" {@attach drag(swing)} role="slider" tabindex="0" aria-label="Cue angle" aria-valuemin="0" aria-valuemax={deg(MAX_LIFT)} aria-valuenow={deg(game.lift)} aria-valuetext="{deg(game.lift)} degrees"
    onkeydown={keys({ ArrowUp: () => game.set({ lift: game.lift + 0.05 }), ArrowDown: () => game.set({ lift: game.touch.lift - 0.05 }) })}>
    <svg viewBox="0 0 100 100" class="h-full w-full">
      <path d="M 14 84 A 72 72 0 0 1 {tip(MAX_LIFT, 72)}" fill="none" stroke="currentColor" stroke-opacity=".25" stroke-width="3" />
      {#each [0, 15, 30, 45, 60] as a (a)}<path d="M {tip(a / 57.3, 72)} L {tip(a / 57.3, 64)}" stroke="currentColor" stroke-opacity=".45" stroke-width="2.5" />{/each}
      {#if mark}<path d="M {tip(Math.max(mark.lift, 0.085), 74)} L {tip(Math.max(mark.lift, 0.085), 24)}" stroke="currentColor" stroke-opacity=".22" stroke-width="5" stroke-linecap="round" />{/if}
      <path d="M {tip(game.lift, 74)} L {tip(game.lift, 14)}" stroke="var(--color-gold)" stroke-width="7" stroke-linecap="round" />
      <path d="M {tip(game.lift, 74)} L {tip(game.lift, 50)}" stroke="var(--color-red)" stroke-width="7" stroke-linecap="round" />
      <circle cx="86" cy="84" r="9" fill="#fff" stroke="currentColor" stroke-width="3" />
      <text x="10" y="24" fill="currentColor" font-size="19" font-weight="600">{deg(game.lift)}°</text>
    </svg>
  </div>

  <div style:grid-area="tip" class="relative aspect-square w-20 shrink-0 self-center touch-none rounded-full max-[22rem]:w-15 sm:w-24 {dim}" {@attach drag(touchAt)} role="slider" tabindex="0" aria-label="Where the cue hits the white" aria-valuenow={Math.round(game.touch.side * 100)} aria-valuemin={-50} aria-valuemax={50}
    aria-valuetext="{Math.round(Math.abs(game.touch.side) * 100)} {game.touch.side < 0 ? 'left' : 'right'}, {Math.round(Math.abs(game.touch.top) * 100)} {game.touch.top < 0 ? 'low' : 'high'}"
    onkeydown={keys({ ArrowUp: () => game.set({ top: game.touch.top + 0.05 }), ArrowDown: () => game.set({ top: game.touch.top - 0.05 }), ArrowLeft: () => game.set({ side: game.touch.side - 0.05 }), ArrowRight: () => game.set({ side: game.touch.side + 0.05 }) })}
    ondblclick={() => game.set({ side: 0, top: 0 })}>
    <svg viewBox="-50 -50 100 100" class="h-full w-full">
      <circle r="47" fill="#fffdf4" stroke="currentColor" stroke-width="3" />
      <circle r={RING} fill="none" stroke="currentColor" stroke-opacity=".28" stroke-width="1.5" stroke-dasharray="3 4" />
      <path d="M -5 0 H 5 M 0 -5 V 5" stroke="currentColor" stroke-opacity=".35" stroke-width="1.5" />
      {#if mark}<circle cx={mark.side * zoom} cy={-mark.top * zoom} r="6.5" fill="currentColor" fill-opacity=".2" />{/if}
      <circle cx={game.touch.side * zoom} cy={-game.touch.top * zoom} r="7" fill="var(--color-teal)" stroke="#fff" stroke-width="2" />
    </svg>
  </div>

    <div style:grid-area="power" class="well relative touch-none overflow-hidden {flanked.current ? '' : 'h-10 sm:h-12'} {dim}" {@attach drag(power)} role="slider" tabindex="0" aria-label="Power" aria-valuemin="10" aria-valuemax="100" aria-valuenow={Math.round(game.touch.power * 100)}
      onkeydown={keys({ ArrowRight: () => game.set({ power: game.touch.power + 0.02 }), ArrowLeft: () => game.set({ power: game.touch.power - 0.02 }) })}>
      {#if flanked.current}
        <div class="absolute inset-x-0 bottom-0 border-t-3 border-ink" style:height="{game.touch.power * 100}%" style:background="linear-gradient(0deg, var(--color-teal), var(--color-gold) {55 / game.touch.power}%, var(--color-red) {100 / game.touch.power}%)"></div>
        {#if mark}<i class="absolute left-0 h-1 w-full bg-ink/25" style:bottom="calc({mark.power * 100}% - 2px)"></i>{/if}
      {:else}
        <div class="absolute inset-y-0 left-0 border-r-3 border-ink" style:width="{game.touch.power * 100}%" style:background="linear-gradient(90deg, var(--color-teal), var(--color-gold) {55 / game.touch.power}%, var(--color-red) {100 / game.touch.power}%)"></div>
        {#each [10, 20, 30, 40, 50, 60, 70, 80, 90] as n (n)}<i class="absolute bottom-0 w-0.5 bg-ink/40 {n % 20 ? 'h-1.5' : 'h-3'}" style:left="{n}%"></i>{/each}
        {#if mark}<i class="absolute top-0 h-full w-1 bg-ink/25" style:left="calc({mark.power * 100}% - 2px)"></i>{/if}
      {/if}
      <span class="absolute top-1 right-1 rounded bg-paper/85 px-1 text-sm font-semibold">{Math.round(game.touch.power * 100)}</span>
    </div>
    <div class="flex gap-1.5" style:grid-area="nudge">
      <button class="button px-3 text-lg disabled:opacity-45" disabled={!live} title="Aim a little left" aria-label="Aim a little left" onpointerdown={() => nudge(-FINE)} onkeydown={keys({ Enter: () => game.turn(-FINE) })}>‹</button>
      <button class="button px-3 text-lg disabled:opacity-45" disabled={!live} title="Aim a little right" aria-label="Aim a little right" onpointerdown={() => nudge(FINE)} onkeydown={keys({ Enter: () => game.turn(FINE) })}>›</button>
    </div>
      <button style:grid-area="shoot" class="button bg-red whitespace-nowrap {game.phase === 'roll' ? 'text-base' : 'text-lg'} font-semibold text-white disabled:opacity-45" disabled={!live && game.phase !== 'roll'} onclick={() => game.shoot()}>{game.phase === 'roll' ? 'Speed up' : 'Shoot'}</button>
</section>

<style>
  .bar { display: grid; gap: 6px 8px; grid-template: "lift tip power power" 1fr "lift tip nudge shoot" auto / auto auto auto 1fr; }
  .flanked { position: fixed; inset: auto var(--right) var(--bottom) var(--left); gap: 8px; pointer-events: none; grid-template: "lift . power" auto "tip . power" auto "nudge . shoot" 44px / 88px 1fr 88px; }
  .flanked > * { pointer-events: auto; width: 88px; }
  .flanked :global(button) { flex: 1; line-height: 1.1; }
</style>
