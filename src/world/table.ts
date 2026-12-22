import * as THREE from 'three'
import { ConvexGeometry } from 'three/examples/jsm/geometries/ConvexGeometry.js'
import { CUSHIONS, HALF_L, HALF_W, POCKETS } from '../physics'
import { FLOOR, Kit, vec } from './kit'

type Pocket = (typeof POCKETS)[number]
type Corner = [x: number, z: number]

/** Inner outline of the rails with a bite per pocket. outward: hole in the wood; otherwise the edge of the cloth. */
function pocketOutline<T extends THREE.Path>(p: T, outward: boolean): T {
  const bx = HALF_L + 0.05, bz = HALF_W + 0.05
  const onX = (k: Pocket, x: number, sign: number): Corner => [x, k.z + sign * Math.sqrt(k.r ** 2 - (x - k.x) ** 2)]
  const onZ = (k: Pocket, z: number, sign: number): Corner => [k.x + sign * Math.sqrt(k.r ** 2 - (z - k.z) ** 2), z]
  const [bl, br, bm, tl, tr, tm] = POCKETS
  const order: [Pocket, Corner, Corner][] = [
    [bl, onX(bl, -bx, 1), onZ(bl, -bz, 1)], [bm, onZ(bm, -bz, -1), onZ(bm, -bz, 1)],
    [br, onZ(br, -bz, -1), onX(br, bx, 1)], [tr, onX(tr, bx, -1), onZ(tr, bz, -1)],
    [tm, onZ(tm, bz, 1), onZ(tm, bz, -1)], [tl, onZ(tl, bz, 1), onX(tl, -bx, -1)],
  ]
  p.moveTo(...order[0][1])
  for (const [k, from, to] of order) {
    p.lineTo(...from)
    p.absarc(k.x, k.z, k.r, Math.atan2(from[1] - k.z, from[0] - k.x), Math.atan2(to[1] - k.z, to[0] - k.x), !outward)
  }
  p.closePath()
  return p
}

function roundedRect(hx: number, hz: number, r: number) {
  const s = new THREE.Shape()
  s.absarc(hx - r, -hz + r, r, -Math.PI / 2, 0)
  s.absarc(hx - r, hz - r, r, 0, Math.PI / 2)
  s.absarc(-hx + r, hz - r, r, Math.PI / 2, Math.PI)
  s.absarc(-hx + r, -hz + r, r, Math.PI, 1.5 * Math.PI)
  s.closePath()
  return s
}

/** Extrudes a shape drawn in x/z so that its top sits at y = top. */
function slab(shape: THREE.Shape, top: number, depth: number, bevel = 0) {
  return new THREE.ExtrudeGeometry(shape, { depth: depth - 2 * bevel, bevelEnabled: bevel > 0, bevelSize: bevel, bevelOffset: -bevel, bevelThickness: bevel, bevelSegments: 3, curveSegments: 32 })
    .rotateX(Math.PI / 2).translate(0, top - bevel, 0)
}

export function buildTable(kit: Kit) {
  const X = HALF_L + 0.185, Z = HALF_W + 0.185
  kit.add('cloth', slab(pocketOutline(new THREE.Shape(), false), 0, 0.03))
  const frame = roundedRect(X, Z, 0.09)
  frame.holes.push(pocketOutline(new THREE.Path(), true))
  kit.add('wood', slab(frame, 0.044, 0.1, 0.006))
  for (const c of CUSHIONS) {
    const points = c.flatMap(([x, z], i) => i % 3 ? [vec(x, 0.0405, z), vec(x, 0.031, z)] : [vec(x, 0.0425, z), vec(x, 0.001, z)])
    kit.add('cloth', new ConvexGeometry(points), { tint: 0.82 })
  }
  for (const k of POCKETS) {
    kit.add('dark', new THREE.CylinderGeometry(k.r + 0.001, k.r * 0.95, 0.052, 32, 1, true).scale(-1, 1, 1).translate(k.x, -0.028, k.z))
    kit.add('dark', new THREE.CylinderGeometry(k.r, k.r, 0.004, 32).translate(k.x, -0.053, k.z))
    const side = k.x === 0, mid = Math.atan2(k.z, side ? 0 : Math.sign(k.x) * Math.abs(k.z)), span = side ? 1.25 : 2
    const lip = new THREE.Shape()
    lip.absarc(k.x, k.z, k.r + 0.016, mid - span, mid + span, false)
    lip.absarc(k.x, k.z, k.r - 0.001, mid + span, mid - span, true)
    kit.add('metal', slab(lip, 0.0475, 0.03, 0.0015))
  }
  const sight = (x: number, z: number) => kit.add('trim', new THREE.CylinderGeometry(0.0085, 0.0085, 0.003, 20).translate(x, 0.0445, z))
  for (const s of [-1, 1]) {
    for (const i of [-3, -2, -1, 1, 2, 3]) sight(i * HALF_L / 4, s * (HALF_W + 0.118))
    for (const i of [-1, 0, 1]) sight(s * (HALF_L + 0.118), i * HALF_W / 2)
  }
  const taper = (w0: number, d0: number, w1: number, d1: number, y0: number, y1: number, x = 0) =>
    kit.add('body', new ConvexGeometry([[w0, y0, d0], [w1, y1, d1]].flatMap(([w, y, d]) => [-1, 1].flatMap(a => [-1, 1].map(b => vec(x + a * w, y, b * d))))))
  taper(X - 0.02, Z - 0.02, X - 0.035, Z - 0.035, -0.056, -0.13)
  taper(X - 0.035, Z - 0.035, X - 0.16, Z - 0.16, -0.13, -0.27)
  for (const s of [-1, 1]) {
    taper(0.17, Z - 0.24, 0.24, Z - 0.17, -0.27, FLOOR + 0.05, s * 0.86)
    kit.box('metal', [0.54, 0.05, 2 * Z - 0.28], [s * 0.86, FLOOR + 0.025, 0], { r: 0.008 })
  }
}

/** A cue lying along -y with its tip at the origin. */
/** The cue's number among the things that can turn see-through. Trees count up from 1. */
export const CUE = 11

export function buildCue(kit: Kit) {
  const rings = [
    [0, 0.0055, 0.0062, 0.008, 'cloth'], [0.008, 0.0063, 0.0065, 0.022, 'trim'], [0.03, 0.0065, 0.0105, 0.7, 'trim'],
    [0.73, 0.0107, 0.0108, 0.02, 'metal'], [0.75, 0.0108, 0.0128, 0.2, 'accent'], [0.95, 0.0129, 0.0142, 0.3, 'trim'],
    [1.25, 0.0142, 0.0152, 0.2, 'accent'], [1.45, 0.0152, 0.0145, 0.02, 'metal'],
  ] as const
  for (const [y, r0, r1, length, role] of rings)
    kit.add(role, new THREE.CylinderGeometry(r0, r1, length, 24).translate(0, -y - length / 2, 0), { tint: role === 'trim' && length === 0.7 ? 0.86 : 1, tree: CUE })
}
