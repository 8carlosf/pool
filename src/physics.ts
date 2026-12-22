// Pool physics in SI units. Table lies in the x/z plane, y is a ball's height above resting on the cloth.
// Balls touch through a Hertz spring, so a break spreads through the rack the way overlapping contacts do.
// Cushions follow Han 2005: the nose meets the ball above its middle, so spin of every kind changes the rebound.
const G = 9.81, E_SLATE = 0.5, SLIDE = 0.2, ROLL = 0.01, SPIN_DECAY = 10, E_RAIL = 0.9, MU_RAIL = 0.2, NOSE = 0.28, NOSE_COS = Math.sqrt(1 - NOSE ** 2)
// Damping that gives e = 0.95 between balls at 5 m/s.
const DAMP = 0.015, CONTACT_DT = 2e-6

export interface Ball {
  n: number; x: number; y: number; z: number
  vx: number; vy: number; vz: number; wx: number; wy: number; wz: number
  potted: boolean
}
/** Position, time, height and spin. */
export type PathPoint = [x: number, z: number, t: number, y: number, wx: number, wy: number, wz: number]
const point = (b: Ball, t: number): PathPoint => [b.x, b.z, t, b.y, b.wx, b.wy, b.wz]
/** v is how hard the contact was, in m/s. pocket is its place in POCKETS. */
export interface Contact { t: number; type: 'ball' | 'rail' | 'pot' | 'off'; a: number; b?: number; v: number; pocket?: number }
export interface Shot { paths: Map<number, PathPoint[]>; events: Contact[] }
/** speed is what a hit in the middle gives. side/top are tip offsets in ball radii: +side is right english, +top is follow. lift is the angle of the cue, in radians. */
export interface Plan { angle: number; speed: number; side: number; top: number; lift: number }
type Corner = [x: number, z: number]

type Pocket = { x: number; z: number; r: number }
/** Set by equip. Everything that needs the table reads these when it runs, never when it loads. */
export let R: number, HALF_L: number, HALF_W: number, POCKETS: Pocket[], CUSHIONS: Corner[][]
let SEGMENTS: [Corner, Corner][], STIFF: number

/** Lays out the table: a seven-foot British one with 2 inch balls and tight pockets, or a nine-foot American one with 2 1/4 inch balls. */
export function equip(british: boolean) {
  [R, HALF_L, HALF_W] = british ? [0.0254, 0.915, 0.4575] : [0.028575, 1.27, 0.635]
  // Phenolic resin: Hertz stiffness over mass, which falls as balls get bigger.
  const size = R / 0.028575
  STIFF = 5.2e8 / 0.17 / (size * size * Math.sqrt(size))
  // k shrinks the pockets. The mouths are 86 mm and 115 mm wide at the corners.
  const k = british ? 0.75 : 1, l = HALF_L, w = HALF_W, depth = 0.05
  POCKETS = [-1, 1].flatMap(sz => [
    ...[-1, 1].map(sx => ({ x: sx * (l + 0.032 * k), z: sz * (w + 0.032 * k), r: 0.062 * k })),
    { x: 0, z: sz * (w + 0.068 * k), r: 0.06 * k },
  ])
  // Cushion outlines seen from above: jaw, nose, jaw. Shared with the renderer.
  CUSHIONS = [
    ...[-1, 1].flatMap(sz => [-1, 1].map((sx): Corner[] => [
      [sx * 0.055 * k, sz * (w + depth)], [sx * 0.0635 * k, sz * w], [sx * (l - 0.081 * k), sz * w], [sx * (l - 0.03 * k), sz * (w + depth)]])),
    ...[-1, 1].map((sx): Corner[] => [
      [sx * (l + depth), -w + 0.03 * k], [sx * l, -w + 0.081 * k], [sx * l, w - 0.081 * k], [sx * (l + depth), w - 0.03 * k]]),
  ]
  SEGMENTS = CUSHIONS.flatMap(c => [[c[0], c[1]], [c[1], c[2]], [c[2], c[3]]] as [Corner, Corner][])
}
equip(false)

export const ball = (n: number, x: number, z: number): Ball => ({ n, x, y: 0, z, vx: 0, vy: 0, vz: 0, wx: 0, wy: 0, wz: 0, potted: false })

/** Which way the white sets off. Side pushes it off the cue's line, away from the side it was hit on, by up to about 2 degrees. */
export const heading = ({ angle, side }: Pick<Plan, 'angle' | 'side'>) => {
  const c2 = 1 - side ** 2
  // 28 is how many times heavier the ball is than the part of a cue's tip that has to move aside.
  return angle - Math.atan(2.5 * side * Math.sqrt(c2) / (1 + 28 + 2.5 * c2))
}

/** A raised cue tilts the spin, which curves the ball, and drives it into the slate, which makes it hop. */
export function strike(b: Ball, { angle, speed: full, side, top, lift }: Plan) {
  // Off the middle, part of the hit goes into spin: about a third less speed at the edge of a safe hit. The ball weighs a third of the cue.
  const speed = full / (1 + 2.5 / (1 + 1 / 3) * (side ** 2 + top ** 2))
  const dx = Math.cos(angle), dz = Math.sin(angle), way = heading({ angle, side }), k = 2.5 * speed / R, c = Math.cos(lift), s = Math.sin(lift), hop = E_SLATE * speed * s
  Object.assign(b, { vx: Math.cos(way) * speed * c, vz: Math.sin(way) * speed * c, vy: hop > 0.25 ? hop : 0, wx: k * (top * dz + side * s * dx), wy: k * side * c, wz: k * (side * s * dz - top * dx) })
}

/** The lowest the cue can go without hitting the rail or a ball behind the white. */
export function lowestLift(balls: Ball[], angle: number) {
  const [white] = balls, dx = -Math.cos(angle), dz = -Math.sin(angle)
  const rail = Math.min((HALF_L + 0.1 - white.x * Math.sign(dx)) / Math.abs(dx), (HALF_W + 0.1 - white.z * Math.sign(dz)) / Math.abs(dz))
  let lift = Math.max(0.085, Math.atan((0.0595 - R) / rail))
  for (const b of balls) {
    const x = b.x - white.x, z = b.z - white.z, along = x * dx + z * dz
    if (b !== white && !b.potted && along > 0 && along < 1.4 && Math.abs(x * dz - z * dx) < R + 0.01) lift = Math.max(lift, Math.atan((R + 0.0135) / along))
  }
  return lift
}

// Browsers round Math.hypot, Math.exp and ** differently, and a break turns the last digit into another shot.
// From the moment the white moves, only arithmetic and Math.sqrt are used, so both players of an online match see the same.
const length = (x: number, y: number, z = 0) => Math.sqrt(x * x + y * y + z * z)
/** Within a few millionths, for the friction between balls. */
function exp(x: number) {
  const y = x / 1024
  let e = 1 + y + y * y / 2
  for (let i = 0; i < 10; i++) e *= e
  return e
}

const moving = (b: Ball) => b.vx || b.vz || b.wx || b.wz || b.y || b.vy

function fly(b: Ball, dt: number) {
  b.vy -= G * dt
  b.y += b.vy * dt
  if (b.y <= 0) { b.y = 0; b.vy = b.vy < -0.15 ? -E_SLATE * b.vy : 0 }
  b.x += b.vx * dt; b.z += b.vz * dt
}

function cloth(b: Ball, dt: number) {
  if (b.y || b.vy) return fly(b, dt)
  const ux = b.vx + R * b.wz, uz = b.vz - R * b.wx, u = length(ux, uz)
  if (u > 3.5 * SLIDE * G * dt) {
    const ax = -SLIDE * G * ux / u, az = -SLIDE * G * uz / u, k = 2.5 / R * dt
    b.vx += ax * dt; b.vz += az * dt; b.wx -= k * az; b.wz += k * ax
  } else {
    const v = length(b.vx, b.vz), f = v && Math.max(0, 1 - ROLL * G * dt / v)
    b.vx *= f; b.vz *= f; b.wx = b.vz / R; b.wz = -b.vx / R
  }
  b.wy -= Math.sign(b.wy) * Math.min(Math.abs(b.wy), SPIN_DECAY * dt)
  b.x += b.vx * dt; b.z += b.vz * dt
}

// One step of contact between two balls. Returns true while they touch.
function collide(a: Ball, b: Ball, dt: number) {
  const dx = b.x - a.x, dz = b.z - a.z, dy = b.y - a.y, d2 = dx * dx + dy * dy + dz * dz
  if (d2 >= 4 * R * R) return false
  const d = Math.sqrt(d2), nx = dx / d, ny = dy / d, nz = dz / d, vn = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny + (a.vz - b.vz) * nz
  const jn = STIFF * (2 * R - d) * Math.sqrt(2 * R - d) * Math.max(0, 1 + DAMP * vn) * dt
  // Slip of the two surfaces at the contact.
  const wx = a.wx + b.wx, wy = a.wy + b.wy, wz = a.wz + b.wz
  const sx = a.vx - b.vx - vn * nx + R * (wy * nz - wz * ny), sy = a.vy - b.vy - vn * ny + R * (wz * nx - wx * nz), sz = a.vz - b.vz - vn * nz + R * (wx * ny - wy * nx)
  const s = length(sx, sy, sz)
  if (s > 1e-9) {
    const j = Math.min((0.01 + 0.108 * exp(-1.088 * s)) * jn, s / 7) / s, k = 2.5 / R * j
    a.vx -= j * sx; a.vz -= j * sz; b.vx += j * sx; b.vz += j * sz
    for (const o of [a, b]) { o.wx -= k * (ny * sz - nz * sy); o.wy -= k * (nz * sx - nx * sz); o.wz -= k * (nx * sy - ny * sx) }
  }
  a.vx -= jn * nx; a.vz -= jn * nz; b.vx += jn * nx; b.vz += jn * nz
  // The slate holds up a ball that is pushed down.
  if (dy) { a.vy = a.y ? a.vy - jn * ny : Math.max(0, a.vy - jn * ny); b.vy = b.y ? b.vy + jn * ny : Math.max(0, b.vy + jn * ny) }
  return true
}

/** Returns how hard the ball hit, or 0. */
function cushion(b: Ball) {
  if (b.y > 0.015 || (Math.abs(b.x) < HALF_L - R && Math.abs(b.z) < HALF_W - R)) return 0
  for (const [[ax, az], [bx, bz]] of SEGMENTS) {
    const ex = bx - ax, ez = bz - az
    const t = Math.min(1, Math.max(0, ((b.x - ax) * ex + (b.z - az) * ez) / (ex * ex + ez * ez)))
    const dx = ax + t * ex - b.x, dz = az + t * ez - b.z, d = length(dx, dz)
    const nx = dx / d, nz = dz / d, vn = b.vx * nx + b.vz * nz
    if (d >= R || vn <= 0) continue
    // Along the rail, with n and up making a right-handed frame.
    const tx = nz, tz = -nx, vt = b.vx * tx + b.vz * tz, wn = b.wx * nx + b.wz * nz, wt = b.wx * tx + b.wz * tz
    const sn = vn * NOSE + R * wt, st = -vt - R * b.wy * NOSE_COS + R * wn * NOSE, slip = length(sn, st)
    const push = (1 + E_RAIL) * vn * NOSE_COS, grip = slip && Math.min(slip / 3.5, MU_RAIL * push) / slip
    const pn = -grip * sn * NOSE - push * NOSE_COS, pt = grip * st, up = grip * sn * NOSE_COS - push * NOSE, k = 2.5 / R
    const dn = -k * pt * NOSE, dt = k * (pn * NOSE - up * NOSE_COS)
    b.vx += pn * nx + pt * tx; b.vz += pn * nz + pt * tz
    b.wx += dn * nx + dt * tx; b.wz += dn * nz + dt * tz; b.wy += k * pt * NOSE_COS
    return vn
  }
  return 0
}

const closing = (a: Ball, b: Ball, dt: number) => {
  const dx = b.x - a.x, dz = b.z - a.z, d = length(dx, dz)
  if (d < 2 * R) return true
  const v = ((a.vx - b.vx) * dx + (a.vz - b.vz) * dz) / d
  return v > 0 && d < 2 * R + 2 * v * dt + 1e-5
}

/** Runs until everything stops or tMax passes. Returns each ball's path and the contacts in order. */
export function simulate(balls: Ball[], tMax = 40): Shot {
  const live = balls.filter(b => !b.potted), paths = new Map(live.map(b => [b.n, [point(b, 0)]])), events: Contact[] = [], touching = new Set<number>()
  const pairs = live.flatMap((a, i) => live.slice(i + 1).map(b => [a, b, a.n * 100 + b.n] as const))
  let t = 0, sample = 0.01
  while (t < tMax) {
    let fastest = 0
    for (const b of live) if (moving(b)) fastest = Math.max(fastest, length(b.vx, b.vz), 1e-3)
    if (!fastest) break
    // No ball moves more than a millimetre in one step.
    const dt = Math.min(5e-4, 1e-3 / fastest, tMax - t), seen = events.length
    const near = pairs.some(([a, b]) => !a.potted && !b.potted && (moving(a) || moving(b)) && closing(a, b, dt))
    // A ball set moving inside this step can reach its neighbours too, so a contact step checks every pair within reach.
    const reach = 2 * R + 2 * fastest * dt + 1e-4, check = near ? pairs.filter(([a, b]) => !a.potted && !b.potted && length(a.x - b.x, a.z - b.z) < reach) : []
    const n = near ? Math.ceil(dt / CONTACT_DT) : 1, h = dt / n, from = t
    for (let k = 1; k <= n; k++) {
      t = from + k * h
      for (const b of live) if (moving(b) || b.wy) cloth(b, h)
      for (const [a, b, key] of check) {
        if (a.potted || b.potted) continue
        const v = length(a.vx - b.vx, a.vz - b.vz)
        if (!collide(a, b, h)) touching.delete(key)
        else if (!touching.has(key)) { touching.add(key); events.push({ t, type: 'ball', a: a.n, b: b.n, v }) }
      }
      for (const a of live) {
        if (a.potted || !moving(a)) continue
        const hit = cushion(a), gone = (type: 'pot' | 'off', pocket?: number) => {
          events.push({ t, type, a: a.n, v: length(a.vx, a.vz), pocket })
          paths.get(a.n)!.push(point(a, t))
          Object.assign(a, { potted: true, y: 0, vx: 0, vy: 0, vz: 0, wx: 0, wy: 0, wz: 0 })
        }
        if (hit) events.push({ t, type: 'rail', a: a.n, v: hit })
        // Every pocket starts at least this far out.
        const pocket = Math.abs(a.z) > HALF_W - 0.031 && a.y < R ? POCKETS.findIndex(p => length(p.x - a.x, p.z - a.z) < p.r) : -1
        if (pocket >= 0) gone('pot', pocket)
        else if (Math.abs(a.x) > HALF_L + 0.03 || Math.abs(a.z) > HALF_W + 0.03) gone('off')
      }
    }
    if (t >= sample || events.length > seen) { sample = t + 0.01; for (const b of live) if (!b.potted) paths.get(b.n)!.push(point(b, t)) }
  }
  // Once nothing rolls the shot is over. A ball still turning on the spot changes nothing, so nobody waits for it.
  for (const b of live) b.wy = 0
  return { paths, events }
}
