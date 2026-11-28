/**
 * Engine self-test: a simple bot plays full games on every difficulty, then the
 * recorded inputs are replayed. Live and replayed results must match exactly,
 * which is the property the score verification server depends on.
 *
 *   bun run scripts/engine-selftest.ts
 */
import { DIFFICULTIES, DIRS, GRID, SnakeEngine, replay, type Dir } from '../src/game/engine'

const V: Record<Dir, [number, number]> = { up: [0, -1], right: [1, 0], down: [0, 1], left: [-1, 0] }

function safe(e: SnakeEngine, x: number, y: number): boolean {
  if (x < 0 || y < 0 || x >= GRID || y >= GRID) return false
  if (e.obstacles.some((o) => o.x === x && o.y === y)) return false
  return !e.snake.slice(0, -1).some((c) => c.x === x && c.y === y)
}

function botMove(e: SnakeEngine): void {
  const head = e.snake[0]
  const target = e.bonus ?? e.food
  const options = DIRS.filter((d) => {
    const [dx, dy] = V[d]
    return safe(e, head.x + dx, head.y + dy) && !(d === 'up' && e.dir === 'down') && !(d === 'down' && e.dir === 'up') && !(d === 'left' && e.dir === 'right') && !(d === 'right' && e.dir === 'left')
  })
  if (options.length === 0) return
  options.sort((a, b) => {
    const da = Math.abs(head.x + V[a][0] - target.x) + Math.abs(head.y + V[a][1] - target.y)
    const db = Math.abs(head.x + V[b][0] - target.x) + Math.abs(head.y + V[b][1] - target.y)
    return da - db
  })
  e.input(options[0])
}

let failed = 0
for (const diff of DIFFICULTIES) {
  for (const seed of [1, 7, 42, 2024, 0xdeadbeef]) {
    const e = new SnakeEngine(seed, diff)
    let events = { bonus: 0, rare: 0, levels: 0 }
    while (e.alive && e.tick < 6000) {
      botMove(e)
      const r = e.step()
      if (r.ate?.kind === 'bonus') events.bonus++
      if (r.ate?.kind === 'rare') events.rare++
      if (r.leveledUp) events.levels++
    }
    const rep = replay(seed, diff, e.inputs)
    const same = e.alive
      ? !rep.ok
      : rep.ok && rep.score === e.score && rep.foodCollected === e.foodCollected && rep.level === e.level && rep.ticks === e.tick
    if (!same) failed++
    console.log(
      `${same ? 'PASS' : 'FAIL'} ${diff.padEnd(6)} seed ${String(seed).padEnd(10)} score ${String(e.score).padStart(5)} food ${String(e.foodCollected).padStart(3)} lvl ${e.level} obstacles ${e.obstacles.length} bonus ${events.bonus} rare ${events.rare} ${e.alive ? 'alive' : e.deathCause}`,
    )
  }
}
process.exit(failed === 0 ? 0 : 1)
