import { useCallback, useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Loader2, Pause, Play, RotateCcw, ShieldCheck, ShieldOff, X } from 'lucide-react'
import { audio } from '@/game/audio'
import { GameController, type GameSummary, type HudState } from '@/game/controller'
import { DIFFICULTIES, type Dir } from '@/game/engine'
import { DARK_PALETTE, LIGHT_PALETTE } from '@/game/renderer'
import { createSession } from '@/lib/api'
import { ACHIEVEMENTS, maskFromTotals } from '@/lib/achievements'
import { newRecordId, totalsFromHistory, type GameRecord } from '@/lib/storage'
import { useApp } from '@/state/AppContext'
import { GameOver } from './GameOver'
import { DIFFICULTY_LABEL } from './parts'

const INITIAL_HUD: HudState = { score: 0, food: 0, level: 1, bonusActive: false, phase: 'idle', countdown: 0 }

function useShowDpad(enabled: boolean): boolean {
  const query = '(hover: hover) and (pointer: fine) and (min-width: 1024px)'
  const [desktop, setDesktop] = useState(() => window.matchMedia(query).matches)
  useEffect(() => {
    const mq = window.matchMedia(query)
    const on = () => setDesktop(mq.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])
  return enabled && !desktop
}

const DPAD: { dir: Dir; icon: typeof ArrowUp; label: string; col: string; row: string }[] = [
  { dir: 'up', icon: ArrowUp, label: 'Up', col: '2', row: '1' },
  { dir: 'left', icon: ArrowLeft, label: 'Left', col: '1', row: '2' },
  { dir: 'right', icon: ArrowRight, label: 'Right', col: '3', row: '2' },
  { dir: 'down', icon: ArrowDown, label: 'Down', col: '2', row: '3' },
]

export function GameScreen() {
  const app = useApp()
  const { settings, wallet, totals, go } = app
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const ctrlRef = useRef<GameController | null>(null)
  const latest = useRef(app)
  useEffect(() => {
    latest.current = app
  })

  const [hud, setHud] = useState<HudState>(INITIAL_HUD)
  const [summary, setSummary] = useState<GameSummary | null>(null)
  const [recordId, setRecordId] = useState<string | null>(null)
  const [previousBest, setPreviousBest] = useState(0)
  const [unlocked, setUnlocked] = useState<(typeof ACHIEVEMENTS)[number][]>([])
  const [preparing, setPreparing] = useState(false)
  const [verifiable, setVerifiable] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const showDpad = useShowDpad(settings.touchControls)

  const startGame = useCallback(async () => {
    const ctrl = ctrlRef.current
    if (!ctrl) return
    audio.unlock()
    audio.startMusic()
    setSummary(null)
    setRecordId(null)
    const { settings: s, wallet: w } = latest.current
    let seed = crypto.getRandomValues(new Uint32Array(1))[0]
    let sessionId: string | null = null
    if (w.address) {
      setPreparing(true)
      try {
        const session = await createSession(w.address, s.difficulty)
        seed = session.seed
        sessionId = session.sessionId
        setNote(null)
      } catch {
        setNote('The score server is unreachable, so this run stays local and cannot be verified.')
      }
      setPreparing(false)
    } else {
      setNote(null)
    }
    if (ctrlRef.current !== ctrl) return
    setVerifiable(sessionId !== null)
    ctrl.begin(s.difficulty, seed, sessionId)
  }, [])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const { settings: s } = latest.current
    const ctrl = new GameController(
      canvas,
      {
        onHud: setHud,
        onGameOver: (sum) => {
          const cur = latest.current
          const before = cur.totals
          const record: GameRecord = {
            id: newRecordId(),
            at: Date.now(),
            score: sum.score,
            food: sum.foodCollected,
            level: sum.level,
            difficulty: sum.difficulty,
            playedMs: Math.round(sum.playedMs),
            status: sum.sessionId ? 'unsubmitted' : 'local',
            sessionId: sum.sessionId ?? undefined,
          }
          const after = totalsFromHistory([record, ...cur.records])
          const was = maskFromTotals(before)
          const now = maskFromTotals(after)
          const fresh = ACHIEVEMENTS.filter((a) => (now & (1 << a.id)) !== 0 && (was & (1 << a.id)) === 0)
          if (fresh.length > 0) audio.play('achievement')
          audio.stopMusic()
          setPreviousBest(before.best)
          setUnlocked(fresh)
          cur.addRecord(record)
          setRecordId(record.id)
          setSummary(sum)
        },
      },
      s.theme === 'dark' ? DARK_PALETTE : LIGHT_PALETTE,
      s.reducedMotion,
      s.difficulty,
    )
    ctrlRef.current = ctrl
    void startGame()
    return () => {
      ctrl.destroy()
      ctrlRef.current = null
      audio.stopMusic()
    }
  }, [startGame])

  useEffect(() => {
    ctrlRef.current?.setPalette(settings.theme === 'dark' ? DARK_PALETTE : LIGHT_PALETTE)
    ctrlRef.current?.setReducedMotion(settings.reducedMotion)
  }, [settings.theme, settings.reducedMotion])

  const paused = hud.phase === 'paused'
  const togglePause = () => ctrlRef.current?.togglePause()
  useEffect(() => {
    if (hud.phase === 'paused') audio.stopMusic()
    else if (hud.phase === 'playing') audio.startMusic()
  }, [hud.phase])
  const best = Math.max(totals.best, hud.score)

  return (
    <div className="mx-auto grid w-full max-w-6xl gap-4 px-4 pb-24 pt-4 lg:grid-cols-[minmax(0,1fr)_300px]">
      <section aria-label="Game" className="flex flex-col items-center gap-3">
        <div className="grid w-full grid-cols-3 gap-2" style={{ maxWidth: 'min(100%, max(280px, calc(100dvh - 320px)), 680px)' }}>
          <div className="panel px-3 py-2">
            <div className="label">Score</div>
            <div className="font-display font-mono-num text-2xl font-bold leading-tight text-neon-green">{hud.score}</div>
          </div>
          <div className="panel px-3 py-2">
            <div className="label">Best</div>
            <div className="font-display font-mono-num text-2xl font-bold leading-tight">{best}</div>
          </div>
          <div className="panel px-3 py-2">
            <div className="label">Level</div>
            <div className="font-display font-mono-num text-2xl font-bold leading-tight text-neon-purple">{hud.level}</div>
          </div>
        </div>

        <div className="relative w-full" style={{ maxWidth: 'min(100%, max(280px, calc(100dvh - 320px)), 680px)' }}>
          <canvas
            ref={canvasRef}
            aria-label="Snake arena"
            className="block aspect-square w-full touch-none rounded-2xl border border-line/25"
            style={{ boxShadow: '0 0 40px rgb(var(--blue) / 0.15)' }}
          />
          <AnimatePresence>
            {(preparing || hud.phase === 'countdown') && (
              <motion.div
                key="cd"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="pointer-events-none absolute inset-0 flex items-center justify-center rounded-2xl bg-bg/40"
              >
                {preparing ? (
                  <div className="flex items-center gap-2 text-sm font-semibold">
                    <Loader2 size={18} className="animate-spin" /> Preparing arena
                  </div>
                ) : (
                  <motion.div
                    key={hud.countdown}
                    initial={{ scale: 1.6, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    className="font-display neon-text text-8xl font-bold"
                  >
                    {hud.countdown}
                  </motion.div>
                )}
              </motion.div>
            )}
            {paused && (
              <motion.div
                key="pause"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="absolute inset-0 flex items-center justify-center rounded-2xl bg-bg/70 backdrop-blur-sm"
              >
                <div className="panel w-64 p-5 text-center">
                  <div className="font-display text-2xl font-bold">Paused</div>
                  <div className="mt-4 grid gap-2">
                    <button className="btn btn-primary" onClick={togglePause}>
                      <Play size={16} /> Resume
                    </button>
                    <button className="btn" onClick={() => void startGame()}>
                      <RotateCcw size={16} /> Restart
                    </button>
                    <button className="btn" onClick={() => go('home')}>
                      <X size={16} /> Quit to dashboard
                    </button>
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {showDpad && (
          <div className="mt-1 grid select-none gap-1.5" style={{ gridTemplateColumns: 'repeat(3, 64px)', gridTemplateRows: 'repeat(3, 64px)' }}>
            {DPAD.map(({ dir, icon: Icon, label, col, row }) => (
              <button
                key={dir}
                className="dpad"
                style={{ gridColumn: col, gridRow: row }}
                aria-label={label}
                onPointerDown={(e) => {
                  e.preventDefault()
                  ctrlRef.current?.input(dir)
                }}
              >
                <Icon size={26} />
              </button>
            ))}
          </div>
        )}
      </section>

      <aside className="flex flex-col gap-3">
        <div className="panel p-4">
          <div className="label">Controls</div>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <button className="btn" onClick={togglePause} disabled={hud.phase !== 'playing' && !paused}>
              {paused ? <Play size={16} /> : <Pause size={16} />} {paused ? 'Resume' : 'Pause'}
            </button>
            <button className="btn" onClick={() => void startGame()} disabled={preparing}>
              <RotateCcw size={16} /> Restart
            </button>
          </div>
          <ul className="mt-4 space-y-1.5 text-sm text-muted">
            <li>
              <b className="text-ink">Arrow keys / WASD</b> to steer
            </li>
            <li>
              <b className="text-ink">Space / P</b> to pause
            </li>
            <li>
              <b className="text-ink">Swipe</b> on the arena or use the D-pad on touch
            </li>
          </ul>
        </div>

        <div className="panel p-4">
          <label className="label" htmlFor="diff">
            Difficulty (next game)
          </label>
          <select id="diff" className="mt-2 w-full" value={settings.difficulty} onChange={(e) => app.updateSettings({ difficulty: e.target.value as (typeof DIFFICULTIES)[number] })}>
            {DIFFICULTIES.map((d) => (
              <option key={d} value={d}>
                {DIFFICULTY_LABEL[d]}
              </option>
            ))}
          </select>
          <div className="mt-3 grid grid-cols-2 gap-2 text-sm">
            <div className="panel-inner px-3 py-2">
              <div className="label">Food</div>
              <div className="font-mono-num font-bold">{hud.food}</div>
            </div>
            <div className="panel-inner px-3 py-2">
              <div className="label">Bonus</div>
              <div className="font-bold">{hud.bonusActive ? 'Active' : 'None'}</div>
            </div>
          </div>
        </div>

        <div className="panel p-4 text-sm">
          <div className="flex items-center gap-2 font-semibold">
            {verifiable ? <ShieldCheck size={16} className="text-neon-green" /> : <ShieldOff size={16} className="text-muted" />}
            {verifiable ? 'Verifiable run' : 'Local run'}
          </div>
          <p className="mt-1.5 text-xs text-muted">
            {verifiable
              ? 'This game has a server session. When it ends you can submit it for onchain verification.'
              : (note ?? (wallet.isConnected ? 'Starting a verified session...' : 'Playing as guest. Scores stay on this device. Connect a wallet before starting a game to make a run verifiable.'))}
          </p>
        </div>
      </aside>

      {summary && (
        <GameOver
          summary={summary}
          recordId={recordId}
          previousBest={previousBest}
          unlocked={unlocked}
          onAgain={() => void startGame()}
          onHome={() => go('home')}
        />
      )}
    </div>
  )
}
