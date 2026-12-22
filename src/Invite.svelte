<script lang="ts">
  import type { Game } from './game.svelte'

  let { game }: { game: Game } = $props()
  let copied = $state('')
  async function copy() {
    try { await navigator.clipboard.writeText(game.invite!); copied = 'Copied' } catch { copied = 'Copy it by hand' }
    setTimeout(() => (copied = ''), 2000)
  }
</script>

{#if game.trouble}
  <p role="alert">{game.trouble}.</p>
{:else if game.seat}
  <p role="status">Waiting for your friend, who needs to have the match open.</p>
{:else}
  <p class="mb-2" role="status">Waiting for your friend to open this link.</p>
  <div class="flex gap-2">
    <input class="well min-w-0 flex-1 px-3 py-1.5 text-sm" readonly value={game.invite} aria-label="Link to this match" onfocus={e => e.currentTarget.select()} />
    <button class="button px-4 py-1.5 font-semibold" onclick={copy}>{copied || 'Copy link'}</button>
  </div>
{/if}
