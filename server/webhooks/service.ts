/**
 * Payment webhook service.
 *
 * A merchant proves wallet ownership once (signed message) to get a short-lived
 * bearer token, registers an https endpoint, and the server then watches their
 * open invoices onchain and POSTs signed `invoice.paid` events to that endpoint.
 */
import { randomBytes } from 'node:crypto'
import { formatUnits, isAddress, verifyMessage, type PublicClient } from 'viem'
import { findPayments } from '../../src/merchant/detect'
import { webhookAuthMessage } from '../../src/lib/protocol'
import { enqueue, newSecret, runDue } from './delivery'
import { assertPublicUrl } from './ssrf'
import type { Delivery, Store, WatchedInvoice } from './store'

const CHAIN_ID = 5042002
const SESSION_MS = 12 * 60 * 60 * 1000
const AUTH_WINDOW_MS = 5 * 60 * 1000
const MAX_INVOICES_PER_MERCHANT = 500
const TEST_COOLDOWN_MS = 5000

export interface ServiceOptions {
  store: Store
  client: PublicClient | null
  allowPrivate: boolean
}

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const err = (message: string, status = 400): Response => json({ error: message }, status)

export class WebhookService {
  private sessions = new Map<string, { merchant: string; exp: number }>()
  private lastTest = new Map<string, number>()
  private scanning = false
  private timers: ReturnType<typeof setInterval>[] = []

  constructor(private o: ServiceOptions) {}

  start(): void {
    this.timers.push(setInterval(() => void runDue(this.o.store, this.o.allowPrivate), 3000))
    this.timers.push(setInterval(() => void this.scan(), 15_000))
    for (const t of this.timers) t.unref()
  }

  stop(): void {
    for (const t of this.timers) clearInterval(t)
    this.timers = []
    this.o.store.flush()
  }

  // ---- watcher ---------------------------------------------------------

  /** Marks an invoice paid and queues the event. Idempotent: an invoice fires once. */
  onPaid(inv: WatchedInvoice, found: { txHash: string; payer: string }): Delivery | null {
    if (inv.status !== 'open') return null
    inv.status = 'paid'
    inv.paidTx = found.txHash
    inv.payer = found.payer
    return enqueue(this.o.store, inv.merchant, 'invoice.paid', {
      invoiceId: inv.id,
      merchant: inv.merchant,
      amount: inv.amountDue,
      amountFormatted: formatUnits(BigInt(inv.amountDue), 6),
      currency: 'USDC',
      chainId: CHAIN_ID,
      memo: inv.memo,
      payer: found.payer,
      txHash: found.txHash,
    })
  }

  async scan(): Promise<void> {
    const { store, client } = this.o
    if (this.scanning || !client) return
    this.scanning = true
    try {
      const byMerchant = new Map<string, WatchedInvoice[]>()
      for (const inv of Object.values(store.data.invoices)) {
        if (inv.status !== 'open' || !store.data.endpoints[inv.merchant]) continue
        byMerchant.set(inv.merchant, [...(byMerchant.get(inv.merchant) ?? []), inv])
      }
      for (const [merchant, open] of byMerchant) {
        try {
          const { found } = await findPayments(client, merchant as `0x${string}`, open)
          for (const inv of open) {
            const hit = found.get(inv.id)
            if (hit) this.onPaid(inv, hit)
          }
        } catch {
          /* RPC hiccup: try again on the next tick */
        }
      }
      store.save()
    } finally {
      this.scanning = false
    }
  }

  // ---- HTTP ------------------------------------------------------------

  private merchantFrom(req: Request): string | null {
    const header = req.headers.get('authorization') ?? ''
    const token = header.startsWith('Bearer ') ? header.slice(7) : ''
    const s = this.sessions.get(token)
    if (!s || s.exp < Date.now()) return null
    return s.merchant
  }

  private async body(req: Request): Promise<Record<string, unknown>> {
    const text = await req.text()
    if (text.length > 20_000) throw new Error('Request body is too large.')
    if (!text) return {}
    const parsed: unknown = JSON.parse(text)
    if (!parsed || typeof parsed !== 'object') throw new Error('Invalid JSON body.')
    return parsed as Record<string, unknown>
  }

  /** Returns a Response for /webhooks/* routes, or null when the path is not ours. */
  async handle(req: Request, pathname: string): Promise<Response | null> {
    if (!pathname.startsWith('/webhooks/')) return null
    const route = pathname.slice('/webhooks'.length)
    const { store } = this.o
    try {
      if (route === '/auth' && req.method === 'POST') return await this.auth(req)

      const merchant = this.merchantFrom(req)
      if (!merchant) return err('Sign in with your wallet first.', 401)

      if (route === '/endpoint') {
        if (req.method === 'GET') {
          const ep = store.data.endpoints[merchant]
          return json({ endpoint: ep ? { url: ep.url, createdAt: ep.createdAt, secretHint: ep.secret.slice(-4) } : null })
        }
        if (req.method === 'PUT') return await this.putEndpoint(req, merchant)
        if (req.method === 'DELETE') {
          delete store.data.endpoints[merchant]
          store.save()
          return json({ ok: true })
        }
      }

      if (route === '/test' && req.method === 'POST') {
        if (!store.data.endpoints[merchant]) return err('Save an endpoint first.', 409)
        const last = this.lastTest.get(merchant) ?? 0
        if (Date.now() - last < TEST_COOLDOWN_MS) return err('Wait a few seconds before sending another test.', 429)
        this.lastTest.set(merchant, Date.now())
        const d = enqueue(store, merchant, 'webhook.test', { message: 'This is a test event from ARC SNAKE ARENA.' })
        return json({ id: d.id })
      }

      if (route === '/deliveries' && req.method === 'GET') {
        const list = store.data.deliveries
          .filter((d) => d.merchant === merchant)
          .slice(0, 30)
          .map(({ body: _body, ...rest }) => rest)
        return json({ deliveries: list })
      }

      if (route === '/deliveries/retry' && req.method === 'POST') {
        const b = await this.body(req)
        const d = store.data.deliveries.find((x) => x.id === b.id && x.merchant === merchant)
        if (!d) return err('Delivery not found.', 404)
        if (d.status === 'delivered') return err('That delivery already succeeded.', 409)
        d.status = 'pending'
        d.attempts = 0
        d.nextAttemptAt = Date.now()
        store.save()
        return json({ ok: true })
      }

      if (route === '/invoices' && req.method === 'POST') return await this.putInvoice(req, merchant)

      if (route === '/invoices/cancel' && req.method === 'POST') {
        const b = await this.body(req)
        const inv = typeof b.id === 'string' ? store.data.invoices[`${merchant}:${b.id}`] : undefined
        if (inv && inv.status === 'open') inv.status = 'cancelled'
        store.save()
        return json({ ok: true })
      }
    } catch (e) {
      return err(e instanceof Error ? e.message : 'Bad request', 400)
    }
    return err('not found', 404)
  }

  private async auth(req: Request): Promise<Response> {
    const b = await this.body(req)
    const { merchant, issuedAt, signature } = b
    if (typeof merchant !== 'string' || !isAddress(merchant)) return err('Invalid wallet address.')
    if (typeof issuedAt !== 'number' || Math.abs(Date.now() - issuedAt) > AUTH_WINDOW_MS) return err('The sign-in request expired. Try again.')
    if (typeof signature !== 'string' || !/^0x[0-9a-fA-F]{130,}$/.test(signature)) return err('Invalid signature.')
    const ok = await verifyMessage({
      address: merchant,
      message: webhookAuthMessage(merchant, issuedAt),
      signature: signature as `0x${string}`,
    }).catch(() => false)
    if (!ok) return err('The signature does not match this wallet.', 401)

    const m = merchant.toLowerCase()
    for (const [t, s] of this.sessions) if (s.exp < Date.now()) this.sessions.delete(t)
    const token = randomBytes(32).toString('hex')
    this.sessions.set(token, { merchant: m, exp: Date.now() + SESSION_MS })
    return json({ token, merchant: m, expiresAt: Date.now() + SESSION_MS })
  }

  private async putEndpoint(req: Request, merchant: string): Promise<Response> {
    const b = await this.body(req)
    if (typeof b.url !== 'string') return err('Missing url.')
    const url = await assertPublicUrl(b.url.trim(), this.o.allowPrivate)
    const { store } = this.o
    const existing = store.data.endpoints[merchant]
    const rotate = b.rotate === true || !existing
    const secret = rotate ? newSecret() : (existing?.secret ?? newSecret())
    store.data.endpoints[merchant] = { merchant, url: url.toString(), secret, createdAt: existing?.createdAt ?? Date.now() }
    store.save()
    // The secret is returned only when it was just created or rotated.
    return json({ url: url.toString(), secret: rotate ? secret : undefined })
  }

  private async putInvoice(req: Request, merchant: string): Promise<Response> {
    const b = await this.body(req)
    const { store } = this.o
    if (!store.data.endpoints[merchant]) return err('Save an endpoint first.', 409)
    if (typeof b.id !== 'string' || !/^[a-z0-9]{4,24}$/.test(b.id)) return err('Invalid invoice id.')
    if (typeof b.amountDue !== 'string' || !/^\d{1,18}$/.test(b.amountDue)) return err('Invalid amount.')
    if (typeof b.createdBlock !== 'string' || !/^\d{1,15}$/.test(b.createdBlock)) return err('Invalid block.')
    const key = `${merchant}:${b.id}`
    const existing = store.data.invoices[key]
    if (existing) return json({ ok: true, status: existing.status })
    const count = Object.values(store.data.invoices).filter((i) => i.merchant === merchant).length
    if (count >= MAX_INVOICES_PER_MERCHANT) return err('Too many watched invoices.', 429)
    store.data.invoices[key] = {
      id: b.id,
      merchant,
      amountDue: b.amountDue,
      createdBlock: b.createdBlock,
      price: typeof b.price === 'string' ? b.price.slice(0, 20) : '',
      memo: typeof b.memo === 'string' ? b.memo.slice(0, 80) : '',
      expiresAt: typeof b.expiresAt === 'number' ? b.expiresAt : null,
      status: 'open',
    }
    store.save()
    return json({ ok: true, status: 'open' })
  }
}
