// Every sound is made here from sine waves and noise: wood for contacts, a thumb piano for pots, and a quiet sea.
const NOTES = [261.63, 293.66, 329.63, 392, 440, 523.25, 587.33, 659.25, 783.99, 880]

export const SOUNDS = {
  balls: { wood: 'Wood', resin: 'Real balls', stone: 'Pebbles' },
  pots: { thumb: 'Thumb piano', bell: 'Glass bells', harp: 'Harp', plain: 'Just the drop' },
  air: { sea: 'Sea', birds: 'Wind and birds', hum: 'Soft hum' },
}
/** fx and airLevel are volumes from 0 to 1. The rest are choices out of SOUNDS. */
export interface SoundSettings { fx: number; airLevel: number; balls: keyof typeof SOUNDS.balls; pots: keyof typeof SOUNDS.pots; air: keyof typeof SOUNDS.air }
export const SOUND_START: SoundSettings = { fx: 0.8, airLevel: 0.25, balls: 'wood', pots: 'thumb', air: 'sea' }

export class Sound {
  private context: AudioContext | null = null
  private out!: GainNode
  private airOut!: GainNode
  private settings = SOUND_START
  private stopAir = () => {}
  private hiss!: AudioBuffer
  private last = 0

  /** Browsers only allow sound after a click or a key, so this is called from the first one. */
  start() {
    if (this.context) { void this.context.resume(); return }
    const c = this.context = new AudioContext()
    this.out = c.createGain()
    this.airOut = c.createGain()
    this.out.gain.value = this.settings.fx
    this.airOut.gain.value = this.settings.airLevel * 1.6
    const soft = c.createDynamicsCompressor()
    this.out.connect(soft).connect(c.destination)
    this.airOut.connect(soft)
    this.hiss = c.createBuffer(1, c.sampleRate * 4, c.sampleRate)
    const data = this.hiss.getChannelData(0)
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1
    this.playAir()
  }

  set(next: SoundSettings) {
    const { air } = this.settings, c = this.context
    this.settings = { ...next }
    if (!c) return
    this.out.gain.setTargetAtTime(next.fx, c.currentTime, 0.05)
    this.airOut.gain.setTargetAtTime(next.airLevel * 1.6, c.currentTime, 0.05)
    if (air !== next.air) this.playAir()
  }

  private tone(pitch: number, volume: number, length: number, { type = 'sine' as OscillatorType, delay = 0, drop = 1, to = this.out } = {}) {
    const c = this.context
    if (!c || volume < 0.002) return
    const t = c.currentTime + delay, o = c.createOscillator(), g = c.createGain()
    o.type = type
    o.frequency.setValueAtTime(pitch, t)
    if (drop !== 1) o.frequency.exponentialRampToValueAtTime(pitch * drop, t + length)
    g.gain.setValueAtTime(0, t)
    g.gain.linearRampToValueAtTime(volume, t + 0.002)
    g.gain.exponentialRampToValueAtTime(0.0001, t + length)
    o.connect(g).connect(to)
    o.start(t)
    o.stop(t + length)
  }

  private noise(pitch: number, volume: number, length: number, q = 1) {
    const c = this.context
    if (!c || volume < 0.002) return
    const t = c.currentTime, n = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain()
    n.buffer = this.hiss
    f.type = 'bandpass'
    f.frequency.value = pitch
    f.Q.value = q
    g.gain.setValueAtTime(volume, t)
    g.gain.exponentialRampToValueAtTime(0.0001, t + length)
    n.connect(f).connect(g).connect(this.out)
    n.start(t, Math.random() * 3, length)
  }

  /** Noise that never stops, swelling slowly between two loudnesses. */
  private wash(type: BiquadFilterType, pitch: number, low: number, high: number, every: number) {
    const c = this.context!, n = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(), slow = c.createOscillator(), depth = c.createGain()
    n.buffer = this.hiss
    n.loop = true
    f.type = type
    f.frequency.value = pitch
    g.gain.value = (low + high) / 2
    slow.frequency.value = 1 / every
    depth.gain.value = (high - low) / 2
    slow.connect(depth).connect(g.gain)
    n.connect(f).connect(g).connect(this.airOut)
    n.start()
    slow.start()
    return () => { n.stop(); slow.stop() }
  }

  /** A few soft chirps every so often. */
  private birds() {
    const id = setInterval(() => {
      if (Math.random() < 0.6) return
      const pitch = 2300 + Math.random() * 1400
      for (let i = 0, n = 2 + Math.random() * 3; i < n; i++) this.tone(pitch * (1 + Math.random() * 0.12), 0.02, 0.09, { delay: i * 0.13, drop: 1.25, to: this.airOut })
    }, 2500)
    return () => clearInterval(id)
  }

  /** A low held chord that drifts in and out. */
  private hum() {
    const c = this.context!, stops = [130.81, 196, 293.66].map((pitch, i) => {
      const o = c.createOscillator(), g = c.createGain(), slow = c.createOscillator(), depth = c.createGain()
      o.frequency.value = pitch
      g.gain.value = 0.005
      slow.frequency.value = 0.05 + i * 0.017
      depth.gain.value = 0.0035
      slow.connect(depth).connect(g.gain)
      o.connect(g).connect(this.airOut)
      o.start()
      slow.start()
      return () => { o.stop(); slow.stop() }
    })
    return () => stops.forEach(stop => stop())
  }

  private playAir() {
    this.stopAir()
    const { air } = this.settings
    const stops = air === 'sea' ? [this.wash('lowpass', 420, 0.012, 0.044, 11)] : air === 'birds' ? [this.wash('bandpass', 900, 0.006, 0.034, 7), this.birds()] : [this.hum()]
    this.stopAir = () => stops.forEach(stop => stop())
  }

  /** Two balls meeting, brighter when harder. */
  click(v: number) {
    const now = this.context?.currentTime ?? 0
    // A break is a hundred contacts at once; a few of them are enough to hear.
    if (now - this.last < 0.012) return
    this.last = now
    const loud = Math.min(1, v / 4) ** 0.7, bend = 0.94 + Math.random() * 0.12
    if (this.settings.balls === 'resin') {
      this.tone(2350 * bend, 0.2 * loud, 0.022)
      this.tone(4700 * bend, 0.16 * loud, 0.012)
      this.noise(5200, 0.3 * loud, 0.008, 0.6)
      return
    }
    if (this.settings.balls === 'stone') {
      this.tone(760 * bend, 0.32 * loud, 0.05, { drop: 0.8 })
      this.tone(1830 * bend, 0.14 * loud, 0.03, { drop: 0.9 })
      this.noise(1700, 0.16 * loud, 0.02, 1.5)
      return
    }
    this.tone(1250 * bend, 0.3 * loud, 0.07, { drop: 0.85 })
    this.tone(2900 * bend, 0.13 * loud * loud, 0.03)
    this.noise(3200, 0.12 * loud, 0.018, 0.8)
  }

  rail(v: number) {
    const loud = Math.min(1, v / 4)
    this.tone(150, 0.3 * loud, 0.14, { drop: 0.6 })
    this.noise(420, 0.2 * loud, 0.06)
  }

  cue(v: number) {
    const loud = 0.3 + Math.min(0.7, v / 9)
    this.tone(620, 0.26 * loud, 0.06, { drop: 0.7 })
    this.noise(1500, 0.22 * loud, 0.03)
  }

  private pluck(pitch: number, volume = 0.22, delay = 0) {
    if (this.settings.pots === 'bell') {
      for (const [ratio, share, length] of [[2, 0.55, 2.4], [5.51, 0.22, 1.3], [10.8, 0.08, 0.5]]) this.tone(pitch * ratio, volume * share, length, { delay })
      return
    }
    if (this.settings.pots === 'harp') {
      this.tone(pitch, volume * 0.8, 1.1, { delay, type: 'triangle' })
      this.tone(pitch * 2, volume * 0.35, 0.6, { delay, type: 'triangle' })
      this.tone(pitch * 3, volume * 0.15, 0.25, { delay })
      return
    }
    this.tone(pitch, volume, 1.5, { delay })
    this.tone(pitch * 2.005, volume * 0.3, 0.7, { delay })
    this.tone(pitch * 5.4, volume * 0.12, 0.09, { delay })
  }

  /** Each pot in a visit plays the next note up. */
  pot(streak: number) {
    this.tone(120, 0.22, 0.2, { drop: 0.5 })
    if (this.settings.pots === 'plain') { this.noise(300, 0.2, 0.12); return }
    this.pluck(NOTES[Math.min(streak, NOTES.length - 1)], 0.24, 0.07)
    this.pluck(NOTES[Math.min(streak + 2, NOTES.length - 1)], 0.12, 0.16)
  }

  foul() { this.pluck(196, 0.22); this.pluck(155.56, 0.22, 0.16) }
  turn() { this.pluck(392, 0.07); this.pluck(523.25, 0.06, 0.09) }
  tap() { this.tone(880, 0.05, 0.05, { drop: 0.9 }) }
  win() { [0, 2, 3, 5, 7, 9].forEach((n, i) => this.pluck(NOTES[n], 0.2, i * 0.13)) }
  lose() { [5, 4, 2, 0].forEach((n, i) => this.pluck(NOTES[n] / 2, 0.2, i * 0.2)) }
}
