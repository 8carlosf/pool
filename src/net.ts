import type { Touch } from './game.svelte'
import type { Ball } from './physics'
import type { Guide } from './world/play'
import type { ViewId } from './render/view'
import type { GameId, State, Verdict } from './rules'

/** Where relay/ runs. Empty until it is deployed, and then online play is not on offer. */
export const RELAY = import.meta.env.DEV ? 'ws://localhost:8787' : ''

/** What the host lets both players use. */
export interface Allowed { guides: Guide[]; cameras: ViewId[] }
/** How the player at the table is set up. x and z are the white's place. */
export interface Aim { angle: number; touch: Touch; x: number; z: number; call: State['call']; push: State['push'] }
export type Message =
  // From the relay, about the other player.
  | { t: 'here' } | { t: 'gone' }
  // From this end: the relay will not have us back.
  | { t: 'shut'; why: string }
  // From whoever is at the table. white is the ball just after the cue hit it.
  | { t: 'aim'; aim: Aim } | { t: 'shoot'; aim: Aim; white: Ball }
  // From the guest, for the host to carry out.
  | { t: 'answer'; take: boolean } | { t: 'next' }
  // From the host, whose word is final.
  | { t: 'verdict'; verdict: Verdict }
  | { t: 'table'; game: GameId; wins: number; allowed: Allowed; state: State; balls: Ball[]; frames: [number, number]; breaker: 0 | 1; marks: [Touch | null, Touch | null] }

export const newCode = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), b => (b % 36).toString(36)).join('')
export const inviteTo = (room: string) => `${location.origin}${location.pathname}#join=${room}`
/** The match this page was opened to join. */
export const invited = () => /^#join=([a-z0-9]{12})$/.exec(location.hash)?.[1] ?? null

/** Tells the relay that a page coming back is the same player. */
const KEY = 'pool-key'
const key = () => { const k = localStorage.getItem(KEY) ?? newCode(); localStorage.setItem(KEY, k); return k }
const SHUT: Record<number, string> = { 4000: 'This match is open in another tab', 4001: 'This match already has two players' }

/** A line to the other player that comes back by itself after a drop. */
export class Link {
  private socket: WebSocket | null = null
  private retry?: ReturnType<typeof setTimeout>

  constructor(readonly room: string, private seat: 'host' | 'guest', private hear: (m: Message) => void) { this.open() }

  private open() {
    const s = this.socket = new WebSocket(`${RELAY}/${this.room}?seat=${this.seat}&key=${key()}`)
    let quiet = false
    const lost = (code: number) => {
      clearInterval(beat)
      if (this.socket !== s) return
      this.close()
      if (SHUT[code]) return this.hear({ t: 'shut', why: SHUT[code] })
      this.retry = setTimeout(() => this.open(), 2000)
      this.hear({ t: 'gone' })
    }
    // A dead line can look open for minutes, so ask now and then.
    const beat = setInterval(() => {
      if (quiet) return lost(0)
      quiet = true
      if (s.readyState === WebSocket.OPEN) s.send('ping')
    }, 20_000)
    s.onmessage = ({ data }) => { quiet = false; if (data !== 'pong' && this.socket === s) this.hear(JSON.parse(data)) }
    s.onclose = e => lost(e.code)
  }

  send(m: Message) { if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(m)) }

  close() {
    clearTimeout(this.retry)
    const s = this.socket
    this.socket = null
    s?.close()
  }
}
