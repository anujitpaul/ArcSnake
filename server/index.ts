/**
 * ARC SNAKE ARENA - score verification server.
 *
 * Issues one-time game sessions (server-chosen seed) and, after replaying the
 * recorded inputs with the same engine the browser uses, signs an EIP-712
 * ScoreAttestation that the player submits to the contract. The browser never
 * gets to choose a score: it only gets a signature over what the replay produced.
 *
 * Run with: bun run server   (reads SCORE_SIGNER_PRIVATE_KEY and
 * VITE_ARC_SNAKE_ARENA_ADDRESS from .env; never prints the key).
 */
import { randomBytes } from 'node:crypto'
import { createPublicClient, getAddress, http, isAddress } from 'viem'
import { arcTestnet } from 'viem/chains'
import { privateKeyToAccount } from 'viem/accounts'
import { DIFFICULTIES, DIFFICULTY_INDEX, replay, type Difficulty, type InputEvent } from '../src/game/engine'
import { requireChain } from '../src/onchain-facts'
import { Store } from './webhooks/store'
import { WebhookService } from './webhooks/service'
import { ATTESTATION_TYPES, type Attestation, type SubmitResponse } from '../src/lib/protocol'

const PORT = Number(process.env.SCORE_SERVER_PORT ?? 3001)
const CHAIN_ID = 5042002 // Arc Testnet (see src/onchain-facts.ts)
const SESSION_TTL_MS = 30 * 60 * 1000
const DEADLINE_SECONDS = 60 * 60
const MAX_INPUTS = 60_000
const MAX_OPEN_SESSIONS_PER_PLAYER = 20
/** Replayed play time must be at most this multiple of real elapsed time. */
const SPEED_TOLERANCE = 1.15

const pk = process.env.SCORE_SIGNER_PRIVATE_KEY
const contract = process.env.VITE_ARC_SNAKE_ARENA_ADDRESS
if (!pk || !/^0x[0-9a-fA-F]{64}$/.test(pk)) {
  console.error('SCORE_SIGNER_PRIVATE_KEY is missing or malformed in .env')
  process.exit(1)
}
if (!contract || !isAddress(contract)) {
  console.error('VITE_ARC_SNAKE_ARENA_ADDRESS is missing or malformed in .env')
  process.exit(1)
}
const signer = privateKeyToAccount(pk as `0x${string}`)
const verifyingContract = getAddress(contract)

interface Session {
  player: `0x${string}`
  difficulty: Difficulty
  seed: number
  startedAt: number
  result: SubmitResponse | null
}

const sessions = new Map<string, Session>()

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

const err = (message: string, status = 400): Response => json({ error: message }, status)

function sweep(): void {
  const now = Date.now()
  for (const [id, s] of sessions) if (now - s.startedAt > SESSION_TTL_MS) sessions.delete(id)
}
setInterval(sweep, 60_000).unref()

async function readJson(req: Request): Promise<Record<string, unknown> | null> {
  const text = await req.text()
  if (text.length > 2_000_000) return null
  try {
    const parsed: unknown = JSON.parse(text)
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null
  } catch {
    return null
  }
}

async function createSession(req: Request): Promise<Response> {
  const body = await readJson(req)
  if (!body) return err('invalid JSON body')
  const { player, difficulty } = body
  if (typeof player !== 'string' || !isAddress(player)) return err('invalid player address')
  if (typeof difficulty !== 'string' || !DIFFICULTIES.includes(difficulty as Difficulty)) return err('invalid difficulty')
  const addr = getAddress(player)

  let open = 0
  for (const s of sessions.values()) if (s.player === addr && !s.result) open += 1
  if (open >= MAX_OPEN_SESSIONS_PER_PLAYER) return err('too many open sessions, finish a game first', 429)

  const sessionId = `0x${randomBytes(32).toString('hex')}` as const
  const seed = randomBytes(4).readUInt32BE(0)
  const startedAt = Date.now()
  sessions.set(sessionId, { player: addr, difficulty: difficulty as Difficulty, seed, startedAt, result: null })
  return json({ sessionId, seed, expiresAt: startedAt + SESSION_TTL_MS })
}

function parseInputs(raw: unknown): InputEvent[] | null {
  if (!Array.isArray(raw) || raw.length > MAX_INPUTS) return null
  const out: InputEvent[] = []
  for (const ev of raw) {
    if (!Array.isArray(ev) || ev.length !== 2) return null
    const [t, d] = ev as unknown[]
    if (typeof t !== 'number' || typeof d !== 'number') return null
    out.push([t, d])
  }
  return out
}

async function submit(req: Request): Promise<Response> {
  const body = await readJson(req)
  if (!body) return err('invalid JSON body')
  const { sessionId } = body
  if (typeof sessionId !== 'string') return err('missing sessionId')
  const session = sessions.get(sessionId)
  if (!session) return err('unknown or expired session', 404)
  // Idempotent: a retry after a rejected or failed transaction gets the same attestation.
  if (session.result) return json(session.result)

  const inputs = parseInputs(body.inputs)
  if (!inputs) return err('invalid inputs')

  const result = replay(session.seed, session.difficulty, inputs)
  if (!result.ok) return err(`replay rejected: ${result.reason ?? 'invalid'}`, 422)

  const elapsed = Date.now() - session.startedAt
  if (result.durationMs > elapsed * SPEED_TOLERANCE + 500) {
    return err('replay rejected: run is faster than real time', 422)
  }

  const attestation: Attestation = {
    player: session.player,
    score: result.score,
    foodCollected: result.foodCollected,
    level: result.level,
    difficulty: DIFFICULTY_INDEX[session.difficulty],
    sessionId: sessionId as `0x${string}`,
    deadline: String(Math.floor(Date.now() / 1000) + DEADLINE_SECONDS),
  }
  const signature = await signer.signTypedData({
    domain: { name: 'ArcSnakeArena', version: '1', chainId: CHAIN_ID, verifyingContract },
    types: ATTESTATION_TYPES,
    primaryType: 'ScoreAttestation',
    message: {
      player: attestation.player,
      score: attestation.score,
      foodCollected: attestation.foodCollected,
      level: attestation.level,
      difficulty: attestation.difficulty,
      sessionId: attestation.sessionId,
      deadline: BigInt(attestation.deadline),
    },
  })
  const response: SubmitResponse = { attestation, signature }
  session.result = response
  return json(response)
}

// ---- payment webhooks -------------------------------------------------------
// RPC: sandbox proxy first, then the public endpoint from the shared chain facts.
const proxyChains = (process.env.RPC_PROXY_CHAINS ?? '').split(',')
const rpcUrl =
  process.env.RPC_URL_Arc_Testnet ??
  (process.env.RPC_PROXY_BASE_URL && proxyChains.includes('Arc_Testnet')
    ? `${process.env.RPC_PROXY_BASE_URL}/api/rpc/Arc_Testnet?_rpc_token=${process.env.RPC_PROXY_TOKEN ?? ''}`
    : requireChain(CHAIN_ID).rpcUrls[0])
const webhooks = new WebhookService({
  store: new Store(new URL('./data/webhooks.json', import.meta.url).pathname),
  client: createPublicClient({ chain: arcTestnet, transport: http(rpcUrl) }),
  // Only for local development against a receiver on localhost. Never enable in production.
  allowPrivate: process.env.WEBHOOK_ALLOW_PRIVATE === '1',
})
webhooks.start()

Bun.serve({
  port: PORT,
  hostname: '127.0.0.1',
  async fetch(req) {
    const { pathname } = new URL(req.url)
    try {
      const hook = await webhooks.handle(req, pathname)
      if (hook) return hook
      if (req.method === 'GET' && pathname === '/health') {
        return json({ ok: true, signer: signer.address, contract: verifyingContract, chainId: CHAIN_ID })
      }
      if (req.method === 'POST' && pathname === '/session') return await createSession(req)
      if (req.method === 'POST' && pathname === '/submit') return await submit(req)
      return err('not found', 404)
    } catch (e) {
      console.error('request failed', e instanceof Error ? e.message : e)
      return err('internal error', 500)
    }
  },
})

console.log(`score server listening on 127.0.0.1:${PORT} (signer ${signer.address})`)
