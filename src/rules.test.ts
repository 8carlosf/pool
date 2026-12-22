import { expect, test } from 'vitest'
import { ball, equip, R, simulate, strike, type Contact, type Shot } from './physics'
import { answer, GAMES, judge, newState, rack, snookered, STRAIGHT_TARGET, targets, type GameId, type State } from './rules'

/** Plays a made-up shot: first ball hit, balls potted, and whether anything reached a cushion. */
function play(game: GameId, patch: Partial<State>, { hit = 0, pots = [] as number[], rail = true, pocket = 0, gone = [] as number[], railed = [] as number[] } = {}) {
  equip(GAMES[game].british)
  const before = rack(game, () => 0.5), events: Contact[] = []
  before.forEach(b => (b.potted = gone.includes(b.n)))
  if (hit) events.push({ t: 1, type: 'ball', a: 0, b: hit, v: 1 })
  if (rail) events.push({ t: 2, type: 'rail', a: 0, v: 1 })
  for (const n of railed) events.push({ t: 2, type: 'rail', a: n, v: 1 })
  for (const n of pots) events.push({ t: 3, type: 'pot', a: n, v: 1, pocket })
  const after = before.map(b => ({ ...b, potted: b.potted || pots.includes(b.n) })), shot: Shot = { paths: new Map(), events }
  return judge({ ...newState(game), breaking: false, inHand: null, ...patch }, before, after, shot)
}
const reds: Partial<State> = { groups: ['low', 'high'] }

test('racks hold the right balls and none overlap', () => {
  for (const [game, n] of [['blackball', 16], ['pub', 16], ['eight', 16], ['nine', 10], ['straight', 16]] as const) {
    equip(GAMES[game].british)
    const balls = rack(game)
    expect(new Set(balls.map(b => b.n)).size).toBe(n)
    for (const a of balls) for (const b of balls) if (a.n < b.n) expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(2 * R)
  }
})

test('British: the break leaves the table open, the next pot decides', () => {
  expect(play('blackball', { breaking: true }, { hit: 1, pots: [3] }).state).toMatchObject({ groups: [null, null], turn: 0 })
  expect(play('blackball', {}, { hit: 1, pots: [3] }).state).toMatchObject({ groups: ['low', 'high'], turn: 0 })
  expect(play('blackball', {}, { hit: 1, pots: [3, 9] }).state.groups).toEqual([null, null])
})

test('British: a foul gives a free shot, and a free shot that pots nothing keeps the turn', () => {
  expect(play('blackball', reds, { hit: 9 }).state).toMatchObject({ turn: 1, free: true, inHand: null })
  expect(play('blackball', reds, { hit: 1, pots: [0] }).state).toMatchObject({ turn: 1, free: true, inHand: 'baulk' })
  expect(play('blackball', { ...reds, free: true }, { hit: 9 }).state).toMatchObject({ turn: 0, free: false })
  expect(play('blackball', reds, { hit: 1, rail: false }).foul).toBe(true)
  expect(play('blackball', reds, { hit: 1, pots: [9] }).foul).toBe(true)
  expect(play('blackball', reds, { hit: 1, pots: [1, 9] }).foul).toBe(false)
})

test('the black wins only at the right time', () => {
  const gone = [1, 2, 3, 4, 5, 6, 7]
  for (const game of ['blackball', 'pub', 'eight'] as const) {
    expect(play(game, reds, { hit: 1, pots: [8] }).state.winner).toBe(1)
    expect(play(game, reds, { hit: 8, pots: [8], gone }).state.winner).toBe(0)
    expect(play(game, reds, { hit: 8, pots: [8, 0], gone }).state.winner).toBe(1)
  }
  expect(play('blackball', { breaking: true }, { hit: 1, pots: [8] }).state).toMatchObject({ breaking: true, winner: null, turn: 0 })
})

test('Classic: the 8 has to go in the called pocket', () => {
  const gone = [1, 2, 3, 4, 5, 6, 7]
  expect(play('eight', { ...reds, call: 2 }, { hit: 8, pots: [8], pocket: 2, gone }).state.winner).toBe(0)
  expect(play('eight', { ...reds, call: 2 }, { hit: 8, pots: [8], pocket: 3, gone }).state.winner).toBe(1)
})

test('Pub: two shots after a foul, and a pot does not use one up', () => {
  const foul = play('pub', reds, { hit: 9 }).state
  expect(foul).toMatchObject({ turn: 1, visits: 2, free: true, inHand: 'baulk' })
  expect(play('pub', { ...reds, visits: 2 }, { hit: 1 }).state).toMatchObject({ turn: 0, visits: 1 })
  expect(play('pub', { ...reds, visits: 2 }, { hit: 1, pots: [1] }).state).toMatchObject({ turn: 0, visits: 2 })
  expect(play('pub', reds, { hit: 1 }).state).toMatchObject({ turn: 1, visits: 1 })
})

test('Classic: a foul gives the white anywhere', () => {
  expect(play('eight', reds, { hit: 9 }).state).toMatchObject({ turn: 1, inHand: 'table', free: false })
  expect(play('eight', { breaking: true }, { hit: 1, railed: [1, 2, 3] })).toMatchObject({ foul: true, state: { offer: 'rack', turn: 1 } })
  expect(play('eight', { breaking: true }, { hit: 1, railed: [1, 2, 3, 4] }).foul).toBe(false)
})

test('9-ball: lowest first, the 9 wins, three fouls lose', () => {
  expect(play('nine', {}, { hit: 1, pots: [9] }).state.winner).toBe(0)
  const foul = play('nine', {}, { hit: 2, pots: [9] })
  expect(foul.state).toMatchObject({ winner: null, turn: 1, inHand: 'table', fouls: [1, 0] })
  expect(foul.balls.find(b => b.n === 9)!.potted).toBe(false)
  expect(play('nine', { fouls: [2, 0] }, { hit: 2 }).state.winner).toBe(1)
})

test('9-ball: a push out may miss everything, and can be passed back', () => {
  expect(play('nine', { breaking: true }, { hit: 1, pots: [3] }).state.push).toBe('may')
  const pushed = play('nine', { push: 'on' }, { pots: [9] })
  expect(pushed).toMatchObject({ foul: false, state: { turn: 1, offer: 'pass', winner: null } })
  expect(pushed.balls.find(b => b.n === 9)!.potted).toBe(false)
  expect(answer(pushed.state, pushed.balls, false).state).toMatchObject({ turn: 0, offer: null })
  expect(answer(pushed.state, pushed.balls, true).state).toMatchObject({ turn: 1, offer: null })
  expect(play('nine', { push: 'on' }, { pots: [0] })).toMatchObject({ foul: true, state: { inHand: 'table' } })
})

test('Classic: after a weak break the other player can break instead', () => {
  const weak = play('eight', { breaking: true }, { hit: 1 })
  expect(answer(weak.state, weak.balls, false).state).toMatchObject({ breaking: true, turn: 1, inHand: 'baulk' })
  expect(answer(weak.state, weak.balls, true).state).toMatchObject({ breaking: false, turn: 1 })
})

test('Straight pool: points, fouls and the second rack', () => {
  expect(play('straight', {}, { hit: 1, pots: [1, 2] }).state.scores).toEqual([2, 0])
  expect(play('straight', { scores: [3, 0] }, { hit: 1, pots: [1, 0] })).toMatchObject({ state: { scores: [2, 0], turn: 1 } })
  expect(play('straight', { scores: [STRAIGHT_TARGET - 1, 0] }, { hit: 1, pots: [1] }).state.winner).toBe(0)
  const again = play('straight', {}, { hit: 2, pots: [2], gone: [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15] })
  expect(again.balls.filter(b => !b.potted).length).toBe(16)
  for (const a of again.balls) for (const b of again.balls) if (a.n < b.n) expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(2 * R)
})

test('a snooker is seen', () => {
  const s = { ...newState('blackball'), breaking: false, ...reds }
  const balls = [ball(0, 0, 0), ball(9, 0.1, 0), ball(1, 0.6, 0)]
  expect(targets(s, balls)).toEqual([1])
  expect(snookered(s, balls)).toBe(true)
  balls[1].z = 0.2
  expect(snookered(s, balls)).toBe(false)
})

test('no two breaks are alike', () => {
  equip(true)
  const [a, b] = [0, 1].map(() => { const balls = rack('blackball'); strike(balls[0], { angle: Math.atan2(-0.1, 1), speed: 8, side: 0, top: 0, lift: 0.085 }); simulate(balls); return balls[5] })
  expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(0.005)
})
