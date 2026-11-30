import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import type { UseQueryResult } from '@tanstack/react-query'
import { audio } from '@/game/audio'
import { useWallet, type WalletState } from '@/chain/useWallet'
import { useOnchainPlayer, type OnchainPlayer } from '@/chain/useArena'
import { readCheckoutToken } from '@/merchant/invoices'
import type { Totals } from '@/lib/achievements'
import {
  identityFor,
  loadHistory,
  loadSettings,
  saveHistory,
  saveSettings,
  totalsFromHistory,
  type GameRecord,
  type Settings,
} from '@/lib/storage'

export type View = 'home' | 'play' | 'leaderboard' | 'assistant' | 'merchant' | 'splitter' | 'swap' | 'checkout' | 'profile' | 'settings'

export interface AppContextValue {
  settings: Settings
  updateSettings: (patch: Partial<Settings>) => void
  view: View
  go: (v: View) => void
  howToOpen: boolean
  setHowToOpen: (open: boolean) => void
  wallet: WalletState
  identity: string
  records: GameRecord[]
  totals: Totals
  addRecord: (r: GameRecord) => void
  updateRecord: (id: string, patch: Partial<GameRecord>) => void
  onchain: UseQueryResult<OnchainPlayer>
}

const Ctx = createContext<AppContextValue | null>(null)

export function useApp(): AppContextValue {
  const v = useContext(Ctx)
  if (!v) throw new Error('useApp must be used inside AppProvider')
  return v
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<Settings>(loadSettings)
  // A shared checkout link (?inv=...) opens the customer checkout directly.
  const [view, setView] = useState<View>(() => (readCheckoutToken() ? 'checkout' : 'home'))
  const [howToOpen, setHowToOpen] = useState(false)
  const wallet = useWallet()
  const identity = identityFor(wallet.address)
  const [records, setRecords] = useState<GameRecord[]>(() => loadHistory(identity))
  const [loadedFor, setLoadedFor] = useState(identity)
  const onchain = useOnchainPlayer(wallet.address)

  // Reload history whenever the active identity (guest / wallet) changes.
  if (loadedFor !== identity) {
    setLoadedFor(identity)
    setRecords(loadHistory(identity))
  }

  useEffect(() => {
    const root = document.documentElement
    root.dataset.theme = settings.theme
    root.dataset.reducedMotion = String(settings.reducedMotion)
    audio.setVolume(settings.volume)
    audio.setMusic(settings.music)
    audio.setSfx(settings.sfx)
    saveSettings(settings)
  }, [settings])

  const go = useCallback((v: View) => {
    // Leaving checkout drops the invoice from the address bar so a reload does not reopen it.
    if (v !== 'checkout' && readCheckoutToken()) window.history.replaceState(null, '', window.location.pathname)
    setView(v)
  }, [])

  const updateSettings = useCallback((patch: Partial<Settings>) => setSettings((s) => ({ ...s, ...patch })), [])

  const addRecord = useCallback(
    (r: GameRecord) => {
      setRecords((prev) => {
        const next = [r, ...prev]
        saveHistory(identity, next)
        return next
      })
    },
    [identity],
  )

  const updateRecord = useCallback(
    (id: string, patch: Partial<GameRecord>) => {
      setRecords((prev) => {
        const next = prev.map((r) => (r.id === id ? { ...r, ...patch } : r))
        saveHistory(identity, next)
        return next
      })
    },
    [identity],
  )

  const totals = useMemo(() => totalsFromHistory(records), [records])

  const value = useMemo<AppContextValue>(
    () => ({
      settings,
      updateSettings,
      view,
      go,
      howToOpen,
      setHowToOpen,
      wallet,
      identity,
      records,
      totals,
      addRecord,
      updateRecord,
      onchain,
    }),
    [settings, updateSettings, go, view, howToOpen, wallet, identity, records, totals, addRecord, updateRecord, onchain],
  )

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}
