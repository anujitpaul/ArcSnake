/**
 * Canvas renderer for ARC SNAKE ARENA.
 * Draws the arena from engine state and interpolates movement between ticks.
 * No shadowBlur in the hot path: glow is done with layered translucent strokes,
 * which keeps mid-range Android devices at 60fps.
 */
import { BONUS_LIFETIME_TICKS, GRID, type Cell, type Dir, type Food, type SnakeEngine } from './engine'

export interface Palette {
  bg0: string
  bg1: string
  grid: string
  gridPulse: string
  snakeHead: string
  snakeBody: string
  snakeTail: string
  normal: string
  rare: string
  bonus: string
  obstacle: string
  text: string
  danger: string
}

export const DARK_PALETTE: Palette = {
  bg0: '#070b1a',
  bg1: '#0d1230',
  grid: 'rgba(95,190,255,0.10)',
  gridPulse: 'rgba(175,143,244,0.35)',
  snakeHead: '#7ef1b3',
  snakeBody: '#3be58f',
  snakeTail: '#2a7bff',
  normal: '#5fbeff',
  rare: '#af8ff4',
  bonus: '#ffd166',
  obstacle: '#ff4f81',
  text: '#e8f0ff',
  danger: '#ff4f81',
}

export const LIGHT_PALETTE: Palette = {
  bg0: '#f2f5ff',
  bg1: '#e4eaff',
  grid: 'rgba(52,80,170,0.12)',
  gridPulse: 'rgba(122,82,230,0.28)',
  snakeHead: '#0fa968',
  snakeBody: '#12b873',
  snakeTail: '#2f6bff',
  normal: '#1d7fe0',
  rare: '#7a4be0',
  bonus: '#e69a00',
  obstacle: '#d62f62',
  text: '#10204a',
  danger: '#d62f62',
}

interface Particle {
  x: number
  y: number
  vx: number
  vy: number
  life: number
  max: number
  size: number
  color: string
}

interface Floater {
  x: number
  y: number
  text: string
  life: number
  color: string
}

const DIR_ANGLE: Record<Dir, number> = { right: 0, down: Math.PI / 2, left: Math.PI, up: -Math.PI / 2 }

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t

function mixColor(a: string, b: string, t: number): string {
  const pa = parseInt(a.slice(1), 16)
  const pb = parseInt(b.slice(1), 16)
  const r = Math.round(lerp((pa >> 16) & 255, (pb >> 16) & 255, t))
  const g = Math.round(lerp((pa >> 8) & 255, (pb >> 8) & 255, t))
  const bl = Math.round(lerp(pa & 255, pb & 255, t))
  return `rgb(${r},${g},${bl})`
}

export class Renderer {
  private ctx: CanvasRenderingContext2D
  private size = 0
  private cell = 0
  private particles: Particle[] = []
  private floaters: Floater[] = []
  private shakeUntil = 0
  private shakeMag = 0
  private growStart = -10_000
  private deathStart = -1
  private deathCells: Cell[] = []
  palette: Palette = DARK_PALETTE
  reducedMotion = false
  private bg: HTMLCanvasElement | null = null

  constructor(private canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext('2d', { alpha: false })
    if (!ctx) throw new Error('Canvas 2D is not available in this browser')
    this.ctx = ctx
  }

  /** Resize backing store to the element's CSS size (DPR capped for mobile). */
  resize(): void {
    const rect = this.canvas.getBoundingClientRect()
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    const cssSize = Math.max(120, Math.floor(Math.min(rect.width, rect.height || rect.width)))
    const px = Math.floor(cssSize * dpr)
    if (this.canvas.width !== px || this.canvas.height !== px) {
      this.canvas.width = px
      this.canvas.height = px
    }
    this.size = px
    this.cell = px / GRID
    this.bg = null
  }

  setPalette(p: Palette): void {
    this.palette = p
    this.bg = null
  }

  reset(): void {
    this.particles = []
    this.floaters = []
    this.deathStart = -1
    this.deathCells = []
    this.shakeUntil = 0
    this.growStart = -10_000
  }

  // ---- effects -----------------------------------------------------------

  burst(cx: number, cy: number, color: string, count: number, power = 1): void {
    if (this.reducedMotion) count = Math.ceil(count / 3)
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2
      const s = (0.6 + Math.random() * 2.2) * power
      this.particles.push({
        x: (cx + 0.5) * this.cell,
        y: (cy + 0.5) * this.cell,
        vx: Math.cos(a) * s,
        vy: Math.sin(a) * s,
        life: 1,
        max: 520 + Math.random() * 420,
        size: (0.08 + Math.random() * 0.16) * this.cell,
        color,
      })
    }
  }

  floatText(cx: number, cy: number, text: string, color: string): void {
    this.floaters.push({ x: (cx + 0.5) * this.cell, y: (cy + 0.5) * this.cell, text, life: 1, color })
  }

  startGrowPulse(now: number): void {
    this.growStart = now
  }

  shake(now: number, ms: number, mag: number): void {
    if (this.reducedMotion) return
    this.shakeUntil = now + ms
    this.shakeMag = mag
  }

  explodeSnake(now: number, snake: Cell[]): void {
    this.deathStart = now
    this.deathCells = snake.map((c) => ({ ...c }))
    snake.forEach((c, i) => {
      if (i % 2 === 0) this.burst(c.x, c.y, i === 0 ? this.palette.snakeHead : this.palette.snakeBody, 3, 1.4)
    })
    this.shake(now, 450, this.cell * 0.28)
  }

  // ---- frame -------------------------------------------------------------

  private bgLayer(): HTMLCanvasElement {
    if (this.bg) return this.bg
    const c = document.createElement('canvas')
    c.width = this.size
    c.height = this.size
    const g = c.getContext('2d')
    if (g) {
      const grd = g.createRadialGradient(this.size / 2, this.size / 2, this.size * 0.1, this.size / 2, this.size / 2, this.size * 0.75)
      grd.addColorStop(0, this.palette.bg1)
      grd.addColorStop(1, this.palette.bg0)
      g.fillStyle = grd
      g.fillRect(0, 0, this.size, this.size)
      g.strokeStyle = this.palette.grid
      g.lineWidth = Math.max(1, this.size / 600)
      g.beginPath()
      for (let i = 0; i <= GRID; i++) {
        const p = i * this.cell
        g.moveTo(p, 0)
        g.lineTo(p, this.size)
        g.moveTo(0, p)
        g.lineTo(this.size, p)
      }
      g.stroke()
    }
    this.bg = c
    return c
  }

  draw(engine: SnakeEngine, alpha: number, now: number, dt: number, paused: boolean): void {
    const { ctx, size } = this
    if (size === 0) return
    const t = alpha < 0 ? 0 : alpha > 1 ? 1 : alpha

    ctx.save()
    if (now < this.shakeUntil) {
      const m = this.shakeMag * ((this.shakeUntil - now) / 450)
      ctx.translate((Math.random() - 0.5) * m, (Math.random() - 0.5) * m)
    }
    ctx.drawImage(this.bgLayer(), 0, 0)
    this.drawGridPulse(now)
    this.drawBorder(now)

    for (const o of engine.obstacles) this.drawObstacle(o, now)
    this.drawFood(engine.food, now, engine.tick)
    if (engine.bonus) this.drawFood(engine.bonus, now, engine.tick)

    if (engine.alive || this.deathStart < 0) {
      this.drawSnake(engine, paused ? 1 : t, now)
    } else {
      this.drawDyingSnake(now)
    }

    this.drawParticles(dt)
    ctx.restore()
  }

  private drawGridPulse(now: number): void {
    if (this.reducedMotion) return
    const { ctx, cell, size } = this
    const sweep = ((now / 2600) % 1) * (size + cell * 6) - cell * 3
    ctx.save()
    ctx.strokeStyle = this.palette.gridPulse
    ctx.lineWidth = Math.max(1, size / 420)
    ctx.beginPath()
    for (let i = 0; i <= GRID; i++) {
      const p = i * cell
      const d = Math.abs(p - sweep)
      if (d < cell * 3) {
        ctx.globalAlpha = 1 - d / (cell * 3)
        ctx.moveTo(p, 0)
        ctx.lineTo(p, size)
      }
      const d2 = Math.abs(p - (size - sweep))
      if (d2 < cell * 3) {
        ctx.globalAlpha = 1 - d2 / (cell * 3)
        ctx.moveTo(0, p)
        ctx.lineTo(size, p)
      }
    }
    ctx.stroke()
    ctx.restore()
  }

  private drawBorder(now: number): void {
    const { ctx, size } = this
    const pulse = this.reducedMotion ? 0.7 : 0.55 + 0.25 * Math.sin(now / 520)
    ctx.save()
    ctx.lineWidth = Math.max(2, size / 150)
    ctx.strokeStyle = this.palette.normal
    ctx.globalAlpha = 0.18 * pulse
    ctx.strokeRect(0, 0, size, size)
    ctx.lineWidth = Math.max(1, size / 300)
    ctx.globalAlpha = pulse
    ctx.strokeStyle = this.palette.rare
    ctx.strokeRect(ctx.lineWidth / 2, ctx.lineWidth / 2, size - ctx.lineWidth, size - ctx.lineWidth)
    ctx.restore()
  }

  private drawObstacle(o: Cell, now: number): void {
    const { ctx, cell } = this
    const x = o.x * cell
    const y = o.y * cell
    const pulse = this.reducedMotion ? 0.8 : 0.7 + 0.3 * Math.sin(now / 300 + o.x + o.y)
    ctx.save()
    ctx.globalAlpha = 0.25 * pulse
    ctx.fillStyle = this.palette.obstacle
    ctx.fillRect(x - cell * 0.1, y - cell * 0.1, cell * 1.2, cell * 1.2)
    ctx.globalAlpha = 1
    ctx.fillStyle = this.palette.bg0
    ctx.fillRect(x + cell * 0.08, y + cell * 0.08, cell * 0.84, cell * 0.84)
    ctx.strokeStyle = this.palette.obstacle
    ctx.lineWidth = Math.max(1.5, cell * 0.08)
    ctx.strokeRect(x + cell * 0.12, y + cell * 0.12, cell * 0.76, cell * 0.76)
    ctx.beginPath()
    ctx.moveTo(x + cell * 0.28, y + cell * 0.28)
    ctx.lineTo(x + cell * 0.72, y + cell * 0.72)
    ctx.moveTo(x + cell * 0.72, y + cell * 0.28)
    ctx.lineTo(x + cell * 0.28, y + cell * 0.72)
    ctx.stroke()
    ctx.restore()
  }

  private drawFood(f: Food, now: number, tick: number): void {
    const { ctx, cell } = this
    const cx = (f.x + 0.5) * cell
    const cy = (f.y + 0.5) * cell
    const bob = this.reducedMotion ? 1 : 1 + 0.08 * Math.sin(now / 180 + f.x)
    ctx.save()
    ctx.translate(cx, cy)
    if (f.kind === 'normal') {
      this.glowDisc(0, 0, cell * 0.62 * bob, this.palette.normal)
      ctx.fillStyle = this.palette.normal
      ctx.beginPath()
      ctx.arc(0, 0, cell * 0.26 * bob, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = 'rgba(255,255,255,0.8)'
      ctx.beginPath()
      ctx.arc(-cell * 0.08, -cell * 0.08, cell * 0.08, 0, Math.PI * 2)
      ctx.fill()
    } else if (f.kind === 'rare') {
      this.glowDisc(0, 0, cell * 0.72 * bob, this.palette.rare)
      ctx.rotate(this.reducedMotion ? 0 : now / 900)
      ctx.fillStyle = this.palette.rare
      ctx.beginPath()
      const r = cell * 0.34 * bob
      for (let i = 0; i < 4; i++) {
        const a = (i * Math.PI) / 2
        ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r)
        ctx.lineTo(Math.cos(a + Math.PI / 4) * r * 0.45, Math.sin(a + Math.PI / 4) * r * 0.45)
      }
      ctx.closePath()
      ctx.fill()
      ctx.strokeStyle = 'rgba(255,255,255,0.7)'
      ctx.lineWidth = Math.max(1, cell * 0.04)
      ctx.stroke()
    } else {
      this.glowDisc(0, 0, cell * 0.85 * bob, this.palette.bonus)
      // countdown ring
      const frac = Math.max(0, f.ttl) / BONUS_LIFETIME_TICKS
      ctx.strokeStyle = this.palette.bonus
      ctx.lineWidth = Math.max(2, cell * 0.09)
      ctx.globalAlpha = f.ttl < 14 && Math.floor(now / 140) % 2 === 0 ? 0.35 : 1
      ctx.beginPath()
      ctx.arc(0, 0, cell * 0.46, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * frac)
      ctx.stroke()
      ctx.rotate(this.reducedMotion ? 0 : -now / 700)
      ctx.fillStyle = this.palette.bonus
      ctx.beginPath()
      const R = cell * 0.3 * bob
      for (let i = 0; i < 10; i++) {
        const rr = i % 2 === 0 ? R : R * 0.45
        const a = (i * Math.PI) / 5 - Math.PI / 2
        ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr)
      }
      ctx.closePath()
      ctx.fill()
    }
    ctx.restore()
    void tick
  }

  private glowDisc(x: number, y: number, r: number, color: string): void {
    const { ctx } = this
    const g = ctx.createRadialGradient(x, y, 0, x, y, r)
    g.addColorStop(0, color)
    g.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.save()
    ctx.globalAlpha = 0.55
    ctx.fillStyle = g
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.fill()
    ctx.restore()
  }

  private segPos(engine: SnakeEngine, i: number, t: number): { x: number; y: number } {
    const cur = engine.snake[i]
    const prev = engine.prevSnake[i] ?? cur
    return { x: (lerp(prev.x, cur.x, t) + 0.5) * this.cell, y: (lerp(prev.y, cur.y, t) + 0.5) * this.cell }
  }

  private drawSnake(engine: SnakeEngine, t: number, now: number): void {
    const { ctx, cell, palette } = this
    const n = engine.snake.length
    const pts = Array.from({ length: n }, (_, i) => this.segPos(engine, i, t))
    const wave = (now - this.growStart) / 55

    // outer glow pass
    ctx.save()
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.globalAlpha = 0.16
    ctx.strokeStyle = palette.snakeBody
    ctx.lineWidth = cell * 1.05
    ctx.beginPath()
    pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)))
    ctx.stroke()
    ctx.restore()

    // body segments, tail to head so head overlaps
    ctx.save()
    ctx.lineCap = 'round'
    for (let i = n - 1; i >= 1; i--) {
      const k = n > 1 ? i / (n - 1) : 0
      const bulge = Math.max(0, 1 - Math.abs(i - wave) / 2.2) * 0.32
      const w = cell * (0.74 - 0.2 * k + bulge)
      ctx.strokeStyle = mixColor(palette.snakeBody, palette.snakeTail, k)
      ctx.lineWidth = w
      ctx.beginPath()
      ctx.moveTo(pts[i].x, pts[i].y)
      ctx.lineTo(pts[i - 1].x, pts[i - 1].y)
      ctx.stroke()
      // inner highlight
      ctx.strokeStyle = 'rgba(255,255,255,0.22)'
      ctx.lineWidth = w * 0.28
      ctx.beginPath()
      ctx.moveTo(pts[i].x, pts[i].y - w * 0.12)
      ctx.lineTo(pts[i - 1].x, pts[i - 1].y - w * 0.12)
      ctx.stroke()
    }
    ctx.restore()

    this.drawHead(engine, pts[0], now)
  }

  private drawHead(engine: SnakeEngine, p: { x: number; y: number }, now: number): void {
    const { ctx, cell, palette } = this
    const ang = DIR_ANGLE[engine.dir]
    ctx.save()
    ctx.translate(p.x, p.y)
    ctx.rotate(ang)
    this.glowDisc(0, 0, cell * 0.95, palette.snakeHead)
    ctx.fillStyle = palette.snakeHead
    ctx.beginPath()
    ctx.ellipse(cell * 0.04, 0, cell * 0.46, cell * 0.4, 0, 0, Math.PI * 2)
    ctx.fill()
    // eyes track the food
    const fx = (engine.food.x + 0.5) * cell - p.x
    const fy = (engine.food.y + 0.5) * cell - p.y
    const la = Math.atan2(fy, fx) - ang
    const blink = !this.reducedMotion && Math.floor(now / 100) % 38 === 0
    for (const side of [-1, 1]) {
      const ex = cell * 0.14
      const ey = side * cell * 0.2
      ctx.fillStyle = '#ffffff'
      ctx.beginPath()
      ctx.ellipse(ex, ey, cell * 0.12, blink ? cell * 0.02 : cell * 0.14, 0, 0, Math.PI * 2)
      ctx.fill()
      if (!blink) {
        ctx.fillStyle = '#0a0f24'
        ctx.beginPath()
        ctx.arc(ex + Math.cos(la) * cell * 0.05, ey + Math.sin(la) * cell * 0.05, cell * 0.065, 0, Math.PI * 2)
        ctx.fill()
      }
    }
    ctx.restore()
  }

  private drawDyingSnake(now: number): void {
    const { ctx, cell, palette } = this
    const k = Math.min(1, (now - this.deathStart) / 700)
    ctx.save()
    ctx.globalAlpha = 1 - k
    this.deathCells.forEach((c, i) => {
      const flash = Math.floor((now - this.deathStart) / 70) % 2 === 0
      ctx.fillStyle = flash ? '#ffffff' : i === 0 ? palette.danger : palette.snakeBody
      const s = cell * (0.7 * (1 - k * 0.6))
      ctx.fillRect((c.x + 0.5) * cell - s / 2, (c.y + 0.5) * cell - s / 2, s, s)
    })
    ctx.restore()
  }

  private drawParticles(dt: number): void {
    const { ctx } = this
    const step = dt / 16.67
    ctx.save()
    this.particles = this.particles.filter((p) => p.life > 0)
    for (const p of this.particles) {
      p.x += p.vx * step * (this.cell / 22)
      p.y += p.vy * step * (this.cell / 22)
      p.vx *= 0.97
      p.vy *= 0.97
      p.life -= dt / p.max
      ctx.globalAlpha = Math.max(0, p.life)
      ctx.fillStyle = p.color
      ctx.beginPath()
      ctx.arc(p.x, p.y, p.size * Math.max(0.2, p.life), 0, Math.PI * 2)
      ctx.fill()
    }
    this.floaters = this.floaters.filter((f) => f.life > 0)
    ctx.font = `700 ${Math.round(this.cell * 0.7)}px "JetBrains Mono", monospace`
    ctx.textAlign = 'center'
    for (const f of this.floaters) {
      f.life -= dt / 800
      f.y -= dt * 0.03 * (this.cell / 22)
      ctx.globalAlpha = Math.max(0, f.life)
      ctx.fillStyle = f.color
      ctx.fillText(f.text, f.x, f.y)
    }
    ctx.restore()
  }
}
