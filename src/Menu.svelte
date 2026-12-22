<script lang="ts">
  import { LEVELS } from './ai'
  import type { Game } from './game.svelte'
  import { GAMES, type GameId } from './rules'

  let { game, onsettings }: { game: Game; onsettings: () => void } = $props()
  const ids = Object.keys(GAMES) as GameId[]
  const alone = $derived(game.setup.game === 'practice')
</script>

{#snippet pick(name: string, about: string, on: boolean, choose: () => void)}
  <button class="choice" aria-pressed={on} onclick={() => { game.sound.start(); game.sound.tap(); choose() }}>
    <span class="block leading-tight font-semibold">{name}</span>
    {#if about}<span class="block text-sm leading-snug opacity-80">{about}</span>{/if}
  </button>
{/snippet}

<div class="fixed inset-0 overflow-y-auto">
  <main class="card mx-auto my-4 w-[min(46rem,calc(100%-2rem))] p-5 sm:my-[6vh] sm:p-7 min-[1100px]:ml-8 min-[1100px]:w-[39rem]">
    <h1 class="mb-4 text-4xl font-semibold">Pool</h1>

    <h2 class="mb-2 text-lg">Game</h2>
    <div class="mb-5 grid grid-cols-2 gap-2 sm:grid-cols-3">
      {#each ids as id (id)}{@render pick(GAMES[id].name, GAMES[id].about, game.setup.game === id, () => { game.setup.game = id; game.menu() })}{/each}
    </div>

    {#if !alone}
      <h2 class="mb-2 text-lg">Play against</h2>
      <div class="mb-5 grid grid-cols-2 gap-2 sm:grid-cols-3">
        {#each LEVELS as level, i (level.name)}{@render pick(level.name, level.about, game.setup.rival === i, () => (game.setup.rival = i))}{/each}
        {@render pick('A friend', 'Same screen, take turns', game.setup.rival === null, () => (game.setup.rival = null))}
        <button class="choice" disabled>
          <span class="block leading-tight font-semibold">Play online</span>
          <span class="block text-sm leading-snug">By link, coming soon</span>
        </button>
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
      <button class="button {game.resumable ? '' : 'ml-auto'} bg-red px-10 py-3 text-xl font-semibold text-white" onclick={() => { game.sound.start(); game.start() }}>Play</button>
    </div>
    <button class="mt-5 text-sm underline opacity-70" onclick={onsettings}>Settings</button>
  </main>
</div>
