/** Self-test for smart invoice maths and text parsing: bun run scripts/smart-selftest.ts */
import { computeTotals, nextInvoiceNumber, parseSmartText } from '../src/merchant/smart'

let failures = 0
const check = (name: string, ok: boolean, detail = ''): void => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
  if (!ok) failures += 1
}

const p = parseSmartText('Logo design 2 x 150, hosting 40, 10% discount, 8% tax, for Acme Ltd, due in 2 weeks')
check('parses two items', p.items.length === 2 && p.items[0].qty === '2' && p.items[0].unit === '150' && p.items[1].qty === '1' && p.items[1].unit === '40', JSON.stringify(p.items))
check('parses discount, tax, client, due', p.discountPercent === '10' && p.taxPercent === '8' && p.client === 'Acme Ltd' && p.dueInDays === 14)
check('nothing left unparsed', p.unparsed.length === 0, p.unparsed.join('|'))

const q = parseSmartText('3 x Consulting hour $85.50\nnet 30\nmystery text without numbers')
check('quantity-first form and net terms', q.items[0]?.description === 'Consulting hour' && q.items[0].qty === '3' && q.items[0].unit === '85.50' && q.dueInDays === 30)
check('unreadable text is reported, not guessed', q.unparsed.length === 1 && q.unparsed[0] === 'mystery text without numbers')

const t = computeTotals(p.items, '10', '8')
// subtotal 340, discount 34, taxable 306, tax 24.48, total 330.48
check('totals are exact', t.subtotal === 340_000_000n && t.discount === 34_000_000n && t.tax === 24_480_000n && t.total === 330_480_000n && t.errors.length === 0, `${t.total}`)
const odd = computeTotals([{ description: 'x', qty: '3', unit: '0.333333' }], '', '7.25')
check('fractions round to micro-units', odd.subtotal === 999_999n && odd.tax === 72_500n && odd.total === 1_072_499n, `${odd.subtotal}/${odd.tax}/${odd.total}`)
check('bad input is flagged', computeTotals([{ description: '', qty: 'abc', unit: '1.1234567' }], '150', 'x').errors.length >= 3)
check('numbering continues from the highest', nextInvoiceNumber(['INV-0003', 'INV-0010', 'custom']) === 'INV-0011' && nextInvoiceNumber([]) === 'INV-0001')
process.exit(failures === 0 ? 0 : 1)
