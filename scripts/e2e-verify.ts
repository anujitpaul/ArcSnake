/**
 * End-to-end check of the verification pipeline against the running score
 * server and the deployed contract. Sends NO transaction: the final step is an
 * eth_call simulation of submitVerifiedScore from a throwaway player address.
 *
 *   bun run server            # in one terminal
 *   bun run e2e:verify        # in another
 */
import { createPublicClient, http, getAddress } from 'viem'
import { arcTestnet } from 'viem/chains'
import { privateKeyToAccount, generatePrivateKey } from 'viem/accounts'
import { arcSnakeArenaAbi } from '../src/contract/abi'
import { DIFFICULTY_INDEX, SnakeEngine } from '../src/game/engine'
import type { HealthResponse, SessionResponse, SubmitResponse } from '../src/lib/protocol'

const BASE = process.env.SCORE_SERVER_URL ?? `http://127.0.0.1:${process.env.SCORE_SERVER_PORT ?? 3001}`
const CONTRACT = getAddress(process.env.VITE_ARC_SNAKE_ARENA_ADDRESS ?? '')
const player = privateKeyToAccount(generatePrivateKey()).address
const client = createPublicClient({ chain: arcTestnet, transport: http() })

let failures = 0
const check = (name: string, ok: boolean, detail = ''): void => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
  if (!ok) failures += 1
}

async function post<T>(path: string, body: unknown): Promise<{ status: number; data: T }> {
  const res = await fetch(`${BASE}${path}`, { method: 'POST', body: JSON.stringify(body) })
  return { status: res.status, data: (await res.json()) as T }
}

async function main(): Promise<void> {
  const health = (await (await fetch(`${BASE}/health`)).json()) as HealthResponse
  check('server health', health.ok === true && health.contract.toLowerCase() === CONTRACT.toLowerCase())

  const onchainSigner = await client.readContract({ address: CONTRACT, abi: arcSnakeArenaAbi, functionName: 'scoreSigner' })
  check('server signer matches contract scoreSigner', onchainSigner.toLowerCase() === String(health.signer).toLowerCase())

  // Session #1: the snake drives straight into the wall (no inputs), then we wait real time.
  const s1 = await post<SessionResponse>('/session', { player, difficulty: 'easy' })
  check('session issued', s1.status === 200 && /^0x[0-9a-f]{64}$/.test(s1.data.sessionId))
  const probe = new SnakeEngine(s1.data.seed, 'easy')
  while (probe.alive) probe.step()

  const early = await post<{ error: string }>('/submit', { sessionId: s1.data.sessionId, inputs: [] })
  check('instant (faster than real time) submit is rejected', early.status === 422, early.data.error)

  console.log(`waiting ${(probe.elapsedMs / 1000).toFixed(1)}s of real play time...`)
  await new Promise((r) => setTimeout(r, probe.elapsedMs + 300))
  const ok = await post<SubmitResponse>('/submit', { sessionId: s1.data.sessionId, inputs: [] })
  check('real-time replay is attested', ok.status === 200, `score ${ok.data.attestation?.score}`)
  check('attested score equals local engine score', ok.data.attestation?.score === probe.score)

  const a = ok.data.attestation
  const args = [
    { ...a, deadline: BigInt(a.deadline) },
    ok.data.signature,
  ] as const
  const sim = await client.simulateContract({
    address: CONTRACT,
    abi: arcSnakeArenaAbi,
    functionName: 'submitVerifiedScore',
    args,
    account: player,
  })
  check('contract accepts the attestation (eth_call from player)', sim.request.functionName === 'submitVerifiedScore')

  // Tampered score must be rejected by the contract.
  let tamperedRejected = false
  try {
    await client.simulateContract({
      address: CONTRACT,
      abi: arcSnakeArenaAbi,
      functionName: 'submitVerifiedScore',
      args: [{ ...a, score: a.score + 1000, deadline: BigInt(a.deadline) }, ok.data.signature],
      account: player,
    })
  } catch {
    tamperedRejected = true
  }
  check('contract rejects a tampered score', tamperedRejected)

  // Another wallet cannot use this player's attestation.
  let thiefRejected = false
  try {
    await client.simulateContract({
      address: CONTRACT,
      abi: arcSnakeArenaAbi,
      functionName: 'submitVerifiedScore',
      args,
      account: privateKeyToAccount(generatePrivateKey()).address,
    })
  } catch {
    thiefRejected = true
  }
  check('contract rejects a different submitter', thiefRejected)

  // Forged inputs that change the outcome cannot beat the replay.
  const s2 = await post<SessionResponse>('/session', { player, difficulty: 'hard' })
  const bad = await post<{ error: string }>('/submit', { sessionId: s2.data.sessionId, inputs: [[0, 9]] })
  check('malformed inputs are rejected', bad.status === 422, bad.data.error)
  const unknown = await post<{ error: string }>('/submit', { sessionId: `0x${'11'.repeat(32)}`, inputs: [] })
  check('unknown session is rejected', unknown.status === 404)
  void DIFFICULTY_INDEX

  console.log(failures === 0 ? '\nAll checks passed.' : `\n${failures} check(s) failed.`)
  process.exit(failures === 0 ? 0 : 1)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
