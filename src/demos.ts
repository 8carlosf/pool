import type { Touch } from './game.svelte'

/** A shot to watch in Practice, on the seven-foot table. Balls are [number, x, z] in metres from the middle, white first. Without them it starts from a full rack. */
export interface Demo extends Touch { name: string; about: string; balls?: [n: number, x: number, z: number][]; angle: number }

// The white and the red in line with the far right pocket, and a yellow out of the way.
const line = Math.atan2(0.36, 0.62), straight: Demo['balls'] = [[0, 0.3 - 0.45 * Math.cos(line), 0.1 - 0.45 * Math.sin(line)], [1, 0.3, 0.1], [9, -0.3, 0.3]]
export const DEMOS: Demo[] = [
  { name: 'Break', about: 'Break: hard, into the front ball.', angle: -0.105, side: 0, top: 0, lift: 0, power: 0.92 },
  { name: 'Stop', about: 'Stop: a little below the middle. The white hits the red full and stays there.', balls: straight, angle: line, side: 0, top: -0.13, lift: 0, power: 0.5 },
  { name: 'Follow', about: 'Follow: hit high. The white stops for a moment, then rolls on after the red.', balls: straight, angle: line, side: 0, top: 0.4, lift: 0, power: 0.36 },
  { name: 'Draw', about: 'Draw: hit low. The white bites and comes back towards you.', balls: straight, angle: line, side: 0, top: -0.42, lift: 0, power: 0.55 },
  { name: 'Half-ball', about: 'Half-ball: aim at the edge of the red. A rolling white always turns off by about 34 degrees.', balls: [[0, -0.6, 0], [1, 0, 0.0254]], angle: 0, side: 0, top: 0.2, lift: 0, power: 0.4 },
  { name: 'Side', about: 'Side: straight at the cushion, hit on the right. The spin grips and throws the white off to the right.', balls: [[0, 0, 0], [1, -0.6, 0.3]], angle: 0, side: 0.45, top: 0, lift: 0, power: 0.45 },
  { name: 'Swerve', about: 'Swerve: cue at 30 degrees with side, played softly. The white bends round the yellow to reach the red.', balls: [[0, -0.6, 0], [9, -0.2, 0], [1, 0.2, 0]], angle: -0.15, side: 0.4, top: 0, lift: 0.52, power: 0.45 },
  { name: 'Massé', about: 'Massé: cue at 60 degrees with side. The white sets off to the left and curls right round the yellow.', balls: [[0, -0.4, 0], [9, -0.25, 0], [1, 0.02, 0]], angle: -0.55, side: 0.35, top: -0.3, lift: 1.047, power: 0.425 },
  { name: 'Jump', about: 'Jump: cue at 45 degrees, hit firmly in the middle. The white hops over the yellow and hits the red.', balls: [[0, -0.5, 0], [9, -0.25, 0], [1, 0.45, 0]], angle: 0, side: 0, top: 0, lift: 0.785, power: 0.6 },
]
