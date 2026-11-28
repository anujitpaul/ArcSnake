import { ExternalLink, Loader2, RefreshCw } from 'lucide-react'
import { ARENA_ADDRESS, addressUrl, shortAddress, txUrl } from '@/chain/arena'
import { useLeaderboard, type BoardEntry } from '@/chain/useArena'
import { ACHIEVEMENTS, hasBit } from '@/lib/achievements'
import { useApp } from '@/state/AppContext'
import { EmptyState } from './parts'

function Badges({ mask }: { mask: number }) {
  const count = ACHIEVEMENTS.filter((a) => hasBit(mask, a.id)).length
  return (
    <span className="flex items-center gap-1.5" title={`${count} of ${ACHIEVEMENTS.length} badges`}>
      <span className="flex gap-0.5">
        {ACHIEVEMENTS.map((a) => (
          <span
            key={a.id}
            className="h-2.5 w-2.5 rounded-full"
            style={{ background: hasBit(mask, a.id) ? 'rgb(var(--green))' : 'rgb(var(--line) / 0.2)' }}
          />
        ))}
      </span>
      <span className="font-mono-num text-xs text-muted">{count}/6</span>
    </span>
  )
}

const rankColor = (rank: number): string =>
  rank === 1 ? 'var(--warn)' : rank === 2 ? 'var(--blue)' : rank === 3 ? 'var(--purple)' : 'var(--muted)'

function Row({ e, me }: { e: BoardEntry; me: boolean }) {
  return (
    <tr className="panel-inner" style={me ? { outline: '1px solid rgb(var(--green) / 0.6)', outlineOffset: -1 } : undefined}>
      <td className="rounded-l-xl px-3 py-2.5">
        <span className="font-display font-mono-num text-lg font-bold" style={{ color: `rgb(${rankColor(e.rank)})` }}>
          {e.rank}
        </span>
      </td>
      <td className="px-3 py-2.5">
        <a
          href={addressUrl(e.player)}
          target="_blank"
          rel="noopener noreferrer"
          className="font-mono-num text-[13px] hover:underline"
          title={e.player}
        >
          {shortAddress(e.player)}
        </a>
        {me && <span className="chip ml-2 text-neon-green">You</span>}
      </td>
      <td className="font-mono-num px-3 py-2.5 text-base font-bold">{e.bestScore.toLocaleString()}</td>
      <td className="font-mono-num hidden px-3 py-2.5 sm:table-cell">{e.totalGames}</td>
      <td className="hidden px-3 py-2.5 md:table-cell">
        <Badges mask={e.achievements} />
      </td>
      <td className="rounded-r-xl px-3 py-2.5 text-right">
        {e.txHash ? (
          <a
            href={txUrl(e.txHash)}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-xs text-neon-blue underline"
          >
            Tx <ExternalLink size={12} />
          </a>
        ) : (
          <span className="text-xs text-muted">-</span>
        )}
      </td>
    </tr>
  )
}

export function LeaderboardCard({ preview = false }: { preview?: boolean }) {
  const { wallet, go, onchain } = useApp()
  const q = useLeaderboard()
  const me = wallet.address?.toLowerCase()

  const header = (
    <div className="mb-3 flex items-center justify-between gap-3">
      <div>
        <h2 className="font-display text-xl font-bold">{preview ? 'Global Top 5' : 'Global Top 10'}</h2>
        <p className="text-xs text-muted">Verified onchain scores on Arc Testnet</p>
      </div>
      <div className="flex gap-2">
        <button
          className="btn px-3"
          onClick={() => void q.refetch()}
          disabled={q.isFetching || !ARENA_ADDRESS}
          aria-label="Refresh leaderboard"
        >
          {q.isFetching ? <Loader2 size={16} className="animate-spin" /> : <RefreshCw size={16} />}
          {!preview && <span className="hidden sm:inline">Refresh</span>}
        </button>
        {preview && (
          <button className="btn" onClick={() => go('leaderboard')}>
            Full board
          </button>
        )}
      </div>
    </div>
  )

  let body
  if (!ARENA_ADDRESS) {
    body = <EmptyState title="Contract not configured" body="Set VITE_ARC_SNAKE_ARENA_ADDRESS in .env to read the onchain leaderboard." />
  } else if (q.isLoading) {
    body = (
      <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted">
        <Loader2 size={16} className="animate-spin" /> Reading the contract...
      </div>
    )
  } else if (q.isError) {
    body = (
      <EmptyState
        title="Could not load the leaderboard"
        body="The Arc Testnet RPC did not answer. Check your connection and try again."
        action={
          <button className="btn mt-2" onClick={() => void q.refetch()}>
            Try again
          </button>
        }
      />
    )
  } else if (!q.data || q.data.entries.length === 0) {
    body = (
      <EmptyState
        title="No verified scores yet"
        body="Nobody has recorded a verified score on this contract. Connect your wallet, play a game and submit it to take rank 1."
        action={
          <button className="btn btn-primary mt-2" onClick={() => go('play')}>
            Play now
          </button>
        }
      />
    )
  } else {
    const rows = preview ? q.data.entries.slice(0, 5) : q.data.entries
    const mine = me ? q.data.entries.find((e) => e.player.toLowerCase() === me) : undefined
    body = (
      <>
        <div className="overflow-x-auto">
          <table className="w-full border-separate border-spacing-y-1.5 text-left text-sm">
            <thead>
              <tr className="label">
                <th className="px-3 pb-1 font-bold">Rank</th>
                <th className="px-3 pb-1 font-bold">Player</th>
                <th className="px-3 pb-1 font-bold">Best</th>
                <th className="hidden px-3 pb-1 font-bold sm:table-cell">Games</th>
                <th className="hidden px-3 pb-1 font-bold md:table-cell">Badges</th>
                <th className="px-3 pb-1 text-right font-bold">Record</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((e) => (
                <Row key={e.player} e={e} me={e.player.toLowerCase() === me} />
              ))}
            </tbody>
          </table>
        </div>
        <div className="panel-inner mt-3 px-4 py-3 text-sm">
          {!wallet.isConnected ? (
            <span className="text-muted">Connect your wallet to see your rank.</span>
          ) : mine ? (
            <span>
              Your rank: <b className="font-mono-num text-neon-green">#{mine.rank}</b> with{' '}
              <b className="font-mono-num">{mine.bestScore.toLocaleString()}</b> points.
            </span>
          ) : onchain.data && onchain.data.bestScore > 0 ? (
            <span>
              You are outside the top 10. Your verified best is{' '}
              <b className="font-mono-num">{onchain.data.bestScore.toLocaleString()}</b>.
            </span>
          ) : (
            <span className="text-muted">You have no verified score yet. Play with your wallet connected and submit a run.</span>
          )}
          <span className="ml-1 text-xs text-muted">
            {q.data.totalPlayers} registered {q.data.totalPlayers === 1 ? 'player' : 'players'}.
          </span>
        </div>
      </>
    )
  }

  return (
    <section className="panel p-5">
      {header}
      {body}
      {!preview && q.data && (
        <p className="mt-3 text-xs text-muted">
          Updated {new Date(q.data.fetchedAt).toLocaleTimeString()}. Local scores never appear here: only attestations
          signed after a server replay are accepted by the contract.
        </p>
      )}
    </section>
  )
}
