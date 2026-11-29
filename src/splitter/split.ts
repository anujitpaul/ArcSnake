/**
 * Payment splitter maths and validation. Pure functions plus a small local log.
 * Percentages are handled as basis points (1% = 100) so nothing depends on
 * floating point, and the per-recipient amounts always add up to the total.
 */
import { isAddress, zeroAddress } from 'viem'

export const MAX_RECIPIENTS = 10
export const MIN_RECIPIENTS = 2
const TOTAL_BPS = 10_000

export interface RecipientInput {
  id: string
  address: string
  percent: string
}

export interface SplitLine {
  to: `0x${string}`
  bps: number
  amount: bigint
}

/** "33.33" -> 3333. Returns null when invalid (max 2 decimals, > 0, <= 100). */
export function percentToBps(value: string): number | null {
  const v = value.trim().replace(',', '.')
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(v)) return null
  const bps = Math.round(Number(v) * 100)
  return bps > 0 && bps <= TOTAL_BPS ? bps : null
}

export const bpsToPercent = (bps: number): string => (bps / 100).toFixed(2).replace(/\.?0+$/, '')

/** Equal shares that add up to exactly 100%: leftover basis points go to the first rows. */
export function equalPercents(n: number): string[] {
  const base = Math.floor(TOTAL_BPS / n)
  const extra = TOTAL_BPS - base * n
  return Array.from({ length: n }, (_, i) => bpsToPercent(base + (i < extra ? 1 : 0)))
}

export interface SplitPlan {
  lines?: SplitLine[]
  errors: string[]
  totalBps: number
}

/** Validates the form and computes exact raw amounts. The remainder goes to the largest share. */
export function planSplit(totalRaw: bigint | null, rows: RecipientInput[], self?: string): SplitPlan {
  const errors: string[] = []
  const bpsList = rows.map((r) => percentToBps(r.percent))
  const totalBps = bpsList.reduce<number>((s, b) => s + (b ?? 0), 0)

  if (rows.length < MIN_RECIPIENTS) errors.push(`Add at least ${MIN_RECIPIENTS} recipients.`)
  const seen = new Set<string>()
  rows.forEach((r, i) => {
    const n = i + 1
    if (!isAddress(r.address)) return void errors.push(`Recipient ${n}: enter a valid wallet address.`)
    if (r.address.toLowerCase() === zeroAddress) return void errors.push(`Recipient ${n}: the zero address is not allowed.`)
    if (self && r.address.toLowerCase() === self.toLowerCase()) errors.push(`Recipient ${n} is your own wallet.`)
    const key = r.address.toLowerCase()
    if (seen.has(key)) errors.push(`Recipient ${n} is a duplicate address.`)
    seen.add(key)
    if (bpsList[i] === null) errors.push(`Recipient ${n}: enter a share like 25 or 33.33.`)
  })
  if (bpsList.every((b) => b !== null) && totalBps !== TOTAL_BPS) {
    errors.push(`Shares add up to ${bpsToPercent(totalBps) || '0'}%, they must total 100%.`)
  }
  if (totalRaw === null || totalRaw <= 0n) errors.push('Enter a total amount greater than zero.')
  if (errors.length > 0 || totalRaw === null) return { errors, totalBps }

  const amounts = bpsList.map((b) => (totalRaw * BigInt(b as number)) / BigInt(TOTAL_BPS))
  const remainder = totalRaw - amounts.reduce((s, a) => s + a, 0n)
  let largest = 0
  bpsList.forEach((b, i) => {
    if ((b as number) > (bpsList[largest] as number)) largest = i
  })
  amounts[largest] += remainder
  if (amounts.some((a) => a <= 0n)) return { errors: ['A share is too small to send. Increase the total or the share.'], totalBps }

  return {
    errors,
    totalBps,
    lines: rows.map((r, i) => ({ to: r.address as `0x${string}`, bps: bpsList[i] as number, amount: amounts[i] })),
  }
}

export interface SplitRecord {
  id: string
  at: number
  total: string
  items: { to: `0x${string}`; amount: string; txHash: `0x${string}` }[]
}

const KEY = 'asa:splits:v1:'

export function loadSplits(identity: string): SplitRecord[] {
  try {
    const raw = localStorage.getItem(KEY + identity)
    const parsed: unknown = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? (parsed as SplitRecord[]) : []
  } catch {
    return []
  }
}

export function saveSplit(identity: string, total: string, items: SplitRecord['items']): void {
  const rec: SplitRecord = { id: Math.random().toString(36).slice(2, 9), at: Date.now(), total, items }
  try {
    localStorage.setItem(KEY + identity, JSON.stringify([rec, ...loadSplits(identity)].slice(0, 30)))
  } catch {
    /* storage unavailable: the transfers are still onchain */
  }
}
