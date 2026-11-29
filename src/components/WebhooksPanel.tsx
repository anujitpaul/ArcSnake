import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { useSignMessage } from 'wagmi'
import { AlertCircle, Copy, KeyRound, Loader2, RefreshCw, Send, Trash2, Webhook } from 'lucide-react'
import { webhookAuthMessage } from '@/lib/protocol'
import type { Invoice } from '@/merchant/invoices'
import {
  WebhookApiError,
  clearToken,
  getEndpoint,
  listDeliveries,
  readToken,
  removeEndpoint,
  retryDelivery,
  saveEndpoint,
  sendTest,
  signIn,
  storeToken,
  unwatchInvoice,
  watchInvoice,
  type DeliveryInfo,
  type EndpointInfo,
} from '@/webhooks/client'
import { useApp } from '@/state/AppContext'
import { formatDate } from './parts'

const SNIPPET = `import { createHmac, timingSafeEqual } from 'node:crypto'

// rawBody: the request body exactly as received (string)
// header:  the value of the "Arc-Signature" header
export function verify(rawBody, header, secret) {
  const m = /^t=(\\d+),v1=([0-9a-f]{64})$/.exec(header ?? '')
  if (!m || Math.abs(Date.now() / 1000 - Number(m[1])) > 300) return false
  const expected = createHmac('sha256', secret).update(\`\${m[1]}.\${rawBody}\`).digest('hex')
  return timingSafeEqual(Buffer.from(expected), Buffer.from(m[2]))
}`

const STATUS = {
  delivered: { text: 'Delivered', color: 'var(--green)' },
  pending: { text: 'Pending', color: 'var(--blue)' },
  failed: { text: 'Failed', color: 'var(--danger)' },
} as const

export function WebhooksPanel({ invoices }: { invoices: Invoice[] }) {
  const { wallet } = useApp()
  const { signMessageAsync } = useSignMessage()
  const address = wallet.address
  const [token, setToken] = useState<string | null>(() => (address ? readToken(address) : null))
  const [loadedFor, setLoadedFor] = useState(address)
  const [endpoint, setEndpoint] = useState<EndpointInfo | null | undefined>(undefined)
  const [deliveries, setDeliveries] = useState<DeliveryInfo[]>([])
  const [url, setUrl] = useState('')
  const [secret, setSecret] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const synced = useRef(new Set<string>())

  if (loadedFor !== address) {
    setLoadedFor(address)
    setToken(address ? readToken(address) : null)
    setEndpoint(undefined)
    setDeliveries([])
    setSecret(null)
  }

  const fail = useCallback(
    (e: unknown) => {
      if (e instanceof WebhookApiError && e.status === 401 && address) {
        clearToken(address)
        setToken(null)
        setEndpoint(undefined)
        return setError('Your webhook session expired. Sign in again.')
      }
      setError(e instanceof Error ? e.message : 'Something went wrong.')
    },
    [address],
  )

  const refresh = useCallback(async () => {
    if (!token) return
    try {
      const { endpoint: ep } = await getEndpoint(token)
      setEndpoint(ep)
      setError(null)
      if (ep) setDeliveries((await listDeliveries(token)).deliveries)
    } catch (e) {
      fail(e)
    }
  }, [token, fail])

  useEffect(() => {
    const first = window.setTimeout(() => void refresh(), 0)
    const t = window.setInterval(() => void refresh(), 8000)
    return () => {
      window.clearTimeout(first)
      window.clearInterval(t)
    }
  }, [refresh])

  // Keep the server's watch list in step with the invoices in this browser.
  useEffect(() => {
    if (!token || !endpoint) return
    for (const inv of invoices) {
      const open = inv.status === 'open'
      const key = `${inv.id}:${inv.status}`
      if (synced.current.has(key)) continue
      synced.current.add(key)
      const job = open
        ? watchInvoice(token, { id: inv.id, amountDue: inv.amountDue, createdBlock: inv.createdBlock, memo: inv.memo, price: inv.price, expiresAt: inv.expiresAt })
        : inv.status === 'cancelled'
          ? unwatchInvoice(token, inv.id)
          : null
      job?.catch(() => synced.current.delete(key))
    }
  }, [token, endpoint, invoices])

  const run = async (label: string, fn: () => Promise<void>) => {
    setBusy(label)
    setError(null)
    try {
      await fn()
    } catch (e) {
      fail(e)
    } finally {
      setBusy(null)
    }
  }

  const enable = () =>
    run('auth', async () => {
      if (!address) return
      const issuedAt = Date.now()
      let signature: `0x${string}`
      try {
        signature = await signMessageAsync({ message: webhookAuthMessage(address, issuedAt) })
      } catch {
        throw new Error('Signature cancelled. Nothing was sent or spent.')
      }
      const res = await signIn(address, issuedAt, signature)
      storeToken(address, res.token, res.expiresAt)
      setToken(res.token)
    })

  const save = (e: { preventDefault: () => void }, rotate = false) => {
    e.preventDefault()
    return run('save', async () => {
      if (!token) return
      const res = await saveEndpoint(token, rotate && endpoint ? endpoint.url : url.trim(), rotate)
      if (res.secret) setSecret(res.secret)
      setUrl('')
      await refresh()
    })
  }

  if (!address) return null

  return (
    <section className="panel p-5">
      <div className="flex items-center gap-3">
        <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-neon-purple/15 text-neon-purple">
          <Webhook size={18} />
        </span>
        <div>
          <h2 className="font-display text-xl font-bold leading-tight">Payment webhooks</h2>
          <p className="text-xs text-muted">Get a signed HTTP request at your server when an invoice is paid</p>
        </div>
      </div>

      {error && (
        <p className="mt-3 flex items-start gap-1.5 text-xs text-neon-danger" role="alert">
          <AlertCircle size={14} className="mt-px shrink-0" /> {error}
        </p>
      )}

      {!token ? (
        <div className="mt-4">
          <p className="mb-3 text-sm text-muted">Sign a free message with your wallet to manage webhooks. No transaction, no gas.</p>
          <button className="btn" onClick={() => void enable()} disabled={busy !== null}>
            {busy === 'auth' ? <Loader2 size={16} className="animate-spin" /> : <KeyRound size={16} />} Enable webhooks
          </button>
        </div>
      ) : endpoint === undefined ? (
        <div className="mt-4 flex items-center gap-2 text-sm text-muted">
          <Loader2 size={16} className="animate-spin" /> Loading...
        </div>
      ) : endpoint === null ? (
        <form className="mt-4 space-y-2" onSubmit={(e) => void save(e)}>
          <label htmlFor="wh-url" className="label">
            Endpoint URL (https)
          </label>
          <input
            id="wh-url"
            type="url"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://example.com/hooks/arc"
            className="min-h-[44px] w-full rounded-xl border border-line/30 bg-surface px-4 text-sm text-ink placeholder:text-muted"
          />
          <button className="btn btn-primary" type="submit" disabled={busy !== null || !url.trim()}>
            {busy === 'save' ? <Loader2 size={16} className="animate-spin" /> : null} Save endpoint
          </button>
        </form>
      ) : (
        <div className="mt-4 space-y-3">
          <div className="panel-inner px-4 py-3 text-sm">
            <div className="label">Endpoint</div>
            <div className="font-mono-num mt-1 break-all text-xs">{endpoint.url}</div>
            <div className="mt-1 text-xs text-muted">Signing secret ending in {endpoint.secretHint}</div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button className="btn min-h-[40px] px-3 text-[13px]" disabled={busy !== null} onClick={() => void run('test', async () => { if (token) { await sendTest(token); toast.success('Test event queued'); await refresh() } })}>
              {busy === 'test' ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />} Send test event
            </button>
            <button className="btn min-h-[40px] px-3 text-[13px]" disabled={busy !== null} onClick={(e) => void save(e, true)}>
              <RefreshCw size={14} /> Rotate secret
            </button>
            <button
              className="btn btn-danger min-h-[40px] px-3 text-[13px]"
              disabled={busy !== null}
              onClick={() => void run('remove', async () => { if (token) { await removeEndpoint(token); setEndpoint(null); setDeliveries([]); setSecret(null) } })}
            >
              <Trash2 size={14} /> Remove
            </button>
          </div>

          {secret && (
            <div className="rounded-xl border border-neon-warn/50 bg-neon-warn/10 px-4 py-3">
              <div className="label text-neon-warn">Signing secret (shown once)</div>
              <div className="font-mono-num mt-1 break-all text-xs">{secret}</div>
              <button className="btn mt-2 min-h-[36px] px-3 text-xs" onClick={() => void navigator.clipboard.writeText(secret).then(() => toast.success('Secret copied'))}>
                <Copy size={13} /> Copy
              </button>
              <p className="mt-2 text-[11px] text-muted">Store it in your server's secrets. We cannot show it again; rotate to get a new one.</p>
            </div>
          )}

          <div>
            <div className="label mb-2">Recent deliveries</div>
            {deliveries.length === 0 ? (
              <p className="panel-inner px-4 py-3 text-sm text-muted">Nothing sent yet. Send a test event, or pay one of your invoices.</p>
            ) : (
              <ul className="space-y-2">
                {deliveries.slice(0, 8).map((d) => {
                  const s = STATUS[d.status]
                  return (
                    <li key={d.id} className="panel-inner flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 text-sm">
                      <span className="font-mono-num text-xs font-semibold">{d.type}</span>
                      <span className="chip" style={{ color: `rgb(${s.color})`, borderColor: `rgb(${s.color} / 0.45)` }}>
                        {s.text}
                      </span>
                      <span className="text-xs text-muted">
                        {d.attempts} attempt{d.attempts === 1 ? '' : 's'}
                        {d.lastStatus ? ` · HTTP ${d.lastStatus}` : ''}
                      </span>
                      <span className="ml-auto text-xs text-muted">{formatDate(d.createdAt)}</span>
                      {d.lastError && d.status !== 'delivered' && <span className="w-full text-xs text-neon-danger">{d.lastError}</span>}
                      {d.status === 'failed' && (
                        <button className="btn min-h-[32px] px-3 text-xs" onClick={() => void run('retry', async () => { if (token) { await retryDelivery(token, d.id); await refresh() } })}>
                          Retry
                        </button>
                      )}
                    </li>
                  )
                })}
              </ul>
            )}
          </div>

          <details className="panel-inner px-4 py-3">
            <summary className="cursor-pointer text-sm font-semibold">How to verify a webhook</summary>
            <p className="mt-2 text-xs text-muted">
              Every request has an <span className="font-mono-num">Arc-Signature</span> header. Compute the HMAC over the raw body with your secret and compare
              before trusting the event. Events can repeat, so use the event id to ignore duplicates. Failed deliveries are retried a few times with growing delays.
            </p>
            <pre className="font-mono-num mt-2 overflow-x-auto rounded-lg bg-bg/60 p-3 text-[11px] leading-relaxed">{SNIPPET}</pre>
          </details>
        </div>
      )}
    </section>
  )
}
