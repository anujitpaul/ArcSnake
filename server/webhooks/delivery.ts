/** Signed webhook delivery with retries and exponential-ish backoff. */
import { createHmac, randomBytes } from 'node:crypto'
import { assertPublicUrl } from './ssrf'
import type { Delivery, Endpoint, Store } from './store'

/** Delay before attempt N (0-based). After the last attempt the delivery is marked failed. */
export const BACKOFF_MS = [0, 30_000, 120_000, 600_000, 3_600_000, 21_600_000]
const TIMEOUT_MS = 5000

/**
 * Header format: `t=<unix seconds>,v1=<hex>` where v1 = HMAC-SHA256(secret, `${t}.${body}`).
 * The timestamp lets receivers reject replays.
 */
export function signBody(secret: string, body: string, t: number): string {
  const v1 = createHmac('sha256', secret).update(`${t}.${body}`).digest('hex')
  return `t=${t},v1=${v1}`
}

export const newEventId = (): string => `evt_${randomBytes(12).toString('hex')}`
export const newSecret = (): string => `whsec_${randomBytes(24).toString('hex')}`

export function enqueue(store: Store, merchant: string, type: Delivery['type'], data: Record<string, unknown>): Delivery {
  const id = newEventId()
  const createdAt = Date.now()
  const delivery: Delivery = {
    id,
    merchant,
    type,
    body: JSON.stringify({ id, type, createdAt: Math.floor(createdAt / 1000), data }),
    createdAt,
    attempts: 0,
    status: 'pending',
    nextAttemptAt: createdAt,
  }
  store.data.deliveries.unshift(delivery)
  store.save()
  return delivery
}

/** One delivery attempt. Updates the delivery in place; never throws. */
export async function attempt(store: Store, d: Delivery, endpoint: Endpoint | undefined, allowPrivate: boolean): Promise<void> {
  d.attempts += 1
  try {
    if (!endpoint) throw new Error('No webhook endpoint is configured for this merchant.')
    const url = await assertPublicUrl(endpoint.url, allowPrivate)
    const t = Math.floor(Date.now() / 1000)
    const res = await fetch(url, {
      method: 'POST',
      redirect: 'manual',
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: {
        'content-type': 'application/json',
        'user-agent': 'ArcSnakeArena-Webhooks/1',
        'arc-event-id': d.id,
        'arc-signature': signBody(endpoint.secret, d.body, t),
      },
      body: d.body,
    })
    d.lastStatus = res.status
    if (res.status >= 200 && res.status < 300) {
      d.status = 'delivered'
      d.deliveredAt = Date.now()
      d.lastError = undefined
      store.save()
      return
    }
    d.lastError = res.status >= 300 && res.status < 400 ? 'Redirects are not followed.' : `Endpoint answered HTTP ${res.status}.`
  } catch (e) {
    d.lastStatus = undefined
    d.lastError = e instanceof Error ? e.message.slice(0, 200) : 'Delivery failed.'
  }
  if (d.attempts >= BACKOFF_MS.length) {
    d.status = 'failed'
  } else {
    d.nextAttemptAt = Date.now() + BACKOFF_MS[d.attempts]
  }
  store.save()
}

/** Runs all due deliveries (bounded concurrency). */
export async function runDue(store: Store, allowPrivate: boolean, limit = 5): Promise<void> {
  const now = Date.now()
  const due = store.data.deliveries.filter((d) => d.status === 'pending' && d.nextAttemptAt <= now).slice(0, limit)
  await Promise.all(due.map((d) => attempt(store, d, store.data.endpoints[d.merchant], allowPrivate)))
}
