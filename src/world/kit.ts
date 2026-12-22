import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { Role } from '../render/looks'

export const FLOOR = -0.8
export const { smoothstep } = THREE.MathUtils

export class Random {
  private seed: number
  constructor(seed: number) { this.seed = seed }
  next = () => (this.seed = (this.seed * 16807) % 2147483647) / 2147483647
  between = (a: number, b: number) => a + (b - a) * this.next()
}

type Vec = [x: number, y: number, z: number]
interface Look { tint?: number; blend?: number | ((x: number, y: number, z: number) => number); id?: number; tree?: number }

let nextId = 0

/** Collects shapes by role and merges them, so a whole scene is about twenty draw calls. */
export class Kit {
  private parts = new Map<Role, THREE.BufferGeometry[]>()

  /**
   * Adds a shape already in world space. `tint` scales its colour, `blend` moves it to the role's second colour,
   * shapes with different ids get a line between them in the outlined styles, and `tree` numbers what can turn see-through.
   */
  add(role: Role, source: THREE.BufferGeometry, { tint = 1, blend = 0, id = (nextId = (nextId + 0.137) % 1), tree = 0 }: Look = {}) {
    const g = source.index ? source.toNonIndexed() : source
    for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal') g.deleteAttribute(name)
    const p = g.attributes.position, info = new Float32Array(p.count * 4)
    for (let i = 0; i < p.count; i++)
      info.set([tint, typeof blend === 'number' ? blend : blend(p.getX(i), p.getY(i), p.getZ(i)), id, tree], i * 4)
    g.setAttribute('info', new THREE.BufferAttribute(info, 4))
    this.parts.set(role, [...(this.parts.get(role) ?? []), g])
    return this
  }

  box(role: Role, [w, h, d]: Vec, [x, y, z]: Vec, look?: Look & { r?: number }) {
    const g = new RoundedBoxGeometry(w, h, d, 2, Math.min(look?.r ?? 0.015, w / 2.1, h / 2.1, d / 2.1))
    return this.add(role, g.translate(x, y, z), look)
  }

  /** A tapered pole between two points. */
  pole(role: Role, a: THREE.Vector3, b: THREE.Vector3, r0: number, r1: number, look?: Look) {
    const d = b.clone().sub(a), g = new THREE.CylinderGeometry(r1, r0, d.length(), 12, 4)
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()))
    return this.add(role, g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2), look)
  }

  build(material: (role: Role) => THREE.Material) {
    const group = new THREE.Group()
    for (const [role, list] of this.parts) group.add(new THREE.Mesh(mergeGeometries(list), material(role)))
    return group
  }
}

export const vec = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z)

/** A lumpy ball: rocks, bushes, islands. */
export function blob(rnd: Random, radius: number, detail: number, amount: number, squash = 1, faceted = false) {
  const g = new THREE.IcosahedronGeometry(radius, detail), p = g.attributes.position, s = rnd.next() * 100, v = vec(0, 0, 0), normal: number[] = []
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).normalize()
    const x = v.x * 2.2, y = v.y * 2.2, z = v.z * 2.2
    const k = radius * (1 + amount * (Math.sin(x * 1.7 + s) * Math.cos(y * 2.1 + s * 2) + 0.6 * Math.sin(z * 3.1 + x * 2 + s * 3)))
    p.setXYZ(i, v.x * k, v.y * k * squash, v.z * k)
    normal.push(v.x, v.y / squash, v.z)
  }
  if (faceted) g.computeVertexNormals()
  else { g.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3)); g.normalizeNormals() }
  return g
}

/** A square of ground whose height comes from a function. */
export function terrain(size: number, steps: number, height: (x: number, z: number) => number) {
  const g = new THREE.PlaneGeometry(size, size, steps, steps).rotateX(-Math.PI / 2), p = g.attributes.position
  for (let i = 0; i < p.count; i++) p.setY(i, height(p.getX(i), p.getZ(i)))
  g.computeVertexNormals()
  return g
}
