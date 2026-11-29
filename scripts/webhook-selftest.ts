/**
 * Webhook self-test. Starts a local receiver, then exercises wallet sign-in,
 * endpoint registration, signed delivery, retry/backoff, SSRF blocking and the
 * once-only paid event. Uses an in-memory store and a throwaway wallet: no
 * network access and no transactions.
 *
 *   bun run scripts/webhook-selftest.ts
 */
import { createHmac } from 'node:crypto'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts'
import { webhookAuthMessage } from '../src/lib/protocol'
import { attempt, BACKOFF_MS, runDue, signBody } from '../server/webhooks/delivery'
import { WebhookService } from '../server/webhooks/service'
import { assertPublicUrl } from '../server/webhooks/ssrf'
import { Store } from '../server/webhooks/store'

let failures = 0
const check = (name: string, ok: boolean, detail = ''): void => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
  if (!ok) failures += 1
}

// Receiver: fails the first request (500) to prove retry, then accepts and verifies the signature.
const received: { sig: string; id: string; body: string }[] = []
let hits = 0
const receiver = createServer((req, res) => {
  let body = ''
  req.on('data', (c: Buffer) => (body += c.toString()))
  req.on('end', () => {
    hits += 1
    received.push({ sig: String(req.headers['arc-signature'] ?? ''), id: String(req.headers['arc-event-id'] ?? ''), body })
    res.statusCode = hits === 1 ? 500 : 200
    res.end('x')
  })
})
await new Promise<void>((resolve) => receiver.listen(0, '127.0.0.1', resolve))
const receiverUrl = `http://127.0.0.1:${(receiver.address() as AddressInfo).port}/hook`

const store = new Store(null)
const svc = new WebhookService({ store, client: null, allowPrivate: true })
const wallet = privateKeyToAccount(generatePrivateKey())
const merchant = wallet.address.toLowerCase()
const call = (path: string, method: string, body?: unknown, token?: string) =>
  svc.handle(new Request(`http://x${path}`, { method, body: body ? JSON.stringify(body) : undefined, headers: token ? { authorization: `Bearer ${token}` } : {} }), path)

async function main(): Promise<void> {
  // SSRF guard (strict mode)
  for (const bad of ['http://example.com/h', 'https://localhost/h', 'https://127.0.0.1/h', 'https://169.254.169.254/latest', 'https://10.0.0.5/h', 'https://[::1]/h', 'https://user:pw@example.com/h', 'ftp://example.com']) {
    const rejected = await assertPublicUrl(bad, false).then(() => false, () => true)
    check(`SSRF guard blocks ${bad}`, rejected)
  }

  // Auth
  const issuedAt = Date.now()
  const signature = await wallet.signMessage({ message: webhookAuthMessage(wallet.address, issuedAt) })
  const noAuth = await call('/webhooks/endpoint', 'GET')
  check('endpoint requires sign-in', noAuth?.status === 401)
  const forged = await call('/webhooks/auth', 'POST', { merchant: wallet.address, issuedAt, signature: await privateKeyToAccount(generatePrivateKey()).signMessage({ message: webhookAuthMessage(wallet.address, issuedAt) }) })
  check('signature from another wallet is rejected', forged?.status === 401)
  const stale = await call('/webhooks/auth', 'POST', { merchant: wallet.address, issuedAt: issuedAt - 3_600_000, signature })
  check('stale sign-in is rejected', stale?.status === 400)
  const auth = await call('/webhooks/auth', 'POST', { merchant: wallet.address, issuedAt, signature })
  const { token } = (await auth?.json()) as { token: string }
  check('wallet sign-in returns a token', auth?.status === 200 && token.length === 64)

  // Endpoint
  const put = await call('/webhooks/endpoint', 'PUT', { url: receiverUrl }, token)
  const { secret } = (await put?.json()) as { secret?: string }
  check('endpoint saved, secret returned once', put?.status === 200 && Boolean(secret?.startsWith('whsec_')))
  const get = await call('/webhooks/endpoint', 'GET', undefined, token)
  const got = (await get?.json()) as { endpoint: { secretHint: string; secret?: string } }
  check('secret is not readable afterwards', got.endpoint.secret === undefined && got.endpoint.secretHint === secret?.slice(-4))

  // Test event: first attempt gets HTTP 500, then retry succeeds with a valid signature
  const t = await call('/webhooks/test', 'POST', undefined, token)
  check('test event queued', t?.status === 200)
  await runDue(store, true)
  const d = store.data.deliveries[0]
  check('failed attempt is recorded and rescheduled', d.status === 'pending' && d.attempts === 1 && d.lastStatus === 500 && d.nextAttemptAt >= Date.now() + BACKOFF_MS[1] - 1000)
  d.nextAttemptAt = Date.now()
  await runDue(store, true)
  check('retry delivers', d.status === 'delivered' && d.attempts === 2 && d.lastStatus === 200)
  const last = received[received.length - 1]
  const m = /^t=(\d+),v1=([0-9a-f]{64})$/.exec(last.sig)
  const expected = m ? createHmac('sha256', secret as string).update(`${m[1]}.${last.body}`).digest('hex') : ''
  check('receiver can verify the HMAC signature', Boolean(m) && m?.[2] === expected)
  check('signature fails with a wrong secret', signBody('whsec_wrong', last.body, Number(m?.[1])) !== last.sig)
  const lastEvent = JSON.parse(last.body) as { id: string; type: string }
  check('event id header matches the body', lastEvent.id === last.id && lastEvent.type === 'webhook.test')

  // Paid event fires exactly once
  const reg = await call('/webhooks/invoices', 'POST', { id: 'abcd1234', amountDue: '12500417', createdBlock: '100', memo: 'Order #1', price: '12.5', expiresAt: null }, token)
  check('invoice registered for watching', reg?.status === 200)
  const inv = store.data.invoices[`${merchant}:abcd1234`]
  const first = svc.onPaid(inv, { txHash: `0x${'ab'.repeat(32)}`, payer: `0x${'cd'.repeat(20)}` })
  const second = svc.onPaid(inv, { txHash: `0x${'ab'.repeat(32)}`, payer: `0x${'cd'.repeat(20)}` })
  check('paid event is queued once', first !== null && second === null)
  await runDue(store, true)
  const paid = JSON.parse(received[received.length - 1].body) as { type: string; data: { invoiceId: string; amountFormatted: string; currency: string } }
  check('paid payload is correct', paid.type === 'invoice.paid' && paid.data.invoiceId === 'abcd1234' && paid.data.amountFormatted === '12.500417' && paid.data.currency === 'USDC')

  // Exhausted retries end as failed, and can be retried manually
  await call('/webhooks/endpoint', 'PUT', { url: 'http://127.0.0.1:9/never' }, token)
  const dead = svc.onPaid({ ...inv, id: 'dead0001', status: 'open' }, { txHash: `0x${'11'.repeat(32)}`, payer: `0x${'22'.repeat(20)}` })
  for (let i = 0; i < BACKOFF_MS.length; i++) await attempt(store, dead as NonNullable<typeof dead>, store.data.endpoints[merchant], true)
  check('delivery is marked failed after the last attempt', dead?.status === 'failed' && dead.attempts === BACKOFF_MS.length)
  const retry = await call('/webhooks/deliveries/retry', 'POST', { id: dead?.id }, token)
  check('failed delivery can be retried', retry?.status === 200 && dead?.status === 'pending')

  // Strict mode rejects registering a private endpoint
  const strict = new WebhookService({ store: new Store(null), client: null, allowPrivate: false })
  const sIssued = Date.now()
  const sSig = await wallet.signMessage({ message: webhookAuthMessage(wallet.address, sIssued) })
  const sAuth = await strict.handle(new Request('http://x/webhooks/auth', { method: 'POST', body: JSON.stringify({ merchant: wallet.address, issuedAt: sIssued, signature: sSig }) }), '/webhooks/auth')
  const sTok = ((await sAuth?.json()) as { token: string }).token
  const priv = await strict.handle(new Request('http://x/webhooks/endpoint', { method: 'PUT', body: JSON.stringify({ url: 'https://169.254.169.254/' }), headers: { authorization: `Bearer ${sTok}` } }), '/webhooks/endpoint')
  check('private endpoint cannot be registered', priv?.status === 400)

  receiver.close()
  console.log(failures === 0 ? '\nAll webhook checks passed.' : `\n${failures} check(s) failed.`)
  process.exit(failures === 0 ? 0 : 1)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
