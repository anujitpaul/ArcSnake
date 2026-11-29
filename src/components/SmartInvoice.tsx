import { useState } from 'react'
import { AlertCircle, Loader2, Plus, Sparkles, Trash2, X } from 'lucide-react'
import { MAX_MEMO, type Invoice } from '@/merchant/invoices'
import {
  MAX_ITEMS,
  computeTotals,
  dateToMs,
  isoDateInDays,
  nextInvoiceNumber,
  parseSmartText,
  type InvoiceDetails,
  type LineItem,
} from '@/merchant/smart'
import { formatUsdc } from '@/onchain-money'

interface Props {
  merchant: string
  existing: Invoice[]
  onClose: () => void
  onCreate: (input: { price: string; memo: string; expiryMs: number; details: InvoiceDetails }) => Promise<{ invoice?: Invoice; error?: string }>
  onCreated: (inv: Invoice) => void
}

const EXPIRIES = [
  { label: '7 days', ms: 604_800_000 },
  { label: '30 days', ms: 2_592_000_000 },
  { label: 'No expiry', ms: 0 },
]

const bizKey = (m: string): string => `asa:biz:${m.toLowerCase()}`
const field =
  'min-h-[44px] w-full rounded-xl border border-line/30 bg-surface px-3 text-sm text-ink placeholder:text-muted'

const emptyItem = (): LineItem => ({ description: '', qty: '1', unit: '' })

export function SmartInvoice({ merchant, existing, onClose, onCreate, onCreated }: Props) {
  const [smartText, setSmartText] = useState('')
  const [unparsed, setUnparsed] = useState<string[]>([])
  const [business, setBusiness] = useState(() => localStorage.getItem(bizKey(merchant)) ?? '')
  const [client, setClient] = useState('')
  const [clientEmail, setClientEmail] = useState('')
  const [number, setNumber] = useState(() => nextInvoiceNumber(existing.flatMap((i) => (i.details ? [i.details.number] : []))))
  const [due, setDue] = useState(() => isoDateInDays(14))
  const [items, setItems] = useState<LineItem[]>([emptyItem()])
  const [discount, setDiscount] = useState('')
  const [tax, setTax] = useState('')
  const [notes, setNotes] = useState('')
  const [expiry, setExpiry] = useState(EXPIRIES[1].ms)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const totals = computeTotals(items, discount, tax)
  const filled = items.some((i) => i.description.trim() || i.unit.trim())
  const setItem = (i: number, patch: Partial<LineItem>) => setItems((l) => l.map((x, k) => (k === i ? { ...x, ...patch } : x)))

  const smartFill = () => {
    const p = parseSmartText(smartText)
    if (p.items.length > 0) setItems(p.items.slice(0, MAX_ITEMS))
    if (p.discountPercent) setDiscount(p.discountPercent)
    if (p.taxPercent) setTax(p.taxPercent)
    if (p.client) setClient(p.client)
    if (p.dueInDays) setDue(isoDateInDays(p.dueInDays))
    setUnparsed(p.unparsed)
  }

  const submit = async () => {
    setError(null)
    if (!number.trim()) return setError('Add an invoice number.')
    if (totals.errors.length > 0) return setError(totals.errors[0])
    if (totals.total <= 0n) return setError('The invoice total must be greater than zero.')
    const details: InvoiceDetails = {
      number: number.trim().slice(0, 24),
      business: business.trim().slice(0, 60),
      client: client.trim().slice(0, 60),
      clientEmail: clientEmail.trim().slice(0, 80),
      items: items.map((i) => ({ description: i.description.trim().slice(0, 120), qty: i.qty.trim(), unit: i.unit.trim() })),
      discountPercent: discount.trim(),
      taxPercent: tax.trim(),
      notes: notes.trim().slice(0, 500),
      dueAt: dateToMs(due),
    }
    const memo = `${details.number}${details.client ? ` - ${details.client}` : ''}`.slice(0, MAX_MEMO)
    setBusy(true)
    try {
      const res = await onCreate({ price: formatUsdc(totals.total), memo, expiryMs: expiry, details })
      if (res.error || !res.invoice) return setError(res.error ?? 'Could not create the invoice.')
      localStorage.setItem(bizKey(merchant), details.business)
      onCreated(res.invoice)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center bg-black/60 backdrop-blur-sm sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-label="Smart invoice">
      <div className="panel max-h-[94dvh] w-full max-w-2xl overflow-y-auto rounded-b-none p-5 sm:rounded-b-[20px] sm:p-6">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="font-display text-xl font-bold">Smart invoice</h2>
            <p className="text-xs text-muted">Line items, tax and discount, a printable document and a pay link in one step</p>
          </div>
          <button className="btn px-3" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <div className="panel-inner mt-4 p-3">
          <label htmlFor="smart-text" className="label flex items-center gap-1.5">
            <Sparkles size={13} /> Describe it in plain words
          </label>
          <textarea
            id="smart-text"
            rows={2}
            value={smartText}
            onChange={(e) => setSmartText(e.target.value)}
            placeholder="Logo design 2 x 150, hosting 40, 10% discount, 8% tax, for Acme Ltd, due in 14 days"
            className={`${field} mt-2 py-2`}
          />
          <div className="mt-2 flex items-center gap-3">
            <button className="btn min-h-[40px] px-4 text-[13px]" onClick={smartFill} disabled={!smartText.trim()}>
              <Sparkles size={14} /> Fill the form
            </button>
            <span className="text-[11px] text-muted">Simple pattern matching, no AI model. Always check the result.</span>
          </div>
          {unparsed.length > 0 && (
            <p className="mt-2 text-xs text-neon-warn" role="status">
              Could not read: {unparsed.join(' | ')}
            </p>
          )}
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="si-biz">Your business name</label>
            <input id="si-biz" className={`${field} mt-1`} value={business} onChange={(e) => setBusiness(e.target.value)} placeholder="Optional" />
          </div>
          <div>
            <label className="label" htmlFor="si-num">Invoice number</label>
            <input id="si-num" className={`${field} font-mono-num mt-1`} value={number} onChange={(e) => setNumber(e.target.value)} />
          </div>
          <div>
            <label className="label" htmlFor="si-client">Client</label>
            <input id="si-client" className={`${field} mt-1`} value={client} onChange={(e) => setClient(e.target.value)} placeholder="Acme Ltd" />
          </div>
          <div>
            <label className="label" htmlFor="si-email">Client email</label>
            <input id="si-email" type="email" className={`${field} mt-1`} value={clientEmail} onChange={(e) => setClientEmail(e.target.value)} placeholder="Optional" />
          </div>
          <div>
            <label className="label" htmlFor="si-due">Due date</label>
            <input id="si-due" type="date" className={`${field} mt-1`} value={due} min={isoDateInDays(0)} onChange={(e) => setDue(e.target.value)} />
          </div>
          <div>
            <label className="label" htmlFor="si-exp">Pay link valid for</label>
            <select id="si-exp" className="mt-1 w-full" value={expiry} onChange={(e) => setExpiry(Number(e.target.value))}>
              {EXPIRIES.map((x) => (
                <option key={x.label} value={x.ms}>
                  {x.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="mt-5 flex items-center justify-between">
          <div className="label">Line items</div>
          <button className="btn min-h-[36px] px-3 text-xs" onClick={() => setItems((l) => [...l, emptyItem()])} disabled={items.length >= MAX_ITEMS}>
            <Plus size={14} /> Add item
          </button>
        </div>
        <ul className="mt-2 space-y-2">
          {items.map((it, i) => (
            <li key={i} className="panel-inner p-3">
              <div className="grid grid-cols-[minmax(0,1fr)_64px_96px_auto] items-center gap-2">
                <input aria-label={`Item ${i + 1} description`} className={field} value={it.description} onChange={(e) => setItem(i, { description: e.target.value })} placeholder="Description" />
                <input aria-label={`Item ${i + 1} quantity`} inputMode="decimal" className={`${field} font-mono-num px-2 text-center`} value={it.qty} onChange={(e) => setItem(i, { qty: e.target.value })} />
                <input aria-label={`Item ${i + 1} unit price`} inputMode="decimal" className={`${field} font-mono-num px-2 text-right`} value={it.unit} onChange={(e) => setItem(i, { unit: e.target.value })} placeholder="0.00" />
                <button className="btn px-3" onClick={() => setItems((l) => (l.length > 1 ? l.filter((_, k) => k !== i) : l))} disabled={items.length <= 1} aria-label={`Remove item ${i + 1}`}>
                  <Trash2 size={16} />
                </button>
              </div>
              {totals.lineTotals[i] !== null && (totals.lineTotals[i]) > 0n && (
                <div className="font-mono-num mt-1 text-right text-xs text-muted">= {formatUsdc(totals.lineTotals[i])} USDC</div>
              )}
            </li>
          ))}
        </ul>
        <div className="mt-1 grid grid-cols-[minmax(0,1fr)_64px_96px_auto] gap-2 px-3 text-[10px] uppercase tracking-wider text-muted">
          <span>Description</span>
          <span className="text-center">Qty</span>
          <span className="text-right">Unit USDC</span>
          <span className="w-[46px]" />
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="si-disc">Discount %</label>
            <input id="si-disc" inputMode="decimal" className={`${field} font-mono-num mt-1`} value={discount} onChange={(e) => setDiscount(e.target.value)} placeholder="0" />
          </div>
          <div>
            <label className="label" htmlFor="si-tax">Tax %</label>
            <input id="si-tax" inputMode="decimal" className={`${field} font-mono-num mt-1`} value={tax} onChange={(e) => setTax(e.target.value)} placeholder="0" />
          </div>
        </div>
        <div className="mt-3">
          <label className="label" htmlFor="si-notes">Notes</label>
          <textarea id="si-notes" rows={2} className={`${field} mt-1 py-2`} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Payment terms, thank-you note..." maxLength={500} />
        </div>

        <dl className="panel-inner mt-4 space-y-1 px-4 py-3 text-sm">
          <div className="flex justify-between"><dt className="text-muted">Subtotal</dt><dd className="font-mono-num">{formatUsdc(totals.subtotal)}</dd></div>
          {totals.discount > 0n && <div className="flex justify-between"><dt className="text-muted">Discount</dt><dd className="font-mono-num">-{formatUsdc(totals.discount)}</dd></div>}
          {totals.tax > 0n && <div className="flex justify-between"><dt className="text-muted">Tax</dt><dd className="font-mono-num">{formatUsdc(totals.tax)}</dd></div>}
          <div className="flex justify-between border-t border-line/20 pt-2 text-base font-bold"><dt>Total</dt><dd className="font-display font-mono-num">{formatUsdc(totals.total)} USDC</dd></div>
        </dl>

        {error && (
          <p className="mt-3 flex items-start gap-1.5 text-xs text-neon-danger" role="alert">
            <AlertCircle size={14} className="mt-px shrink-0" /> {error}
          </p>
        )}
        <button className="btn btn-primary mt-4 min-h-[52px] w-full text-base" onClick={() => void submit()} disabled={busy || !filled}>
          {busy ? <Loader2 size={18} className="animate-spin" /> : null} Create invoice and pay link
        </button>
        <p className="mt-2 text-[11px] text-muted">
          A reference under 0.001 USDC is added to the amount due so the payment can be matched. It is shown on the invoice.
        </p>
      </div>
    </div>
  )
}
