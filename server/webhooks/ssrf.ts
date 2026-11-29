/**
 * Outbound URL guard. The server will POST to merchant-supplied URLs, so it
 * must never be usable to reach internal services (SSRF). Only public https
 * endpoints are accepted unless `allowPrivate` is set (local development and
 * the self-test only).
 */
import { lookup } from 'node:dns/promises'
import { isIP } from 'node:net'

function isPrivateV4(ip: string): boolean {
  const [a, b] = ip.split('.').map(Number)
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0) ||
    (a === 198 && (b === 18 || b === 19)) ||
    a >= 224
  )
}

function isPrivateV6(ip: string): boolean {
  const v = ip.toLowerCase()
  if (v === '::' || v === '::1') return true
  if (v.startsWith('fc') || v.startsWith('fd') || v.startsWith('fe8') || v.startsWith('fe9') || v.startsWith('fea') || v.startsWith('feb')) return true
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(v)
  return mapped ? isPrivateV4(mapped[1]) : false
}

export const isPrivateIp = (ip: string): boolean => (isIP(ip) === 4 ? isPrivateV4(ip) : isIP(ip) === 6 ? isPrivateV6(ip) : true)

/** Throws a user-readable Error when the URL must not be called. */
export async function assertPublicUrl(raw: string, allowPrivate: boolean): Promise<URL> {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    throw new Error('Enter a full URL such as https://example.com/hooks/arc')
  }
  if (raw.length > 500) throw new Error('The URL is too long.')
  if (url.username || url.password) throw new Error('Do not put credentials in the URL.')
  if (!allowPrivate && url.protocol !== 'https:') throw new Error('Webhook URLs must use https.')
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error('Webhook URLs must use https.')
  if (allowPrivate) return url

  const host = url.hostname.replace(/^\[|\]$/g, '')
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.internal') || host.endsWith('.local')) {
    throw new Error('Webhook URLs must point to a public host.')
  }
  const addresses = isIP(host) ? [{ address: host }] : await lookup(host, { all: true }).catch(() => [])
  if (addresses.length === 0) throw new Error('That host name could not be resolved.')
  if (addresses.some((a) => isPrivateIp(a.address))) throw new Error('Webhook URLs must point to a public host.')
  return url
}
