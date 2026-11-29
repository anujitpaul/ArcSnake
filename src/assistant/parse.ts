/**
 * Payment Assistant command parser.
 *
 * Deliberately simple and deterministic: it runs in the browser, uses no
 * external model, and only ever extracts a verb, an amount and a recipient.
 * Nothing it returns can move funds: the UI always asks for confirmation.
 */
import { isAddress } from 'viem'

export type Verb = 'pay' | 'tip' | 'balance' | 'history' | 'help' | 'cancel'

export type Target = { type: 'rank'; rank: number } | { type: 'top' }

/** Payment being assembled across messages. */
export interface Draft {
  to?: `0x${string}`
  label?: string
  amount?: string
}

export interface Parsed {
  verb?: Verb
  to?: `0x${string}`
  target?: Target
  /** Decimal string, at most 6 fractional digits. */
  amount?: string
  badAddress?: boolean
  amountError?: string
}

const ADDRESS = /0x[a-fA-F0-9]{40}/
const RANK = /(?:\brank\s*#?\s*(\d{1,2})\b|#(\d{1,2})\b|\b(\d{1,2})(?:st|nd|rd|th)\s+(?:place|player|rank))/
const TOP = /\b(top|first place|number one|no\.?\s*1|leader|champion|winner)\b/
const MAX_AMOUNT = 1_000_000

const VERBS: [Verb, RegExp][] = [
  ['cancel', /\b(cancel|never ?mind|forget it|stop|clear)\b/],
  ['help', /\b(help|what can you do|how do(es)? (this|it) work|commands)\b/],
  ['balance', /\b(balance|how much (do i have|usdc)|my funds|funds)\b/],
  ['history', /\b(history|recent|payments?\s+(so far|made|sent)|transactions?|what did i (send|pay))\b/],
  ['tip', /\b(tip|reward|thank|donate)\b/],
  ['pay', /\b(send|pay|transfer|give|wire)\b/],
]

function parseAmount(text: string): { amount?: string; error?: string } {
  const m = /(?:\$\s*)?(\d+(?:[.,]\d+)?)/.exec(text)
  if (!m) return {}
  const value = m[1].replace(',', '.')
  const decimals = value.split('.')[1]?.length ?? 0
  if (decimals > 6) return { error: 'USDC supports at most 6 decimal places.' }
  const n = Number(value)
  if (!(n > 0)) return { error: 'The amount must be greater than zero.' }
  if (n > MAX_AMOUNT) return { error: 'That amount is unrealistically large for a testnet payment.' }
  return { amount: value }
}

export function parseMessage(input: string): Parsed {
  const text = input.trim().toLowerCase()
  const out: Parsed = {}

  for (const [verb, re] of VERBS) {
    if (re.test(text)) {
      out.verb = verb
      break
    }
  }

  let rest = input
  const addr = ADDRESS.exec(input)
  if (addr) {
    if (isAddress(addr[0])) out.to = addr[0]
    else out.badAddress = true
    rest = rest.replace(addr[0], ' ')
  } else if (/0x[a-fA-F0-9]{4,}/.test(input)) {
    out.badAddress = true
  }

  const lower = rest.toLowerCase()
  const rank = RANK.exec(lower)
  if (rank) {
    out.target = { type: 'rank', rank: Number(rank[1] ?? rank[2] ?? rank[3]) }
    rest = lower.replace(rank[0], ' ')
  } else if (!out.to && TOP.test(lower)) {
    out.target = { type: 'top' }
  }

  if (out.verb !== 'balance' && out.verb !== 'history' && out.verb !== 'help' && out.verb !== 'cancel') {
    const amt = parseAmount(rest.replace(/0x[a-fA-F0-9]+/g, ' '))
    if (amt.amount) out.amount = amt.amount
    if (amt.error) out.amountError = amt.error
  }
  return out
}
