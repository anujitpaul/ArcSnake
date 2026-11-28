/**
 * ARC SNAKE ARENA - deterministic game engine.
 *
 * Pure TypeScript, no DOM, no wallet code. The browser and the score
 * verification server run this exact file: the server replays a recorded
 * input log against a server-issued seed and only signs what the replay yields.
 */

export type Difficulty = 'easy' | 'medium' | 'hard'
export type Dir = 'up' | 'right' | 'down' | 'left'
export type FoodKind = 'normal' | 'rare' | 'bonus'
export type DeathCause = 'wall' | 'self' | 'obstacle' | 'full'

export interface Cell {
  x: number
  y: number
}

export interface Food extends Cell {
  kind: FoodKind
  /** Remaining ticks before expiry; -1 means it never expires. */
  ttl: number
  /** Total lifetime in ticks (for rendering countdown rings). */
  life: number
}

/** Serialised input event: [tick, directionIndex]. */
export type InputEvent = [number, number]

export interface StepResult {
  ate?: { kind: FoodKind; points: number; x: number; y: number }
  leveledUp?: boolean
  bonusSpawned?: boolean
  bonusExpired?: boolean
  died?: DeathCause
}

export const GRID = 24
export const DIRS: Dir[] = ['up', 'right', 'down', 'left']
export const DIFFICULTIES: Difficulty[] = ['easy', 'medium', 'hard']
export const DIFFICULTY_INDEX: Record<Difficulty, number> = { easy: 0, medium: 1, hard: 2 }
export const FOOD_PER_LEVEL = 5
export const FOOD_BASE_POINTS: Record<FoodKind, number> = { normal: 10, rare: 25, bonus: 50 }
export const BONUS_LIFETIME_TICKS = 50
export const BONUS_EVERY = 7
export const MAX_REPLAY_TICKS = 150_000

interface DifficultyConfig {
  baseMs: number
  stepMs: number
  minMs: number
  multiplier: number
  obstacleStartLevel: number
  obstaclesPerLevel: number
  obstacleCap: number
}

export const DIFFICULTY_CONFIG: Record<Difficulty, DifficultyConfig> = {
  easy: { baseMs: 150, stepMs: 6, minMs: 85, multiplier: 1, obstacleStartLevel: 6, obstaclesPerLevel: 1, obstacleCap: 6 },
  medium: { baseMs: 125, stepMs: 6, minMs: 65, multiplier: 1.5, obstacleStartLevel: 4, obstaclesPerLevel: 2, obstacleCap: 10 },
  hard: { baseMs: 100, stepMs: 5, minMs: 50, multiplier: 2, obstacleStartLevel: 2, obstaclesPerLevel: 3, obstacleCap: 16 },
}

const VECTORS: Record<Dir, Cell> = {
  up: { x: 0, y: -1 },
  right: { x: 1, y: 0 },
  down: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
}

const OPPOSITE: Record<Dir, Dir> = { up: 'down', down: 'up', left: 'right', right: 'left' }

export const levelForFood = (food: number): number => 1 + Math.floor(food / FOOD_PER_LEVEL)

export const tickMsFor = (difficulty: Difficulty, level: number): number => {
  const cfg = DIFFICULTY_CONFIG[difficulty]
  return Math.max(cfg.minMs, cfg.baseMs - (level - 1) * cfg.stepMs)
}

/** mulberry32: small, fast, fully deterministic 32-bit PRNG. */
export function createRng(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export class SnakeEngine {
  readonly difficulty: Difficulty
  readonly seed: number
  private readonly rng: () => number

  snake: Cell[] = []
  prevSnake: Cell[] = []
  dir: Dir = 'right'
  private queue: Dir[] = []
  food: Food
  bonus: Food | null = null
  obstacles: Cell[] = []

  tick = 0
  score = 0
  foodCollected = 0
  level = 1
  alive = true
  deathCause: DeathCause | null = null
  /** Simulated play time: sum of tick intervals, used for anti-speedrun checks. */
  elapsedMs = 0
  readonly inputs: InputEvent[] = []

  private pendingGrowth = 0
  private regularEaten = 0

  constructor(seed: number, difficulty: Difficulty) {
    this.seed = seed >>> 0
    this.difficulty = difficulty
    this.rng = createRng(this.seed)
    const mid = Math.floor(GRID / 2)
    this.snake = [
      { x: mid, y: mid },
      { x: mid - 1, y: mid },
      { x: mid - 2, y: mid },
    ]
    this.prevSnake = this.snake.map((c) => ({ ...c }))
    this.food = this.spawnFood('normal')
  }

  get tickMs(): number {
    return tickMsFor(this.difficulty, this.level)
  }

  /** Direction the snake will be heading once the queue is drained. */
  private lastQueuedDir(): Dir {
    return this.queue.length > 0 ? this.queue[this.queue.length - 1] : this.dir
  }

  /** Queue a direction change. Always logged so the server can replay it. */
  input(dir: Dir): void {
    if (!this.alive) return
    this.inputs.push([this.tick, DIRS.indexOf(dir)])
    const last = this.lastQueuedDir()
    if (dir === last || dir === OPPOSITE[last]) return
    if (this.queue.length >= 2) return
    this.queue.push(dir)
  }

  private isOccupied(x: number, y: number): boolean {
    if (this.snake.some((c) => c.x === x && c.y === y)) return true
    if (this.obstacles.some((c) => c.x === x && c.y === y)) return true
    if (this.food && this.food.x === x && this.food.y === y) return true
    if (this.bonus && this.bonus.x === x && this.bonus.y === y) return true
    return false
  }

  private freeCells(filter?: (x: number, y: number) => boolean): Cell[] {
    const cells: Cell[] = []
    for (let y = 0; y < GRID; y++) {
      for (let x = 0; x < GRID; x++) {
        if (this.isOccupied(x, y)) continue
        if (filter && !filter(x, y)) continue
        cells.push({ x, y })
      }
    }
    return cells
  }

  private spawnFood(kind: FoodKind): Food {
    const cells = this.freeCells()
    const pick = cells[Math.floor(this.rng() * cells.length)] ?? { x: 0, y: 0 }
    const life = kind === 'bonus' ? BONUS_LIFETIME_TICKS : -1
    return { x: pick.x, y: pick.y, kind, ttl: life, life }
  }

  private addObstacles(count: number): void {
    const head = this.snake[0]
    const dv = VECTORS[this.dir]
    for (let n = 0; n < count; n++) {
      const cells = this.freeCells((x, y) => {
        const dist = Math.abs(x - head.x) + Math.abs(y - head.y)
        if (dist <= 4) return false
        // keep the lane directly ahead of the head clear
        const ahead = (x - head.x) * dv.x + (y - head.y) * dv.y
        const lateral = Math.abs((x - head.x) * dv.y) + Math.abs((y - head.y) * dv.x)
        if (lateral <= 1 && ahead > 0 && ahead <= 8) return false
        return true
      })
      if (cells.length === 0) return
      const pick = cells[Math.floor(this.rng() * cells.length)]
      this.obstacles.push(pick)
    }
  }

  private pointsFor(kind: FoodKind): number {
    return Math.round(FOOD_BASE_POINTS[kind] * DIFFICULTY_CONFIG[this.difficulty].multiplier)
  }

  /** Advance the simulation by exactly one tick. */
  step(): StepResult {
    const result: StepResult = {}
    if (!this.alive) return result

    this.elapsedMs += this.tickMs
    const next = this.queue.shift()
    if (next) this.dir = next
    const v = VECTORS[this.dir]
    const head = this.snake[0]
    const nx = head.x + v.x
    const ny = head.y + v.y

    this.prevSnake = this.snake.map((c) => ({ ...c }))

    if (nx < 0 || ny < 0 || nx >= GRID || ny >= GRID) return this.die('wall', result)
    if (this.obstacles.some((o) => o.x === nx && o.y === ny)) return this.die('obstacle', result)

    const willGrow = this.pendingGrowth > 0
    const bodyToCheck = willGrow ? this.snake : this.snake.slice(0, -1)
    if (bodyToCheck.some((c) => c.x === nx && c.y === ny)) return this.die('self', result)

    this.snake.unshift({ x: nx, y: ny })
    if (willGrow) {
      this.pendingGrowth -= 1
      this.prevSnake.push({ ...this.prevSnake[this.prevSnake.length - 1] })
    } else {
      this.snake.pop()
    }

    // bonus timer
    if (this.bonus) {
      this.bonus.ttl -= 1
      if (this.bonus.ttl <= 0) {
        this.bonus = null
        result.bonusExpired = true
      }
    }

    // eating
    if (this.bonus && this.bonus.x === nx && this.bonus.y === ny) {
      this.eat(this.bonus.kind, nx, ny, result)
      this.bonus = null
    } else if (this.food.x === nx && this.food.y === ny) {
      this.eat(this.food.kind, nx, ny, result)
      this.regularEaten += 1
      const full = this.snake.length + this.obstacles.length + 1 >= GRID * GRID
      if (full) return this.die('full', result)
      this.food = this.spawnFood(this.rng() < 0.18 ? 'rare' : 'normal')
      if (!this.bonus && this.regularEaten % BONUS_EVERY === 0) {
        this.bonus = this.spawnFood('bonus')
        result.bonusSpawned = true
      }
    }

    this.tick += 1
    return result
  }

  private eat(kind: FoodKind, x: number, y: number, result: StepResult): void {
    const points = this.pointsFor(kind)
    this.score += points
    this.foodCollected += 1
    this.pendingGrowth += kind === 'bonus' ? 2 : 1
    result.ate = { kind, points, x, y }
    const level = levelForFood(this.foodCollected)
    if (level > this.level) {
      this.level = level
      result.leveledUp = true
      const cfg = DIFFICULTY_CONFIG[this.difficulty]
      if (level >= cfg.obstacleStartLevel && this.obstacles.length < cfg.obstacleCap) {
        this.addObstacles(Math.min(cfg.obstaclesPerLevel, cfg.obstacleCap - this.obstacles.length))
      }
    }
  }

  private die(cause: DeathCause, result: StepResult): StepResult {
    this.alive = false
    this.deathCause = cause
    this.tick += 1
    result.died = cause
    return result
  }
}

export interface ReplayResult {
  ok: boolean
  reason?: string
  score: number
  foodCollected: number
  level: number
  ticks: number
  durationMs: number
}

/**
 * Replays a recorded input log. A result is only `ok` when the game ended by
 * a collision (a run that never ends cannot be attested).
 */
export function replay(seed: number, difficulty: Difficulty, inputs: InputEvent[]): ReplayResult {
  const fail = (reason: string): ReplayResult => ({
    ok: false,
    reason,
    score: 0,
    foodCollected: 0,
    level: 1,
    ticks: 0,
    durationMs: 0,
  })
  let cursor = 0
  let lastTick = -1
  for (const ev of inputs) {
    if (!Array.isArray(ev) || ev.length !== 2) return fail('malformed input')
    const [t, d] = ev
    if (!Number.isInteger(t) || !Number.isInteger(d) || t < 0 || t > MAX_REPLAY_TICKS || d < 0 || d > 3) {
      return fail('malformed input')
    }
    if (t < lastTick) return fail('inputs out of order')
    lastTick = t
  }

  const engine = new SnakeEngine(seed, difficulty)
  while (engine.alive && engine.tick <= MAX_REPLAY_TICKS) {
    while (cursor < inputs.length && inputs[cursor][0] <= engine.tick) {
      engine.input(DIRS[inputs[cursor][1]])
      cursor += 1
    }
    engine.step()
  }
  if (engine.alive) return fail('game did not end')
  return {
    ok: true,
    score: engine.score,
    foodCollected: engine.foodCollected,
    level: engine.level,
    ticks: engine.tick,
    durationMs: engine.elapsedMs,
  }
}
