/** Local persistence: settings and per-identity game history (guest or wallet). */
import type { Difficulty } from '@/game/engine'
import type { Totals } from './achievements'

export type Theme = 'dark' | 'light'

export interface Settings {
  theme: Theme
  music: boolean
  sfx: boolean
  volume: number
  difficulty: Difficulty
  reducedMotion: boolean
  touchControls: boolean
}

export const DEFAULT_SETTINGS: Settings = {
  theme: 'dark',
  music: true,
  sfx: true,
  volume: 0.7,
  difficulty: 'medium',
  reducedMotion: false,
  touchControls: true,
}

/**
 * local:       played as guest or without a verification session (never verifiable)
 * unsubmitted: played with a wallet + server session, not yet on chain
 * pending:     attestation requested or transaction in flight
 * verified:    recorded onchain with a transaction hash
 * failed:      submission failed, can be retried while the session is valid
 */
export type VerificationStatus = 'local' | 'unsubmitted' | 'pending' | 'verified' | 'failed'

export interface GameRecord {
  id: string
  at: number
  score: number
  food: number
  level: number
  difficulty: Difficulty
  playedMs: number
  status: VerificationStatus
  sessionId?: string
  txHash?: string
}

const SETTINGS_KEY = 'asa:settings:v1'
const HISTORY_PREFIX = 'asa:history:v1:'
const MAX_HISTORY = 100

export const GUEST_ID = 'guest'

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY)
    if (!raw) return DEFAULT_SETTINGS
    return { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<Settings>) }
  } catch {
    return DEFAULT_SETTINGS
  }
}

export function saveSettings(s: Settings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(s))
  } catch {
    /* storage may be unavailable (private mode); settings just won't persist */
  }
}

export const identityFor = (address?: string): string => (address ? address.toLowerCase() : GUEST_ID)

export function loadHistory(identity: string): GameRecord[] {
  try {
    const raw = localStorage.getItem(HISTORY_PREFIX + identity)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    // A submission cannot survive a page reload (the replay data lives in memory), so
    // anything still "pending" from a previous visit is shown as not submitted.
    return (parsed as GameRecord[]).map((r) => (r.status === 'pending' ? { ...r, status: 'unsubmitted' } : r))
  } catch {
    return []
  }
}

export function saveHistory(identity: string, records: GameRecord[]): void {
  try {
    localStorage.setItem(HISTORY_PREFIX + identity, JSON.stringify(records.slice(0, MAX_HISTORY)))
  } catch {
    /* ignore quota errors */
  }
}

export function totalsFromHistory(records: GameRecord[]): Totals {
  return records.reduce<Totals>(
    (t, r) => ({
      games: t.games + 1,
      best: Math.max(t.best, r.score),
      food: t.food + r.food,
      level: Math.max(t.level, r.level),
    }),
    { games: 0, best: 0, food: 0, level: 0 },
  )
}

export const newRecordId = (): string => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
