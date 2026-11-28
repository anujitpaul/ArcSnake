import { useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ExternalLink, Trash2 } from 'lucide-react'
import { audio } from '@/game/audio'
import { ARENA_ADDRESS, ARC_CHAIN_ID, addressUrl, arcChain, txUrl } from '@/chain/arena'
import { getHealth } from '@/lib/api'
import { saveHistory } from '@/lib/storage'
import { useApp } from '@/state/AppContext'
import { DifficultyPicker } from './Home'

function Toggle({ label, hint, on, onChange }: { label: string; hint?: string; on: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex min-h-[52px] items-center justify-between gap-4 py-2">
      <div>
        <div className="text-sm font-semibold">{label}</div>
        {hint && <div className="text-xs text-muted">{hint}</div>}
      </div>
      <button
        role="switch"
        aria-checked={on}
        aria-label={label}
        onClick={() => onChange(!on)}
        className="relative h-7 w-12 shrink-0 rounded-full border transition-colors"
        style={{
          background: on ? 'rgb(var(--green) / 0.9)' : 'rgb(var(--line) / 0.18)',
          borderColor: on ? 'transparent' : 'rgb(var(--line) / 0.35)',
        }}
      >
        <span
          className="absolute top-0.5 h-5 w-5 rounded-full bg-white transition-all"
          style={{ left: on ? 24 : 3 }}
        />
      </button>
    </div>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="panel p-5">
      <h2 className="font-display mb-2 text-lg font-bold">{title}</h2>
      <div className="divide-y divide-line/10">{children}</div>
    </section>
  )
}

export function SettingsScreen() {
  const { settings, updateSettings, identity, records, wallet } = useApp()
  const [confirmClear, setConfirmClear] = useState(false)
  const health = useQuery({ queryKey: ['server-health'], queryFn: getHealth, retry: false, refetchInterval: 30_000 })
  const deployTx = import.meta.env.VITE_ARC_SNAKE_ARENA_TX as string | undefined

  const clearHistory = () => {
    saveHistory(identity, [])
    window.location.reload()
  }

  return (
    <div className="mx-auto grid w-full max-w-6xl gap-4 px-4 pb-24 pt-4 lg:grid-cols-2">
      <div className="space-y-4">
        <Section title="Appearance">
          <div className="py-3">
            <div className="mb-2 text-sm font-semibold">Theme</div>
            <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Theme">
              {(['dark', 'light'] as const).map((t) => (
                <button
                  key={t}
                  role="radio"
                  aria-checked={settings.theme === t}
                  className="btn capitalize"
                  style={settings.theme === t ? { borderColor: 'rgb(var(--green))', background: 'rgb(var(--green) / 0.12)' } : undefined}
                  onClick={() => updateSettings({ theme: t })}
                >
                  {t} mode
                </button>
              ))}
            </div>
          </div>
          <Toggle label="Reduce motion" hint="Fewer particles, no screen shake or pulsing grid" on={settings.reducedMotion} onChange={(v) => updateSettings({ reducedMotion: v })} />
        </Section>

        <Section title="Sound">
          <Toggle
            label="Background music"
            on={settings.music}
            onChange={(v) => {
              audio.unlock()
              updateSettings({ music: v })
            }}
          />
          <Toggle
            label="Sound effects"
            on={settings.sfx}
            onChange={(v) => {
              audio.unlock()
              updateSettings({ sfx: v })
              if (v) window.setTimeout(() => audio.play('eat'), 50)
            }}
          />
          <div className="py-3">
            <label htmlFor="vol" className="text-sm font-semibold">
              Volume {Math.round(settings.volume * 100)}%
            </label>
            <input
              id="vol"
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={settings.volume}
              onChange={(e) => updateSettings({ volume: Number(e.target.value) })}
              className="mt-2 w-full"
            />
          </div>
        </Section>

        <Section title="Gameplay">
          <div className="py-3">
            <div className="mb-2 text-sm font-semibold">Default difficulty</div>
            <DifficultyPicker />
          </div>
          <Toggle label="Touch D-pad" hint="Show on-screen arrows on phones and tablets. Swiping always works." on={settings.touchControls} onChange={(v) => updateSettings({ touchControls: v })} />
        </Section>
      </div>

      <div className="space-y-4">
        <Section title="Network and contract">
          <dl className="space-y-2 py-3 text-sm">
            <div className="flex justify-between gap-4">
              <dt className="text-muted">Network</dt>
              <dd className="font-semibold">
                {arcChain.name} ({ARC_CHAIN_ID})
              </dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-muted">RPC</dt>
              <dd className="font-mono-num break-all text-right text-xs">{arcChain.rpcUrls[0]}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-muted">Explorer</dt>
              <dd className="text-right text-xs">
                <a className="text-neon-blue underline" href={arcChain.explorerBase} target="_blank" rel="noopener noreferrer">
                  {arcChain.explorerBase.replace('https://', '')}
                </a>
              </dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-muted">Contract</dt>
              <dd className="text-right text-xs">
                {ARENA_ADDRESS ? (
                  <a className="font-mono-num inline-flex items-center gap-1 break-all text-neon-blue underline" href={addressUrl(ARENA_ADDRESS)} target="_blank" rel="noopener noreferrer">
                    {ARENA_ADDRESS.slice(0, 10)}...{ARENA_ADDRESS.slice(-6)} <ExternalLink size={12} />
                  </a>
                ) : (
                  'Not configured'
                )}
              </dd>
            </div>
            {deployTx && (
              <div className="flex justify-between gap-4">
                <dt className="text-muted">Deploy tx</dt>
                <dd className="text-right text-xs">
                  <a className="inline-flex items-center gap-1 text-neon-blue underline" href={txUrl(deployTx)} target="_blank" rel="noopener noreferrer">
                    View <ExternalLink size={12} />
                  </a>
                </dd>
              </div>
            )}
            <div className="flex justify-between gap-4">
              <dt className="text-muted">Score server</dt>
              <dd className="text-xs font-semibold" style={{ color: health.data?.ok ? 'rgb(var(--green))' : 'rgb(var(--danger))' }}>
                {health.isLoading ? 'Checking...' : health.data?.ok ? 'Online' : 'Offline (runs stay local)'}
              </dd>
            </div>
          </dl>
          {!wallet.isConnected && <p className="py-3 text-xs text-muted">Wallet connection is optional. Everything except onchain submission works as a guest.</p>}
        </Section>

        <Section title="Data">
          <div className="py-3">
            <p className="mb-3 text-xs text-muted">
              Clears the {records.length} locally stored {records.length === 1 ? 'game' : 'games'} for the current{' '}
              {wallet.address ? 'wallet' : 'guest'} profile. Onchain records are never affected.
            </p>
            {confirmClear ? (
              <div className="flex gap-2">
                <button className="btn btn-danger" onClick={clearHistory}>
                  <Trash2 size={16} /> Yes, clear history
                </button>
                <button className="btn" onClick={() => setConfirmClear(false)}>
                  Cancel
                </button>
              </div>
            ) : (
              <button className="btn btn-danger" onClick={() => setConfirmClear(true)} disabled={records.length === 0}>
                <Trash2 size={16} /> Clear local history
              </button>
            )}
          </div>
        </Section>
      </div>
    </div>
  )
}
