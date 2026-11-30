import { ArrowLeftRight, Bot, Gamepad2, Home, Moon, Settings, Split, Store, Sun, Trophy, User, Volume2, VolumeX } from 'lucide-react'
import { audio } from '@/game/audio'
import { useApp, type View } from '@/state/AppContext'
import { Logo } from './Logo'
import { WalletButton } from './WalletButton'

const TABS: { view: View; label: string; icon: typeof Home }[] = [
  { view: 'home', label: 'Home', icon: Home },
  { view: 'play', label: 'Play', icon: Gamepad2 },
  { view: 'leaderboard', label: 'Leaderboard', icon: Trophy },
  { view: 'assistant', label: 'Assistant', icon: Bot },
  { view: 'merchant', label: 'Merchant', icon: Store },
  { view: 'splitter', label: 'Split', icon: Split },
  { view: 'swap', label: 'Swap', icon: ArrowLeftRight },
  { view: 'profile', label: 'Profile', icon: User },
  { view: 'settings', label: 'Settings', icon: Settings },
]

export function Header() {
  const { view, go, settings, updateSettings } = useApp()
  const muted = !settings.music && !settings.sfx

  const toggleSound = () => {
    audio.unlock()
    const next = muted
    updateSettings({ music: next, sfx: next })
  }

  return (
    <header className="mx-auto w-full max-w-6xl px-4 pt-4">
      <div className="flex items-center justify-between gap-3">
        <button className="text-left" onClick={() => go('home')} aria-label="ARC SNAKE ARENA home">
          <Logo />
        </button>
        <div className="flex items-center gap-2">
          <button
            className="btn px-3"
            onClick={toggleSound}
            aria-label={muted ? 'Unmute sound' : 'Mute sound'}
            aria-pressed={muted}
          >
            {muted ? <VolumeX size={18} /> : <Volume2 size={18} />}
          </button>
          <button
            className="btn px-3"
            onClick={() => updateSettings({ theme: settings.theme === 'dark' ? 'light' : 'dark' })}
            aria-label={settings.theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          >
            {settings.theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
          </button>
          <WalletButton />
        </div>
      </div>
      <nav className="scroll-x mt-3 flex gap-1" aria-label="Main">
        {TABS.map(({ view: v, label, icon: Icon }) => (
          <button
            key={v}
            className="tab"
            aria-current={view === v ? 'page' : undefined}
            onClick={() => {
              audio.unlock()
              audio.play('click')
              go(v)
            }}
          >
            <Icon size={16} /> {label}
          </button>
        ))}
      </nav>
    </header>
  )
}
