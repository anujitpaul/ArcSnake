/**
 * Achievement definitions. Thresholds mirror ArcSnakeArena.sol exactly, so a
 * locally computed badge and the onchain badge always agree for the same stats.
 */
export interface Totals {
  games: number
  best: number
  food: number
  level: number
}

export interface AchievementDef {
  /** Bit index in the contract's achievements bitmask. */
  id: number
  name: string
  description: string
  unlocked: (t: Totals) => boolean
}

export const ACHIEVEMENTS: AchievementDef[] = [
  { id: 0, name: 'First Game', description: 'Finish your first game', unlocked: (t) => t.games >= 1 },
  { id: 1, name: 'Food Collector', description: 'Collect 100 food in total', unlocked: (t) => t.food >= 100 },
  { id: 2, name: 'Snake Master', description: 'Score 500 points in one game', unlocked: (t) => t.best >= 500 },
  { id: 3, name: 'Speed Hunter', description: 'Reach level 8', unlocked: (t) => t.level >= 8 },
  { id: 4, name: 'High Score Champion', description: 'Score 1,500 points in one game', unlocked: (t) => t.best >= 1500 },
  { id: 5, name: 'Arena Legend', description: 'Play 25 games and collect 500 food', unlocked: (t) => t.games >= 25 && t.food >= 500 },
]

export const maskFromTotals = (t: Totals): number =>
  ACHIEVEMENTS.reduce((m, a) => (a.unlocked(t) ? m | (1 << a.id) : m), 0)

export const hasBit = (mask: number, id: number): boolean => (mask & (1 << id)) !== 0
