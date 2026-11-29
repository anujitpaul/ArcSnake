/**
 * Merchant gateway invoices.
 *
 * Non-custodial: a customer pays USDC straight to the merchant wallet. Each
 * invoice carries a tiny unique reference (a few micro-USDC added to the price)
 * so the payment can be matched onchain without a smart contract. Invoices live
 * in the merchant's browser; the checkout link carries everything the customer
 * needs, and no secret.
 */
import { isAddress } from 'viem'
import { buildShareLink } from '@/lib/share'
import { parseUsdc } from '@/onchain-money'
import type { InvoiceDetails } from './smart'

export type InvoiceStatus = 'open' | 'paid' | 'cancelled'

export interface Invoice {
  id: string
  merchant: `0x${string}`
  /** Price the merchant asked for, as a decimal string. */
  price: string
  /** Exact amount the customer pays in raw USDC units (price + unique reference). */
  amountDue: string
  memo: string
  createdAt: number
  /** Block height when created: payment scanning starts here. */
  createdBlock: string
  expiresAt: number | null
  status: InvoiceStatus
  paidTx?: `0x${string}`
  payer?: `0x${string}`
  paidAt?: number
  /** Present for invoices made with the smart generator (line items, client, notes). */
  details?: InvoiceDetails
}

/** What the checkout link carries. */
export interface CheckoutPayload {
  m: `0x${string}`
  a: string
  i: string
  n: string
  e: number
}

const KEY = 'asa:invoices:v1:'
export const MAX_MEMO = 80
const MAX_RAW = 1_000_000_000_000_000n // 1e9 USDC, a sanity bound

export function loadInvoices(merchant: string): Invoice[] {
  try {
    const raw = localStorage.getItem(KEY + merchant.toLowerCase())
    const parsed: unknown = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? (parsed as Invoice[]) : []
  } catch {
    return []
  }
}

export function saveInvoices(merchant: string, list: Invoice[]): void {
  try {
    localStorage.setItem(KEY + merchant.toLowerCase(), JSON.stringify(list.slice(0, 200)))
  } catch {
    /* storage unavailable */
  }
}

/** Validates a price string and returns raw units, or an error message. */
export function validatePrice(value: string): { raw?: bigint; error?: string } {
  const v = value.trim().replace(',', '.')
  if (!/^\d+(\.\d{1,6})?$/.test(v)) return { error: 'Enter an amount with up to 6 decimals.' }
  const raw = parseUsdc(v)
  if (raw <= 0n) return { error: 'The amount must be greater than zero.' }
  if (raw > MAX_RAW) return { error: 'That amount is too large.' }
  return { raw }
}

/** Picks a reference (1..999 micro-USDC) so amountDue is unique among this merchant's invoices. */
export function uniqueAmountDue(priceRaw: bigint, existing: Invoice[]): bigint | null {
  const taken = new Set(existing.map((i) => i.amountDue))
  const start = 1 + Math.floor(Math.random() * 999)
  for (let k = 0; k < 999; k++) {
    const ref = BigInt(((start + k - 1) % 999) + 1)
    const due = priceRaw + ref
    if (!taken.has(due.toString())) return due
  }
  return null
}

export const newInvoiceId = (): string => Math.random().toString(36).slice(2, 10)

const toB64Url = (s: string): string => {
  const bytes = new TextEncoder().encode(s)
  let bin = ''
  bytes.forEach((b) => (bin += String.fromCharCode(b)))
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

const fromB64Url = (s: string): string => {
  const pad = s.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(s.length / 4) * 4, '=')
  const bin = atob(pad)
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)))
}

export const payloadFor = (inv: Invoice): CheckoutPayload => ({
  m: inv.merchant,
  a: inv.amountDue,
  i: inv.id,
  n: inv.memo,
  e: inv.expiresAt ?? 0,
})

export async function checkoutLink(inv: Invoice): Promise<string> {
  return `${await buildShareLink('/')}?inv=${toB64Url(JSON.stringify(payloadFor(inv)))}`
}

/** Parses and strictly validates a checkout payload from the URL. Never trust it blindly. */
export function decodePayload(token: string): CheckoutPayload | null {
  try {
    const o = JSON.parse(fromB64Url(token)) as Partial<CheckoutPayload>
    if (typeof o.m !== 'string' || !isAddress(o.m)) return null
    if (typeof o.a !== 'string' || !/^\d{1,18}$/.test(o.a)) return null
    const amount = BigInt(o.a)
    if (amount <= 0n || amount > MAX_RAW) return null
    if (typeof o.i !== 'string' || !/^[a-z0-9]{4,24}$/.test(o.i)) return null
    const n = typeof o.n === 'string' ? o.n.slice(0, MAX_MEMO) : ''
    const e = typeof o.e === 'number' && Number.isFinite(o.e) && o.e >= 0 ? o.e : 0
    return { m: o.m, a: o.a, i: o.i, n, e }
  } catch {
    return null
  }
}

export const readCheckoutToken = (): string | null => new URLSearchParams(window.location.search).get('inv')

export const isExpired = (expiresAt: number | null | undefined, now = Date.now()): boolean =>
  Boolean(expiresAt) && now > (expiresAt as number)
