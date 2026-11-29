import { useMemo, type CSSProperties } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { toast } from 'sonner'
import { Copy, Download, Printer, X } from 'lucide-react'
import { arcChain, shortAddress } from '@/chain/arena'
import type { Invoice } from '@/merchant/invoices'
import { computeTotals, toMicro } from '@/merchant/smart'
import { formatUsdc } from '@/onchain-money'

const font = '"DM Sans", Helvetica, Arial, sans-serif'
const cell: CSSProperties = { padding: '10px 8px', borderBottom: '1px solid #e5e8f0', fontSize: 13 }
const fmt = (raw: bigint): string => formatUsdc(raw)
const date = (ms: number): string => new Date(ms).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })

/**
 * The invoice sheet. Plain inline styles on purpose: the same markup is printed,
 * shown in the app and exported as a self-contained HTML file.
 */
export function InvoiceSheet({ invoice, link }: { invoice: Invoice; link: string | null }) {
  const d = invoice.details
  if (!d) return null
  const t = computeTotals(d.items, d.discountPercent, d.taxPercent)
  const status = invoice.status === 'paid' ? 'PAID' : invoice.status === 'cancelled' ? 'CANCELLED' : 'UNPAID'
  const statusColor = invoice.status === 'paid' ? '#0a8f5a' : invoice.status === 'cancelled' ? '#6b7388' : '#c2410c'
  const ref = BigInt(invoice.amountDue) - (toMicro(invoice.price) ?? BigInt(invoice.amountDue))

  return (
    <div style={{ background: '#fff', color: '#111a33', fontFamily: font, padding: 36, maxWidth: 760, margin: '0 auto', borderRadius: 8 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap' }}>
        <div>
          <div style={{ fontSize: 22, fontWeight: 700 }}>{d.business || 'Invoice'}</div>
          <div style={{ fontSize: 12, color: '#5b6482', marginTop: 4, wordBreak: 'break-all' }}>Wallet {invoice.merchant}</div>
        </div>
        <div style={{ textAlign: 'right' }}>
          <div style={{ fontSize: 26, fontWeight: 700, letterSpacing: 1 }}>INVOICE</div>
          <div style={{ fontSize: 13, marginTop: 4 }}>{d.number}</div>
          <div style={{ display: 'inline-block', marginTop: 8, padding: '3px 10px', borderRadius: 999, border: `1px solid ${statusColor}`, color: statusColor, fontSize: 11, fontWeight: 700 }}>
            {status}
          </div>
        </div>
      </div>

      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap', marginTop: 28, fontSize: 13 }}>
        <div>
          <div style={{ fontSize: 11, fontWeight: 700, color: '#5b6482', letterSpacing: 1 }}>BILL TO</div>
          <div style={{ marginTop: 4, fontWeight: 600 }}>{d.client || '-'}</div>
          {d.clientEmail && <div style={{ color: '#5b6482' }}>{d.clientEmail}</div>}
        </div>
        <div style={{ textAlign: 'right' }}>
          <div>
            <span style={{ color: '#5b6482' }}>Issued </span>
            {date(invoice.createdAt)}
          </div>
          {d.dueAt && (
            <div>
              <span style={{ color: '#5b6482' }}>Due </span>
              <b>{date(d.dueAt)}</b>
            </div>
          )}
        </div>
      </div>

      <table style={{ width: '100%', borderCollapse: 'collapse', marginTop: 24 }}>
        <thead>
          <tr style={{ textAlign: 'left', fontSize: 11, color: '#5b6482', letterSpacing: 1 }}>
            <th style={{ ...cell, fontWeight: 700 }}>DESCRIPTION</th>
            <th style={{ ...cell, fontWeight: 700, textAlign: 'right' }}>QTY</th>
            <th style={{ ...cell, fontWeight: 700, textAlign: 'right' }}>UNIT (USDC)</th>
            <th style={{ ...cell, fontWeight: 700, textAlign: 'right' }}>AMOUNT</th>
          </tr>
        </thead>
        <tbody>
          {d.items.map((it, i) => (
            <tr key={i}>
              <td style={cell}>{it.description}</td>
              <td style={{ ...cell, textAlign: 'right' }}>{it.qty}</td>
              <td style={{ ...cell, textAlign: 'right' }}>{it.unit}</td>
              <td style={{ ...cell, textAlign: 'right' }}>{fmt(t.lineTotals[i] ?? 0n)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <div style={{ marginLeft: 'auto', marginTop: 16, maxWidth: 280, fontSize: 13 }}>
        <Row label="Subtotal" value={fmt(t.subtotal)} />
        {t.discount > 0n && <Row label={`Discount (${d.discountPercent}%)`} value={`-${fmt(t.discount)}`} />}
        {t.tax > 0n && <Row label={`Tax (${d.taxPercent}%)`} value={fmt(t.tax)} />}
        <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: '2px solid #111a33', marginTop: 8, paddingTop: 8, fontSize: 17, fontWeight: 700 }}>
          <span>Total</span>
          <span>{fmt(t.total)} USDC</span>
        </div>
      </div>

      <div style={{ marginTop: 28, padding: 16, background: '#f3f6ff', borderRadius: 8, fontSize: 13 }}>
        <div style={{ fontWeight: 700 }}>Pay with USDC on {arcChain.name}</div>
        <div style={{ marginTop: 6 }}>
          Pay exactly <b>{fmt(BigInt(invoice.amountDue))} USDC</b>
          {ref > 0n && <span style={{ color: '#5b6482' }}> (includes a {fmt(ref)} reference that identifies this invoice)</span>}
        </div>
        <div style={{ marginTop: 4, color: '#5b6482', wordBreak: 'break-all' }}>To {shortAddress(invoice.merchant)}: {invoice.merchant}</div>
        {link && (
          <div style={{ marginTop: 10 }}>
            <a href={link} style={{ color: '#1d4ed8', fontWeight: 700, wordBreak: 'break-all' }}>
              Pay online
            </a>
            <div style={{ fontSize: 11, color: '#5b6482', marginTop: 2, wordBreak: 'break-all' }}>{link}</div>
          </div>
        )}
      </div>

      {d.notes && (
        <div style={{ marginTop: 20, fontSize: 13 }}>
          <div style={{ fontSize: 11, fontWeight: 700, color: '#5b6482', letterSpacing: 1 }}>NOTES</div>
          <div style={{ marginTop: 4, whiteSpace: 'pre-wrap' }}>{d.notes}</div>
        </div>
      )}
      <div style={{ marginTop: 28, fontSize: 11, color: '#8b93ab' }}>Amounts are in USDC on a test network. Payments are final.</div>
    </div>
  )
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', padding: '4px 0' }}>
      <span style={{ color: '#5b6482' }}>{label}</span>
      <span>{value}</span>
    </div>
  )
}

export function InvoiceDocument({ invoice, link, onClose }: { invoice: Invoice; link: string | null; onClose: () => void }) {
  const number = invoice.details?.number ?? invoice.id
  const html = useMemo(
    () =>
      `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${number.replace(/[<>&"]/g, '')}</title></head><body style="margin:0;padding:24px;background:#eef1f8">${renderToStaticMarkup(<InvoiceSheet invoice={invoice} link={link} />)}</body></html>`,
    [invoice, link, number],
  )

  const download = () => {
    const url = URL.createObjectURL(new Blob([html], { type: 'text/html' }))
    const a = document.createElement('a')
    a.href = url
    a.download = `invoice-${number}.html`
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="print-host fixed inset-0 z-[80] overflow-y-auto bg-black/70 p-3 backdrop-blur-sm sm:p-6" role="dialog" aria-modal="true" aria-label={`Invoice ${number}`}>
      <div className="no-print mx-auto mb-3 flex max-w-[760px] flex-wrap items-center justify-end gap-2">
        <button className="btn min-h-[40px]" onClick={() => window.print()}>
          <Printer size={16} /> Print / Save PDF
        </button>
        <button className="btn min-h-[40px]" onClick={download}>
          <Download size={16} /> Download HTML
        </button>
        {link && (
          <button className="btn min-h-[40px]" onClick={() => void navigator.clipboard.writeText(link).then(() => toast.success('Pay link copied'))}>
            <Copy size={16} /> Copy pay link
          </button>
        )}
        <button className="btn min-h-[40px] px-3" onClick={onClose} aria-label="Close invoice">
          <X size={18} />
        </button>
      </div>
      <div className="print-area">
        <InvoiceSheet invoice={invoice} link={link} />
      </div>
    </div>
  )
}
