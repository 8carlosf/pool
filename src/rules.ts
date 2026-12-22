// The rules of each game, with no drawing in them. They follow Virtual Pool 4's published rule pages.
import { ball, HALF_L, HALF_W, POCKETS, R, type Ball, type Shot } from './physics'

export type GameId = 'blackball' | 'pub' | 'eight' | 'nine' | 'straight' | 'practice'
export type Group = 'low' | 'high'
type Area = 'baulk' | 'table'

export const GAMES: Record<GameId, { name: string; about: string; british: boolean }> = {
  blackball: { name: 'British 8-ball', about: 'Reds and yellows, then the black. A foul gives a free shot.', british: true },
  pub: { name: 'Pub two-shot', about: 'The old pub rules. A foul gives two shots.', british: true },
  eight: { name: 'Classic 8-ball', about: 'Spots and stripes. Call the pocket for the 8.', british: false },
  nine: { name: '9-ball', about: 'Hit the lowest ball first. Whoever pots the 9 wins.', british: false },
  straight: { name: 'Straight pool', about: 'Any ball, one point each. First to 25 wins.', british: false },
  practice: { name: 'Practice', about: 'No turns or fouls, and demo shots to watch and copy.', british: true },
}
export const STRAIGHT_TARGET = 25
/** From one end of the table to the other and a quarter of the way back. */
export const restingSpeed = () => 1.1 * Math.sqrt(HALF_L)

export interface State {
  game: GameId
  turn: 0 | 1
  breaking: boolean
  /** Which balls each player is on. Null while the table is open. */
  groups: [Group | null, Group | null]
  /** The next shot may hit any ball first. */
  free: boolean
  /** Classic 8-ball: the pocket the 8 has to go in, or null when none was called. */
  call: number | null
  /** 9-ball, first shot after the break: the player may push out, or has said they will. */
  push: 'may' | 'on' | null
  /** The player coming in may first refuse the table: pass a push out back, or rack again after a weak break. */
  offer: 'pass' | 'rack' | null
  /** Turns left at the table before the other player comes in. */
  visits: number
  /** Where the white may be placed before the next shot. */
  inHand: Area | null
  scores: [number, number]
  /** Fouls in a row. */
  fouls: [number, number]
  winner: 0 | 1 | null
}
export interface Verdict { state: State; balls: Ball[]; message: string; foul: boolean; potted: number[] }

export const other = (p: 0 | 1) => (1 - p) as 0 | 1
export const groupOf = (n: number): Group | null => (n === 0 || n === 8 ? null : n < 8 ? 'low' : 'high')
const has8 = (g: GameId) => g === 'blackball' || g === 'pub' || g === 'eight'
/** The line the white is placed behind: one fifth of the table in British games, one quarter in the others. */
export const baulk = (g: GameId) => (GAMES[g].british ? -0.6 : -0.5) * HALF_L

export const newState = (game: GameId, turn: 0 | 1 = 0): State =>
  ({ game, turn, breaking: true, groups: [null, null], free: false, call: null, push: null, offer: null, visits: 1, inHand: 'baulk', scores: [0, 0], fouls: [0, 0], winner: null })

// ---------- setting up and placing balls ----------

const BRITISH = [[1], [9, 2], [3, 8, 10], [11, 4, 12, 5], [6, 13, 14, 7, 15]]
const foot = () => HALF_L / 2

function shuffled(list: number[], random: () => number) {
  const a = [...list]
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]] }
  return a
}

const rows = (order: number[], lengths: number[]) => { const rest = [...order]; return lengths.map(n => rest.splice(0, n)) }

export function rack(game: GameId, random = Math.random): Ball[] {
  const DX = R * Math.sqrt(3) + 3e-5, DZ = 2 * R + 6e-5
  let shape = BRITISH, x = foot() - 2 * DX
  if (game === 'eight') {
    // The 8 sits in the middle, with one spot and one stripe in the back corners.
    const low = shuffled([1, 2, 3, 4, 5, 6, 7], random), high = shuffled([9, 10, 11, 12, 13, 14, 15], random), corners = [low.pop()!, high.pop()!], rest = shuffled([...low, ...high], random)
    shape = rows([...rest.slice(0, 4), 8, ...rest.slice(4, 9), corners[0], ...rest.slice(9), corners[1]], [1, 2, 3, 4, 5])
    x = foot()
  } else if (game === 'nine') {
    const rest = shuffled([2, 3, 4, 5, 6, 7, 8], random)
    shape = rows([1, ...rest.slice(0, 3), 9, ...rest.slice(3)], [1, 2, 3, 2, 1])
    x = foot()
  } else if (game === 'straight') {
    shape = rows(shuffled([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15], random), [1, 2, 3, 4, 5])
    x = foot()
  }
  // Hairline gaps, never the same twice, so no two breaks are alike. Small enough that no balls overlap.
  const gap = () => (random() - 0.5) * 3e-5
  return [ball(0, baulk(game) - 0.03, 0.1), ...shape.flatMap((row, i) => row.map((n, j) => ball(n, x + i * DX + gap(), (j - (row.length - 1) / 2) * DZ + gap())))]
}

const clear = (balls: Ball[], x: number, z: number, but = -1) => balls.every(b => b.n === but || b.potted || Math.hypot(b.x - x, b.z - z) >= 2 * R + 1e-4)

/** Whether the white may stand here. */
export const canPlace = (balls: Ball[], game: GameId, area: Area, x: number, z: number) =>
  Math.abs(x) <= HALF_L - R && Math.abs(z) <= HALF_W - R && (area === 'table' || x <= baulk(game) + 1e-9) && clear(balls, x, z, 0)

/** Puts a ball back on a spot, or as near behind it as there is room. */
function spot(balls: Ball[], n: number, at = foot()) {
  let x = at, step = 0.002
  while (!clear(balls, x, 0, n)) { x += step; if (x > HALF_L - R) { x = at; step = -0.002 } }
  Object.assign(balls.find(b => b.n === n)!, ball(n, x, 0))
}

// ---------- judging a shot ----------

const onTable = (balls: Ball[]) => balls.filter(b => b.n && !b.potted).map(b => b.n)

/** The balls the player at the table may hit first. */
export function targets(s: State, balls: Ball[]): number[] {
  const all = onTable(balls)
  if (s.game === 'nine') return s.push === 'on' ? all : [Math.min(...all)]
  if (!has8(s.game)) return all
  const group = s.groups[s.turn]
  if (!group) return s.breaking ? all : all.filter(n => n !== 8)
  const mine = all.filter(n => groupOf(n) === group)
  if (s.free && mine.length) return all.filter(n => n !== 8)
  return s.free ? all : mine.length ? mine : [8]
}

/** Whether the player has to name a pocket for this shot. */
export const calls = (s: State, balls: Ball[]) => s.game === 'eight' && !s.breaking && wanted(s, balls)[0] === 8

/** The balls it helps to pot. On a free shot that is still the player's own colour. */
export function wanted(s: State, balls: Ball[]): number[] {
  const mine = onTable(balls).filter(n => groupOf(n) === s.groups[s.turn])
  return has8(s.game) && s.groups[s.turn] ? (mine.length ? mine : [8]) : targets(s, balls)
}

const blocked = (a: Ball, x: number, z: number, balls: Ball[], but: number[]) => balls.some(b => {
  if (b.potted || but.includes(b.n)) return false
  const dx = x - a.x, dz = z - a.z, d2 = dx * dx + dz * dz, t = Math.max(0, Math.min(1, ((b.x - a.x) * dx + (b.z - a.z) * dz) / d2))
  return Math.hypot(a.x + t * dx - b.x, a.z + t * dz - b.z) < 2 * R
})

/** True when no part of any ball the player is on can be hit in a straight line. */
export function snookered(s: State, balls: Ball[]) {
  const white = balls[0]
  return targets(s, balls).every(n => {
    const o = balls.find(b => b.n === n)!, a = Math.atan2(o.z - white.z, o.x - white.x), d = Math.hypot(o.x - white.x, o.z - white.z)
    return [-0.98, -0.5, 0, 0.5, 0.98].every(k => {
      const turn = a + Math.asin(Math.min(1, 2 * R * k / d)), reach = d * Math.cos(turn - a) - 2 * R * Math.sqrt(1 - k * k)
      return blocked(white, white.x + Math.cos(turn) * reach, white.z + Math.sin(turn) * reach, balls, [0, n])
    })
  })
}

const NAMES: Record<Group, [british: string, classic: string]> = { low: ['reds', 'spots'], high: ['yellows', 'stripes'] }
export const groupName = (g: Group, game: GameId) => NAMES[g][GAMES[game].british ? 0 : 1]

/** Applies the rules to a finished shot. `before` is the table as it stood, `after` the balls once they stopped. */
export function judge(s: State, before: Ball[], after: Ball[], { paths, events }: Shot): Verdict {
  const me = s.turn, you = other(me), balls = after.map(b => ({ ...b })), white = balls[0], british = GAMES[s.game].british
  const first = events.find(e => e.type === 'ball' && (e.a === 0 || e.b === 0)), hit = first && (first.a || first.b!)
  const potted = events.filter(e => e.type === 'pot' && e.a).map(e => e.a), off = events.filter(e => e.type === 'off' && e.a).map(e => e.a)
  const lost = white.potted, rails = events.filter(e => e.type === 'rail' && first && e.t >= first.t), railed = new Set(rails.map(e => e.a).filter(Boolean)).size
  const next: State = { ...s, breaking: false, free: false, call: null, push: null, offer: null, inHand: null, groups: [...s.groups], scores: [...s.scores], fouls: [...s.fouls] }
  const done = (message: string, foul = false): Verdict => ({ state: next, balls, message, foul, potted })
  const win = (p: 0 | 1, message: string, foul = false) => { next.winner = p; return done(message, foul) }
  const again = (message: string) => { Object.assign(next, newState(s.game, me), { scores: next.scores }); balls.splice(0, balls.length, ...rack(s.game)); return done(message) }
  /** Lifts the white off the table and into the next player's hand. */
  const place = (area: Area) => {
    next.inHand = area
    if (!white.potted) return
    for (let z = 0.1; ; z = z > 0 ? -z : -z + 0.03) if (canPlace(balls, s.game, 'baulk', baulk(s.game) - 0.03, z)) { Object.assign(white, ball(0, baulk(s.game) - 0.03, z)); return }
  }

  if (s.game === 'practice') {
    off.forEach(n => spot(balls, n))
    if (!onTable(balls).length) return again('All clear. Racked again.')
    place('table')
    return done(lost ? 'In off' : '')
  }

  // Fouls that every game shares.
  const crossed = [...paths].filter(([n, path]) => n && (balls.find(b => b.n === n)!.potted || path.some(p => p[0] < 0))).length
  const fair = potted.length || (s.game === 'blackball' ? crossed >= 2 : railed >= (s.game === 'pub' || s.game === 'straight' ? 2 : 4))
  let fault = lost ? (events.some(e => e.type === 'off' && !e.a) ? 'The white left the table' : 'In off')
    : !hit ? 'Missed everything'
    : !targets(s, before).includes(hit) ? 'Wrong ball first'
    : off.length ? 'Ball off the table'
    : s.breaking && !fair ? 'Weak break'
    : s.game !== 'pub' && !s.breaking && !rails.length && !potted.length && !(s.game === 'blackball' && snookered(s, before)) ? 'No cushion after contact'
    : ''

  if (s.game === 'nine') {
    const nine = potted.includes(9)
    if (s.push === 'on') {
      // Nothing has to be hit, and nothing potted counts.
      fault = lost ? 'In off' : off.length ? 'Ball off the table' : ''
      if (!fault) {
        if (nine) spot(balls, 9)
        Object.assign(next, { turn: you, offer: 'pass' })
        return done('Pushed out')
      }
    }
    if (!fault && nine) return win(me, 'The 9 is down')
    if (nine || off.includes(9)) spot(balls, 9)
    if (fault) {
      next.fouls[me]++
      if (next.fouls[me] === 3) return win(you, 'Three fouls in a row', true)
      next.turn = you
      place('table')
      return done(`${fault}. White in hand.`, true)
    }
    next.fouls[me] = 0
    if (s.breaking) next.push = 'may'
    if (!potted.length) next.turn = you
    return done('')
  }

  if (s.game === 'straight') {
    off.forEach(n => spot(balls, n))
    if (fault) {
      potted.forEach(n => spot(balls, n))
      next.scores[me] -= s.breaking ? 2 : 1
      next.turn = you
      if (lost) place('baulk')
      return done(`${fault}. ${s.breaking ? 'Two points' : 'One point'} off.`, true)
    }
    next.scores[me] += potted.length
    if (next.scores[me] >= STRAIGHT_TARGET) return win(me, `${next.scores[me]} points`)
    if (!potted.length) next.turn = you
    if (onTable(balls).length > 1) return done('')
    // One ball stays where it is and the other fourteen go back, with the front of the rack left empty.
    const last = balls.find(b => b.n && !b.potted), places = rack('straight').slice(2), inRack = (b: Ball) => b.x > foot() - 3 * R && Math.abs(b.z) < 7 * R
    const back = balls.filter(b => b.n && b !== last)
    if (last && inRack(last)) Object.assign(last, ball(last.n, -HALF_L / 2, 0))
    if (inRack(white) || (last && !clear([white], last.x, last.z))) { white.potted = true; place('baulk') }
    back.slice(0, 14).forEach((b, i) => Object.assign(b, ball(b.n, places[i].x, places[i].z)))
    if (back.length > 14) spot(balls, back[14].n, -HALF_L / 2)
    return done('Racked again')
  }

  // The three 8-ball games.
  const mine = s.groups[me], cleared = !!mine && !onTable(before).some(n => groupOf(n) === mine), own = potted.filter(n => mine && groupOf(n) === mine)
  if (british) off.filter(n => n !== 8).forEach(n => spot(balls, n))
  if (potted.includes(8) || off.includes(8)) {
    if (s.breaking) {
      if (british) return again('Black on the break. Break again.')
      spot(balls, 8)
      potted.splice(potted.indexOf(8), 1)
    } else {
      const drop = events.find(e => e.type === 'pot' && e.a === 8), wrong = s.game === 'eight' && s.call !== null && !!drop && drop.pocket !== s.call
      if (cleared && wrong && !fault) return win(you, 'The 8 went in the wrong pocket', true)
      const last = s.game === 'blackball' && !!mine && !onTable(balls).some(n => groupOf(n) === mine)
      return !fault && potted.includes(8) && (cleared || last) ? win(me, british ? 'Black down' : 'The 8 is down')
        : win(you, `${british ? 'The black' : 'The 8'} went ${off.includes(8) ? 'off the table' : cleared || last ? 'down on a foul' : 'down too early'}`, true)
    }
  }
  if (!fault && british && !s.free && mine && potted.some(n => groupOf(n) === rival(mine)) && !(s.game === 'blackball' && own.length)) fault = "Potted the other player's ball"

  if (fault) {
    next.turn = you
    if (s.game === 'eight' && s.breaking && fault === 'Weak break') { next.offer = 'rack'; return done('Weak break', true) }
    next.visits = s.game === 'pub' ? 2 : 1
    next.free = british
    if (s.game === 'eight') place(s.breaking ? 'baulk' : 'table')
    else if (lost || s.game === 'pub') place('baulk')
    return done(`${fault}. ${s.game === 'eight' ? 'White in hand' : s.game === 'pub' ? 'Two shots' : 'Free shot'}.`, true)
  }

  let message = ''
  const kinds = new Set(potted.map(groupOf).filter(Boolean)), claim = groupOf(potted[0] ?? 0)
  if (!mine && claim && !(s.breaking && s.game !== 'pub') && !(s.game === 'blackball' && (kinds.size > 1 || s.free))) {
    next.groups[me] = claim
    next.groups[you] = rival(claim)
    message = `on ${groupName(claim, s.game)}`
  }
  const scored = mine ? own.length > 0 : potted.length > 0
  if (scored || (s.free && s.game === 'blackball')) return done(message)
  next.visits = s.visits - 1
  if (next.visits > 0) return done('One more shot')
  next.visits = 1
  next.turn = you
  return done(message)
}
/** Answers an offer: take the table as it is, or refuse it. */
export function answer(s: State, balls: Ball[], take: boolean): { state: State; balls: Ball[] } {
  if (!take && s.offer === 'rack') return { state: { ...newState(s.game, s.turn), scores: s.scores }, balls: rack(s.game) }
  return { state: { ...s, offer: null, turn: take ? s.turn : other(s.turn) }, balls }
}
const rival = (g: Group): Group => (g === 'low' ? 'high' : 'low')

/** How easy a pot is from here: 0 is impossible, 1 is a tap-in. */
export function potChance(x: number, z: number, o: Ball, balls: Ball[]) {
  let best = 0
  for (const p of aims()) {
    const dx = p.x - o.x, dz = p.z - o.z, d = Math.hypot(dx, dz), gx = o.x - dx / d * 2 * R, gz = o.z - dz / d * 2 * R, far = Math.hypot(gx - x, gz - z)
    const cut = ((gx - x) * dx + (gz - z) * dz) / (far * d), entry = p.side ? Math.abs(dz) / d : 1
    if (cut < 0.2 || entry < 0.45 || blocked({ ...o, x, z }, gx, gz, balls, [0, o.n]) || blocked(o, p.x, p.z, balls, [0, o.n])) continue
    best = Math.max(best, cut * entry / (1 + 0.9 * d * (0.4 + far)))
  }
  return best
}
/** Where to send a ball so it drops: just inside each pocket's mouth. */
export const aims = () => POCKETS.map(p => p.x ? { x: p.x - Math.sign(p.x) * 0.02, z: p.z - Math.sign(p.z) * 0.02, side: false } : { x: 0, z: p.z - Math.sign(p.z) * 0.03, side: true })
export { blocked }
