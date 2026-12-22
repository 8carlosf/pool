import * as THREE from 'three'
import { heading, HALF_L, HALF_W, POCKETS, R, simulate, strike, type Ball, type Contact, type Plan, type Shot } from '../physics'
import type { Role } from '../render/looks'
import { Kit, Random, vec } from './kit'
import { buildCue } from './table'

const COLOURS = ['#f6f1e4', '#f4b81f', '#1f55b8', '#e0402f', '#6b3a9c', '#f2792b', '#1d8a5b', '#98283a', '#23242b']

/** British balls are plain, apart from the black. */
function ballTexture(n: number, british: boolean) {
  const c = document.createElement('canvas'), W = c.width = 1024, H = c.height = 512, g = c.getContext('2d')!
  const plain = british && n !== 8, colour = british && n && n !== 8 ? (n < 8 ? '#d8362a' : '#f4b81f') : COLOURS[n > 8 ? n - 8 : n]
  g.fillStyle = n > 8 && !plain ? COLOURS[0] : colour
  g.fillRect(0, 0, W, H)
  if (n > 8 && !plain) { g.fillStyle = colour; g.fillRect(0, H * 0.29, W, H * 0.42) }
  for (const u of n && !plain ? [0.25, 0.75] : []) {
    g.fillStyle = COLOURS[0]; g.beginPath(); g.arc(u * W, H / 2, 79, 0, 7); g.fill()
    g.fillStyle = COLOURS[8]; g.font = `700 ${n > 9 ? 89 : 104}px "Jost Variable", sans-serif`; g.textAlign = 'center'
    const m = g.measureText(`${n}`)
    g.fillText(`${n}`, u * W, H / 2 + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2)
  }
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 8
  return t
}

/** Where the white first touches something when it goes straight: the ball it meets, or null for a cushion. */
export function firstContact(balls: Ball[], angle: number) {
  const [white] = balls, dx = Math.cos(angle), dz = Math.sin(angle)
  let far = Math.min((HALF_L - R - white.x * Math.sign(dx)) / Math.abs(dx), (HALF_W - R - white.z * Math.sign(dz)) / Math.abs(dz)), hit: Ball | null = null
  for (const b of balls) {
    const x = b.x - white.x, z = b.z - white.z, along = x * dx + z * dz, off = x * dz - z * dx, reach = along - Math.sqrt(4 * R * R - off * off)
    if (b !== white && !b.potted && along > 0 && reach < far) { far = Math.max(0, reach); hit = b }
  }
  return { x: white.x + dx * far, z: white.z + dz * far, far, hit }
}

/** What happens after the first contact: which way the ball that was hit goes, or the white off a cushion. Played on the real physics, so throw and side count. */
export function onward(balls: Ball[], plan: Plan) {
  const { far, hit } = firstContact(balls, heading(plan)), few = (hit ? [balls[0], hit] : [balls[0]]).map(b => ({ ...b }))
  strike(few[0], plan)
  const { paths, events: [met] } = simulate(few, far / (plan.speed * Math.cos(plan.lift)) * 2.5 + 0.15)
  if (met?.type !== (hit ? 'ball' : 'rail')) return null
  const path = paths.get(hit ? hit.n : 0)!, a = path.find(p => p[2] > met.t), b = path.find(p => p[2] > met.t + 0.04)
  return a && b ? { x: a[0], z: a[1], way: Math.atan2(b[1] - a[1], b[0] - a[0]), gap: hit ? R * 1.25 : 0 } : null
}

/** Lies on the cloth. The parts are lifted just clear of it as a whole, so scaling them keeps the gap. */
const flat = (g: THREE.BufferGeometry) => g.rotateX(-Math.PI / 2)

/** 0 is off. 1 shows where the white goes and what it meets. 2 adds a short line for what happens next. */
export type Guide = 0 | 1 | 2

/** The balls, the cue and the marks on the cloth. Shots are simulated up front and then played back. */
export class Play {
  readonly group = new THREE.Group()
  balls: Ball[] = []
  plan: Plan = { angle: 0, speed: 1, side: 0, top: 0, lift: 0.085 }
  private meshes: THREE.Mesh[]
  private sets: THREE.Material[][]
  private cue: THREE.Group
  private guide = new THREE.Group()
  private line: THREE.Object3D
  private ring: THREE.Object3D
  private next: THREE.Object3D
  private hand: THREE.Object3D
  private baulk: THREE.Object3D
  private call: THREE.Object3D
  /** How fast a shot is played back. */
  rate = 1
  private running: { shot: Shot; time: number; at: Map<number, number>; next: number; end: number; onEvent: (e: Contact) => void; onDone: () => void } | null = null

  constructor(material: (role: Role) => THREE.Material, ballMaterial: (map: THREE.Texture, id: number) => THREE.Material, faint: THREE.Material) {
    // Built for a ball of radius 1, then scaled to the ones in play.
    const sphere = new THREE.SphereGeometry(1, 48, 32)
    sphere.setAttribute('info', new THREE.BufferAttribute(new Float32Array(sphere.attributes.position.count * 4).map((_, i) => i % 4 ? 0 : 1), 4))
    this.sets = [false, true].map(british => Array.from({ length: 16 }, (_, n) => ballMaterial(ballTexture(n, british), n / 17)))
    this.meshes = this.sets[0].map(m => new THREE.Mesh(sphere, m))
    const build = (fill: (kit: Kit) => void, paint = material) => { const kit = new Kit(); fill(kit); return kit.build(paint) }
    this.cue = build(buildCue)
    this.line = build(k => k.add('line', flat(new THREE.PlaneGeometry(1, 0.009).translate(0.5, 0, 0)), { id: 0.5 }))
    this.next = build(k => k.add('line', flat(new THREE.PlaneGeometry(0.13, 0.007).translate(0.065, 0, 0)), { id: 0.5 }), () => faint)
    this.ring = build(k => k.add('line', flat(new THREE.RingGeometry(0.76, 1, 48)), { id: 0.5 }))
    this.hand = build(k => k.add('line', flat(new THREE.RingGeometry(1.9, 2.2, 48)), { id: 0.5, blend: 1 }))
    this.baulk = build(k => k.add('line', flat(new THREE.PlaneGeometry(0.005, 2)), { id: 0.5 }))
    this.call = build(k => k.add('line', new THREE.TorusGeometry(1.2, 0.08, 8, 48).rotateX(Math.PI / 2), { id: 0.5, blend: 1 }))
    this.guide.add(this.line, this.ring, this.next)
    this.group.add(...this.meshes, this.cue, this.guide, this.hand, this.baulk, this.call)
  }

  get busy() { return !!this.running }
  /** Whether the cue has hit the white. */
  get rolling() { return !!this.running && this.running.time > 0 }

  /** Puts the balls where the game says they are. Balls that have not moved keep the way they face. */
  lay(balls: Ball[], british: boolean, baulk: number, fresh: boolean) {
    this.balls = balls
    this.running = null
    this.baulk.position.set(baulk, 0.001, 0)
    this.baulk.scale.z = HALF_W
    this.call.scale.setScalar(POCKETS[0].r)
    for (const o of [...this.meshes, this.ring, this.hand]) o.scale.setScalar(R)
    const rnd = new Random(11)
    this.meshes.forEach((m, n) => {
      const b = balls.find(b => b.n === n)
      m.material = this.sets[Number(british)][n]
      m.visible = !!b && !b.potted
      if (!b) return
      m.position.set(b.x, R, b.z)
      if (!fresh) return
      m.lookAt(vec(b.x + rnd.between(-0.7, 0), R + 1, b.z + rnd.between(0.2, 0.6)))
      m.rotateZ(rnd.between(-0.6, 0.6))
    })
  }

  /** Draws the cue at this plan, and what else helps the player at the table. */
  aim(plan: Plan, { guide, hand, call }: { guide: Guide; hand: boolean; call: number | null }) {
    this.plan = plan
    const way = heading(plan)
    const [white] = this.balls, { x, z, far, hit } = firstContact(this.balls, way), from = R * 1.25
    this.meshes[0].position.set(white.x, R, white.z)
    this.cue.visible = true
    this.guide.visible = guide > 0
    const on = guide === 2 ? onward(this.balls, plan) : null
    this.next.visible = !!on
    if (on) {
      this.next.position.set(on.x + Math.cos(on.way) * on.gap, 0.002, on.z + Math.sin(on.way) * on.gap)
      this.next.rotation.y = -on.way
    }
    this.hand.visible = hand
    this.call.visible = call !== null
    if (call !== null) this.call.position.set(POCKETS[call].x, 0.055, POCKETS[call].z)
    this.hand.position.set(white.x, 0.002, white.z)
    this.line.visible = far > from + R
    this.line.position.set(white.x + Math.cos(way) * from, 0.002, white.z + Math.sin(way) * from)
    this.line.rotation.y = -way
    this.line.scale.x = Math.max(0.001, far - from - (hit ? R : 0))
    this.ring.visible = !!hit
    this.ring.position.set(x, 0.002, z)
    this.placeCue(this.rest)
  }

  /** How far the tip waits from the white: further for a harder shot, closer for a steep cue. */
  private get rest() { return 0.015 + 0.022 * this.plan.speed * Math.cos(this.plan.lift) }

  hideCue() { this.cue.visible = this.guide.visible = this.hand.visible = this.call.visible = false }

  private placeCue(back: number) {
    const { angle, side, top, lift } = this.plan, b = this.balls[0], x = Math.cos(angle), z = Math.sin(angle), c = Math.cos(lift), s = Math.sin(lift)
    const dir = vec(x * c, -s, z * c), depth = Math.sqrt(1 - side ** 2 - top ** 2) * R
    // The tip sits on the ball where the cue points: along it, across it, and up at right angles to it.
    this.cue.position.set(b.x, R, b.z).addScaledVector(dir, -depth - back).addScaledVector(vec(-z, 0, x), side * R).addScaledVector(vec(x * s, c, z * s), top * R)
    this.cue.quaternion.setFromUnitVectors(vec(0, 1, 0), dir)
  }

  /** The white just after the cue has hit it as planned. */
  struck() { const white = { ...this.balls[0] }; strike(white, this.plan); return white }

  /** Plays the planned shot from the moment the white moves, and says at once how it ends. onDone runs when everything has stopped. */
  shoot(white: Ball, onEvent: (e: Contact) => void, onDone: () => void) {
    this.guide.visible = this.hand.visible = false
    this.rate = 1
    const rolling = [white, ...this.balls.slice(1)].map(b => ({ ...b }))
    const shot = simulate(rolling), end = Math.max(...[...shot.paths.values()].map(p => p[p.length - 1][2])) + 0.35
    // Starts below zero: the cue draws back and comes through first.
    this.running = { shot, time: -0.5, at: new Map(), next: 0, end, onEvent, onDone: () => { this.balls = rolling; onDone() } }
    return { shot, after: rolling }
  }

  /** Ends the shot that is playing, if there is one. */
  finish() { const run = this.running; this.running = null; run?.onDone() }

  update(dt: number) {
    const run = this.running
    if (!run) return
    const step = Math.min(dt, 0.05) * (run.time > 0 ? this.rate : 1), before = run.time
    run.time += step
    if (run.time < 0) {
      const t = 1 + run.time / 0.5, { rest } = this
      this.placeCue(t < 0.7 ? rest * (1 + 0.5 * Math.sin(t / 0.7 * Math.PI / 2)) : rest * 1.5 * (1 - t) / 0.3)
      return
    }
    if (before < 0) run.onEvent({ t: 0, type: 'ball', a: 0, v: this.plan.speed })
    this.cue.visible = run.time < 0.3
    while (run.next < run.shot.events.length && run.shot.events[run.next].t <= run.time) run.onEvent(run.shot.events[run.next++])
    for (const [n, path] of run.shot.paths) {
      let i = run.at.get(n) ?? 0
      while (i + 2 < path.length && path[i + 1][2] <= run.time) i++
      run.at.set(n, i)
      const mesh = this.meshes[n], a = path[i], b = path[i + 1] ?? a, gone = run.shot.events.find(e => e.a === n && (e.type === 'pot' || e.type === 'off')), fall = gone ? run.time - gone.t : -1
      const t = (run.time - a[2]) / (b[2] - a[2] || 1), k = fall > 0 && gone!.type === 'off' ? t : Math.min(1, t)
      // Spin left over when the shot ends fades out instead of stopping dead.
      const left = Math.max(0, Math.min(1, 1 - (run.time - b[2]) / 0.3)), wx = a[4] * left, wy = a[5] * left, wz = a[6] * left, w = Math.hypot(wx, wy, wz)
      if (w > 1e-6) mesh.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(vec(wx / w, wy / w, wz / w), w * step))
      mesh.position.set(a[0] + (b[0] - a[0]) * k, R + a[3] + (b[3] - a[3]) * Math.min(1, t), a[1] + (b[1] - a[1]) * k)
      if (fall > 0) { mesh.position.y -= 5 * fall ** 2; mesh.visible = mesh.position.y > (gone!.type === 'off' ? -0.75 : -0.07) }
    }
    if (run.time > run.end) this.finish()
  }
}
