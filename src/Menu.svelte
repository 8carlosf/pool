<script lang="ts">
  import { LEVELS } from './ai'
  import type { Game } from './game.svelte'
  import Invite from './Invite.svelte'
  import { invited, RELAY } from './net'
  import { VIEWS } from './render/view'
  import { GAMES, type GameId } from './rules'
  import type { Guide } from './world/play'

  let { game, onsettings }: { game: Game; onsettings: () => void } = $props()
  const ids = Object.keys(GAMES) as GameId[]
  const alone = $derived(game.setup.game === 'practice')
  let invite = $state(RELAY ? invited() : null)
  const decline = () => { game.menu(); history.replaceState(null, '', location.pathname + location.search); invite = null }

  /** Adds or takes away one choice. The last one stays. */
  function flip<T>(list: T[], x: T) {
    const next = list.includes(x) ? list.filter(o => o !== x) : [...list, x].sort()
    return next.length ? next : list
  }
</script>

{#snippet pick(name: string, about: string, on: boolean, choose: () => void)}
  <button class="choice" aria-pressed={on} onclick={() => { game.sound.start(); game.sound.tap(); choose() }}>
    <span class="block leading-tight font-semibold">{name}</span>
    {#if about}<span class="block text-sm leading-snug opacity-80">{about}</span>{/if}
  </button>
{/snippet}

<svelte:window onhashchange={() => { if (RELAY && !game.link) invite = invited() }} />

<div class="fixed inset-0 overflow-y-auto">
  <main class="card mx-auto my-4 w-[min(46rem,calc(100%-2rem))] p-5 sm:my-[6vh] sm:p-7 min-[1100px]:ml-8 min-[1100px]:w-[39rem]">
    <h1 class="mb-4 text-4xl font-semibold">Pool</h1>

    {#if game.link}
      <Invite {game} />
      <button class="button mt-5 block px-6 py-2" onclick={() => game.menu()}>Cancel</button>
    {:else if invite}
      <p class="mb-5 text-lg">A friend has invited you to a match.</p>
      <div class="flex gap-2">
        <button class="button bg-red px-10 py-3 text-xl font-semibold text-white" onclick={() => { game.sound.start(); game.connect(invite!, 1) }}>Join</button>
        <button class="button px-6 py-3" onclick={decline}>No thanks</button>
      </div>
    {:else}

    <h2 class="mb-2 text-lg">Game</h2>
    <div class="mb-5 grid grid-cols-2 gap-2 sm:grid-cols-3">
      {#each ids as id (id)}{@render pick(GAMES[id].name, GAMES[id].about, game.setup.game === id, () => { game.setup.game = id; game.menu() })}{/each}
    </div>

    {#if !alone}
      <h2 class="mb-2 text-lg">Play against</h2>
      <div class="mb-5 grid grid-cols-2 gap-2 sm:grid-cols-3">
        {#each LEVELS as level, i (level.name)}{@render pick(level.name, level.about, game.setup.rival === i, () => (game.setup.rival = i))}{/each}
        {@render pick('A friend', 'Same screen, take turns', game.setup.rival === null, () => (game.setup.rival = null))}
        {#if RELAY}{@render pick('Play online', 'With a friend, by link', game.online, () => (game.setup.rival = 'online'))}
        {:else}
          <button class="choice" disabled>
            <span class="block leading-tight font-semibold">Play online</span>
            <span class="block text-sm leading-snug">By link, coming soon</span>
          </button>
        {/if}
      </div>
    {/if}

    {#if game.online}
      {const allowed = $derived(game.setup.allowed)}
      <div class="mb-5 flex flex-wrap gap-x-8 gap-y-4">
        <div>
          <h2 class="mb-2 text-lg">Guides allowed</h2>
          <div class="flex gap-2">{#each ['Off', 'Basic', 'Full'] as name, i (name)}{@render pick(name, '', allowed.guides.includes(i as Guide), () => (allowed.guides = flip(allowed.guides, i as Guide)))}{/each}</div>
        </div>
        <div>
          <h2 class="mb-2 text-lg">Cameras allowed</h2>
          <div class="flex gap-2">{#each VIEWS as [id, name] (id)}{@render pick(name, '', allowed.cameras.includes(id), () => (allowed.cameras = flip(allowed.cameras, id)))}{/each}</div>
        </div>
      </div>
    {/if}

    <div class="flex flex-wrap items-end justify-between gap-4">
      {#if !alone}
        <div>
          <h2 class="mb-2 text-lg">Frames to win</h2>
          <div class="flex gap-2">{#each [1, 2, 3, 5] as n (n)}{@render pick(`${n}`, '', game.setup.frames === n, () => (game.setup.frames = n))}{/each}</div>
        </div>
      {/if}
      {#if game.resumable}<button class="button ml-auto px-6 py-3 text-lg font-semibold" onclick={() => { game.sound.start(); game.resume() }}>Continue last match</button>{/if}
      <button class="button {game.resumable ? '' : 'ml-auto'} bg-red px-10 py-3 text-xl font-semibold text-white" onclick={() => { game.sound.start(); game.start() }}>{game.online ? 'Invite' : 'Play'}</button>
    </div>
    {/if}
    <button class="mt-5 text-sm underline opacity-70" onclick={onsettings}>Settings</button>
  </main>
</div>
