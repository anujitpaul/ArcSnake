import { useEffect } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { X } from 'lucide-react'
import { FOOD_BASE_POINTS, FOOD_PER_LEVEL } from '@/game/engine'
import { useApp } from '@/state/AppContext'

const FOODS = [
  { name: 'Orb', color: 'var(--blue)', points: FOOD_BASE_POINTS.normal, note: 'Always available' },
  { name: 'Crystal', color: 'var(--purple)', points: FOOD_BASE_POINTS.rare, note: 'Appears occasionally' },
  { name: 'Star', color: 'var(--warn)', points: FOOD_BASE_POINTS.bonus, note: 'Bonus: vanishes when its ring runs out' },
]

export function HowToPlay() {
  const { howToOpen, setHowToOpen } = useApp()

  useEffect(() => {
    if (!howToOpen) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setHowToOpen(false)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [howToOpen, setHowToOpen])

  return (
    <AnimatePresence>
      {howToOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-[70] flex items-end justify-center bg-black/60 p-0 backdrop-blur-sm sm:items-center sm:p-4"
          onClick={() => setHowToOpen(false)}
        >
          <motion.div
            initial={{ y: 40, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 40, opacity: 0 }}
            transition={{ type: 'spring', stiffness: 300, damping: 30 }}
            role="dialog"
            aria-modal="true"
            aria-label="How to play"
            className="panel max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-b-none p-6 sm:rounded-b-[20px]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between">
              <h2 className="font-display text-2xl font-bold">How to Play</h2>
              <button className="btn px-3" onClick={() => setHowToOpen(false)} aria-label="Close">
                <X size={18} />
              </button>
            </div>

            <h3 className="label mt-4">Controls</h3>
            <ul className="mt-2 space-y-1 text-sm">
              <li>Desktop: arrow keys or WASD. Space or P pauses.</li>
              <li>Mobile: swipe on the arena or use the on-screen D-pad.</li>
            </ul>

            <h3 className="label mt-5">Food</h3>
            <div className="mt-2 grid gap-2">
              {FOODS.map((f) => (
                <div key={f.name} className="panel-inner flex items-center gap-3 px-3 py-2.5">
                  <span className="h-4 w-4 rounded-full" style={{ background: `rgb(${f.color})`, boxShadow: `0 0 12px rgb(${f.color} / 0.8)` }} />
                  <span className="text-sm font-semibold">{f.name}</span>
                  <span className="text-xs text-muted">{f.note}</span>
                  <span className="font-mono-num ml-auto text-sm font-bold">{f.points}</span>
                </div>
              ))}
            </div>
            <p className="mt-2 text-xs text-muted">Base points; Medium pays 1.5x and Hard 2x.</p>

            <h3 className="label mt-5">Rules</h3>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
              <li>Hitting a wall, your own body or an obstacle ends the game.</li>
              <li>Every {FOOD_PER_LEVEL} food raises the level: the snake speeds up and obstacles can appear.</li>
              <li>Hard adds obstacles from level 2, Medium from level 4, Easy from level 6.</li>
            </ul>

            <h3 className="label mt-5">Verified scores</h3>
            <p className="mt-2 text-sm text-muted">
              Guest scores stay on your device. With a wallet connected before the game starts, the run gets a server
              session. When it ends, the server replays your moves and signs the result, and you submit it to the contract
              on Arc Testnet. Nobody, including you, can post an arbitrary score.
            </p>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
