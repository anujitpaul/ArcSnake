import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { usePublicClient } from 'wagmi'
import { Ban, Code2, ExternalLink, FileText, Link2, Loader2, Plus, RefreshCw, Sparkles, Store } from 'lucide-react'
import { ARC_CHAIN_ID, arcChain, shortAddress, txUrl } from '@/chain/arena'
import { findPayments, verifyTransaction } from '@/merchant/detect'
import {
  MAX_MEMO,
  checkoutLink,
  isExpired,
  loadInvoices,
  newInvoiceId,
  saveInvoices,
  uniqueAmountDue,
  validatePrice,
  type Invoice,
} from '@/merchant/invoices'
import type { InvoiceDetails } from '@/merchant/smart'
import { formatUsdc } from '@/onchain-money'
import { useApp } from '@/state/AppContext'
import { EmptyState, Stat, formatDate } from './parts'
import { InvoiceDocument } from './InvoiceDocument'
import { SmartInvoice } from './SmartInvoice'
import { WebhooksPanel } from './WebhooksPanel'

const EXPIRIES = [
  { label: '1 hour', ms: 3_600_000 },
  { label: '24 hours', ms: 86_400_000 },
  { label: '7 days', ms: 604_800_000 },
  { label: 'No expiry', ms: 0 },
]

const copy = (text: string, ok: string) => void navigator.clipboard.writeText(text).then(() => toast.success(ok))

function InvoiceRow({ inv, onCancel, onView }: { inv: Invoice; onCancel: () => void; onView: () => void }) {
  const [link, setLink] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    void checkoutLink(inv).then((l) => live && setLink(l))
    return () => {
      live = false
    }
  }, [inv])
  const expired = inv.status === 'open' && isExpired(inv.expiresAt)
  const label = inv.status === 'open' ? (expired ? 'Expired, still watching' : 'Awaiting payment') : inv.status === 'paid' ? 'Paid' : 'Cancelled'
  const color = inv.status === 'paid' ? 'var(--green)' : inv.status === 'cancelled' ? 'var(--muted)' : expired ? 'var(--warn)' : 'var(--blue)'

  return (
    <li className="panel-inner p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="truncate text-sm font-semibold">{inv.memo || `Invoice ${inv.id}`}</div>
          <div className="text-xs text-muted">
            {formatDate(inv.createdAt)} · ref {inv.id}
          </div>
        </div>
        <div className="text-right">
          <div className="font-display font-mono-num text-lg font-bold">{formatUsdc(BigInt(inv.amountDue))} USDC</div>
          <span className="chip" style={{ color: `rgb(${color})`, borderColor: `rgb(${color} / 0.45)` }}>
            {label}
          </span>
        </div>
      </div>
      {inv.status !== 'open' && inv.details && (
        <button className="btn mt-3 min-h-[40px] px-3 text-[13px]" onClick={onView}>
          <FileText size={14} /> Invoice
        </button>
      )}
      {inv.status === 'paid' && inv.paidTx && (
        <div className="mt-2 text-xs text-muted">
          Paid by <span className="font-mono-num">{inv.payer ? shortAddress(inv.payer) : 'unknown'}</span> ·{' '}
          <a className="inline-flex items-center gap-1 text-neon-blue underline" href={txUrl(inv.paidTx)} target="_blank" rel="noopener noreferrer">
            Transaction <ExternalLink size={11} />
          </a>
        </div>
      )}
      {inv.status === 'open' && (
        <div className="mt-3 flex flex-wrap gap-2">
          {inv.details && (
            <button className="btn min-h-[40px] px-3 text-[13px]" onClick={onView}>
              <FileText size={14} /> Invoice
            </button>
          )}
          <button className="btn min-h-[40px] px-3 text-[13px]" disabled={!link} onClick={() => link && copy(link, 'Checkout link copied')}>
            <Link2 size={14} /> Copy link
          </button>
          <button
            className="btn min-h-[40px] px-3 text-[13px]"
            disabled={!link}
            onClick={() => link && copy(`<a href="${link}" target="_blank" rel="noopener">Pay ${formatUsdc(BigInt(inv.amountDue))} USDC</a>`, 'Button HTML copied')}
          >
            <Code2 size={14} /> Copy button
          </button>
          {link && (
            <a className="btn min-h-[40px] px-3 text-[13px]" href={link} target="_blank" rel="noopener noreferrer">
              <ExternalLink size={14} /> Preview
            </a>
          )}
          <button className="btn btn-danger min-h-[40px] px-3 text-[13px]" onClick={onCancel}>
            <Ban size={14} /> Cancel
          </button>
        </div>
      )}
    </li>
  )
}

export function Merchant() {
  const { wallet } = useApp()
  const client = usePublicClient({ chainId: ARC_CHAIN_ID })
  const merchant = wallet.address
  const [invoices, setInvoices] = useState<Invoice[]>(() => (merchant ? loadInvoices(merchant) : []))
  const [price, setPrice] = useState('')
  const [memo, setMemo] = useState('')
  const [expiry, setExpiry] = useState(EXPIRIES[1].ms)
  const [formError, setFormError] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const [scanning, setScanning] = useState(false)
  const [scanNote, setScanNote] = useState<string | null>(null)
  const [lastChecked, setLastChecked] = useState<number | null>(null)
  const [txInput, setTxInput] = useState('')
  const [verifying, setVerifying] = useState(false)
  const latest = useRef(invoices)
  const [builderOpen, setBuilderOpen] = useState(false)
  const [viewingId, setViewingId] = useState<string | null>(null)
  const [viewLink, setViewLink] = useState<{ id: string; url: string } | null>(null)
  const viewing = invoices.find((i) => i.id === viewingId) ?? null

  // Reload invoices whenever the connected merchant wallet changes.
  const [loadedFor, setLoadedFor] = useState(merchant)
  if (loadedFor !== merchant) {
    setLoadedFor(merchant)
    setInvoices(merchant ? loadInvoices(merchant) : [])
  }
  useEffect(() => {
    latest.current = invoices
  }, [invoices])

  useEffect(() => {
    if (!viewing) return
    const id = viewing.id
    void checkoutLink(viewing).then((url) => setViewLink({ id, url }))
  }, [viewing])

  const update = useCallback(
    (fn: (prev: Invoice[]) => Invoice[]) => {
      if (!merchant) return
      setInvoices((prev) => {
        const next = fn(prev)
        saveInvoices(merchant, next)
        return next
      })
    },
    [merchant],
  )

  const scan = useCallback(async () => {
    const open = latest.current.filter((i) => i.status === 'open')
    if (!client || !merchant || open.length === 0) return
    setScanning(true)
    try {
      const { found, truncated } = await findPayments(client, merchant, open)
      if (found.size > 0) {
        update((list) =>
          list.map((i) => {
            const hit = found.get(i.id)
            return hit && i.status === 'open' ? { ...i, status: 'paid', paidTx: hit.txHash, payer: hit.payer, paidAt: Date.now() } : i
          }),
        )
        toast.success(`${found.size} payment${found.size > 1 ? 's' : ''} received`)
      }
      setScanNote(truncated ? 'Some invoices are older than the automatic scan window. Verify them with a transaction hash.' : null)
      setLastChecked(Date.now())
    } catch {
      setScanNote('Could not read recent transfers from the network. Will retry.')
    } finally {
      setScanning(false)
    }
  }, [client, merchant, update])

  useEffect(() => {
    void scan()
    const t = window.setInterval(() => void scan(), 15_000)
    return () => window.clearInterval(t)
  }, [scan, invoices.length])

  const addInvoice = async (input: {
    price: string
    memo: string
    expiryMs: number
    details?: InvoiceDetails
  }): Promise<{ invoice?: Invoice; error?: string }> => {
    if (!merchant || !client) return { error: 'Connect your wallet first.' }
    const v = validatePrice(input.price)
    if (v.raw === undefined) return { error: v.error ?? 'Invalid amount' }
    const due = uniqueAmountDue(v.raw, latest.current)
    if (due === null) return { error: 'Too many invoices share this price. Change the amount slightly.' }
    try {
      const block = await client.getBlockNumber()
      const now = Date.now()
      const inv: Invoice = {
        id: newInvoiceId(),
        merchant,
        price: input.price.trim().replace(',', '.'),
        amountDue: due.toString(),
        memo: input.memo.trim().slice(0, MAX_MEMO),
        createdAt: now,
        createdBlock: block.toString(),
        expiresAt: input.expiryMs ? now + input.expiryMs : null,
        status: 'open',
        details: input.details,
      }
      update((l) => [inv, ...l])
      return { invoice: inv }
    } catch {
      return { error: 'Could not read the current block from the network. Try again.' }
    }
  }

  const create = async (e: FormEvent) => {
    e.preventDefault()
    setCreating(true)
    setFormError(null)
    const res = await addInvoice({ price, memo, expiryMs: expiry })
    if (res.error) setFormError(res.error)
    else {
      setPrice('')
      setMemo('')
      toast.success('Invoice created')
    }
    setCreating(false)
  }

  const verify = async (e: FormEvent) => {
    e.preventDefault()
    if (!client || !merchant) return
    const hash = txInput.trim()
    if (!/^0x[0-9a-fA-F]{64}$/.test(hash)) return void toast.error('Paste a full transaction hash (0x + 64 characters).')
    setVerifying(true)
    try {
      const open = latest.current.filter((i) => i.status === 'open')
      const hit = await verifyTransaction(client, merchant, hash as `0x${string}`, open)
      if (!hit) return void toast.error('No open invoice matches that transaction.')
      update((l) =>
        l.map((i) => (i.id === hit.invoice.id ? { ...i, status: 'paid', paidTx: hit.found.txHash, payer: hit.found.payer, paidAt: Date.now() } : i)),
      )
      setTxInput('')
      toast.success('Payment verified')
    } catch {
      toast.error('Could not find that transaction on Arc Testnet.')
    } finally {
      setVerifying(false)
    }
  }

  if (!merchant) {
    return (
      <div className="mx-auto w-full max-w-3xl px-4 pb-24 pt-4">
        <EmptyState
          title="Connect your wallet to accept payments"
          body="Customers pay USDC straight to your connected wallet. Create an invoice, share the checkout link and watch it turn paid."
          action={
            <button className="btn btn-primary mt-2" onClick={() => void wallet.connect()}>
              Connect wallet
            </button>
          }
        />
      </div>
    )
  }

  const paid = invoices.filter((i) => i.status === 'paid')
  const received = paid.reduce((s, i) => s + BigInt(i.amountDue), 0n)
  const openCount = invoices.filter((i) => i.status === 'open').length

  return (
    <div className="mx-auto grid w-full max-w-6xl gap-4 px-4 pb-24 pt-4 lg:grid-cols-[360px_minmax(0,1fr)]">
      <div className="space-y-4">
        <section className="panel p-5">
          <div className="flex items-center gap-2">
            <Store size={18} className="text-neon-blue" />
            <h1 className="font-display text-lg font-bold">New invoice</h1>
          </div>
          <p className="mt-1 text-xs text-muted">
            Payments go to <span className="font-mono-num">{shortAddress(merchant)}</span> on {arcChain.name}. No fees, no custody.
          </p>
          <button className="btn mt-4 w-full" onClick={() => setBuilderOpen(true)}>
            <Sparkles size={16} /> Smart invoice (line items, tax, PDF)
          </button>
          <div className="label mt-4">Quick invoice</div>
          <form onSubmit={(e) => void create(e)} className="mt-2 space-y-3">
            <div>
              <label htmlFor="inv-price" className="label">
                Price (USDC)
              </label>
              <input
                id="inv-price"
                inputMode="decimal"
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                placeholder="12.50"
                className="font-mono-num mt-1 min-h-[44px] w-full rounded-xl border border-line/30 bg-surface px-4 text-base text-ink placeholder:text-muted"
              />
            </div>
            <div>
              <label htmlFor="inv-memo" className="label">
                Description
              </label>
              <input
                id="inv-memo"
                value={memo}
                maxLength={MAX_MEMO}
                onChange={(e) => setMemo(e.target.value)}
                placeholder="Order #1042"
                className="mt-1 min-h-[44px] w-full rounded-xl border border-line/30 bg-surface px-4 text-sm text-ink placeholder:text-muted"
              />
            </div>
            <div>
              <label htmlFor="inv-exp" className="label">
                Expires
              </label>
              <select id="inv-exp" className="mt-1 w-full" value={expiry} onChange={(e) => setExpiry(Number(e.target.value))}>
                {EXPIRIES.map((x) => (
                  <option key={x.label} value={x.ms}>
                    {x.label}
                  </option>
                ))}
              </select>
            </div>
            {formError && (
              <p className="text-xs text-neon-danger" role="alert">
                {formError}
              </p>
            )}
            <button className="btn btn-primary w-full" type="submit" disabled={creating || !price.trim()}>
              {creating ? <Loader2 size={16} className="animate-spin" /> : <Plus size={16} />} Create invoice
            </button>
            <p className="text-[11px] text-muted">
              A tiny reference (under 0.001 USDC) is added to each invoice so the payment can be matched automatically.
            </p>
          </form>
        </section>

        <section className="panel p-5">
          <h2 className="font-display text-base font-bold">Verify a payment manually</h2>
          <p className="mb-3 mt-1 text-xs text-muted">If a payment is not detected, paste the customer's transaction hash.</p>
          <form onSubmit={(e) => void verify(e)} className="flex gap-2">
            <input
              value={txInput}
              onChange={(e) => setTxInput(e.target.value)}
              placeholder="0x..."
              aria-label="Transaction hash"
              className="font-mono-num min-h-[44px] min-w-0 flex-1 rounded-xl border border-line/30 bg-surface px-3 text-xs text-ink placeholder:text-muted"
            />
            <button className="btn" type="submit" disabled={verifying || !txInput.trim()}>
              {verifying ? <Loader2 size={16} className="animate-spin" /> : 'Verify'}
            </button>
          </form>
        </section>
      </div>

      <div className="space-y-4">
        <section className="panel p-5">
          <div className="grid grid-cols-3 gap-2">
            <Stat label="Received" value={`${formatUsdc(received)}`} hint="USDC" />
            <Stat label="Paid" value={paid.length} />
            <Stat label="Open" value={openCount} />
          </div>
          <p className="mt-2 text-xs text-muted">Totals cover invoices created in this browser for this wallet.</p>
        </section>

        <section className="panel p-5">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="font-display text-xl font-bold">Invoices</h2>
            <div className="flex items-center gap-2">
              {lastChecked && <span className="hidden text-xs text-muted sm:inline">Checked {new Date(lastChecked).toLocaleTimeString()}</span>}
              <button className="btn px-3" onClick={() => void scan()} disabled={scanning || openCount === 0} aria-label="Check for payments now">
                {scanning ? <Loader2 size={16} className="animate-spin" /> : <RefreshCw size={16} />}
              </button>
            </div>
          </div>
          {scanNote && (
            <p className="mb-3 text-xs text-neon-warn" role="status">
              {scanNote}
            </p>
          )}
          {invoices.length === 0 ? (
            <EmptyState title="No invoices yet" body="Create your first invoice and share its checkout link with a customer." />
          ) : (
            <ul className="space-y-3">
              {invoices.map((inv) => (
                <InvoiceRow
                  key={inv.id}
                  inv={inv}
                  onView={() => setViewingId(inv.id)}
                  onCancel={() => update((l) => l.map((i) => (i.id === inv.id ? { ...i, status: 'cancelled' } : i)))}
                />
              ))}
            </ul>
          )}
        </section>

        <WebhooksPanel invoices={invoices} />
      </div>

      {builderOpen && (
        <SmartInvoice
          merchant={merchant}
          existing={invoices}
          onClose={() => setBuilderOpen(false)}
          onCreate={addInvoice}
          onCreated={(inv) => {
            setBuilderOpen(false)
            setViewLink(null)
            setViewingId(inv.id)
            toast.success('Invoice created')
          }}
        />
      )}
      {viewing?.details && (
        <InvoiceDocument
          invoice={viewing}
          link={viewLink?.id === viewing.id ? viewLink.url : null}
          onClose={() => {
            setViewingId(null)
            setViewLink(null)
          }}
        />
      )}
    </div>
  )
}
