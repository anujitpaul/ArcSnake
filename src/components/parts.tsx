import type { ReactNode } from 'react'
import { Award, Crown, Flame, Gauge, Medal, Utensils, type LucideIcon } from 'lucide-react'
import { ACHIEVEMENTS, hasBit } from '@/lib/achievements'
import type { VerificationStatus } from '@/lib/storage'

export function Stat({ label, value, hint }: { label: string; value: ReactNode; hint?: string }) {
  return (
    <div className="panel-inner px-4 py-3">
      <div className="label">{label}</div>
      <div className="font-display font-mono-num mt-1 text-2xl font-bold">{value}</div>
      {hint && <div className="mt-0.5 text-xs text-muted">{hint}</div>}
    </div>
  )
}

const ICONS: Record<number, LucideIcon> = {
  0: Flame,
  1: Utensils,
  2: Medal,
  3: Gauge,
  4: Award,
  5: Crown,
}

/** Badge grid. `mask` is the unlocked bitmask (local or onchain). */
export function AchievementGrid({ mask, compact = false, caption }: { mask: number; compact?: boolean; caption?: string }) {
  return (
    <div>
      <div className={`grid gap-2 ${compact ? 'grid-cols-3 sm:grid-cols-6' : 'grid-cols-2 sm:grid-cols-3'}`}>
        {ACHIEVEMENTS.map((a) => {
          const on = hasBit(mask, a.id)
          const Icon = ICONS[a.id] ?? Award
          return (
            <div
              key={a.id}
              title={`${a.name}: ${a.description}`}
              className={`panel-inner flex ${compact ? 'flex-col items-center gap-1 px-2 py-3 text-center' : 'items-center gap-3 px-3 py-3'} ${on ? '' : 'opacity-45'}`}
              style={on ? { borderColor: 'rgb(var(--green) / 0.55)' } : undefined}
            >
              <span
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
                style={{
                  background: on ? 'rgb(var(--green) / 0.16)' : 'rgb(var(--line) / 0.1)',
                  color: on ? 'rgb(var(--green))' : 'rgb(var(--muted))',
                }}
              >
                <Icon size={18} />
              </span>
              <span className="min-w-0">
                <span className={`block font-semibold leading-tight ${compact ? 'text-[11px]' : 'text-sm'}`}>{a.name}</span>
                {!compact && <span className="block text-xs text-muted">{a.description}</span>}
              </span>
            </div>
          )
        })}
      </div>
      {caption && <div className="mt-2 text-xs text-muted">{caption}</div>}
    </div>
  )
}

const STATUS_LABEL: Record<VerificationStatus, { text: string; color: string }> = {
  local: { text: 'Local only', color: 'var(--muted)' },
  unsubmitted: { text: 'Not submitted', color: 'var(--warn)' },
  pending: { text: 'Pending', color: 'var(--blue)' },
  verified: { text: 'Verified onchain', color: 'var(--green)' },
  failed: { text: 'Submit failed', color: 'var(--danger)' },
}

export function StatusChip({ status }: { status: VerificationStatus }) {
  const s = STATUS_LABEL[status]
  return (
    <span className="chip" style={{ color: `rgb(${s.color})`, borderColor: `rgb(${s.color} / 0.45)` }}>
      {s.text}
    </span>
  )
}

export function EmptyState({ title, body, action }: { title: string; body: string; action?: ReactNode }) {
  return (
    <div className="panel-inner flex flex-col items-center gap-2 px-6 py-8 text-center">
      <div className="font-display text-lg font-semibold">{title}</div>
      <p className="max-w-sm text-sm text-muted">{body}</p>
      {action}
    </div>
  )
}

export const DIFFICULTY_LABEL = { easy: 'Easy', medium: 'Medium', hard: 'Hard' } as const

export const formatDate = (ms: number): string =>
  new Date(ms).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
