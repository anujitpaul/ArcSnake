/**
 * Synthesised arcade audio (WebAudio). No audio files: every effect and the
 * background loop are generated, so there is nothing to download or license.
 */

export type Sfx = 'eat' | 'rare' | 'bonus' | 'level' | 'gameover' | 'click' | 'beep' | 'go' | 'achievement'

const midi = (n: number): number => 440 * Math.pow(2, (n - 69) / 12)

// A minor loop: [bass note, arpeggio notes...] per bar (MIDI numbers).
const BARS: number[][] = [
  [45, 57, 60, 64, 60],
  [41, 57, 60, 65, 60],
  [48, 55, 60, 64, 60],
  [43, 55, 59, 62, 59],
]
const STEP_SECONDS = 60 / 112 / 2 // eighth notes at 112 bpm

export class AudioEngine {
  private ctx: AudioContext | null = null
  private master: GainNode | null = null
  private musicBus: GainNode | null = null
  private sfxBus: GainNode | null = null
  private timer: number | null = null
  private nextTime = 0
  private step = 0
  musicOn = true
  sfxOn = true
  volume = 0.7

  /** Must be called from a user gesture at least once (browser autoplay rules). */
  unlock(): void {
    if (!this.ctx) {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      if (!Ctor) return
      this.ctx = new Ctor()
      this.master = this.ctx.createGain()
      this.musicBus = this.ctx.createGain()
      this.sfxBus = this.ctx.createGain()
      this.musicBus.gain.value = 0.16
      this.sfxBus.gain.value = 0.5
      this.musicBus.connect(this.master)
      this.sfxBus.connect(this.master)
      this.master.connect(this.ctx.destination)
      this.applyVolume()
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume()
  }

  setVolume(v: number): void {
    this.volume = Math.min(1, Math.max(0, v))
    this.applyVolume()
  }

  private applyVolume(): void {
    if (this.master) this.master.gain.value = this.volume
  }

  setMusic(on: boolean): void {
    this.musicOn = on
    if (!on) this.stopMusic()
  }

  setSfx(on: boolean): void {
    this.sfxOn = on
  }

  private tone(
    freq: number,
    start: number,
    dur: number,
    type: OscillatorType,
    gain: number,
    bus: GainNode,
    glideTo?: number,
  ): void {
    if (!this.ctx) return
    const osc = this.ctx.createOscillator()
    const g = this.ctx.createGain()
    osc.type = type
    osc.frequency.setValueAtTime(freq, start)
    if (glideTo) osc.frequency.exponentialRampToValueAtTime(glideTo, start + dur)
    g.gain.setValueAtTime(0.0001, start)
    g.gain.exponentialRampToValueAtTime(gain, start + 0.01)
    g.gain.exponentialRampToValueAtTime(0.0001, start + dur)
    osc.connect(g)
    g.connect(bus)
    osc.start(start)
    osc.stop(start + dur + 0.05)
  }

  play(name: Sfx): void {
    if (!this.sfxOn || !this.ctx || !this.sfxBus) return
    const t = this.ctx.currentTime
    const bus = this.sfxBus
    switch (name) {
      case 'eat':
        this.tone(660, t, 0.09, 'square', 0.5, bus, 990)
        break
      case 'rare':
        this.tone(784, t, 0.09, 'triangle', 0.7, bus)
        this.tone(1175, t + 0.07, 0.14, 'triangle', 0.7, bus)
        break
      case 'bonus':
        ;[784, 988, 1175, 1568].forEach((f, i) => this.tone(f, t + i * 0.06, 0.16, 'square', 0.4, bus))
        break
      case 'level':
        ;[523, 659, 784, 1047].forEach((f, i) => this.tone(f, t + i * 0.08, 0.18, 'triangle', 0.7, bus))
        break
      case 'achievement':
        ;[659, 784, 988, 1319].forEach((f, i) => this.tone(f, t + i * 0.09, 0.22, 'sine', 0.8, bus))
        break
      case 'gameover':
        this.tone(330, t, 0.7, 'sawtooth', 0.5, bus, 55)
        this.tone(220, t + 0.1, 0.8, 'square', 0.3, bus, 40)
        break
      case 'click':
        this.tone(880, t, 0.04, 'square', 0.25, bus)
        break
      case 'beep':
        this.tone(440, t, 0.12, 'sine', 0.7, bus)
        break
      case 'go':
        this.tone(880, t, 0.28, 'sine', 0.8, bus)
        break
    }
  }

  startMusic(): void {
    if (!this.musicOn || !this.ctx || this.timer !== null) return
    this.nextTime = this.ctx.currentTime + 0.05
    this.step = 0
    this.timer = window.setInterval(() => this.schedule(), 80)
  }

  stopMusic(): void {
    if (this.timer !== null) {
      window.clearInterval(this.timer)
      this.timer = null
    }
  }

  private schedule(): void {
    if (!this.ctx || !this.musicBus) return
    while (this.nextTime < this.ctx.currentTime + 0.25) {
      const bar = BARS[Math.floor(this.step / 8) % BARS.length]
      const i = this.step % 8
      if (i % 4 === 0) this.tone(midi(bar[0] - 12), this.nextTime, STEP_SECONDS * 3.6, 'sawtooth', 0.55, this.musicBus)
      const arp = bar[1 + (i % 4)]
      this.tone(midi(arp + (i >= 4 ? 12 : 0)), this.nextTime, STEP_SECONDS * 0.9, 'triangle', 0.4, this.musicBus)
      if (i === 0 || i === 4) this.tone(60, this.nextTime, 0.12, 'sine', 0.9, this.musicBus, 38)
      this.nextTime += STEP_SECONDS
      this.step += 1
    }
  }
}

export const audio = new AudioEngine()
