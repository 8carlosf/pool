import { expect, test } from 'vitest'
import { DEMOS } from './demos'
import { ball, equip, lowestLift, R, simulate, strike } from './physics'

/** Plays a demo and reports where the white met its first ball, where it ended, and what it hit. */
function play(name: string) {
  equip(true)
  const d = DEMOS.find(d => d.name === name)!, balls = d.balls!.map(([n, x, z]) => ball(n, x, z))
  strike(balls[0], { ...d, speed: 10 * d.power ** 2, lift: Math.max(d.lift, lowestLift(balls, d.angle)) })
  const { paths, events } = simulate(balls), path = paths.get(0)!, met = events.find(e => e.type === 'ball')
  const at = met && path.find(p => p[2] >= met.t)!, [white, red] = balls
  return { white, red, path, hit: events.filter(e => e.type === 'ball' && !e.a).map(e => e.b), on: at ? (white.x - at[0]) * Math.cos(d.angle) + (white.z - at[1]) * Math.sin(d.angle) : 0 }
}

test('stop stays, follow goes on and draw comes back, and all three pot the red', () => {
  const [stop, follow, draw] = ['Stop', 'Follow', 'Draw'].map(play)
  for (const s of [stop, follow, draw]) { expect(s.red.potted).toBe(true); expect(s.white.potted).toBe(false) }
  expect(Math.abs(stop.on)).toBeLessThan(0.03)
  expect(follow.on).toBeGreaterThan(0.15)
  expect(draw.on).toBeLessThan(-0.15)
})

test('side throws the white to the right off the cushion', () => expect(play('Side').white.z).toBeGreaterThan(0.1))

test('swerve, massé and jump all miss the yellow in the way and hit the red', () => {
  for (const name of ['Swerve', 'Massé', 'Jump']) expect(play(name).hit[0], name).toBe(1)
  expect(Math.max(...play('Jump').path.map(p => p[3]))).toBeGreaterThan(R)
})
