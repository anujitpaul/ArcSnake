import { useRef, useState } from 'react'
import { toast } from 'sonner'
import { AlertCircle, CheckCircle2, Circle, ExternalLink, Loader2, Plus, RotateCcw, Split, Trash2, Wallet } from 'lucide-react'
import { arcChain, shortAddress, txUrl } from '@/chain/arena'
import { useUsdcPayment } from '@/assistant/usePayment'
import { validatePrice } from '@/merchant/invoices'
import { formatUsdc } from '@/onchain-money'
import {
  MAX_RECIPIENTS,
  bpsToPercent,
  equalPercents,
  loadSplits,
  planSplit,
  saveSplit,
  type RecipientInput,
  type SplitLine,
} from '@/splitter/split'
import { useApp } from '@/state/AppContext'
import { formatDate } from './parts'

type Step = 'pending' | 'signing' | 'confirming' | 'done' | 'failed'

interface Progress {
  line: SplitLine
  step: Step
  tx?: `0x${string}`
  error?: string
}

const uid = (): string => Math.random().toString(36).slice(2, 9)
const blank = (percent: string): RecipientInput => ({ id: uid(), address: '', percent })

const inputCls =
  'min-h-[44px] w-full rounded-xl border border-line/30 bg-surface px-3 text-sm text-ink placeholder:text-muted disabled:opacity-60'

export function Splitter() {
  const { wallet, identity } = useApp()
  const pay = useUsdcPayment()
  const [total, setTotal] = useState('')
  const [rows, setRows] = useState<RecipientInput[]>(() => equalPercents(2).map(blank))
  const [progress, setProgress] = useState<Progress[] | null>(null)
  const [running, setRunning] = useState(false)
  const [history, setHistory] = useState(() => loadSplits(identity))
  const ref = useRef<Progress[]>([])
  const totalPrice = validatePrice(total)
  const plan = planSplit(totalPrice.raw ?? null, rows, wallet.address)
  const locked = progress !== null
  const allDone = progress?.every((p) => p.step === 'done') ?? false
  const short = pay.balanceRaw !== undefined && totalPrice.raw !== undefined && totalPrice.raw > pay.balanceRaw

  const setRow = (id: string, patch: Partial<RecipientInput>) => setRows((r) => r.map((x) => (x.id === id ? { ...x, ...patch } : x)))
  const sync = () => setProgress(ref.current.map((p) => ({ ...p })))

  const equalise = () => {
    const eq = equalPercents(rows.length)
    setRows((r) => r.map((x, i) => ({ ...x, percent: eq[i] })))
  }
  const addRow = () => {
    const n = rows.length + 1
    const eq = equalPercents(n)
    setRows((r) => [...r.map((x, i) => ({ ...x, percent: eq[i] })), blank(eq[n - 1])])
  }
  const removeRow = (id: string) => setRows((r) => r.filter((x) => x.id !== id))

  const run = async () => {
    if (!wallet.isConnected) return void wallet.connect()
    if (!plan.lines) return
    if (!locked) {
      ref.current = plan.lines.map((line) => ({ line, step: 'pending' as Step }))
      sync()
    }
    setRunning(true)
    for (const item of ref.current) {
      if (item.step === 'done') continue
      item.step = 'signing'
      item.error = undefined
      sync()
      const out = await pay.send(item.line.to, item.line.amount, (p, hash) => {
        item.step = p === 'confirming' ? 'confirming' : 'signing'
        if (hash) item.tx = hash
        sync()
      })
      if (out.hash && !out.error) {
        item.step = 'done'
        item.tx = out.hash
        sync()
      } else {
        item.step = 'failed'
        item.error = out.cancelled ? 'Cancelled in your wallet.' : (out.error ?? 'Transfer failed.')
        sync()
        setRunning(false)
        return
      }
    }
    setRunning(false)
    const items = ref.current.flatMap((p) => (p.tx ? [{ to: p.line.to, amount: formatUsdc(p.line.amount), txHash: p.tx }] : []))
    const sum = ref.current.reduce((s, p) => s + p.line.amount, 0n)
    saveSplit(identity, formatUsdc(sum), items)
    setHistory(loadSplits(identity))
    toast.success('Split complete')
  }

  const reset = () => {
    ref.current = []
    setProgress(null)
    setTotal('')
    setRows(equalPercents(2).map(blank))
  }

  const shareTotal = plan.totalBps

  return (
    <div className="mx-auto w-full max-w-3xl space-y-4 px-4 pb-24 pt-4">
      <section className="panel p-5 sm:p-6">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-neon-purple/15 text-neon-purple">
            <Split size={20} />
          </span>
          <div>
            <h1 className="font-display text-xl font-bold leading-tight">Payment Splitter</h1>
            <p className="text-xs text-muted">Send one amount of USDC to several wallets by percentage on {arcChain.name}</p>
          </div>
        </div>

        <div className="mt-5">
          <label htmlFor="split-total" className="label">
            Total to split (USDC)
          </label>
          <input
            id="split-total"
            inputMode="decimal"
            value={total}
            disabled={locked}
            onChange={(e) => setTotal(e.target.value)}
            placeholder="10.00"
            className={`${inputCls} font-mono-num mt-1 text-lg`}
          />
          {total && totalPrice.error && <p className="mt-1 text-xs text-neon-danger">{totalPrice.error}</p>}
        </div>

        <div className="mt-5 flex items-center justify-between">
          <div className="label">Recipients ({rows.length}/{MAX_RECIPIENTS})</div>
          <div className="flex gap-2">
            <button className="btn min-h-[36px] px-3 text-xs" onClick={equalise} disabled={locked}>
              Equal split
            </button>
            <button className="btn min-h-[36px] px-3 text-xs" onClick={addRow} disabled={locked || rows.length >= MAX_RECIPIENTS}>
              <Plus size={14} /> Add
            </button>
          </div>
        </div>

        <ul className="mt-2 space-y-2">
          {rows.map((r, i) => {
            const line = plan.lines?.[i]
            return (
              <li key={r.id} className="panel-inner p-3">
                <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_96px_auto]">
                  <input
                    aria-label={`Recipient ${i + 1} address`}
                    value={r.address}
                    disabled={locked}
                    onChange={(e) => setRow(r.id, { address: e.target.value.trim() })}
                    placeholder="0x... wallet address"
                    className={`${inputCls} font-mono-num text-xs`}
                  />
                  <div className="relative">
                    <input
                      aria-label={`Recipient ${i + 1} share in percent`}
                      inputMode="decimal"
                      value={r.percent}
                      disabled={locked}
                      onChange={(e) => setRow(r.id, { percent: e.target.value })}
                      className={`${inputCls} font-mono-num pr-8 text-right`}
                    />
                    <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted">%</span>
                  </div>
                  <button className="btn px-3" onClick={() => removeRow(r.id)} disabled={locked || rows.length <= 2} aria-label={`Remove recipient ${i + 1}`}>
                    <Trash2 size={16} />
                  </button>
                </div>
                {line && <div className="font-mono-num mt-2 text-xs text-muted">Receives {formatUsdc(line.amount)} USDC</div>}
              </li>
            )
          })}
        </ul>

        <div className="mt-3 flex items-center justify-between text-sm">
          <span className="text-muted">Shares total</span>
          <span className="font-mono-num font-bold" style={{ color: shareTotal === 10000 ? 'rgb(var(--green))' : 'rgb(var(--warn))' }}>
            {bpsToPercent(shareTotal) || '0'}%
          </span>
        </div>

        {!locked && plan.errors.length > 0 && (total || rows.some((r) => r.address)) && (
          <ul className="mt-3 space-y-1 text-xs text-neon-warn" role="status">
            {plan.errors.slice(0, 3).map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
        )}
        {short && !locked && (
          <p className="mt-3 flex items-center gap-1.5 text-xs text-neon-danger" role="alert">
            <AlertCircle size={14} /> Your balance is {formatUsdc(pay.balanceRaw ?? 0n)} USDC. Use Get test USDC in the sidebar.
          </p>
        )}

        {!locked && (
          <>
            <button className="btn btn-primary mt-5 min-h-[52px] w-full text-base" onClick={() => void run()} disabled={wallet.isConnected && (!plan.lines || short)}>
              {wallet.isConnected ? <Split size={18} /> : <Wallet size={18} />}
              {wallet.isConnected ? `Send split${plan.lines ? ` (${plan.lines.length} transfers)` : ''}` : 'Connect wallet to split'}
            </button>
            <p className="mt-2 text-[11px] text-muted">
              Each recipient is a separate USDC transfer, so your wallet asks you to confirm once per recipient. If one fails you can
              retry the rest. Transfers cannot be undone.
            </p>
          </>
        )}
      </section>

      {progress && (
        <section className="panel p-5 sm:p-6" aria-live="polite">
          <h2 className="font-display text-lg font-bold">{allDone ? 'Split complete' : 'Sending'}</h2>
          <ul className="mt-3 space-y-2">
            {progress.map((p) => (
              <li key={p.line.to} className="panel-inner flex items-start gap-3 px-4 py-3 text-sm">
                <span className="mt-0.5">
                  {p.step === 'done' ? (
                    <CheckCircle2 size={18} className="text-neon-green" />
                  ) : p.step === 'failed' ? (
                    <AlertCircle size={18} className="text-neon-danger" />
                  ) : p.step === 'pending' ? (
                    <Circle size={18} className="text-muted" />
                  ) : (
                    <Loader2 size={18} className="animate-spin text-neon-blue" />
                  )}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="font-mono-num text-xs">{shortAddress(p.line.to)}</div>
                  <div className="text-xs text-muted">
                    {p.step === 'signing' && 'Confirm in your wallet...'}
                    {p.step === 'confirming' && `Waiting for ${arcChain.name}...`}
                    {p.step === 'pending' && 'Waiting'}
                    {p.step === 'failed' && <span className="text-neon-danger">{p.error}</span>}
                    {p.step === 'done' && 'Sent'}
                  </div>
                </div>
                <div className="text-right">
                  <div className="font-mono-num font-bold">{formatUsdc(p.line.amount)}</div>
                  {p.tx && (
                    <a className="inline-flex items-center gap-1 text-xs text-neon-blue underline" href={txUrl(p.tx)} target="_blank" rel="noopener noreferrer">
                      Tx <ExternalLink size={11} />
                    </a>
                  )}
                </div>
              </li>
            ))}
          </ul>
          <div className="mt-4 flex flex-wrap gap-2">
            {!allDone && !running && (
              <button className="btn btn-primary" onClick={() => void run()}>
                <RotateCcw size={16} /> Retry remaining
              </button>
            )}
            {(allDone || !running) && (
              <button className="btn" onClick={reset} disabled={!allDone && progress.some((p) => p.step === 'done')}>
                {allDone ? 'New split' : 'Discard'}
              </button>
            )}
          </div>
          {!allDone && !running && progress.some((p) => p.step === 'done') && (
            <p className="mt-2 text-xs text-muted">Some transfers already went through, so the plan stays locked until the rest are sent.</p>
          )}
        </section>
      )}

      {history.length > 0 && (
        <section className="panel p-5 sm:p-6">
          <h2 className="font-display text-lg font-bold">Recent splits</h2>
          <ul className="mt-3 space-y-2">
            {history.slice(0, 5).map((h) => (
              <li key={h.id} className="panel-inner px-4 py-3 text-sm">
                <div className="flex justify-between">
                  <span className="font-semibold">{h.total} USDC to {h.items.length} wallets</span>
                  <span className="text-xs text-muted">{formatDate(h.at)}</span>
                </div>
                <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1">
                  {h.items.map((it) => (
                    <a key={it.txHash} className="inline-flex items-center gap-1 text-xs text-neon-blue underline" href={txUrl(it.txHash)} target="_blank" rel="noopener noreferrer">
                      {shortAddress(it.to)} {it.amount} <ExternalLink size={10} />
                    </a>
                  ))}
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}
