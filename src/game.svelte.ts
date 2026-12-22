import { LEVELS, takes, type Choice } from './ai'
import type { Question } from './ai.worker'
import { ball, heading, lowestLift, POCKETS, R, type Ball, type Contact, type Shot } from './physics'
import { DEMOS, type Demo } from './demos'
import type { View } from './render/view'
import { answer, baulk, calls, canPlace, GAMES, groupName, judge, newState, rack, restingSpeed, targets, type GameId, type State } from './rules'
import { Sound, SOUND_START, type SoundSettings } from './sound'
import { firstContact, type Guide } from './world/play'

/** The three things set before every shot. lift is what the player adds, power runs from 0 to 1. */
export interface Touch { side: number; top: number; lift: number; power: number }
export interface Setup { game: GameId; rival: number | null; frames: number; guide: Guide; sound: SoundSettings }

const TOP_SPEED = 10
export const powerOf = (speed: number) => Math.sqrt(speed / TOP_SPEED)
export const speedOf = (power: number) => power ** 2 * TOP_SPEED
/** Further from the middle than this and a real tip slips off. */
export const MISCUE = 0.5
export const MAX_LIFT = 1.4

const neutral = (breaking: boolean): Touch => ({ side: 0, top: 0, lift: 0, power: breaking ? 0.92 : powerOf(restingSpeed()) })
const KEY = 'pool', MATCH = 'pool-match'
const saved = (): Partial<Setup> => { try { return JSON.parse(localStorage.getItem(KEY) ?? '{}') } catch { return {} } }
/** Saves can be from before a setting changed: guide and sound were once on or off, and an opponent may have left. */
const known = (s: Setup): Setup => ({
  ...s, guide: Number(s.guide) as Guide, sound: (s.sound as unknown) === false ? { ...SOUND_START, fx: 0, airLevel: 0 } : { ...SOUND_START, ...s.sound },
  rival: s.rival === null ? null : Math.min(s.rival, LEVELS.length - 1),
})
const wait = (ms: number) => new Promise(done => setTimeout(done, ms))

export class Game {
  setup = $state<Setup>(known({ game: 'blackball', rival: 1, frames: 1, guide: 1, sound: SOUND_START, ...saved() }))
  phase = $state<'menu' | 'aim' | 'choose' | 'think' | 'roll' | 'over'>('menu')
  state = $state.raw<State>(newState('blackball'))
  touch = $state<Touch>(neutral(true))
  /** Where each player had the controls on their last shot. */
  marks = $state<[Touch | null, Touch | null]>([null, null])
  frames = $state<[number, number]>([0, 0])
  message = $state('')
  /** What was going on before the demo in the settings started. */
  tour = $state.raw<{ game: GameId; balls: Ball[]; back: Partial<Game> & { angle: number } } | null>(null)
  /** What the demo shot on the table shows. */
  note = $state('')
  resumable = $state(localStorage.getItem(MATCH) !== null)
  /** The cue's angle to the table, in radians, with the rail and nearby balls taken into account. */
  lift = $state(0.085)
  /** Balls still on the table. */
  left = $state.raw<number[]>([])
  readonly sound = new Sound()
  private view!: View
  private worker = new Worker(new URL('./ai.worker.ts', import.meta.url), { type: 'module' })
  private angle = 0
  /** A pocket the player tapped. Without one, the call follows the aim. */
  private named: number | null = null
  /** The table before the last shot, for playing it again in practice. */
  last = $state.raw<{ balls: Ball[]; state: State; touch: Touch; angle: number } | null>(null)
  private streak = 0
  private breaker: 0 | 1 = 0
  /** Goes up with every new game, so answers meant for an old one are dropped. */
  private round = 0

  attach(view: View) {
    this.view = view
    this.sound.set(this.setup.sound)
    this.view.equip(GAMES[this.setup.game].british)
    this.lay(rack(this.setup.game), true)
    this.view.play.hideCue()
  }

  get names(): [string, string] {
    return this.setup.game === 'practice' ? ['Practice', ''] : this.setup.rival === null ? ['Player 1', 'Player 2'] : ['You', LEVELS[this.setup.rival].name]
  }
  get mine() { return this.phase === 'aim' && !this.tour }
  private get computer() { return this.setup.rival !== null && this.setup.game !== 'practice' && this.state.turn === 1 }
  private get balls() { return this.view.play.balls }

  save() { localStorage.setItem(KEY, JSON.stringify({ ...this.setup, game: this.tour?.game ?? this.setup.game })) }
  /** Changes the sound, and lets a new choice be heard. */
  setSound(change: Partial<SoundSettings>, hear = false) {
    this.setup.sound = { ...this.setup.sound, ...change }
    this.sound.start()
    this.sound.set(this.setup.sound)
    this.save()
    if (hear && change.balls) this.sound.click(3)
    if (hear && change.pots) this.sound.pot(0)
  }
  nextGuide() { this.setup.guide = ((this.setup.guide + 1) % 3) as Guide; this.save(); if (this.mine) this.draw() }

  /** Remembers the match before every shot, so closing the page does not lose it. */
  private keep() {
    if (this.setup.game === 'practice') return
    localStorage.setItem(MATCH, JSON.stringify({ setup: this.setup, state: this.state, balls: this.balls, frames: this.frames, breaker: this.breaker, marks: this.marks }))
    this.resumable = true
  }
  private forget() { localStorage.removeItem(MATCH); this.resumable = false }

  resume() {
    const { setup, state, balls, frames, breaker, marks } = JSON.parse(localStorage.getItem(MATCH)!)
    this.round++
    // Sound and guide stay as they are now.
    Object.assign(this, { setup: { ...known(setup), sound: this.setup.sound, guide: this.setup.guide }, state, frames, breaker, marks, message: '', last: null })
    this.view.equip(GAMES[this.setup.game].british)
    this.lay(balls, true)
    this.begin()
  }

  start() {
    this.save()
    this.frames = [0, 0]
    this.breaker = 0
    this.marks = [null, null]
    this.rack()
  }

  /** The next frame of the match, or the same match again once it is over. */
  next() { if (this.matchOver) this.start(); else this.rack() }
  get matchOver() { return Math.max(...this.frames) >= this.setup.frames }

  private rack() {
    this.round++
    this.last = null
    this.note = ''
    this.view.equip(GAMES[this.setup.game].british)
    this.state = newState(this.setup.game, this.breaker)
    this.lay(rack(this.setup.game), true)
    this.message = this.setup.game === 'practice' ? '' : `${this.names[this.breaker]} to break`
    this.begin()
  }

  menu() {
    this.endTour()
    this.round++
    this.phase = 'menu'
    this.view.equip(GAMES[this.setup.game].british)
    this.lay(rack(this.setup.game), true)
    this.view.play.hideCue()
  }

  private lay(balls: Ball[], fresh = false) {
    const { british } = GAMES[this.setup.game]
    this.view.play.lay(balls, british, baulk(this.setup.game), fresh)
    this.left = balls.filter(b => b.n && !b.potted).map(b => b.n)
  }

  /** Hands the table to whoever is next. */
  private begin() {
    if (this.state.offer) {
      if (!this.computer) { this.phase = 'choose'; this.view.play.hideCue(); return }
      const take = takes(this.state, this.balls)
      if (!take) this.message = `${this.names[1]} ${this.state.offer === 'pass' ? 'passes it back' : 'breaks instead'}`
      return this.answer(take)
    }
    this.touch = neutral(this.state.breaking)
    this.named = null
    this.keep()
    const [white] = this.balls, near = targets(this.state, this.balls).map(n => this.balls.find(b => b.n === n)!)
      .reduce((a, b) => (Math.hypot(a.x - white.x, a.z - white.z) < Math.hypot(b.x - white.x, b.z - white.z) ? a : b))
    this.angle = Math.atan2(near.z - white.z, near.x - white.x)
    if (this.computer) void this.think()
    else { this.phase = 'aim'; this.draw() }
  }

  private draw() {
    const { side, top, lift, power } = this.touch
    this.lift = Math.max(lift, lowestLift(this.balls, this.angle))
    if (this.mine) this.state = { ...this.state, call: calls(this.state, this.balls) ? this.named ?? this.headed() : null }
    this.view.play.aim({ angle: this.angle, speed: speedOf(power), side, top, lift: this.lift }, { guide: this.phase === 'aim' ? this.setup.guide : 0, hand: this.mine && !!this.state.inHand, call: this.state.call })
  }

  /** The pocket the 8 is heading for along the current aim. */
  private headed() {
    const { x, z } = firstContact(this.balls, heading({ angle: this.angle, side: this.touch.side })), eight = this.balls.find(b => b.n === 8)!, way = Math.atan2(eight.z - z, eight.x - x)
    const off = POCKETS.map(p => Math.abs(Math.atan2(Math.sin(Math.atan2(p.z - eight.z, p.x - eight.x) - way), Math.cos(Math.atan2(p.z - eight.z, p.x - eight.x) - way))))
    return off.indexOf(Math.min(...off))
  }

  // ---------- what the player at the table can do ----------

  set(touch: Partial<Touch>) {
    if (!this.mine) return
    const t = { ...this.touch, ...touch }, r = Math.hypot(t.side, t.top), k = r > MISCUE ? MISCUE / r : 1
    this.touch = { side: t.side * k, top: t.top * k, lift: Math.max(0, Math.min(MAX_LIFT, t.lift)), power: Math.max(0.1, Math.min(1, t.power)) }
    this.draw()
  }

  turn(by: number) { if (this.mine) { this.angle += by; this.draw() } }

  /** Turns the aim round the white by as much as the pointer went round it. */
  swing(from: { x: number; z: number }, to: { x: number; z: number }, share: number) {
    const [{ x, z }] = this.balls, by = Math.atan2(to.z - z, to.x - x) - Math.atan2(from.z - z, from.x - x)
    this.turn(Math.atan2(Math.sin(by), Math.cos(by)) * share)
  }

  aimAt(x: number, z: number) {
    const [white] = this.balls, pocket = POCKETS.findIndex(p => Math.hypot(p.x - x, p.z - z) < 0.12)
    if (!this.mine || Math.hypot(x - white.x, z - white.z) < 2 * R) return
    if (this.state.call !== null && pocket >= 0) { this.named = pocket; this.draw(); return }
    this.angle = Math.atan2(z - white.z, x - white.x)
    this.draw()
  }

  /** Whether a drag that starts here picks up the white. */
  grabs(x: number, z: number) { const [white] = this.balls; return this.mine && !!this.state.inHand && Math.hypot(x - white.x, z - white.z) < 0.1 }

  moveWhite(x: number, z: number) {
    if (!this.mine || !this.state.inHand) return
    const [white] = this.balls, { hit } = firstContact(this.balls, this.angle), line = baulk(this.setup.game), to = { x: this.state.inHand === 'baulk' ? Math.min(x, line) : x, z }
    // Slide along an edge or a ball instead of stopping dead.
    for (const [a, b] of [[to.x, to.z], [to.x, white.z], [white.x, to.z]]) if (canPlace(this.balls, this.setup.game, this.state.inHand, a, b)) { Object.assign(white, { x: a, z: b }); break }
    if (hit) this.angle = Math.atan2(hit.z - white.z, hit.x - white.x)
    this.draw()
  }

  shoot() {
    if (this.phase === 'roll') this.view.play.rate = 4
    if (!this.mine) return
    this.note = ''
    this.play()
  }

  private play() {
    this.last = { balls: this.balls.map(b => ({ ...b })), state: this.state, touch: { ...this.touch }, angle: this.angle }
    this.sound.start()
    this.marks[this.state.turn] = { ...this.touch }
    this.strike()
  }

  /** Practice: sets up a shot, gives the player a moment to see the controls, then plays it. */
  async demo({ about, balls, angle, ...touch }: Demo) {
    const round = ++this.round
    this.state = { ...newState('practice'), breaking: false, inHand: 'table' }
    this.lay(balls ? balls.map(([n, x, z]) => ball(n, x, z)) : rack('practice'), true)
    Object.assign(this, { phase: 'aim', message: '', note: about, angle, touch })
    this.draw()
    await wait(1800)
    if (round === this.round && this.phase === 'aim') this.play()
  }

  // ---------- a few demo shots in a row, from anywhere, for trying out settings ----------

  get canTour() { return this.phase === 'menu' || this.phase === 'aim' || this.phase === 'choose' || this.phase === 'over' }

  async startTour() {
    const { phase, state, touch, angle, message, note, last, marks } = this
    const tour = this.tour = { game: this.setup.game, balls: this.balls, back: { phase, state, touch, angle, message, note, last, marks: [...marks] } }
    this.sound.start()
    this.setup.game = 'practice'
    this.view.equip(true)
    for (const name of ['Break', 'Draw', 'Side', 'Jump']) {
      await this.demo(DEMOS.find(d => d.name === name)!)
      while (this.tour === tour && this.phase === 'roll') await wait(200)
      await wait(600)
      if (this.tour !== tour) return
    }
    this.endTour()
  }

  /** Puts everything back as it was before the demo. */
  endTour() {
    if (!this.tour) return
    const { game, balls, back } = this.tour
    this.tour = null
    this.round++
    this.setup.game = game
    this.view.equip(GAMES[game].british)
    this.lay(balls, true)
    Object.assign(this, back)
    if (this.mine) this.draw()
    else this.view.play.hideCue()
  }

  /** Takes the table as it was left, or refuses it. */
  answer(take: boolean) {
    const { state, balls } = answer(this.state, this.balls, take)
    if (state.breaking) this.lay(balls, true)
    this.state = state
    if (this.phase === 'choose') this.message = ''
    this.begin()
  }

  togglePush() { if (this.mine && this.state.push) { this.state = { ...this.state, push: this.state.push === 'on' ? 'may' : 'on' }; this.sound.tap() } }

  // ---------- the computer's turn ----------

  private async think() {
    const round = this.round
    this.phase = 'think'
    this.draw()
    const [choice] = await Promise.all([this.ask(), wait(this.state.breaking ? 900 : 600)])
    if (round !== this.round) return
    if (choice.place) { Object.assign(this.balls[0], choice.place); this.draw(); await wait(350) }
    // Turn to the shot the way a player settles on a line, then set the touch and play.
    const { angle, speed, side, top } = choice.plan, from = this.angle, way = Math.atan2(Math.sin(angle - from), Math.cos(angle - from)), power = this.touch.power
    for (let start = performance.now(), t = 0; t < 1;) {
      await new Promise(requestAnimationFrame)
      if (round !== this.round) return
      t = Math.min(1, (performance.now() - start) / 900)
      const k = t * t * (3 - 2 * t)
      this.angle = from + way * k
      this.touch = { side: side * k, top: top * k, lift: 0, power: power + (powerOf(speed) - power) * k }
      this.draw()
    }
    await wait(300)
    if (round !== this.round) return
    this.state = { ...this.state, call: choice.call }
    this.marks[1] = { ...this.touch }
    this.strike()
  }

  /** Practice: puts everything back as it was before the last shot. */
  again() {
    if (!this.last || !this.mine) return
    const { balls, state, touch, angle } = this.last
    this.state = state
    this.lay(balls.map(b => ({ ...b })))
    Object.assign(this, { touch: { ...touch }, angle, last: null, message: '' })
    this.draw()
  }

  private ask() {
    const question: Question = { id: this.round * 1000 + Math.random(), state: this.state, balls: this.balls.map(b => ({ ...b })), level: this.setup.rival! }
    return new Promise<Choice>(done => {
      const hear = ({ data }: MessageEvent<{ id: number; choice: Choice }>) => { if (data.id === question.id) { this.worker.removeEventListener('message', hear); done(data.choice) } }
      this.worker.addEventListener('message', hear)
      this.worker.postMessage(question)
    })
  }

  // ---------- a shot, from the cue to the verdict ----------

  private strike() {
    const before = this.balls.map(b => ({ ...b })), round = this.round
    this.phase = 'roll'
    this.message = ''
    let potted = this.streak
    const hear = (e: Contact) => {
      if (e.type === 'rail') this.sound.rail(e.v)
      else if (e.type === 'pot') {
        if (e.a) { this.left = this.left.filter(n => n !== e.a); this.sound.pot(potted++) } else this.sound.rail(3)
      } else if (e.type === 'ball') { if (e.b === undefined) this.sound.cue(e.v); else this.sound.click(e.v) }
    }
    this.view.play.shoot(hear, shot => { if (round === this.round) this.settle(before, shot) })
  }

  private settle(before: Ball[], shot: Shot) {
    const was = this.state, v = judge(was, before, this.balls, shot), racked = v.state.breaking && !was.breaking
    this.state = v.state
    this.lay(v.balls, racked || v.message.startsWith('Racked') || v.state.breaking)
    const same = v.state.turn === was.turn && !v.foul
    this.streak = same ? this.streak + v.potted.length : 0
    this.message = v.message.startsWith('on ') ? `${this.names[was.turn]} ${this.names[was.turn] === 'You' ? 'are' : 'is'} ${v.message}` : v.message
    if (v.state.winner !== null) return this.finish(v.state.winner)
    if (v.foul) this.sound.foul()
    else if (!same) this.sound.turn()
    this.begin()
  }

  private finish(winner: 0 | 1) {
    this.view.play.hideCue()
    this.frames[winner]++
    this.breaker = winner
    if (this.matchOver) this.forget()
    this.streak = 0
    this.phase = 'over'
    if (winner === 1 && this.setup.rival !== null) this.sound.lose()
    else this.sound.win()
  }

  /** What a player is on, in words, and the balls of it that are left. */
  onNow(p: 0 | 1): { label: string; balls: number[] } {
    const g = this.state.groups[p], { game } = this.setup
    if (game === 'nine') return { label: this.left.length ? `next is the ${Math.min(...this.left)}` : '', balls: [] }
    if (game === 'straight') return { label: `${this.state.scores[p]} points`, balls: [] }
    if (game === 'practice') return { label: '', balls: [] }
    if (!g) return { label: 'open table', balls: [] }
    const balls = this.left.filter(n => n !== 8 && (n < 8) === (g === 'low'))
    return { label: balls.length ? groupName(g, game) : GAMES[game].british ? 'the black' : 'the 8', balls: balls.length ? balls : [8] }
  }
}
