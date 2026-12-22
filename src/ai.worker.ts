import { choose, LEVELS } from './ai'
import { equip, type Ball } from './physics'
import { GAMES, type State } from './rules'

export interface Question { id: number; state: State; balls: Ball[]; level: number }

onmessage = ({ data: { id, state, balls, level } }: MessageEvent<Question>) => {
  equip(GAMES[state.game].british)
  postMessage({ id, choice: choose(state, balls, LEVELS[level]) })
}
