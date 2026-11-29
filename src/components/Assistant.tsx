import { useEffect, useRef, useState, type FormEvent } from 'react'
import { motion } from 'framer-motion'
import { AlertCircle, Bot, CheckCircle2, ExternalLink, Loader2, Send, User } from 'lucide-react'
import { TokenUSDC } from '@web3icons/react'
import { zeroAddress } from 'viem'
import { arcChain, shortAddress, txUrl } from '@/chain/arena'
import { useLeaderboard } from '@/chain/useArena'
import { parseMessage, type Draft } from '@/assistant/parse'
import { loadPayments, savePayment, useUsdcPayment } from '@/assistant/usePayment'
import { formatUsdc, parseUsdc } from '@/onchain-money'
import { useApp } from '@/state/AppContext'

type CardPhase = 'review' | 'switching' | 'signing' | 'confirming' | 'success' | 'error' | 'cancelled'

interface Card {
  to: `0x${string}`
  label?: string
  amount: string
  phase: CardPhase
  txHash?: `0x${string}`
  error?: string
}

interface Msg {
  id: string
  role: 'user' | 'assistant'
  text: string
  card?: Card
  links?: { label: string; href: string }[]
}

const uid = (): string => Math.random().toString(36).slice(2, 10)

const HELP =
  'I can send USDC on Arc Testnet and tip players from the leaderboard. Try "send 0.25 USDC to 0x...", "tip rank 1 0.10 USDC", "my balance" or "recent payments". I will always show a summary and wait for your confirmation before anything is sent.'

const CHIPS = [
  { label: 'My balance', text: 'What is my balance?', send: true },
  { label: 'Tip rank 1', text: 'Tip rank 1 0.10 USDC', send: true },
  { label: 'Send USDC', text: 'Send 0.25 USDC to 0x', send: false },
  { label: 'Recent payments', text: 'Show my recent payments', send: true },
]

const PHASE_TEXT: Record<CardPhase, string> = {
  review: '',
  switching: `Approve the switch to ${arcChain.name} in your wallet...`,
  signing: 'Confirm the transfer in your wallet...',
  confirming: `Waiting for ${arcChain.name} to confirm...`,
  success: 'Payment confirmed onchain.',
  error: '',
  cancelled: 'You cancelled this payment in your wallet.',
}

export function Assistant() {
  const { wallet, identity } = useApp()
  const board = useLeaderboard()
  const pay = useUsdcPayment()
  const [messages, setMessages] = useState<Msg[]>([
    { id: 'hello', role: 'assistant', text: `Hi, I am your payment assistant for ${arcChain.name}. ${HELP}` },
  ])
  const [draft, setDraft] = useState<Draft | null>(null)
  const [input, setInput] = useState('')
  const endRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' })
  }, [messages])

  const say = (text: string, extra?: Partial<Msg>) =>
    setMessages((m) => [...m, { id: uid(), role: 'assistant', text, ...extra }])

  const patchCard = (id: string, patch: Partial<Card>) =>
    setMessages((m) => m.map((x) => (x.id === id && x.card ? { ...x, card: { ...x.card, ...patch } } : x)))

  const handle = (raw: string) => {
    const text = raw.trim()
    if (!text) return
    setMessages((m) => [...m, { id: uid(), role: 'user', text }])
    const p = parseMessage(text)

    if (p.verb === 'cancel') {
      setDraft(null)
      say('Okay, I dropped that request.')
      return
    }
    if (p.verb === 'help') return say(HELP)
    if (p.verb === 'balance') {
      if (!wallet.isConnected) return say('Connect your wallet and I can read your USDC balance.')
      if (pay.balanceRaw === undefined) return say('I could not read your balance yet. Try again in a moment.')
      const bal = formatUsdc(pay.balanceRaw)
      return say(
        pay.balanceRaw === 0n
          ? `Your USDC balance on ${arcChain.name} is 0. Use "Get test USDC" in the sidebar to top up.`
          : `Your USDC balance on ${arcChain.name} is ${bal} USDC. This same balance also pays gas on Arc.`,
      )
    }
    if (p.verb === 'history') {
      const list = loadPayments(identity)
      if (list.length === 0) return say('You have not sent any payments through me on this device yet.')
      return say(`Your last ${Math.min(5, list.length)} payment${list.length > 1 ? 's' : ''} on this device:`, {
        links: list.slice(0, 5).map((r) => ({
          label: `${r.amount} USDC to ${r.label ?? shortAddress(r.to)}`,
          href: txUrl(r.txHash),
        })),
      })
    }

    const isPaymentTalk = p.verb === 'pay' || p.verb === 'tip'
    const isFill = !isPaymentTalk && draft !== null && Boolean(p.to ?? p.target ?? p.amount ?? p.badAddress ?? p.amountError)
    if (!isPaymentTalk && !isFill) {
      return say('I did not understand that. ' + HELP)
    }
    if (p.badAddress) return say('That address is not valid. Please paste the full 0x address again (check for typos).')
    if (p.amountError) return say(p.amountError)

    const next: Draft = isFill && draft ? { ...draft } : {}
    if (p.to) {
      next.to = p.to
      next.label = undefined
    }
    if (p.amount) next.amount = p.amount
    if (p.target && !p.to) {
      if (!board.data) {
        setDraft(next)
        return say(
          board.isLoading
            ? 'The leaderboard is still loading. Ask again in a moment.'
            : 'I could not read the leaderboard right now. Paste a wallet address instead.',
        )
      }
      const rank = p.target.type === 'top' ? 1 : p.target.rank
      const entry = board.data.entries[rank - 1]
      if (!entry) {
        setDraft(next)
        return say(`There is no verified player at rank ${rank} yet.`)
      }
      next.to = entry.player
      next.label = `Rank #${rank} (${shortAddress(entry.player)})`
    }

    if (!next.to) {
      setDraft(next)
      return say('Who should receive it? Paste a wallet address, or say "tip rank 1".')
    }
    if (!next.amount) {
      setDraft(next)
      return say(`How much USDC should I send to ${next.label ?? shortAddress(next.to)}?`)
    }
    if (next.to === zeroAddress) {
      setDraft(null)
      return say('Arc rejects transfers to the zero address, so I will not prepare that one.')
    }
    if (wallet.address && next.to.toLowerCase() === wallet.address.toLowerCase()) {
      setDraft(null)
      return say('That is your own address. Sending to yourself would only cost gas.')
    }
    setDraft(null)
    say('Here is the payment. Check it carefully, then confirm.', {
      card: { to: next.to, label: next.label, amount: next.amount, phase: 'review' },
    })
  }

  const confirm = async (msg: Msg) => {
    const card = msg.card
    if (!card) return
    if (!wallet.isConnected) return void wallet.connect()
    const raw = parseUsdc(card.amount)
    if (pay.balanceRaw !== undefined && raw > pay.balanceRaw) {
      return patchCard(msg.id, { phase: 'error', error: `Your balance is ${formatUsdc(pay.balanceRaw)} USDC, which is less than this payment.` })
    }
    patchCard(msg.id, { phase: 'signing', error: undefined })
    const out = await pay.send(card.to, raw, (phase, hash) => patchCard(msg.id, { phase, txHash: hash }))
    if (out.hash && !out.error) {
      savePayment(identity, { id: uid(), at: Date.now(), to: card.to, amount: card.amount, txHash: out.hash, label: card.label })
      patchCard(msg.id, { phase: 'success', txHash: out.hash })
      say(`Sent ${card.amount} USDC to ${card.label ?? shortAddress(card.to)}.`)
    } else if (out.cancelled) {
      patchCard(msg.id, { phase: 'cancelled' })
    } else {
      patchCard(msg.id, { phase: 'error', error: out.error, txHash: out.hash })
    }
  }

  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    const t = input
    setInput('')
    handle(t)
  }

  const busy = messages.some((m) => m.card && ['switching', 'signing', 'confirming'].includes(m.card.phase))

  return (
    <div className="mx-auto w-full max-w-3xl px-4 pb-24 pt-4">
      <section className="panel flex flex-col overflow-hidden" style={{ minHeight: 'min(640px, calc(100dvh - 190px))' }}>
        <div className="flex items-center gap-3 border-b border-line/15 px-5 py-4">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-neon-blue/15 text-neon-blue">
            <Bot size={20} />
          </span>
          <div className="min-w-0 flex-1">
            <h1 className="font-display text-lg font-bold leading-tight">Payment Assistant</h1>
            <p className="text-xs text-muted">Send USDC or tip leaderboard players by typing a request</p>
          </div>
          <span className="chip hidden sm:inline-flex">
            <TokenUSDC variant="branded" size={14} /> {arcChain.name}
          </span>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto px-4 py-4" role="log" aria-live="polite" aria-label="Conversation">
          {messages.map((m) => (
            <motion.div
              key={m.id}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              className={`flex gap-2 ${m.role === 'user' ? 'justify-end' : ''}`}
            >
              {m.role === 'assistant' && (
                <span className="mt-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-neon-blue/15 text-neon-blue">
                  <Bot size={14} />
                </span>
              )}
              <div className={`max-w-[85%] ${m.role === 'user' ? 'order-first' : ''}`}>
                <div
                  className={`rounded-2xl px-4 py-2.5 text-sm ${m.role === 'user' ? 'bg-neon-green/90 text-[rgb(var(--on-accent))]' : 'panel-inner'}`}
                >
                  {m.text}
                </div>
                {m.links && (
                  <ul className="mt-2 space-y-1">
                    {m.links.map((l) => (
                      <li key={l.href}>
                        <a className="inline-flex items-center gap-1 text-xs text-neon-blue underline" href={l.href} target="_blank" rel="noopener noreferrer">
                          {l.label} <ExternalLink size={11} />
                        </a>
                      </li>
                    ))}
                  </ul>
                )}
                {m.card && <PaymentCard msg={m} card={m.card} balance={pay.balanceRaw} connected={wallet.isConnected} onConfirm={() => void confirm(m)} onCancel={() => patchCard(m.id, { phase: 'cancelled' })} />}
              </div>
              {m.role === 'user' && (
                <span className="mt-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-neon-green/20 text-neon-green">
                  <User size={14} />
                </span>
              )}
            </motion.div>
          ))}
          <div ref={endRef} />
        </div>

        <div className="border-t border-line/15 px-4 py-3">
          <div className="scroll-x mb-2 flex gap-2">
            {CHIPS.map((c) => (
              <button
                key={c.label}
                className="chip shrink-0 cursor-pointer hover:border-neon-blue/60"
                onClick={() => {
                  if (c.send) handle(c.text)
                  else {
                    setInput(c.text)
                    inputRef.current?.focus()
                  }
                }}
              >
                {c.label}
              </button>
            ))}
          </div>
          <form onSubmit={onSubmit} className="flex gap-2">
            <input
              ref={inputRef}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder='e.g. "send 0.25 USDC to 0x..."'
              aria-label="Message the payment assistant"
              autoComplete="off"
              className="min-h-[44px] min-w-0 flex-1 rounded-xl border border-line/30 bg-surface px-4 text-sm text-ink placeholder:text-muted"
            />
            <button className="btn btn-primary px-4" type="submit" disabled={!input.trim() || busy} aria-label="Send message">
              <Send size={16} />
            </button>
          </form>
          <p className="mt-2 text-[11px] text-muted">
            Requests are interpreted in your browser with simple command matching, not an external AI model. Testnet USDC only.
          </p>
        </div>
      </section>
    </div>
  )
}

function PaymentCard({
  card,
  balance,
  connected,
  onConfirm,
  onCancel,
}: {
  msg: Msg
  card: Card
  balance: bigint | undefined
  connected: boolean
  onConfirm: () => void
  onCancel: () => void
}) {
  const working = ['switching', 'signing', 'confirming'].includes(card.phase)
  const final = card.phase === 'success' || card.phase === 'cancelled'
  const short = balance !== undefined && parseUsdc(card.amount) > balance

  return (
    <div className="panel-inner mt-2 overflow-hidden" style={{ minWidth: 260 }}>
      <div className="h-0.5" style={{ background: 'linear-gradient(90deg, rgb(var(--blue)), rgb(var(--green)))' }} />
      <dl className="space-y-2 px-4 py-3 text-sm">
        <div className="flex justify-between gap-4">
          <dt className="text-muted">To</dt>
          <dd className="text-right">
            {card.label && <div className="font-semibold">{card.label}</div>}
            <div className="font-mono-num break-all text-xs">{card.to}</div>
          </dd>
        </div>
        <div className="flex justify-between gap-4">
          <dt className="text-muted">Amount</dt>
          <dd className="font-display font-mono-num text-xl font-bold">{card.amount} USDC</dd>
        </div>
        <div className="flex justify-between gap-4">
          <dt className="text-muted">Network</dt>
          <dd>{arcChain.name}</dd>
        </div>
        {connected && balance !== undefined && (
          <div className="flex justify-between gap-4">
            <dt className="text-muted">Your balance</dt>
            <dd className="font-mono-num">{formatUsdc(balance)} USDC</dd>
          </div>
        )}
      </dl>
      <div className="space-y-2 px-4 pb-4">
        {short && !final && !working && (
          <p className="flex items-center gap-1.5 text-xs text-neon-danger" role="alert">
            <AlertCircle size={14} /> Not enough USDC. Use Get test USDC in the sidebar.
          </p>
        )}
        {card.phase === 'error' && (
          <p className="flex items-start gap-1.5 text-xs text-neon-danger" role="alert">
            <AlertCircle size={14} className="mt-px shrink-0" /> {card.error ?? 'The payment failed.'}
          </p>
        )}
        {PHASE_TEXT[card.phase] && (
          <p className="flex items-center gap-1.5 text-xs" role="status" style={{ color: card.phase === 'success' ? 'rgb(var(--green))' : 'rgb(var(--muted))' }}>
            {working ? <Loader2 size={14} className="animate-spin" /> : card.phase === 'success' ? <CheckCircle2 size={14} /> : null}
            {PHASE_TEXT[card.phase]}
          </p>
        )}
        {card.txHash && (
          <a className="inline-flex items-center gap-1 text-xs text-neon-blue underline" href={txUrl(card.txHash)} target="_blank" rel="noopener noreferrer">
            View transaction <ExternalLink size={12} />
          </a>
        )}
        {!final && (
          <div className="grid grid-cols-2 gap-2">
            <button className="btn btn-primary" onClick={onConfirm} disabled={working || (connected && short)}>
              {working ? <Loader2 size={16} className="animate-spin" /> : null}
              {!connected ? 'Connect wallet' : card.phase === 'error' ? 'Retry' : 'Confirm and send'}
            </button>
            <button className="btn" onClick={onCancel} disabled={working}>
              Cancel
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
