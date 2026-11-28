import { CheckCircle2, ExternalLink, Loader2, UserPlus } from 'lucide-react'
import { ARENA_ADDRESS, addressUrl, arcChain, shortAddress, txUrl } from '@/chain/arena'
import { useRegisterPlayer } from '@/chain/useSubmit'
import { maskFromTotals } from '@/lib/achievements'
import { useApp } from '@/state/AppContext'
import { HistoryList } from './HistoryList'
import { AchievementGrid, EmptyState, Stat } from './parts'

function hueFrom(address: string): number {
  let h = 0
  for (let i = 2; i < address.length; i++) h = (h * 31 + address.charCodeAt(i)) % 360
  return h
}

export function Profile() {
  const { wallet, totals, records, onchain } = useApp()
  const { state: reg, register } = useRegisterPlayer()
  const hue = wallet.address ? hueFrom(wallet.address) : 215
  const localMask = maskFromTotals(totals)
  const chainData = onchain.data
  const regBusy = ['switching', 'signing', 'confirming'].includes(reg.phase)

  return (
    <div className="mx-auto w-full max-w-6xl space-y-4 px-4 pb-24 pt-4">
      <section className="panel enter p-5 sm:p-6">
        <div className="flex flex-wrap items-center gap-4">
          <div
            className="flex h-16 w-16 items-center justify-center rounded-2xl font-display text-2xl font-bold"
            style={{
              background: `linear-gradient(135deg, hsl(${hue} 85% 55%), hsl(${(hue + 70) % 360} 85% 60%))`,
              color: '#04101f',
            }}
            aria-hidden="true"
          >
            {wallet.address ? wallet.address.slice(2, 4).toUpperCase() : 'G'}
          </div>
          <div className="min-w-0 flex-1">
            <h1 className="font-display text-2xl font-bold">{wallet.address ? shortAddress(wallet.address) : 'Guest player'}</h1>
            <p className="text-sm text-muted">
              {wallet.address
                ? wallet.wrongNetwork
                  ? `Connected, but not on ${arcChain.name}`
                  : `Connected to ${arcChain.name}`
                : 'Playing without a wallet. History is stored in this browser.'}
            </p>
            {wallet.address && (
              <a
                className="mt-1 inline-flex items-center gap-1 text-xs text-neon-blue underline"
                href={addressUrl(wallet.address)}
                target="_blank"
                rel="noopener noreferrer"
              >
                View wallet on explorer <ExternalLink size={12} />
              </a>
            )}
          </div>
          {wallet.isConnected ? (
            wallet.wrongNetwork ? (
              <button className="btn btn-danger" onClick={() => void wallet.switchToArc()}>
                Switch to {arcChain.name}
              </button>
            ) : chainData?.registered ? (
              <span className="chip text-neon-green">
                <CheckCircle2 size={14} /> Registered onchain
              </span>
            ) : (
              ARENA_ADDRESS && (
                <button className="btn" onClick={() => void register()} disabled={regBusy || onchain.isLoading}>
                  {regBusy ? <Loader2 size={16} className="animate-spin" /> : <UserPlus size={16} />}
                  Register player
                </button>
              )
            )
          ) : (
            <button className="btn" onClick={() => void wallet.connect()}>
              Connect wallet
            </button>
          )}
        </div>
        {reg.phase === 'confirming' && reg.txHash && (
          <p className="mt-3 text-xs text-muted" role="status">
            Waiting for confirmation.{' '}
            <a className="text-neon-blue underline" href={txUrl(reg.txHash)} target="_blank" rel="noopener noreferrer">
              View tx
            </a>
          </p>
        )}
        {reg.phase === 'error' && !reg.cancelled && (
          <p className="mt-3 text-xs text-neon-danger" role="alert">
            {reg.error}
          </p>
        )}
        {reg.phase === 'success' && reg.txHash && (
          <p className="mt-3 text-xs text-neon-green">
            Registered.{' '}
            <a className="underline" href={txUrl(reg.txHash)} target="_blank" rel="noopener noreferrer">
              View tx
            </a>
          </p>
        )}
      </section>

      {wallet.isConnected && ARENA_ADDRESS && (
        <section className="panel p-5">
          <h2 className="font-display text-xl font-bold">Verified onchain</h2>
          <p className="mb-3 text-xs text-muted">Read from the ArcSnakeArena contract. Only server-verified games count here.</p>
          {onchain.isLoading ? (
            <div className="flex items-center gap-2 py-4 text-sm text-muted">
              <Loader2 size={16} className="animate-spin" /> Reading the contract...
            </div>
          ) : chainData && chainData.totalGames > 0 ? (
            <>
              <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
                <Stat label="Best score" value={chainData.bestScore.toLocaleString()} />
                <Stat label="Games" value={chainData.totalGames} />
                <Stat label="Food" value={chainData.totalFood.toLocaleString()} />
                <Stat label="Highest level" value={chainData.highestLevel} />
              </div>
              <div className="mt-4">
                <AchievementGrid mask={chainData.achievements} caption="Badges are computed by the contract from verified stats." />
              </div>
            </>
          ) : (
            <EmptyState
              title="No verified games yet"
              body="Play with this wallet connected, then press Submit Score on the game over screen to record a verified game."
            />
          )}
        </section>
      )}

      <section className="panel p-5">
        <h2 className="font-display text-xl font-bold">Local progress</h2>
        <p className="mb-3 text-xs text-muted">
          {wallet.address ? 'Games played with this wallet on this device.' : 'Games played as guest on this device.'} Local
          scores are not verified.
        </p>
        <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
          <Stat label="Best score" value={totals.best.toLocaleString()} />
          <Stat label="Games" value={totals.games} />
          <Stat label="Food" value={totals.food.toLocaleString()} />
          <Stat label="Highest level" value={totals.level || '-'} />
        </div>
        <div className="mt-4">
          <AchievementGrid mask={localMask} />
        </div>
      </section>

      <section className="panel p-5">
        <h2 className="font-display mb-3 text-xl font-bold">Game history</h2>
        <HistoryList records={records} />
      </section>
    </div>
  )
}
