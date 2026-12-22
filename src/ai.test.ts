import { expect, test } from 'vitest'
import { choose, LEVELS, takes, type Level } from './ai'
import { equip, simulate, strike } from './physics'
import { answer, GAMES, judge, newState, rack, type GameId } from './rules'

/** A repeatable stream of random numbers. */
const seeded = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647

export function frame(game: GameId, players: [Level, Level], seed: number) {
  equip(GAMES[game].british)
  const random = seeded(seed)
  let s = newState(game), balls = rack(game, random), shots = 0, fouls = 0, pots = 0
  while (s.winner === null && shots < 400) {
    const { plan, place, call } = choose(s, balls, players[s.turn], random)
    if (place) Object.assign(balls[0], place)
    const after = balls.map(b => ({ ...b }))
    strike(after[0], plan)
    const v = judge({ ...s, call }, balls, after, simulate(after))
    if (v.state.winner === null && v.balls[0].potted) throw new Error('no white')
    ;({ state: s, balls } = v.state.offer ? answer(v.state, v.balls, takes(v.state, v.balls)) : v); shots++; fouls += Number(v.foul); pots += v.potted.length
  }
  return { winner: s.winner, shots, fouls, pots }
}

for (const game of ['blackball', 'pub', 'eight', 'nine', 'straight'] as const) test(`two casual players finish a frame of ${game}`, () => {
  expect(frame(game, [LEVELS[1], LEVELS[1]], 5).winner).not.toBeNull()
}, 60000)
