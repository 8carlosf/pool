<script lang="ts">
  import { onMount } from 'svelte'
  import { DEMOS } from './demos'
  import { Game } from './game.svelte'
  import Menu from './Menu.svelte'
  import { startLook, type Look } from './render/looks'
  import { View, type ViewId } from './render/view'
  import { GAMES } from './rules'
  import Settings from './Settings.svelte'
  import ShotBar from './ShotBar.svelte'

  const VIEWS: [ViewId, string][] = [['player', 'Player'], ['above', 'Above'], ['wide', 'Room']]
  const game = new Game()
  let look = $state.raw<Look>(startLook('babel'))
  let camera = $state<ViewId>('player')
  let settings = $state(false)
  let demos = $state(false)
  let failed = $state(false)
  let height = $state(innerHeight)
  let width = $state(innerWidth)
  let canvas: HTMLCanvasElement
  let view = $state.raw<View>()

  onMount(() => {
    try { view = new View(canvas); game.attach(view) } catch (error) { console.error(error); failed = true; return }
    if (import.meta.env.DEV) Object.assign(window, { pool: { game, view } }) // for driving the game from tests
    let last = performance.now(), id = requestAnimationFrame(function tick(now) {
      view!.frame(now / 1000, (now - last) / 1000)
      last = now
      id = requestAnimationFrame(tick)
    })
    return () => { cancelAnimationFrame(id); view!.dispose() }
  })

  const playing = $derived(game.phase !== 'menu')
  $effect(() => view?.setLook(look))
  let shown = false
  $effect(() => { view?.setView(playing && game.phase !== 'over' ? camera : 'wide', !shown); shown = !!view })
  $effect(() => view?.setLift(!playing ? 0 : (camera === 'player' ? 0.07 : 0.1) + (height < 560 ? 0.13 : 0), !playing && width >= 1100 ? 0.23 : 0))

  // ---------- pointer: drag to aim or look around, tap to aim at a spot, drag the white when it is in hand ----------
  let held: { x: number; y: number; since: number; far: number; white: boolean; look: boolean } | null = null
  function down(e: PointerEvent) {
    // The other button and a second finger turn the view.
    if (!e.isPrimary) return drop()
    if (!view || !playing) return
    const look = e.button === 2 && camera === 'player'
    if (e.button && !look) return
    const at = view.pick(e.clientX, e.clientY)
    held = { x: e.clientX, y: e.clientY, since: e.timeStamp, far: 0, white: !look && !!at && game.grabs(at.x, at.z), look }
    if (held.white) view.hold(true)
    canvas.setPointerCapture(e.pointerId)
  }
  function move(e: PointerEvent) {
    if (!held || !view || !e.isPrimary) return
    const from = view.pick(held.x, held.y), dx = e.clientX - held.x, dy = e.clientY - held.y
    held.far += Math.hypot(dx, dy)
    Object.assign(held, { x: e.clientX, y: e.clientY })
    if (held.look) { view.walk(dx * 0.006); view.stand(dy * 0.003) }
    else if (held.white) { const at = view.pick(e.clientX, e.clientY); if (at) game.moveWhite(at.x, at.z) }
    else if (camera === 'player') {
      view.walk()
      // Slow drags turn finely, quick ones cover ground.
      game.turn(-dx * (e.shiftKey ? 0.0001 : 0.0003 + Math.min(0.004, Math.abs(dx) * 0.00025)))
      view.stand(dy * 0.002)
    } else if (camera === 'above') {
      const to = view.pick(e.clientX, e.clientY)
      if (from && to) game.swing(from, to, e.shiftKey ? 0.1 : 1)
    }
  }
  function drop() { held = null; view?.hold(false) }
  function up(e: PointerEvent) {
    // A small slow drag is fine aiming, not a tap.
    if (held && !held.look && held.far < 6 && e.timeStamp - held.since < 250 && !held.white && view) { const at = view.pick(e.clientX, e.clientY); if (at) game.aimAt(at.x, at.z); view.walk() }
    drop()
  }

  function key(e: KeyboardEvent) {
    if (e.key === '`') { settings = !settings; return }
    if (!playing || e.target instanceof HTMLInputElement) return
    const fine = e.shiftKey ? 0.0003 : 0.004
    if (e.key === 'ArrowLeft') game.turn(-fine)
    else if (e.key === 'ArrowRight') game.turn(fine)
    else if (e.key === 'ArrowUp') game.set({ power: game.touch.power + 0.02 })
    else if (e.key === 'ArrowDown') game.set({ power: game.touch.power - 0.02 })
    else if (e.key === ' ' && !(e.target instanceof HTMLButtonElement)) game.shoot()
    else if (e.key === 'v') camera = VIEWS[(VIEWS.findIndex(([id]) => id === camera) + 1) % VIEWS.length][0]
    else return
    e.preventDefault()
  }

  // A new turn starts behind the cue.
  $effect(() => { if (game.mine) view?.walk() })

  const say = $derived(game.message || (game.phase === 'think' ? `${game.names[1]} is thinking` : ''))
  const help = $derived(game.note ? game.note : !game.mine ? '' : game.state.inHand ? game.setup.game === 'practice' ? '' : 'Drag the white to place it' : game.state.call !== null ? 'Tap a pocket to change the call' : '')
  const british = $derived(GAMES[game.setup.game].british)
  const COLOURS = ['#f4b81f', '#1f55b8', '#e0402f', '#6b3a9c', '#f2792b', '#1d8a5b', '#98283a']
  const paint = (n: number) => {
    if (n === 8) return '#23242b'
    if (british) return n < 8 ? '#d8362a' : '#f4b81f'
    const c = COLOURS[(n - 1) % 8]
    return n < 8 ? c : `linear-gradient(#fffdf4 26%, ${c} 26% 74%, #fffdf4 74%)`
  }
</script>

<svelte:window onkeydown={key} oncontextmenu={e => e.preventDefault()} bind:innerHeight={height} bind:innerWidth={width} />

<canvas bind:this={canvas} class="fixed inset-0 h-full w-full touch-none" aria-label="The pool table. Drag to aim, or tap where you want to aim."
  onpointerdowncapture={down} onpointermove={move} onpointerup={up} onpointercancel={drop}
  onwheel={e => { if (camera === 'player') view?.stand(e.deltaY * 0.001) }}></canvas>

{#snippet player(p: 0 | 1)}
  {const now = $derived(game.onNow(p))}
  {const turn = $derived(game.state.turn === p && game.phase !== 'over')}
  <div class="card min-w-0 px-3 py-1.5 sm:min-w-44 {turn ? '' : 'text-ink/65'} {p ? 'text-right' : ''}" aria-current={turn}>
    <div class="flex items-baseline gap-2 {p ? 'flex-row-reverse' : ''}">
      <span class="truncate text-lg leading-tight font-semibold">{game.names[p]}</span>
      {#if game.setup.frames > 1}<span class="rounded bg-ink px-1.5 text-sm font-semibold text-paper">{game.frames[p]}</span>{/if}
      {#if turn}<i class="h-2.5 w-2.5 shrink-0 self-center rounded-full bg-red"></i>{/if}
    </div>
    <div class="flex min-h-5 items-center gap-1 text-sm {p ? 'flex-row-reverse' : ''}">
      {#if now.balls.length}
        <span class="sr-only">{now.label}, {now.balls.length} left</span>
        {#each now.balls as n (n)}<i class="h-3.5 w-3.5 rounded-full border-[1.5px] border-ink" style:background={paint(n)}></i>{/each}
      {:else}<span class="whitespace-nowrap">{now.label}</span>{/if}
    </div>
  </div>
{/snippet}

{#if failed}
  <p class="fixed inset-0 grid place-items-center p-8 text-xl">This game needs WebGL 2, which this browser does not have or has turned off.</p>
{:else if !playing}
  <Menu {game} onsettings={() => (settings = true)} />
{:else}
  <header class="pointer-events-none fixed inset-x-3 top-3 flex flex-wrap items-start justify-between gap-2">
    {@render player(0)}
    <div class="min-w-0 text-center max-sm:order-last max-sm:w-full short:order-last short:w-full short:text-left" aria-live="polite">
      {#if say || help}<p class="card inline-block max-w-md px-4 py-1.5 leading-snug max-sm:text-sm"><span class="font-semibold">{say}</span>{#if say && help}<br />{/if}{help}</p>{/if}
      {#if game.phase === 'choose'}
        <div class="pointer-events-auto mt-2 flex justify-center gap-2 short:justify-start">
          <button class="button bg-red px-4 py-1.5 font-semibold text-white" onclick={() => game.answer(true)}>Play it</button>
          <button class="button px-4 py-1.5 font-semibold" onclick={() => game.answer(false)}>{game.state.offer === 'pass' ? 'Pass it back' : 'Break again'}</button>
        </div>
      {/if}
    </div>
    {#if game.setup.game === 'practice'}<span></span>{:else}{@render player(1)}{/if}
  </header>

  {#if game.phase === 'over'}
    <div class="fixed inset-0 grid place-items-center p-4">
      <div class="card max-w-sm p-6 text-center" role="dialog" aria-label="Frame over">
        <h2 class="text-3xl font-semibold">{game.names[game.state.winner!]} {game.names[game.state.winner!] === 'You' ? 'win' : 'wins'}{game.matchOver ? '' : ' the frame'}</h2>
        <p class="mt-1 mb-5">{game.message}{game.setup.frames > 1 ? `. ${game.frames[0]} to ${game.frames[1]}` : ''}</p>
        <div class="flex justify-center gap-2">
          <button class="button px-5 py-2" onclick={() => game.menu()}>Menu</button>
          <button class="button bg-red px-6 py-2 font-semibold text-white" onclick={() => game.next()}>{game.matchOver ? 'Play again' : 'Next frame'}</button>
        </div>
      </div>
    </div>
  {/if}

  <footer class="pointer-events-none fixed inset-x-3 bottom-3 mx-auto max-w-3xl">
    {#if demos && game.setup.game === 'practice' && !game.tour}
      <div class="mb-1.5 flex flex-wrap justify-center gap-1.5 text-sm" role="group" aria-label="Demo shots">
        {#each DEMOS as demo (demo.name)}<button class="button pointer-events-auto px-3 py-1" onclick={() => { game.sound.start(); void game.demo(demo) }}>{demo.name}</button>{/each}
      </div>
    {/if}
    <div class="mb-2 flex flex-wrap justify-center gap-1.5 text-sm">
      <button class="button pointer-events-auto px-3 py-1" onclick={() => game.menu()}>Menu</button>
      <div class="button pointer-events-auto flex overflow-hidden" role="group" aria-label="Camera">
        {#each VIEWS as [id, name] (id)}<button class="px-3 py-1 {camera === id ? 'bg-ink text-paper' : ''}" aria-pressed={camera === id} onclick={() => (camera = id)}>{name}</button>{/each}
      </div>
      {#if game.mine && game.state.push}<button class="button pointer-events-auto px-3 py-1 {game.state.push === 'on' ? 'bg-teal text-white' : ''}" aria-pressed={game.state.push === 'on'} onclick={() => game.togglePush()}>Push out</button>{/if}
      {#if game.setup.game === 'practice' && !game.tour}<button class="button pointer-events-auto px-3 py-1 {demos ? 'bg-ink text-paper' : ''}" aria-expanded={demos} onclick={() => (demos = !demos)}>Demo shots</button><button class="button pointer-events-auto px-3 py-1 disabled:opacity-45" disabled={!game.last || !game.mine} onclick={() => game.again()}>Same shot again</button>{/if}
      <button class="button pointer-events-auto px-3 py-1" onclick={() => game.nextGuide()}>Guide {['off', 'basic', 'full'][game.setup.guide]}</button>
      <button class="button pointer-events-auto px-3 py-1" aria-expanded={settings} onclick={() => (settings = !settings)}>Settings</button>
    </div>
    {#if game.phase !== 'over'}<ShotBar {game} />{/if}
  </footer>
{/if}

{#if settings}<Settings {game} bind:look onclose={() => (settings = false)} />{/if}
