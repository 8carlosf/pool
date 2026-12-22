// Computer players. They try shots on the real physics, pick the best outcome, then play it with a human error.
import { HALF_L, HALF_W, lowestLift, POCKETS, R, simulate, strike, type Ball, type Plan } from './physics'
import { aims, baulk, blocked, calls, canPlace, judge, potChance, targets, wanted, type State } from './rules'

export interface Level {
  name: string
  about: string
  /** Typical aiming error in radians, and power error as a share. */
  aim: number
  power: number
  /** How many pots are considered, and whether the next shot is thought about. */
  pots: number
  plans: boolean
}
export const LEVELS: Level[] = [
  { name: 'Rin', about: 'Still learning', aim: 0.04, power: 0.25, pots: 2, plans: false },
  { name: 'Gus', about: 'Plays on Fridays', aim: 0.013, power: 0.12, pots: 4, plans: false },
  { name: 'Moss', about: 'Plays for the club', aim: 0.0035, power: 0.06, pots: 6, plans: true },
  { name: 'Juno', about: 'Hardly ever misses', aim: 0.0006, power: 0.015, pots: 12, plans: true },
]
export interface Choice { plan: Plan; place: { x: number; z: number } | null; call: number | null }

const copy = (balls: Ball[]) => balls.map(b => ({ ...b }))
const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x))
const gauss = (random: () => number) => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(6.2832 * random())
/** Chance that an error with this spread stays inside the tolerance. */
const within = (tolerance: number, spread: number) => Math.tanh(1.1 * tolerance / spread)
const bestPot = (s: State, balls: Ball[]) => Math.max(0, ...wanted(s, balls).map(n => potChance(balls[0].x, balls[0].z, balls.find(b => b.n === n)!, balls)))

/** Whether a computer player accepts the table it is offered. */
export const takes = (s: State, balls: Ball[]) => bestPot(s, balls) > 0.12

/** What a finished shot is worth to the player who took it. */
function worth(s: State, balls: Ball[], plan: Plan) {
  const after = copy(balls)
  strike(after[0], plan)
  const v = judge(s, balls, after, simulate(after)), next = v.state
  if (next.winner !== null) return next.winner === s.turn ? 1000 : -1000
  if (next.turn === s.turn) return 20 + (next.inHand ? 30 : 60 * bestPot(next, v.balls))
  return (v.foul ? -40 : 0) - (next.inHand ? 30 : 40 * bestPot(next, v.balls))
}

/** Turns the aim until throw and spin still send the object ball where it should go. */
function adjust(balls: Ball[], plan: Plan, o: Ball, want: number, gain: number) {
  for (let i = 0; i < 3; i++) {
    const pair = copy([balls[0], o])
    strike(pair[0], plan)
    const reach = Math.hypot(o.x - pair[0].x, o.z - pair[0].z) / (plan.speed * Math.cos(plan.lift)) * 1.8 + 0.05
    simulate(pair, reach)
    if (!pair[1].vx && !pair[1].vz) return
    const miss = Math.atan2(pair[1].vz, pair[1].vx) - want
    plan.angle += Math.atan2(Math.sin(miss), Math.cos(miss)) * gain
  }
}

function place(s: State, balls: Ball[], level: Level, random: () => number) {
  const white = balls[0], area = s.inHand!, right = area === 'table' ? HALF_L - R : baulk(s.game)
  let best = -1, at = { x: white.x, z: white.z }
  for (let i = 0; i < (level.plans ? 160 : 30); i++) {
    const x = -HALF_L + R + random() * (right + HALF_L - R), z = (random() * 2 - 1) * (HALF_W - R)
    if (!canPlace(balls, s.game, area, x, z)) continue
    const chance = bestPot(s, [{ ...white, x, z }, ...balls.slice(1)])
    if (chance > best) { best = chance; at = { x, z } }
  }
  return at
}

export function choose(s: State, table: Ball[], level: Level, random = Math.random): Choice {
  const balls = copy(table), white = balls[0]
  let spot: Choice['place'] = null
  if (s.breaking) spot = { x: baulk(s.game) - 0.02, z: (random() < 0.5 ? -1 : 1) * 0.16 }
  else if (s.inHand) spot = place(s, balls, level, random)
  if (spot) Object.assign(white, spot)
  let call: number | null = null

  const make = (angle: number, speed: number, top = 0): Plan => ({ angle, speed: clamp(speed, 0.5, 9), side: 0, top, lift: lowestLift(balls, angle) })
  const shaky = (p: Plan): Choice => {
    const angle = p.angle + gauss(random) * level.aim * (s.breaking ? 0.4 : 1)
    return { place: spot, call, plan: { ...p, angle, speed: clamp(p.speed * (1 + gauss(random) * level.power), 0.4, 9.5), lift: lowestLift(balls, angle) } }
  }
  const straightAt = (o: Ball, side = 0) => Math.atan2(o.z - white.z, o.x - white.x) + Math.asin(clamp(2 * R * side / Math.hypot(o.x - white.x, o.z - white.z), -1, 1))
  if (s.breaking) {
    const front = balls.slice(1).reduce((a, b) => (b.x < a.x ? b : a))
    return shaky(make(straightAt(front, 0.05), 8.6))
  }

  // Every pot in sight, easiest first.
  const pots = wanted(s, balls).flatMap(n => {
    const o = balls.find(b => b.n === n)!
    return aims().flatMap((p, pocket) => {
      const dx = p.x - o.x, dz = p.z - o.z, d = Math.hypot(dx, dz), gx = o.x - dx / d * 2 * R, gz = o.z - dz / d * 2 * R, far = Math.hypot(gx - white.x, gz - white.z)
      const cut = ((gx - white.x) * dx + (gz - white.z) * dz) / (far * d), entry = p.side ? Math.abs(dz) / d : 1
      if (cut < 0.12 || entry < 0.4 || blocked(white, gx, gz, balls, [0, n]) || blocked(o, p.x, p.z, balls, [0, n])) return []
      const gain = 2 * R * cut / far
      return { o, pocket, d, far, cut, gain, angle: Math.atan2(gz - white.z, gx - white.x), want: Math.atan2(dz, dx), odds: within(POCKETS[0].r * 0.48 * entry / d * gain, level.aim) }
    })
  }).sort((a, b) => b.odds - a.odds).slice(0, level.pots)

  let best = -Infinity, chosen: Plan | null = null
  const naming = calls(s, balls)
  const consider = (plan: Plan, odds = 1, pocket = 0) => {
    const value = odds * worth(naming ? { ...s, call: pocket } : s, balls, plan) - (1 - odds) * 20
    if (value > best) { best = value; chosen = plan; if (naming) call = pocket }
  }
  for (const p of pots) {
    const soft = Math.sqrt(0.5 + 0.9 * p.d) / Math.max(0.35, p.cut) + 0.35 * p.far
    for (const speed of level.plans ? [soft, soft * 1.5, soft * 2.2] : [soft * 1.3]) for (const top of level.plans ? [0, 0.4, -0.4] : [0]) {
      const plan = make(p.angle, speed, top)
      adjust(balls, plan, p.o, p.want, p.gain)
      consider(plan, p.odds, p.pocket)
    }
  }
  if (chosen && best > (level.plans ? 4 : -12)) return shaky(chosen)

  // Nothing worth potting: hit a ball the player is on and leave as little as possible.
  const on = targets(s, balls).map(n => balls.find(b => b.n === n)!).sort((a, b) => Math.hypot(a.x - white.x, a.z - white.z) - Math.hypot(b.x - white.x, b.z - white.z))
  for (const o of on.slice(0, level.plans ? 6 : 2)) for (const side of level.plans ? [-0.85, -0.45, 0, 0.45, 0.85] : [0, 0.6]) for (const speed of level.plans ? [0.9, 1.6, 2.6] : [2]) consider(make(straightAt(o, side), speed), 0.9)
  // Snookered: look for a way off the cushions.
  if (best < -30) for (let i = 0, n = level.plans ? 120 : 24; i < n; i++) consider(make((i + random()) / n * 2 * Math.PI, 1.8 + 1.6 * random()), 0.9)
  return shaky(chosen ?? make(straightAt(on[0]), 2))
}
