/**
 * GameController: owns the fixed-timestep loop, input handling and the glue
 * between the engine, renderer and audio. Knows nothing about React or wallets.
 */
import { audio } from './audio'
import { SnakeEngine, type DeathCause, type Dir, type Difficulty, type InputEvent } from './engine'
import { Renderer, type Palette } from './renderer'

export type Phase = 'idle' | 'countdown' | 'playing' | 'paused' | 'over'

export interface HudState {
  score: number
  food: number
  level: number
  bonusActive: boolean
  phase: Phase
  countdown: number
}

export interface GameSummary {
  score: number
  foodCollected: number
  level: number
  difficulty: Difficulty
  seed: number
  ticks: number
  inputs: InputEvent[]
  deathCause: DeathCause
  /** Server-issued session id when this run can be verified, else null. */
  sessionId: string | null
  playedMs: number
}

export interface ControllerOptions {
  onHud: (hud: HudState) => void
  onGameOver: (summary: GameSummary) => void
}

const KEY_MAP: Record<string, Dir> = {
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
  w: 'up',
  W: 'up',
  s: 'down',
  S: 'down',
  a: 'left',
  A: 'left',
  d: 'right',
  D: 'right',
}

const SWIPE_PX = 22

export class GameController {
  private renderer: Renderer
  private engine: SnakeEngine
  private phase: Phase = 'idle'
  private raf = 0
  private last = 0
  private acc = 0
  private alpha = 1
  private countdown = 0
  private countdownEnd = 0
  private sessionId: string | null = null
  private playedMs = 0
  private swipe: { x: number; y: number; id: number } | null = null
  private disposed = false
  private ro: ResizeObserver

  constructor(
    private canvas: HTMLCanvasElement,
    private opts: ControllerOptions,
    palette: Palette,
    reducedMotion: boolean,
    difficulty: Difficulty,
  ) {
    this.renderer = new Renderer(canvas)
    this.renderer.palette = palette
    this.renderer.reducedMotion = reducedMotion
    this.engine = new SnakeEngine(1, difficulty)
    this.renderer.resize()
    this.ro = new ResizeObserver(() => this.renderer.resize())
    this.ro.observe(canvas)
    window.addEventListener('keydown', this.onKey)
    window.addEventListener('resize', this.onResize)
    document.addEventListener('visibilitychange', this.onVisibility)
    canvas.addEventListener('pointerdown', this.onPointerDown)
    canvas.addEventListener('pointermove', this.onPointerMove)
    canvas.addEventListener('pointerup', this.onPointerUp)
    canvas.addEventListener('pointercancel', this.onPointerUp)
    this.raf = requestAnimationFrame(this.frame)
    this.emit()
  }

  // ---- public API --------------------------------------------------------

  get currentPhase(): Phase {
    return this.phase
  }

  setPalette(p: Palette): void {
    this.renderer.setPalette(p)
  }

  setReducedMotion(v: boolean): void {
    this.renderer.reducedMotion = v
  }

  /** Begin a fresh run: 3-2-1 countdown, then play. */
  begin(difficulty: Difficulty, seed: number, sessionId: string | null): void {
    this.engine = new SnakeEngine(seed, difficulty)
    this.sessionId = sessionId
    this.renderer.reset()
    this.playedMs = 0
    this.acc = 0
    this.alpha = 1
    this.phase = 'countdown'
    this.countdown = 3
    this.countdownEnd = performance.now() + 1000
    audio.play('beep')
    this.emit()
  }

  pause(): void {
    if (this.phase !== 'playing') return
    this.phase = 'paused'
    this.emit()
  }

  resume(): void {
    if (this.phase !== 'paused') return
    this.last = performance.now()
    this.phase = 'countdown'
    this.countdown = 2
    this.countdownEnd = performance.now() + 700
    this.emit()
  }

  togglePause(): void {
    if (this.phase === 'playing') this.pause()
    else if (this.phase === 'paused') this.resume()
  }

  input(dir: Dir): void {
    if (this.phase !== 'playing' && this.phase !== 'countdown') return
    this.engine.input(dir)
  }

  destroy(): void {
    this.disposed = true
    cancelAnimationFrame(this.raf)
    this.ro.disconnect()
    window.removeEventListener('keydown', this.onKey)
    window.removeEventListener('resize', this.onResize)
    document.removeEventListener('visibilitychange', this.onVisibility)
    this.canvas.removeEventListener('pointerdown', this.onPointerDown)
    this.canvas.removeEventListener('pointermove', this.onPointerMove)
    this.canvas.removeEventListener('pointerup', this.onPointerUp)
    this.canvas.removeEventListener('pointercancel', this.onPointerUp)
  }

  // ---- internals ---------------------------------------------------------

  private emit(): void {
    this.opts.onHud({
      score: this.engine.score,
      food: this.engine.foodCollected,
      level: this.engine.level,
      bonusActive: this.engine.bonus !== null,
      phase: this.phase,
      countdown: this.countdown,
    })
  }

  private onResize = (): void => this.renderer.resize()

  private onVisibility = (): void => {
    if (document.hidden) this.pause()
  }

  private onKey = (e: KeyboardEvent): void => {
    if (e.target instanceof HTMLElement && /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return
    const dir = KEY_MAP[e.key]
    if (dir) {
      e.preventDefault()
      this.input(dir)
      return
    }
    if (e.key === ' ' || e.key === 'p' || e.key === 'P' || e.key === 'Escape') {
      if (this.phase === 'playing' || this.phase === 'paused') {
        e.preventDefault()
        this.togglePause()
      }
    }
  }

  private onPointerDown = (e: PointerEvent): void => {
    this.swipe = { x: e.clientX, y: e.clientY, id: e.pointerId }
  }

  private onPointerMove = (e: PointerEvent): void => {
    const s = this.swipe
    if (!s || s.id !== e.pointerId) return
    const dx = e.clientX - s.x
    const dy = e.clientY - s.y
    if (Math.max(Math.abs(dx), Math.abs(dy)) < SWIPE_PX) return
    this.input(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up')
    this.swipe = { x: e.clientX, y: e.clientY, id: e.pointerId }
  }

  private onPointerUp = (): void => {
    this.swipe = null
  }

  private frame = (now: number): void => {
    if (this.disposed) return
    const dt = Math.min(now - (this.last || now), 100)
    this.last = now

    if (this.phase === 'countdown' && now >= this.countdownEnd) {
      this.countdown -= 1
      if (this.countdown <= 0) {
        this.phase = 'playing'
        this.acc = 0
        audio.play('go')
        this.emit()
      } else {
        audio.play('beep')
        this.countdownEnd = now + (this.engine.tick === 0 ? 1000 : 700)
        this.emit()
      }
    }

    if (this.phase === 'playing') {
      this.playedMs += dt
      this.acc += dt
      let guard = 0
      while (this.acc >= this.engine.tickMs && this.engine.alive && guard++ < 6) {
        this.acc -= this.engine.tickMs
        this.handle(this.engine.step(), now)
      }
      this.alpha = this.engine.alive ? this.acc / this.engine.tickMs : 1
    }

    this.renderer.draw(this.engine, this.alpha, now, dt, this.phase !== 'playing')
    this.raf = requestAnimationFrame(this.frame)
  }

  private handle(res: ReturnType<SnakeEngine['step']>, now: number): void {
    let dirty = false
    const pal = this.renderer.palette
    if (res.ate) {
      const { kind, points, x, y } = res.ate
      const color = kind === 'normal' ? pal.normal : kind === 'rare' ? pal.rare : pal.bonus
      this.renderer.burst(x, y, color, kind === 'bonus' ? 26 : kind === 'rare' ? 18 : 12, kind === 'bonus' ? 1.5 : 1)
      this.renderer.floatText(x, y, `+${points}`, color)
      this.renderer.startGrowPulse(now)
      audio.play(kind === 'normal' ? 'eat' : kind)
      dirty = true
    }
    if (res.leveledUp) {
      audio.play('level')
      this.renderer.shake(now, 220, 3)
    }
    if (res.bonusSpawned || res.bonusExpired) dirty = true
    if (res.died) {
      this.phase = 'over'
      audio.play('gameover')
      this.renderer.explodeSnake(now, this.engine.snake)
      const summary: GameSummary = {
        score: this.engine.score,
        foodCollected: this.engine.foodCollected,
        level: this.engine.level,
        difficulty: this.engine.difficulty,
        seed: this.engine.seed,
        ticks: this.engine.tick,
        inputs: this.engine.inputs.slice(),
        deathCause: res.died,
        sessionId: this.sessionId,
        playedMs: this.playedMs,
      }
      this.emit()
      window.setTimeout(() => {
        if (!this.disposed) this.opts.onGameOver(summary)
      }, 1000)
      return
    }
    if (dirty || res.leveledUp) this.emit()
  }
}

