import { LEVELS, takes, type Choice } from './ai'
import type { Question } from './ai.worker'
import { ball, heading, lowestLift, POCKETS, R, type Ball, type Contact } from './physics'
import { DEMOS, type Demo } from './demos'
import { inviteTo, Link, newCode, type Aim, type Allowed, type Message } from './net'
import type { View } from './render/view'
import { answer, baulk, calls, canPlace, GAMES, groupName, judge, newState, rack, restingSpeed, STRAIGHT_TARGET, targets, type GameId, type State, type Verdict } from './rules'
import { Sound, SOUND_START, type SoundSettings } from './sound'
import { firstContact, type Guide } from './world/play'

/** The three things set before every shot. lift is what the player adds, power runs from 0 to 1. */
export interface Touch { side: number; top: number; lift: number; power: number }
/** rival is a computer opponent's place in LEVELS, null for a friend at the same screen, or 'online'. */
export interface Setup { game: GameId; rival: number | 'online' | null; frames: number; guide: Guide; sound: SoundSettings; allowed: Allowed }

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
  rival: typeof s.rival === 'number' ? Math.min(s.rival, LEVELS.length - 1) : s.rival,
})
const wait = (ms: number) => new Promise(done => setTimeout(done, ms))

export class Game {
  setup = $state<Setup>(known({ game: 'blackball', rival: 1, frames: 1, guide: 2, sound: SOUND_START, allowed: { guides: [0, 1, 2], cameras: ['player', 'above', 'wide'] }, ...saved() }))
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

  /** The line to the other player of an online match. The host sits in seat 0, runs the match, and has the last word. */
  link = $state.raw<Link | null>(null)
  /** Whether the other player is there. */
  linked = $state(false)
  /** Why an online match cannot go on. */
  trouble = $state('')
  seat = $state<0 | 1>(0)
  /** The guest's own choices, put back after the match. */
  private own: Partial<Setup> | null = null
  /** The outcome of the shot that is rolling. A guest waits for the host's. */
  private verdict: Verdict | null = null
  /** An aim that came in while the balls were still rolling here. */
  private ahead: Aim | null = null
  private telling: ReturnType<typeof setTimeout> | undefined
  /** Goes up whenever the cue is sent somewhere new. */
  private glides = 0

  attach(view: View) {
    this.view = view
    this.sound.set(this.setup.sound)
    this.view.equip(GAMES[this.setup.game].british)
    this.lay(rack(this.setup.game), true)
    this.view.play.hideCue()
  }

  get names(): [string, string] {
    return this.setup.game === 'practice' ? ['Practice', ''] : this.setup.rival === null ? ['Player 1', 'Player 2']
      : this.setup.rival !== 'online' ? ['You', LEVELS[this.setup.rival].name] : this.seat ? ['Friend', 'You'] : ['You', 'Friend']
  }
  get online() { return this.setup.rival === 'online' && this.setup.game !== 'practice' }
  /** Whether the player at this screen may act. */
  private get here() { return !this.online || (this.linked && this.state.turn === this.seat) }
  get mine() { return this.phase === 'aim' && !this.tour && this.here }
  get choosing() { return this.phase === 'choose' && this.here }
  get guides(): Guide[] { return this.online ? this.setup.allowed.guides : [0, 1, 2] }
  /** The player's choice, or the nearest one below it that is allowed. */
  get guide() { return this.guides.findLast(g => g <= this.setup.guide) ?? this.guides[0] }
  get invite() { return this.link && inviteTo(this.link.room) }
  private get computer() { return typeof this.setup.rival === 'number' && this.setup.game !== 'practice' && this.state.turn === 1 }
  /** How much of the frame is played, from 0 to 1: the share of balls potted, or of the points in straight pool. */
  get day() {
    const { left, state: { scores } } = this, balls = this.view?.play.balls ?? []
    return this.setup.game === 'straight' ? Math.max(0, ...scores) / STRAIGHT_TARGET : left.length ? balls.filter(b => b.n && b.potted).length / (balls.length - 1) : 0
  }
  private get balls() { return this.view.play.balls }

  save() { localStorage.setItem(KEY, JSON.stringify({ ...this.setup, game: this.tour?.game ?? this.setup.game, ...this.own })) }
  /** Changes the sound, and lets a new choice be heard. */
  setSound(change: Partial<SoundSettings>, hear = false) {
    this.setup.sound = { ...this.setup.sound, ...change }
    this.sound.start()
    this.sound.set(this.setup.sound)
    this.save()
    if (hear && change.balls) this.sound.click(3)
    if (hear && change.pots) this.sound.pot(0)
  }
  nextGuide() { this.setup.guide = this.guides[(this.guides.indexOf(this.guide) + 1) % this.guides.length]; this.save(); if (this.phase === 'aim') this.draw() }

  /** Remembers the match before every shot, so closing the page does not lose it. */
  private keep() {
    if (this.setup.game === 'practice' || this.seat) return
    localStorage.setItem(MATCH, JSON.stringify({ setup: this.setup, state: this.state, balls: this.balls, frames: this.frames, breaker: this.breaker, marks: this.marks, room: this.link?.room }))
    this.resumable = true
  }
  private forget() { if (this.seat) return; localStorage.removeItem(MATCH); this.resumable = false }

  resume() {
    const { setup, state, balls, frames, breaker, marks, room } = JSON.parse(localStorage.getItem(MATCH)!)
    this.round++
    // Sound and guide stay as they are now.
    Object.assign(this, { setup: { ...this.setup, ...known(setup), sound: this.setup.sound, guide: this.setup.guide }, state, frames, breaker, marks, message: '', last: null })
    this.view.equip(GAMES[this.setup.game].british)
    this.lay(balls, true)
    if (room) this.connect(room, 0)
    this.begin()
  }

  start() {
    this.save()
    // The first frame starts when the other player comes in.
    if (this.online && !this.link) return this.connect(newCode(), 0)
    this.frames = [0, 0]
    this.breaker = 0
    this.marks = [null, null]
    this.rack()
  }

  /** The next frame of the match, or the same match again once it is over. */
  next() { if (this.seat) this.link!.send({ t: 'next' }); else if (this.matchOver) this.start(); else this.rack() }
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
    this.share()
  }

  menu() {
    this.endTour()
    this.hangUp()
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
    if (this.ahead && !this.here) this.follow(this.ahead)
    this.ahead = null
  }

  private draw() {
    const { side, top, lift, power } = this.touch
    this.lift = Math.max(lift, lowestLift(this.balls, this.angle))
    if (this.mine) this.state = { ...this.state, call: calls(this.state, this.balls) ? this.named ?? this.headed() : null }
    this.view.play.aim({ angle: this.angle, speed: speedOf(power), side, top, lift: this.lift }, { guide: this.phase === 'aim' ? this.guide : 0, hand: this.mine && !!this.state.inHand, call: this.state.call })
    if (this.online && this.mine) this.telling ??= setTimeout(() => { this.telling = undefined; if (this.mine) this.link!.send({ t: 'aim', aim: this.aim }) }, 200)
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

  get canTour() { return !this.link && (this.phase === 'menu' || this.phase === 'aim' || this.phase === 'choose' || this.phase === 'over') }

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
    if (this.online && this.here && this.seat) return this.link!.send({ t: 'answer', take })
    const { state, balls } = answer(this.state, this.balls, take)
    if (state.breaking) this.lay(balls, true)
    this.state = state
    if (this.phase === 'choose') this.message = ''
    this.begin()
    this.share()
  }

  togglePush() { if (this.mine && this.state.push) { this.state = { ...this.state, push: this.state.push === 'on' ? 'may' : 'on' }; this.sound.tap(); this.draw() } }

  // ---------- the computer's turn ----------

  private async think() {
    const round = this.round
    this.phase = 'think'
    this.draw()
    const [choice] = await Promise.all([this.ask(), wait(this.state.breaking ? 900 : 600)])
    if (round !== this.round) return
    if (choice.place) { Object.assign(this.balls[0], choice.place); this.draw(); await wait(350) }
    // Turn to the shot the way a player settles on a line, then set the touch and play.
    const { angle, speed, side, top } = choice.plan, { x, z } = this.balls[0]
    await this.glide({ angle, touch: { side, top, lift: 0, power: powerOf(speed) }, x, z }, 900, t => t * t * (3 - 2 * t))
    await wait(300)
    if (round !== this.round) return
    this.state = { ...this.state, call: choice.call }
    this.marks[1] = { ...this.touch }
    this.strike()
  }

  /** Moves the cue, the controls and the white to where they are wanted, unless something newer comes up. */
  private async glide({ angle, touch, x, z }: Pick<Aim, 'angle' | 'touch' | 'x' | 'z'>, ms: number, ease = (t: number) => t) {
    const round = this.round, glide = ++this.glides, from = this.angle, way = Math.atan2(Math.sin(angle - from), Math.cos(angle - from)), was = { ...this.touch }, [white] = this.balls, { x: x0, z: z0 } = white
    for (let start = performance.now(), t = 0; t < 1;) {
      await new Promise(requestAnimationFrame)
      if (round !== this.round || glide !== this.glides) return
      t = Math.max(0, Math.min(1, (performance.now() - start) / ms))
      const k = ease(t), mix = (a: number, b: number) => a + (b - a) * k
      this.angle = from + way * k
      this.touch = { side: mix(was.side, touch.side), top: mix(was.top, touch.top), lift: mix(was.lift, touch.lift), power: mix(was.power, touch.power) }
      Object.assign(white, { x: mix(x0, x), z: mix(z0, z) })
      this.draw()
    }
  }

  // ---------- a match with someone on another screen ----------

  /** Opens the line for a match: seat 0 hosts it, seat 1 joins. */
  connect(room: string, seat: 0 | 1) {
    this.hangUp()
    this.seat = seat
    if (seat) this.own = { game: this.setup.game, rival: this.setup.rival, frames: this.setup.frames, allowed: this.setup.allowed }
    this.link = new Link(room, seat ? 'guest' : 'host', m => this.hear(m))
  }

  private hangUp() {
    this.link?.close()
    Object.assign(this, { link: null, linked: false, trouble: '', seat: 0, verdict: null, ahead: null })
    if (this.own) Object.assign(this.setup, this.own)
    this.own = null
  }

  private get aim(): Aim {
    const [{ x, z }] = this.balls, { call, push } = this.state
    return { angle: this.angle, touch: { ...this.touch }, x, z, call, push }
  }

  /** The host sends the whole table whenever it changes by anything but a shot, and when the guest comes in. */
  private share() {
    if (!this.online || this.seat) return
    const { setup: { game, frames: wins, allowed }, state, balls, frames, breaker, marks } = this
    this.link!.send({ t: 'table', game, wins, allowed, state, balls, frames, breaker, marks })
  }

  private follow(aim: Aim) {
    this.state = { ...this.state, call: aim.call, push: aim.push }
    void this.glide(aim, 200)
  }

  private hear(m: Message) {
    if (m.t === 'gone') { this.linked = false; return }
    if (m.t === 'shut') { this.linked = false; this.trouble = m.why; return }
    if (m.t === 'aim') {
      if (this.phase === 'roll') this.ahead = m.aim
      else if (this.phase === 'aim' && !this.here) this.follow(m.aim)
      return
    }
    if (m.t === 'verdict') {
      this.verdict = m.verdict
      if (!this.view.play.busy) this.settle()
      return
    }
    if (m.t === 'table') {
      const { game, wins, allowed, state, balls, frames, breaker, marks } = m
      this.round++
      Object.assign(this.setup, { game, rival: 'online', frames: wins, allowed })
      Object.assign(this, { state, frames, breaker, marks, linked: true, verdict: null, ahead: null, message: state.breaking ? `${this.names[state.turn]} to break` : '' })
      this.view.equip(GAMES[game].british)
      this.lay(balls, state.breaking)
      if (state.winner === null) this.begin()
      else { this.phase = 'over'; this.view.play.hideCue() }
      return
    }
    // The other player has moved on, so the shot still rolling here is cut short.
    this.view.play.finish()
    if (m.t === 'here') {
      if (this.seat) return
      this.linked = true
      if (this.phase === 'menu') return this.start()
      this.share()
      if (this.mine) this.draw()
    } else if (m.t === 'shoot') {
      if (this.phase !== 'aim' || this.here) return
      const { angle, touch, x, z, call, push } = m.aim
      this.glides++
      Object.assign(this.balls[0], { x, z })
      Object.assign(this, { angle, touch, state: { ...this.state, call, push } })
      this.marks[this.state.turn] = touch
      this.draw()
      this.strike(m.white)
    } else if (m.t === 'answer') { if (this.phase === 'choose' && !this.here) this.answer(m.take) }
    else if (this.phase === 'over' && !this.seat) this.next()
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
    const question: Question = { id: this.round * 1000 + Math.random(), state: this.state, balls: this.balls.map(b => ({ ...b })), level: this.setup.rival as number }
    return new Promise<Choice>(done => {
      const hear = ({ data }: MessageEvent<{ id: number; choice: Choice }>) => { if (data.id === question.id) { this.worker.removeEventListener('message', hear); done(data.choice) } }
      this.worker.addEventListener('message', hear)
      this.worker.postMessage(question)
    })
  }

  // ---------- a shot, from the cue to the verdict ----------

  private strike(white = this.view.play.struck()) {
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
    if (this.online && this.here) this.link!.send({ t: 'shoot', aim: this.aim, white })
    const { shot, after } = this.view.play.shoot(white, hear, () => { if (round === this.round) this.settle() })
    this.verdict = this.seat ? null : judge(this.state, before, after, shot)
    // Sent before the balls stop, so the guest does not wait for a host who is looking elsewhere.
    if (this.online && this.verdict) this.link!.send({ t: 'verdict', verdict: this.verdict })
  }

  /** Once the balls have stopped and the outcome is known. */
  private settle() {
    if (!this.verdict) return
    const was = this.state, v = this.verdict, racked = v.state.breaking && !was.breaking
    this.verdict = null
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
    if (this.setup.rival !== null && winner !== this.seat) this.sound.lose()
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
