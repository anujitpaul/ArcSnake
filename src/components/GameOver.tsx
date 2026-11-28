import { motion } from 'framer-motion'
import { Award, CheckCircle2, ExternalLink, Loader2, RotateCcw, Send, Wallet, LayoutDashboard } from 'lucide-react'
import { ARENA_ADDRESS, arcChain, txUrl } from '@/chain/arena'
import { useSubmitScore } from '@/chain/useSubmit'
import type { GameSummary } from '@/game/controller'
import type { AchievementDef } from '@/lib/achievements'
import { useApp } from '@/state/AppContext'
import { DIFFICULTY_LABEL, Stat, StatusChip } from './parts'

interface Props {
  summary: GameSummary
  recordId: string | null
  previousBest: number
  unlocked: AchievementDef[]
  onAgain: () => void
  onHome: () => void
}

const PHASE_COPY: Record<string, string> = {
  switching: `Approve the switch to ${arcChain.name} in your wallet...`,
  verifying: 'The score server is replaying your run...',
  signing: 'Confirm the transaction in your wallet...',
  confirming: `Waiting for ${arcChain.name} to confirm...`,
}

export function GameOver({ summary, recordId, previousBest, unlocked, onAgain, onHome }: Props) {
  const { wallet, records, updateRecord, totals } = useApp()
  const { state, submit } = useSubmitScore()
  const record = records.find((r) => r.id === recordId)
  const status = record?.status ?? 'local'
  const best = Math.max(totals.best, summary.score)
  const isNewBest = summary.score > 0 && summary.score > previousBest
  const busy = ['switching', 'verifying', 'signing', 'confirming'].includes(state.phase)
  const done = status === 'verified'
  const txHash = record?.txHash ?? state.txHash

  const eligible = Boolean(summary.sessionId) && Boolean(ARENA_ADDRESS)

  const onSubmit = async () => {
    if (!recordId || !summary.sessionId) return
    updateRecord(recordId, { status: 'pending' })
    const outcome = await submit(summary.sessionId, summary.inputs)
    if (outcome.hash) updateRecord(recordId, { status: 'verified', txHash: outcome.hash })
    else updateRecord(recordId, { status: outcome.cancelled ? 'unsubmitted' : 'failed' })
  }

  let action
  if (done) {
    action = (
      <div className="flex items-center gap-2 rounded-xl border border-neon-green/50 bg-neon-green/10 px-4 py-3 text-sm">
        <CheckCircle2 size={18} className="text-neon-green" /> Score recorded onchain.
        {txHash && (
          <a
            className="ml-auto inline-flex items-center gap-1 text-neon-blue underline"
            href={txUrl(txHash)}
            target="_blank"
            rel="noopener noreferrer"
          >
            View tx <ExternalLink size={13} />
          </a>
        )}
      </div>
    )
  } else if (!eligible) {
    action = (
      <p className="panel-inner px-4 py-3 text-sm text-muted">
        This run was played without a verification session, so it stays a local score. To record a verified score,
        connect your wallet <i>before</i> you start a game.
      </p>
    )
  } else if (!wallet.isConnected) {
    action = (
      <button className="btn w-full" onClick={() => void wallet.connect()}>
        <Wallet size={16} /> Connect wallet to submit
      </button>
    )
  } else {
    action = (
      <div className="grid gap-2">
        <button className="btn btn-primary w-full" onClick={() => void onSubmit()} disabled={busy}>
          {busy ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />}
          {busy ? 'Submitting...' : state.phase === 'error' ? 'Retry submit' : 'Submit Score'}
        </button>
        {busy && (
          <p className="text-center text-xs text-muted" role="status">
            {PHASE_COPY[state.phase]}
            {state.txHash && (
              <a className="ml-1 text-neon-blue underline" href={txUrl(state.txHash)} target="_blank" rel="noopener noreferrer">
                View tx
              </a>
            )}
          </p>
        )}
        {state.phase === 'error' && (
          <p className="text-center text-xs text-neon-danger" role="alert">
            {state.error}
          </p>
        )}
        {state.phase === 'idle' && (
          <p className="text-center text-xs text-muted">
            The server replays your run, signs the result, and you pay Arc Testnet gas in USDC.
          </p>
        )}
      </div>
    )
  }

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label="Game over">
      <motion.div
        initial={{ opacity: 0, y: 24, scale: 0.96 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ type: 'spring', stiffness: 260, damping: 24 }}
        className="panel max-h-[92dvh] w-full max-w-md overflow-y-auto p-6"
      >
        <div className="h-1 w-16 rounded-full" style={{ background: 'linear-gradient(90deg, rgb(var(--danger)), rgb(var(--purple)))' }} />
        <h2 className="font-display mt-4 text-3xl font-bold tracking-tight text-neon-danger">GAME OVER</h2>
        <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted">
          <span>{DIFFICULTY_LABEL[summary.difficulty]}</span>
          <span>·</span>
          <span>Ended by {summary.deathCause === 'self' ? 'your own body' : summary.deathCause === 'wall' ? 'the wall' : summary.deathCause === 'obstacle' ? 'an obstacle' : 'a full board'}</span>
          <StatusChip status={status} />
        </div>

        <div className="mt-5 text-center">
          <div className="label">Final score</div>
          <motion.div
            initial={{ scale: 0.6 }}
            animate={{ scale: 1 }}
            transition={{ type: 'spring', stiffness: 300, damping: 16, delay: 0.1 }}
            className="font-display font-mono-num neon-text text-6xl font-bold"
          >
            {summary.score.toLocaleString()}
          </motion.div>
          {isNewBest && <div className="chip mt-2 text-neon-green">New personal best</div>}
        </div>

        <div className="mt-5 grid grid-cols-3 gap-2">
          <Stat label="Best" value={best.toLocaleString()} />
          <Stat label="Food" value={summary.foodCollected} />
          <Stat label="Level" value={summary.level} />
        </div>

        {unlocked.length > 0 && (
          <div className="mt-4 rounded-xl border border-neon-green/40 bg-neon-green/10 px-4 py-3">
            <div className="label flex items-center gap-1.5 text-neon-green">
              <Award size={14} /> Badge unlocked (local)
            </div>
            <div className="mt-1 text-sm font-semibold">{unlocked.map((a) => a.name).join(', ')}</div>
          </div>
        )}

        <div className="mt-5">{action}</div>

        <div className="mt-3 grid grid-cols-2 gap-2">
          <button className="btn" onClick={onAgain} disabled={busy}>
            <RotateCcw size={16} /> Play Again
          </button>
          <button className="btn" onClick={onHome} disabled={busy}>
            <LayoutDashboard size={16} /> Dashboard
          </button>
        </div>
      </motion.div>
    </div>
  )
}
