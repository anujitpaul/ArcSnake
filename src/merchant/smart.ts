/**
 * Smart invoice maths and text parsing. Pure and deterministic: all money is
 * handled as integer USDC micro-units (6 decimals), so totals are exact.
 */
import { percentToBps } from '@/splitter/split'

export interface LineItem {
  description: string
  /** Decimal string, up to 3 decimals. */
  qty: string
  /** Decimal USDC string, up to 6 decimals. */
  unit: string
}

export interface InvoiceDetails {
  number: string
  business: string
  client: string
  clientEmail: string
  items: LineItem[]
  discountPercent: string
  taxPercent: string
  notes: string
  /** Due date, ms since epoch, or null. */
  dueAt: number | null
}

export const MAX_ITEMS = 20

const toMilli = (v: string): bigint | null => {
  const s = v.trim().replace(',', '.')
  if (!/^\d+(\.\d{1,3})?$/.test(s)) return null
  const [i, f = ''] = s.split('.')
  return BigInt(i) * 1000n + BigInt(f.padEnd(3, '0'))
}

export const toMicro = (v: string): bigint | null => {
  const s = v.trim().replace(',', '.')
  if (!/^\d+(\.\d{1,6})?$/.test(s)) return null
  const [i, f = ''] = s.split('.')
  return BigInt(i) * 1_000_000n + BigInt(f.padEnd(6, '0'))
}

/** qty x unit, rounded to the nearest micro-unit. Null when either value is invalid. */
export function lineTotal(item: LineItem): bigint | null {
  const q = toMilli(item.qty)
  const u = toMicro(item.unit)
  if (q === null || u === null) return null
  return (u * q + 500n) / 1000n
}

export interface Totals {
  subtotal: bigint
  discount: bigint
  tax: bigint
  total: bigint
  lineTotals: (bigint | null)[]
  errors: string[]
}

const pct = (v: string): number | null => (v.trim() === '' || Number(v) === 0 ? 0 : percentToBps(v))

export function computeTotals(items: LineItem[], discountPercent: string, taxPercent: string): Totals {
  const errors: string[] = []
  const lineTotals = items.map(lineTotal)
  items.forEach((it, i) => {
    if (!it.description.trim()) errors.push(`Item ${i + 1} needs a description.`)
    if (lineTotals[i] === null) errors.push(`Item ${i + 1}: check the quantity (up to 3 decimals) and unit price (up to 6).`)
    else if ((lineTotals[i]) <= 0n) errors.push(`Item ${i + 1} must be greater than zero.`)
  })
  const d = pct(discountPercent)
  const t = pct(taxPercent)
  if (d === null) errors.push('Discount must be a percentage like 10 or 12.5.')
  if (t === null) errors.push('Tax must be a percentage like 8 or 7.25.')
  const subtotal = lineTotals.reduce<bigint>((s, v) => s + (v ?? 0n), 0n)
  const discount = (subtotal * BigInt(d ?? 0) + 5000n) / 10000n
  const taxable = subtotal - discount
  const tax = (taxable * BigInt(t ?? 0) + 5000n) / 10000n
  return { subtotal, discount, tax, total: taxable + tax, lineTotals, errors }
}

/** INV-0001 style: one higher than the highest existing INV-number. */
export function nextInvoiceNumber(existing: string[]): string {
  const max = existing.reduce((m, n) => {
    const k = /^INV-(\d{1,8})$/.exec(n)
    return k ? Math.max(m, Number(k[1])) : m
  }, 0)
  return `INV-${String(max + 1).padStart(4, '0')}`
}

export interface SmartParse {
  items: LineItem[]
  discountPercent?: string
  taxPercent?: string
  client?: string
  dueInDays?: number
  /** Pieces of text that could not be understood. */
  unparsed: string[]
}

const NUM = String.raw`\$?(\d+(?:[.,]\d+)?)`

/**
 * Reads a plain-language description such as
 * "Logo design 2 x 150, hosting 40, 10% discount, 8% tax, for Acme Ltd, due in 14 days".
 * Simple pattern matching: it never guesses amounts, and reports what it could not read.
 */
export function parseSmartText(text: string): SmartParse {
  const out: SmartParse = { items: [], unparsed: [] }
  const parts = text
    .split(/[\n;,]+/)
    .map((p) => p.trim())
    .filter(Boolean)

  for (const part of parts) {
    const low = part.toLowerCase()
    let m: RegExpExecArray | null

    if ((m = new RegExp(String.raw`^${NUM}\s*%\s*(?:discount|off)$`).exec(low))) {
      out.discountPercent = m[1].replace(',', '.')
    } else if ((m = new RegExp(String.raw`^${NUM}\s*%\s*(?:tax|vat|gst)$`).exec(low))) {
      out.taxPercent = m[1].replace(',', '.')
    } else if ((m = /^(?:due\s+)?(?:in\s+)?(\d{1,3})\s*(day|days|week|weeks)$/.exec(low.replace(/^due\s+/, 'due ')) ) && low.startsWith('due')) {
      out.dueInDays = Number(m[1]) * (m[2].startsWith('week') ? 7 : 1)
    } else if ((m = /^net\s*(\d{1,3})$/.exec(low))) {
      out.dueInDays = Number(m[1])
    } else if ((m = /^(?:for|to|client:?|bill(?:ed)? to)\s+(.{2,60})$/i.exec(part))) {
      out.client = m[1].trim()
    } else if ((m = new RegExp(String.raw`^(.+?)\s+${NUM}\s*[x×*]\s*${NUM}(?:\s*(?:usdc|usd))?$`, 'i').exec(part))) {
      out.items.push({ description: m[1].trim(), qty: m[2].replace(',', '.'), unit: m[3].replace(',', '.') })
    } else if ((m = new RegExp(String.raw`^(\d+(?:[.,]\d+)?)\s*[x×*]\s*(.+?)\s+${NUM}(?:\s*(?:usdc|usd))?$`, 'i').exec(part))) {
      out.items.push({ description: m[2].trim(), qty: m[1].replace(',', '.'), unit: m[3].replace(',', '.') })
    } else if ((m = new RegExp(String.raw`^(.+?)\s+${NUM}(?:\s*(?:usdc|usd))?$`, 'i').exec(part))) {
      out.items.push({ description: m[1].trim(), qty: '1', unit: m[2].replace(',', '.') })
    } else {
      out.unparsed.push(part)
    }
  }
  return out
}

const DAY_MS = 86_400_000

/** YYYY-MM-DD for today plus n days (local time), for date inputs. */
export function isoDateInDays(n: number): string {
  const d = new Date(Date.now() + n * DAY_MS)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** End of the given local calendar day, or null for an empty or invalid value. */
export function dateToMs(iso: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso)
  if (!m) return null
  const t = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 23, 59, 59).getTime()
  return Number.isFinite(t) ? t : null
}

export const msToIso = (ms: number): string => {
  const d = new Date(ms)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
