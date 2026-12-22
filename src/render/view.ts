import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js'
import { Kit, vec } from '../world/kit'
import { buildIsland, CROWNS } from '../world/island'
import { buildTable, CUE } from '../world/table'
import { Play } from '../world/play'
import { equip, HALF_L, HALF_W } from '../physics'
import { PALETTES, type Look, type PaletteId, type Params, type Role } from './looks'
import { aoFragment, finishFragment, screenVertex, shadowFragment, shadowVertex, styleFragment, surfaceFragment, surfaceVertex } from './shaders'

export type ViewId = 'wide' | 'player' | 'above'

const GLOSS: Partial<Record<Role, number>> = { metal: 0.6, wood: 0.35, sea: 0.5, accent: 0.2, trim: 0.15 }
const SECOND: Partial<Record<Role, Role | 'sun'>> = { floor: 'floor2', ground: 'ground2', line: 'line2', sea: 'trim', leafC: 'ground2' }
const uniforms = <T extends object>(values: T) => Object.fromEntries(Object.entries(values).map(([k, value]) => [k, { value }])) as { [K in keyof T]: { value: T[K] } }
const pass = (fragmentShader: string, u: Record<string, THREE.IUniform>) =>
  new FullScreenQuad(new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: screenVertex, fragmentShader, uniforms: u, depthTest: false, depthWrite: false }))

export class View {
  readonly play: Play
  private renderer: THREE.WebGLRenderer
  private camera = new THREE.PerspectiveCamera(40, 1, 0.05, 1500)
  private controls: OrbitControls
  private scene = new THREE.Scene()
  /** The guide line after the contact: half see-through, done by mixing in the cloth it lies on. */
  private faint: THREE.ShaderMaterial
  private materials = new Map<Role, THREE.ShaderMaterial>()
  private surfaces = new THREE.WebGLRenderTarget(1, 1, { count: 3, type: THREE.HalfFloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter })
  private aoTarget = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false })
  private image = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter })
  private shadows = [2.3, 30].map((half, i) => {
    const target = new THREE.WebGLRenderTarget(i ? 4096 : 2048, i ? 4096 : 2048, { depthTexture: new THREE.DepthTexture(i ? 4096 : 2048, i ? 4096 : 2048, THREE.FloatType) })
    return { target, camera: new THREE.OrthographicCamera(-half, half, half, -half, 0, 140) }
  })
  private shadowMaterial: THREE.ShaderMaterial
  private farStale = true
  private viewId: ViewId = 'player'
  /** Where the camera is heading. Null once it is there and the player may orbit it. */
  private goal: { eye: THREE.Vector3; at: THREE.Vector3; fov: number } | null = null
  /** Height of the player's eye: 0 is down on the cue, 1 is standing. */
  private stance = 0.35
  /** How far round the white the player has walked for a look, in radians. */
  private walked = 0
  private lift = 0
  private right = 0
  /** The nine-foot table, then the British one. */
  private tables: THREE.Object3D[]
  private held = false
  /** Share of the full resolution. Drops when the machine cannot keep up. */
  private detail = 1
  private slow = 0
  private swing = new THREE.Spherical()
  private shared = uniforms({
    uTime: 0, uSoft: 1, uGhost: new Float32Array(12), uCull: false, uNear: new THREE.Matrix4(), uFar: new THREE.Matrix4(),
    tNear: this.shadows[0].target.depthTexture, tFar: this.shadows[1].target.depthTexture,
    tNormal: this.surfaces.textures[1], uUnproject: this.camera.projectionMatrixInverse, uCamera: this.camera.matrixWorld, uEye: this.camera.position,
    uSize: new THREE.Vector2(), uPx: 1, uViewProjection: new THREE.Matrix4(),
  })
  private style = uniforms({
    tColour: this.surfaces.textures[0], tInfo: this.surfaces.textures[2], tAo: this.aoTarget.texture,
    uSunDir: vec(0, 1, 0), uDiscDir: vec(-0.62, 0.2, -1),
    cTop: new THREE.Color(), cLow: new THREE.Color(), cSun: new THREE.Color(), cShade: new THREE.Color(), cInk: new THREE.Color(),
    cLight: new THREE.Color(),
  }) as Record<string, THREE.IUniform>
  private finish = uniforms({ tImage: this.image.texture, blur: 0, uFocus: 1 }) as Record<string, THREE.IUniform>
  private aoPass = pass(aoFragment, this.shared)
  private stylePass: FullScreenQuad
  private finishPass: FullScreenQuad

  constructor(private canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, depth: false })
    // Without 32-bit float targets the outlines and corner shadows get noisy, but still work.
    if (this.renderer.extensions.has('EXT_color_buffer_float')) this.surfaces.textures[1].type = THREE.FloatType
    this.renderer.setClearColor(0, 0)
    this.shadowMaterial = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: shadowVertex, fragmentShader: shadowFragment, side: THREE.DoubleSide })
    for (const key of ['flat_', 'steps', 'shade', 'ao', 'skyBands', 'line', 'lineTint', 'grain', 'gradient', 'disc', 'cloud', 'gloss']) this.style[key] = { value: 0 }
    this.stylePass = pass(styleFragment, { ...this.shared, ...this.style })
    this.finishPass = pass(finishFragment, { ...this.shared, ...this.finish })
    this.controls = new OrbitControls(this.camera, canvas)
    Object.assign(this.controls, { enableDamping: true, maxPolarAngle: 1.55, minDistance: 0.5, maxDistance: 40, enablePan: false })
    const build = (fill: (kit: Kit) => void) => { const kit = new Kit(); fill(kit); return kit.build(role => this.material(role)) }
    this.tables = [false, true].map(british => { equip(british); return build(buildTable) })
    this.faint = this.surface({ uGlow: 1 })
    this.play = new Play(role => this.material(role), (map, id) => this.surface({ uMap: map, uUseMap: true, uGloss: 0.95, uId: id }), this.faint)
    this.scene.add(build(buildIsland), ...this.tables, this.play.group)
  }

  private surface(values: Record<string, unknown>) {
    return new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, vertexShader: surfaceVertex, fragmentShader: surfaceFragment, side: THREE.DoubleSide,
      uniforms: { ...this.shared, ...uniforms({ uColour: new THREE.Color(), uSecond: new THREE.Color(), uGloss: 0, uGlow: 0, uSea: 0, uLeaf: 0, uId: 0, uMap: null, uUseMap: false, ...values }) },
    })
  }

  private material(role: Role) {
    let m = this.materials.get(role)
    if (!m) this.materials.set(role, m = this.surface({ uGloss: GLOSS[role] ?? 0, uGlow: role === 'line' || role === 'glow' ? 1 : 0, uSea: role === 'sea' ? 1 : 0, uLeaf: role.startsWith('leaf') ? 1 : 0 }))
    return m
  }

  /** Brings out the British table or the nine-foot one. */
  equip(british: boolean) {
    equip(british)
    this.tables.forEach((t, i) => (t.visible = i === Number(british)))
    this.farStale = true
    if (this.viewId !== 'player') this.goal = this.pose()
  }

  setLook({ palette, params, sun }: Look) { this.setPalette(palette); this.setParams(params); this.setSun(sun) }

  private setPalette(id: PaletteId) {
    const c = PALETTES[id].colours
    for (const [role, m] of this.materials) {
      m.uniforms.uColour.value.set(c[role])
      m.uniforms.uSecond.value.set(c[SECOND[role] ?? role])
    }
    this.faint.uniforms.uColour.value.set(c.line).lerp(new THREE.Color(c.cloth), 0.5)
    const air = { cTop: c.top, cLow: c.low, cSun: c.sun, cShade: c.shade, cInk: c.ink, cLight: c.glow }
    for (const [key, value] of Object.entries(air)) this.style[key].value.set(value)
  }

  private setParams({ flat, blur, ...rest }: Params) {
    for (const [key, value] of Object.entries({ flat_: flat, ...rest })) this.style[key].value = value
    this.finish.blur.value = blur
    this.shared.uSoft.value = rest.steps ? 0.5 : 1.4
  }

  /** 0 is morning light from the left, 1 is evening light from the right. */
  private setSun(t: number) {
    const a = (0.95 - 0.9 * t) * Math.PI, high = 0.5 + 0.5 * Math.sin(Math.PI * t)
    this.style.uSunDir.value.set(Math.cos(a), high, 0.35 + 0.35 * Math.sin(a)).normalize()
    this.farStale = true
  }

  setView(id: ViewId, jump = false) {
    this.viewId = id
    this.walk()
    // From above, dragging turns the cue, so the view takes the right button or two fingers.
    const above = id === 'above'
    this.controls.mouseButtons = { LEFT: above ? null : THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.ROTATE }
    this.controls.touches = { ONE: above ? null : THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_ROTATE }
    this.goal = this.pose()
    if (jump) this.glide(Infinity)
  }

  /** Walks the player round the white for a look. Without a number, back behind the cue. */
  walk(by?: number) { this.walked = by === undefined ? 0 : this.walked + by }

  /** Raises or lowers the player's eye. */
  stand(by: number) { this.stance = THREE.MathUtils.clamp(this.stance + by, 0, 1) }

  private pose(): { eye: THREE.Vector3; at: THREE.Vector3; fov: number } {
    const { balls: [white], plan: { angle }, busy } = this.play, x = Math.cos(angle + this.walked), z = Math.sin(angle + this.walked), h = this.stance, size = HALF_L / 1.27
    switch (this.viewId) {
      case 'wide': return { eye: vec(2.3, 1.45, 3.8), at: vec(-0.25, 0.3, -0.75), fov: 43 }
      case 'above': {
        if (this.camera.aspect > 1) return { eye: vec(0, 4.1 * size, 0.01), at: vec(0, 0, 0), fov: 37 }
        // On an upright screen the table stands upright too, as large as fits between the controls.
        const tall = Math.max(5, 2 / this.camera.aspect) * this.camera.zoom
        return { eye: vec(-0.01, 4.1 * size, 0), at: vec(0, 0, 0), fov: 2 * Math.atan(tall / 8.2) * 180 / Math.PI }
      }
    }
    // Straight behind the white, so the middle of the screen is the line of the shot. Steps back to watch once it is played.
    const back = 0.75 + 0.75 * h + (busy ? 0.35 : 0), up = 0.2 + 0.85 * h + (busy ? 0.25 : 0), ahead = 0.75 - 0.3 * h
    return { eye: vec(white.x - x * back, up, white.z - z * back), at: vec(white.x + x * ahead, 0.02, white.z + z * ahead), fov: 42 }
  }

  private glide(dt: number) {
    if (this.held) return
    // While balls roll the player's camera keeps the place it had when the shot was hit.
    if (this.viewId === 'player') this.goal = this.pose()
    if (this.controls.enabled = !this.goal && this.viewId !== 'player') { this.controls.update(); return }
    const { eye, at, fov } = this.goal!, k = 1 - Math.exp(-dt * 9)
    // Swing round the table instead of cutting across it.
    const swing = this.swing.setFromVector3(vec(0, 0, 0).subVectors(this.camera.position, this.controls.target)), to = new THREE.Spherical().setFromVector3(vec(0, 0, 0).subVectors(eye, at)), turn = to.theta - swing.theta
    swing.set(swing.radius + (to.radius - swing.radius) * k, swing.phi + (to.phi - swing.phi) * k, swing.theta + Math.atan2(Math.sin(turn), Math.cos(turn)) * k)
    this.controls.target.lerp(at, k)
    this.camera.position.setFromSpherical(swing).add(this.controls.target)
    this.camera.fov += (fov - this.camera.fov) * k
    this.camera.lookAt(this.controls.target)
    this.camera.updateProjectionMatrix()
    if (this.viewId !== 'player' && this.camera.position.distanceTo(eye) < 0.004) { this.camera.position.copy(eye); this.controls.target.copy(at); this.goal = null }
  }

  /** The point on the cloth under a place on the screen. */
  pick(clientX: number, clientY: number) {
    const box = this.canvas.getBoundingClientRect(), ray = new THREE.Raycaster()
    ray.setFromCamera(new THREE.Vector2((clientX - box.left) / box.width * 2 - 1, 1 - (clientY - box.top) / box.height * 2), this.camera)
    return ray.ray.intersectPlane(new THREE.Plane(vec(0, 1, 0), 0), vec(0, 0, 0))
  }

  /** Keeps the camera still while something else is being dragged. */
  hold(on: boolean) { this.held = on; if (on) this.controls.enabled = false }

  /** Fades trees that stand between the camera and the table, and a cue too steep to see past. Returns whether anything is fading. */
  private fade(dt: number) {
    const eye = this.camera.position, near = vec(0, 0, 0), ghost = this.shared.uGhost.value
    const ease = (i: number, to: number) => { const g = ghost[i] + (to - ghost[i]) * (1 - Math.exp(-dt * 8)); ghost[i] = g < 0.01 ? 0 : g }
    const { balls: [white], plan: { lift } } = this.play
    ease(CUE, this.viewId === 'player' && lift > Math.atan2(eye.y, Math.hypot(eye.x - white.x, eye.z - white.z)) - 0.12 ? 0.8 : 0)
    CROWNS.forEach((crown, i) => {
      const hides = [[0, 0], [-1, -1], [-1, 1], [1, -1], [1, 1], [0, 1], [0, -1]].some(([a, b]) => new THREE.Line3(eye, vec(a * HALF_L, 0, b * HALF_W)).closestPointToPoint(crown.center, true, near).distanceTo(crown.center) < crown.radius)
      ease(i + 1, Number(hides))
    })
    return ghost.some(g => g > 0)
  }

  /** Moves the picture up by a share of the height and right by a share of the width, to clear the controls and the menu. */
  setLift(up: number, right: number) {
    this.lift = up
    this.right = right
    this.resize()
  }

  private resize() {
    const { clientWidth: w, clientHeight: h } = this.canvas, px = Math.min(devicePixelRatio, 2) * this.detail
    this.renderer.setPixelRatio(px)
    this.renderer.setSize(w, h, false)
    const W = Math.floor(w * px), H = Math.floor(h * px)
    this.surfaces.setSize(W, H); this.image.setSize(W, H); this.aoTarget.setSize(W >> 1, H >> 1)
    this.shared.uSize.value.set(W, H)
    this.shared.uPx.value = px
    this.camera.aspect = w / h
    // Narrow windows widen the lens instead of cropping the table.
    this.camera.zoom = Math.min(1, w / h / 1.45)
    this.camera.setViewOffset(w, h, -w * this.right, h * this.lift, w, h)
    if (this.viewId === 'above') this.goal = this.pose()
  }

  frame(seconds: number, dt: number) {
    // About a second and a half below 28 frames a second is a struggle, a single hitch is not. Long gaps are a hidden tab, and 30 is a phone saving power.
    this.slow = dt > 0.2 ? this.slow : Math.max(0, this.slow + (dt > 0.036 ? dt : -dt))
    if (this.slow > 1.5 && this.detail > 0.5) { this.detail -= 0.17; this.slow = 0; this.resize() }
    const { clientWidth, clientHeight } = this.canvas
    if (this.renderer.domElement.width !== Math.floor(clientWidth * this.shared.uPx.value) || this.renderer.domElement.height !== Math.floor(clientHeight * this.shared.uPx.value)) this.resize()
    this.shared.uTime.value = seconds
    this.play.update(dt)
    this.glide(dt)
    this.camera.updateMatrixWorld()
    this.finish.uFocus.value = this.camera.position.distanceTo(this.controls.target)
    this.shared.uViewProjection.value.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse)

    this.scene.overrideMaterial = this.shadowMaterial
    this.shadows.forEach(({ target, camera }, i) => {
      if (i && !this.farStale) return
      camera.position.copy(this.style.uSunDir.value).multiplyScalar(70)
      camera.lookAt(0, 0, 0)
      camera.updateMatrixWorld()
      this.shared[i ? 'uFar' : 'uNear'].value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
      this.renderer.setRenderTarget(target)
      this.renderer.render(this.scene, camera)
    })
    this.farStale = false
    this.scene.overrideMaterial = null

    // Trees in the way are left out of the first picture, then a second one with them is laid over it, faintly.
    const ghosts = this.fade(dt), style = this.stylePass.material as THREE.ShaderMaterial
    for (const over of ghosts ? [false, true] : [false]) {
      this.shared.uCull.value = ghosts && !over
      this.renderer.setRenderTarget(this.surfaces)
      this.renderer.render(this.scene, this.camera)
      this.renderer.setRenderTarget(this.aoTarget)
      this.aoPass.render(this.renderer)
      this.renderer.setRenderTarget(this.image)
      style.transparent = over
      this.renderer.autoClear = !over
      this.stylePass.render(this.renderer)
      this.renderer.autoClear = true
    }
    this.renderer.setRenderTarget(null)
    this.finishPass.render(this.renderer)
  }

  dispose() {
    this.controls.dispose()
    this.renderer.dispose()
  }
}
