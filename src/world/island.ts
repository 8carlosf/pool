import * as THREE from 'three'
import { blob, FLOOR, Kit, Random, smoothstep, terrain, vec } from './kit'

const { sin, cos, hypot, PI } = Math

const islandGround = (x: number, z: number) => {
  const r = hypot(x, z)
  const hills = 1.5 * smoothstep(r, 7, 18) * (0.5 + 0.5 * sin(x * 0.21 + 1) * cos(z * 0.17 - 0.6)) + 0.12 * sin(x * 0.9) * sin(z * 0.8)
  return FLOOR - 0.28 + hills - 9 * smoothstep(r + 2.2 * sin(Math.atan2(z, x) * 5), 17, 30)
}

type Tree = [x: number, z: number, leaf: 'leafA' | 'leafB' | 'leafC', size: number]
const TREES: Tree[] = [
  [-7.2, -5.6, 'leafA', 1.25], [-10.5, -1.2, 'leafB', 1.3], [2.6, -8.4, 'leafC', 0.95], [-1.3, -10.5, 'leafB', 1.1], [6.8, -6.3, 'leafB', 1.25],
  [-8.6, 4.2, 'leafC', 1.1], [9.5, -1.4, 'leafA', 1.2], [-13, -8, 'leafC', 1.4], [11, -9, 'leafC', 1.4], [-4.6, -12, 'leafA', 1.2],
]
/** The ball each crown fits in, for telling which trees stand in front of the table. */
export const CROWNS = TREES.map(([x, z, , size]) => new THREE.Sphere(vec(x, islandGround(x, z) + 2.9 * size, z), 2.3 * size))

function tree(kit: Kit, rnd: Random, x: number, y: number, z: number, leaf: Tree[2], size: number, tree: number) {
  const base = vec(x, y - 0.1, z), at = (a: number, b: number, c: number) => vec(a, b, c).multiplyScalar(size).add(base)
  const top = at(rnd.between(-0.4, 0.4), 2.1, rnd.between(-0.4, 0.4)), n = vec(0, 0, 0), u = vec(0, 0, 0), v = vec(0, 0, 0)
  kit.pole('bark', base, top, 0.2 * size, 0.13 * size, { tree })
  for (let i = 0; i < 9; i++) {
    const a = i * 2.4 + rnd.next(), out = i ? rnd.between(0.7, 1.45) : 0
    const c = at(cos(a) * out, rnd.between(2.3, 3.7) + (i ? 0 : 0.6), sin(a) * out), r = rnd.between(0.6, 0.95) * size
    kit.pole('bark', top, c, 0.09 * size, 0.03 * size, { tree })
    const id = rnd.next(), tint = rnd.between(0.92, 1.06), blend = rnd.next() * 0.7
    kit.add(leaf, blob(rnd, r * 0.88, 5, 0.08, 0.8).translate(c.x, c.y, c.z), { id, tint, blend, tree })
    // Loose leaves share the clump's normals, so they catch light as one soft mass with a ragged edge.
    const position: number[] = [], normal: number[] = []
    for (let k = 0; k < 420; k++) {
      n.set(rnd.between(-1, 1), rnd.between(-1, 1), rnd.between(-1, 1)).normalize()
      u.set(rnd.between(-1, 1), rnd.between(-1, 1), rnd.between(-1, 1)).normalize()
      v.crossVectors(u, n).normalize()
      const d = r * rnd.between(0.86, 1.08), l = rnd.between(0.07, 0.13) * size
      const corner = ([s, t]: readonly [number, number]) => position.push(c.x + n.x * d + u.x * s * l + v.x * t * l, c.y + n.y * d * 0.8 + u.y * s * l + v.y * t * l, c.z + n.z * d + u.z * s * l + v.z * t * l)
      for (const p of [[1, 0], [0, 0.55], [-1, 0], [1, 0], [-1, 0], [0, -0.55]] as const) { corner(p); normal.push(n.x, n.y, n.z) }
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3))
    g.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3))
    kit.add(leaf, g, { id, tint, blend, tree })
  }
}

/** A tiled platform among trees by the sea. */
export function buildIsland(kit: Kit) {
  const tile = new Random(7), rnd = new Random(29)
  for (let i = 0; i < 9; i++) for (let j = 0; j < 7; j++) kit.box('floor', [0.985, 0.06, 0.985], [i - 4, FLOOR - 0.03, j - 3], { tint: tile.between(0.93, 1.03), blend: tile.next() * 0.5, r: 0.012 })
  kit.box('trim', [9.3, 0.4, 7.3], [0, FLOOR - 0.225, 0])
  kit.add('ground', terrain(76, 190, islandGround), { blend: (x, _, z) => smoothstep(sin(x * 0.45 + 2) * sin(z * 0.38) + 0.35 * sin(x * 1.7 + z), -0.2, 0.7) })
  kit.add('sea', new THREE.CircleGeometry(700, 64).rotateX(-PI / 2).translate(0, -3.7, 0))
  for (const [x, z, s, h] of [[-34, -95, 13, 1.5], [18, -120, 20, 0.9], [62, -100, 12, 1.9], [-85, -70, 16, 1.1], [-110, 10, 18, 1.3]])
    kit.add('rock', blob(rnd, s, 6, 0.2, h, true).translate(x, -5, z))
  for (let i = 0; i < 26; i++) {
    const a = rnd.between(0, 6.28), r = rnd.between(8.5, 21), x = cos(a) * r, z = sin(a) * r
    if (z < 5) kit.add('rock', blob(rnd, rnd.between(0.25, 0.95), 3, 0.16, 0.75, true).translate(x, islandGround(x, z), z), { tint: rnd.between(0.9, 1.1) })
  }
  TREES.forEach(([x, z, leaf, size], i) => tree(kit, rnd, x, islandGround(x, z), z, leaf, size, i + 1))
}
