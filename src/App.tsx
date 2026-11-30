import { AppProvider, useApp } from '@/state/AppContext'
import { Assistant } from '@/components/Assistant'
import { Checkout } from '@/components/Checkout'
import { GameScreen } from '@/components/GameScreen'
import { Header } from '@/components/Header'
import { Home } from '@/components/Home'
import { HowToPlay } from '@/components/HowToPlay'
import { LeaderboardCard } from '@/components/Leaderboard'
import { Merchant } from '@/components/Merchant'
import { Profile } from '@/components/Profile'
import { Splitter } from '@/components/Splitter'
import { Swap } from '@/components/Swap'
import { SettingsScreen } from '@/components/Settings'

function Screen() {
  const { view } = useApp()
  switch (view) {
    case 'play':
      return <GameScreen />
    case 'leaderboard':
      return (
        <div className="mx-auto w-full max-w-3xl px-4 pb-24 pt-4">
          <LeaderboardCard />
        </div>
      )
    case 'assistant':
      return <Assistant />
    case 'merchant':
      return <Merchant />
    case 'splitter':
      return <Splitter />
    case 'swap':
      return <Swap />
    case 'checkout':
      return <Checkout />
    case 'profile':
      return <Profile />
    case 'settings':
      return <SettingsScreen />
    default:
      return <Home />
  }
}

export default function App() {
  return (
    <AppProvider>
      <div className="min-h-dvh">
        <Header />
        <main>
          <Screen />
        </main>
        <HowToPlay />
      </div>
    </AppProvider>
  )
}
