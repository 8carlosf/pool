import { expect, test, vi } from 'vitest'
import { ball, equip, HALF_L, heading, lowestLift, R, simulate, strike, type Ball } from './physics'
import { rack, restingSpeed } from './rules'
import { firstContact, onward } from './world/play'

const hit = (b: Ball, angle: number, speed: number, side = 0, top = 0, lift = 0) => strike(b, { angle, speed, side, top, lift })

test('a stunned ball starts rolling at 5/7 of its speed', () => {
  const b = ball(0, -1, 0)
  hit(b, 0, 1)
  simulate([b], 0.3)
  expect(b.vx).toBeCloseTo(5 / 7 - 0.01 * 9.81 * (0.3 - 2 / 7 / (0.2 * 9.81)), 2)
})

test('draw comes back and follow goes on', () => {
  const end = (top: number) => {
    const c = ball(0, -0.3, 0), o = ball(1, 0, 0)
    hit(c, 0, 2.6, 0, top) // sets off at 2 m/s, because it is hit off the middle
    simulate([c, o], 1.2)
    return c.x
  }
  expect(end(-0.4)).toBeLessThan(-2 * R - 0.1)
  expect(end(0.4)).toBeGreaterThan(0.1)
})

test('a stun shot leaves at close to 90 degrees from the object ball', () => {
  const c = ball(0, -0.3, 0), o = ball(1, 0, R)
  hit(c, 0, 4, 0, -0.02)
  simulate([c, o], 0.08)
  const angle = Math.acos((c.vx * o.vx + c.vz * o.vz) / Math.hypot(c.vx, c.vz) / Math.hypot(o.vx, o.vz)) * 180 / Math.PI
  expect(angle).toBeGreaterThan(80)
  expect(angle).toBeLessThan(92)
})

test('a break keeps its momentum and moves the whole pack', () => {
  const pack = rack('eight', () => 0.5)
  Object.assign(pack[0], { x: 0.3, z: 0.004 })
  const momentum = () => pack.reduce((sum, b) => sum + b.vx, 0)
  hit(pack[0], 0, 9.5)
  simulate(pack, 0.0275)
  const before = momentum()
  simulate(pack, 0.004)
  expect(Math.abs(momentum() - before)).toBeLessThan(0.1)
  expect(pack.filter(b => Math.hypot(b.vx, b.vz) > 0.1).length).toBeGreaterThanOrEqual(14)
})

test('side with a raised cue curves to that side, and level side does not', () => {
  const drift = (lift: number) => { const b = ball(0, -0.6, 0); hit(b, 0, 2, 0.4, 0, lift); simulate([b], 0.6); return b.z - (b.x + 0.6) * Math.tan(heading({ angle: 0, side: 0.4 })) }
  expect(Math.abs(drift(0))).toBeLessThan(0.001)
  expect(drift(0.5)).toBeGreaterThan(0.02)
})

test('a steep hard shot jumps a ball, a level one hits it', () => {
  const contacts = (lift: number) => { const b = ball(0, -0.3, 0); hit(b, 0, 4, 0, 0, lift); return simulate([b, ball(1, 0, 0)], 0.25).events.filter(e => e.type === 'ball').length }
  expect(contacts(0)).toBe(1)
  expect(contacts(0.8)).toBe(0)
})

test('the resting power crosses the table the long way and comes a quarter back', () => {
  for (const british of [true, false]) {
    equip(british)
    const b = ball(0, -HALF_L + R, 0)
    hit(b, 0, restingSpeed())
    simulate([b])
    expect(b.x).toBeGreaterThan(HALF_L / 2 - 0.15)
    expect(b.x).toBeLessThan(HALF_L / 2 + 0.15)
  }
})

test('the cue rises over the rail and over a ball behind the white', () => {
  expect(lowestLift([ball(0, 0, 0)], 0)).toBeCloseTo(0.085)
  expect(lowestLift([ball(0, -HALF_L + R, 0)], 0)).toBeGreaterThan(0.15)
  expect(lowestLift([ball(0, 0, 0), ball(1, -0.08, 0)], 0)).toBeGreaterThan(0.4)
})

test('a cushion never adds energy, and side opens or closes the rebound', () => {
  const energy = (b: Ball) => b.vx ** 2 + b.vz ** 2 + 0.4 * R ** 2 * (b.wx ** 2 + b.wy ** 2 + b.wz ** 2)
  const rebound = (side: number, top: number) => {
    const b = ball(0, 0, 0.5)
    hit(b, 1, 2, side, top)
    const before = energy(b)
    const { events } = simulate([b], 0.1)
    expect(events[0].type).toBe('rail')
    expect(energy(b)).toBeLessThan(before)
    return b.vx / -b.vz
  }
  expect(rebound(-0.4, 0)).toBeGreaterThan(rebound(0, 0) + 0.1)
  expect(rebound(0.4, 0)).toBeLessThan(rebound(0, 0) - 0.1)
})

test('a rolling ball comes back off a cushion at about half its speed', () => {
  const b = ball(0, 1, 0)
  hit(b, 0, 2, 0, 0.4)
  simulate([b], 0.9)
  expect(-b.vx / 2).toBeGreaterThan(0.4)
  expect(-b.vx / 2).toBeLessThan(0.65)
})

test('the aim guide shows where the white really meets a ball', () => {
  equip(true)
  for (const angle of [-0.03, 0, 0.025]) {
    const balls = [ball(0, -0.5, 0.02), ball(1, 0.3, 0.01), ball(2, 0.1, 0.3)], guess = firstContact(balls, angle)
    hit(balls[0], angle, 2, 0, 0, 0.085)
    const { paths, events } = simulate(balls), met = events.find(e => e.type === 'ball')!, at = paths.get(0)!.find(p => p[2] >= met.t - 1e-6)!
    expect(guess.hit!.n).toBe(met.b)
    expect(Math.hypot(at[0] - guess.x, at[1] - guess.z)).toBeLessThan(0.002)
  }
})

test('a rolling half-ball hit sends the white off at about 34 degrees', () => {
  equip(false)
  const balls = [ball(0, -0.6, 0), ball(1, 0, R)], speed = 1.5
  Object.assign(balls[0], { vx: speed, wz: -speed / R })
  const { paths, events } = simulate(balls), met = events.find(e => e.type === 'ball')!.t, path = paths.get(0)!.filter(p => p[2] > met + 0.5 && p[2] < met + 0.7)
  const [a, b] = [path[0], path[path.length - 1]], turned = Math.abs(Math.atan2(b[1] - a[1], b[0] - a[0])) * 180 / Math.PI
  expect(turned).toBeGreaterThan(31)
  expect(turned).toBeLessThan(36)
})

test('side pushes the white off the line of the cue, away from the side it was hit on', () => {
  const b = ball(0, 0, 0), turned = (side: number) => { hit(b, 0, 3, side); return Math.atan2(b.vz, b.vx) * 180 / Math.PI }
  expect(turned(0)).toBeCloseTo(0)
  expect(turned(0.5)).toBeCloseTo(-2, 0)
  expect(turned(-0.5)).toBeCloseTo(2, 0)
})

test('a cut ball is thrown forward by about the published amount', () => {
  equip(false)
  const cut = Math.PI / 6, balls = [ball(0, -2 * R * Math.cos(cut) - 0.003, 2 * R * Math.sin(cut)), ball(1, 0, 0)]
  balls[0].vx = 0.447
  simulate(balls, 0.03)
  expect((Math.atan2(balls[1].vz, balls[1].vx) + cut) * 180 / Math.PI).toBeCloseTo(4.7, 0)
})

test('hitting off the middle trades speed for spin', () => {
  const b = ball(0, 0, 0), speed = (top: number) => { hit(b, 0, 3, 0, top); return b.vx }
  expect(speed(0)).toBeCloseTo(3)
  expect(speed(-0.5) / speed(0)).toBeCloseTo(0.68, 2)
})

test('the full guide points where the red, or the white off a cushion, really goes', () => {
  equip(true)
  const plan = { angle: 0, speed: 2, side: 0, top: 0, lift: 0.085 }
  const red = onward([ball(0, -0.4, 0), ball(1, 0.1, R)], plan)!
  expect(red.x).toBeCloseTo(0.1, 2)
  expect(red.way * 180 / Math.PI).toBeGreaterThan(24)
  expect(red.way * 180 / Math.PI).toBeLessThan(30)
  const off = (side: number) => onward([ball(0, 0, 0)], { ...plan, angle: 0.4, side })!.way
  expect(Math.cos(off(0))).toBeLessThan(0)
  expect(Math.abs(off(0.4) - off(-0.4))).toBeGreaterThan(0.2)
})

test('a ball that has stopped does not keep its spin for the next shot', () => {
  equip(true)
  const balls = [ball(0, -0.5, 0), ball(1, 0.5, 0.3)]
  hit(balls[0], 0, 1, 0.5)
  const { paths } = simulate(balls), spins = paths.get(0)!.map(p => p[5])
  expect(balls[0].wy).toBe(0)
  // It dies down on the way, never holding still.
  expect(spins[Math.floor(spins.length / 2)]).toBeLessThan(spins[1])
  // A ball left spinning on the spot slows down while the others are still going.
  const top = ball(2, 0, -0.3)
  top.wy = 20
  hit(balls[0], 0, 2)
  const spun = simulate([balls[0], top]).paths.get(2)!
  expect(Math.abs(spun[spun.length - 1][5])).toBeLessThan(1)
})

test('a shot uses no maths that browsers round differently', () => {
  equip(true)
  const balls = [ball(0, -0.5, 0.01), ball(1, 0.5, 0), ball(2, 0.56, 0.02)], exact = ['sqrt', 'abs', 'min', 'max', 'sign', 'ceil']
  hit(balls[0], 0, 5, 0.3)
  const spies = Object.getOwnPropertyNames(Math).filter(k => typeof Math[k as 'sin'] === 'function' && !exact.includes(k)).map(k => vi.spyOn(Math, k as 'sin'))
  const { events } = simulate(balls), used = spies.filter(s => s.mock.calls.length).map(s => s.getMockName())
  vi.restoreAllMocks()
  expect(new Set(events.map(e => e.type))).toContain('rail')
  expect(used).toEqual([])
})
