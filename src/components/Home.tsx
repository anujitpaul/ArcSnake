import { Gamepad2, HelpCircle, Trophy } from 'lucide-react'
import { DIFFICULTIES, DIFFICULTY_CONFIG, type Difficulty } from '@/game/engine'
import { audio } from '@/game/audio'
import { ACHIEVEMENTS, maskFromTotals } from '@/lib/achievements'
import { useApp } from '@/state/AppContext'
import { shortAddress } from '@/chain/arena'
import { HistoryList } from './HistoryList'
import { LeaderboardCard } from './Leaderboard'
import { AchievementGrid, DIFFICULTY_LABEL, Stat } from './parts'

const BLURB: Record<Difficulty, string> = {
  easy: 'Relaxed pace, 1x points',
  medium: 'Balanced, 1.5x points',
  hard: 'Fast and crowded, 2x points',
}

export function DifficultyPicker() {
  const { settings, updateSettings } = useApp()
  return (
    <div role="radiogroup" aria-label="Difficulty" className="grid grid-cols-3 gap-2">
      {DIFFICULTIES.map((d) => {
        const on = settings.difficulty === d
        return (
          <button
            key={d}
            role="radio"
            aria-checked={on}
            onClick={() => {
              audio.unlock()
              audio.play('click')
              updateSettings({ difficulty: d })
            }}
            className="panel-inner min-h-[64px] px-3 py-2 text-left transition-colors"
            style={on ? { borderColor: 'rgb(var(--green) / 0.8)', background: 'rgb(var(--green) / 0.1)' } : undefined}
          >
            <div className="text-sm font-bold">{DIFFICULTY_LABEL[d]}</div>
            <div className="text-[11px] leading-tight text-muted">{BLURB[d]}</div>
          </button>
        )
      })}
    </div>
  )
}

export function Home() {
  const { go, setHowToOpen, totals, records, wallet, settings } = useApp()
  const cfg = DIFFICULTY_CONFIG[settings.difficulty]

  const play = () => {
    audio.unlock()
    audio.play('click')
    go('play')
  }

  return (
    <div className="mx-auto w-full max-w-6xl space-y-4 px-4 pb-24 pt-4">
      <section className="panel enter relative overflow-hidden p-6 sm:p-8">
        <div
          className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full opacity-60 blur-3xl"
          style={{ background: 'radial-gradient(circle, rgb(var(--purple) / 0.35), transparent 70%)' }}
        />
        <div className="relative grid gap-6 lg:grid-cols-[1.2fr_1fr] lg:items-end">
          <div>
            <div className="chip text-neon-blue">Free to play. No entry fees.</div>
            <h1 className="font-display mt-4 text-4xl font-bold leading-[1.02] tracking-tight sm:text-6xl">
              Eat. Grow.
              <br />
              <span className="neon-text">Outlast the grid.</span>
            </h1>
            <p className="mt-4 max-w-md text-pretty text-sm text-muted sm:text-base">
              A neon arcade Snake with rising speed, bonus food and obstacles. Play instantly as a guest, or connect a
              wallet to record server-verified scores on Arc Testnet.
            </p>
            <div className="mt-6 flex flex-wrap items-center gap-3">
              <button className="btn btn-primary min-h-[52px] px-8 text-base" onClick={play}>
                <Gamepad2 size={20} /> Play Now
              </button>
              <button className="btn" onClick={() => go('leaderboard')}>
                <Trophy size={16} /> Leaderboard
              </button>
              <button className="btn" onClick={() => setHowToOpen(true)}>
                <HelpCircle size={16} /> How to Play
              </button>
            </div>
          </div>
          <div className="space-y-3">
            <div className="label">Difficulty</div>
            <DifficultyPicker />
            <p className="text-xs text-muted">
              Starts at {Math.round(1000 / cfg.baseMs)} moves per second, obstacles appear from level{' '}
              {cfg.obstacleStartLevel}.
            </p>
          </div>
        </div>
      </section>

      <section className="panel p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-xl font-bold">Player</h2>
            <p className="text-xs text-muted">
              {wallet.address
                ? `Wallet ${shortAddress(wallet.address)}: stats from games played on this device`
                : 'Guest: stats from games played on this device'}
            </p>
          </div>
          <button className="btn" onClick={() => go('profile')}>
            Open profile
          </button>
        </div>
        <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
          <Stat label="Best score" value={totals.best.toLocaleString()} />
          <Stat label="Games played" value={totals.games} />
          <Stat label="Food collected" value={totals.food.toLocaleString()} />
          <Stat label="Highest level" value={totals.level || '-'} />
        </div>
        <div className="mt-4">
          <div className="label mb-2">
            Achievements ({ACHIEVEMENTS.filter((a) => (maskFromTotals(totals) & (1 << a.id)) !== 0).length}/{ACHIEVEMENTS.length})
          </div>
          <AchievementGrid mask={maskFromTotals(totals)} compact />
        </div>
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <LeaderboardCard preview />
        <section className="panel p-5">
          <h2 className="font-display mb-3 text-xl font-bold">Recent games</h2>
          <HistoryList records={records} limit={5} />
        </section>
      </div>
    </div>
  )
}
