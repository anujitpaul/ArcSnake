/**
 * Finds customer payments to a merchant by reading the ERC-20 USDC contract's
 * Transfer logs (6 decimals). Read-only; nothing here can move funds.
 */
import { parseAbiItem, type PublicClient } from 'viem'
import { getUsdc } from '@/onchain-facts'
import { ARC_CHAIN_ID } from '@/chain/arena'
import type { Invoice } from './invoices'

const TRANSFER = parseAbiItem('event Transfer(address indexed from, address indexed to, uint256 value)')
/** Stop scanning further back than this many blocks; older invoices need manual verification. */
const MAX_LOOKBACK = 100_000n

export interface Found {
  txHash: `0x${string}`
  payer: `0x${string}`
}

export interface ScanResult {
  found: Map<string, Found>
  truncated: boolean
}

/** One pass over recent transfers to the merchant, matched against all open invoices. */
export type Watchable = Pick<Invoice, 'id' | 'amountDue' | 'createdBlock'>

export async function findPayments(client: PublicClient, merchant: `0x${string}`, open: Watchable[]): Promise<ScanResult> {
  const found = new Map<string, Found>()
  const usdc = getUsdc(ARC_CHAIN_ID)
  if (!usdc || open.length === 0) return { found, truncated: false }

  const head = await client.getBlockNumber()
  const oldest = open.reduce((m, i) => (BigInt(i.createdBlock) < m ? BigInt(i.createdBlock) : m), head)
  const floor = head > MAX_LOOKBACK ? head - MAX_LOOKBACK : 0n
  const truncated = oldest < floor
  let start = oldest < floor ? floor : oldest

  const byAmount = new Map(open.map((i) => [i.amountDue, i]))
  let span = 2000n
  while (start <= head) {
    const end = start + span - 1n > head ? head : start + span - 1n
    try {
      const logs = await client.getLogs({
        address: usdc.address as `0x${string}`,
        event: TRANSFER,
        args: { to: merchant },
        fromBlock: start,
        toBlock: end,
      })
      for (const log of logs) {
        const inv = byAmount.get(String(log.args.value))
        if (!inv || found.has(inv.id) || !log.transactionHash || !log.args.from) continue
        if (log.blockNumber !== null && log.blockNumber < BigInt(inv.createdBlock)) continue
        found.set(inv.id, { txHash: log.transactionHash, payer: log.args.from })
      }
      start = end + 1n
    } catch (e) {
      if (span <= 100n) throw e
      span /= 2n
    }
  }
  return { found, truncated }
}

/** Verifies one specific transaction against the open invoices (manual fallback). */
export async function verifyTransaction(
  client: PublicClient,
  merchant: `0x${string}`,
  hash: `0x${string}`,
  open: Invoice[],
): Promise<{ invoice: Invoice; found: Found } | null> {
  const usdc = getUsdc(ARC_CHAIN_ID)
  if (!usdc) return null
  const receipt = await client.getTransactionReceipt({ hash })
  if (receipt.status !== 'success') return null
  const lowerUsdc = usdc.address.toLowerCase()
  for (const log of receipt.logs) {
    if (log.address.toLowerCase() !== lowerUsdc) continue
    try {
      if (log.topics.length !== 3 || log.topics[0] !== TOPIC0) continue
      const from: `0x${string}` = `0x${log.topics[1]?.slice(26)}`
      const to = `0x${log.topics[2]?.slice(26)}`
      if (to.toLowerCase() !== merchant.toLowerCase()) continue
      const value = BigInt(log.data).toString()
      const invoice = open.find((i) => i.amountDue === value && BigInt(i.createdBlock) <= receipt.blockNumber)
      if (invoice) return { invoice, found: { txHash: hash, payer: from } }
    } catch {
      continue
    }
  }
  return null
}

const TOPIC0 = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef'
