/** Browser client for the payment webhook service (proxied at /api). */
export interface EndpointInfo {
  url: string
  createdAt: number
  secretHint: string
}

export interface DeliveryInfo {
  id: string
  type: 'invoice.paid' | 'webhook.test'
  createdAt: number
  attempts: number
  status: 'pending' | 'delivered' | 'failed'
  nextAttemptAt: number
  lastStatus?: number
  lastError?: string
  deliveredAt?: number
}

export class WebhookApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message)
  }
}

const tokenKey = (address: string): string => `asa:wh-token:${address.toLowerCase()}`

export function readToken(address: string): string | null {
  try {
    const raw = sessionStorage.getItem(tokenKey(address))
    if (!raw) return null
    const { token, exp } = JSON.parse(raw) as { token: string; exp: number }
    return exp > Date.now() ? token : null
  } catch {
    return null
  }
}

export const storeToken = (address: string, token: string, exp: number): void =>
  sessionStorage.setItem(tokenKey(address), JSON.stringify({ token, exp }))

export const clearToken = (address: string): void => sessionStorage.removeItem(tokenKey(address))

async function call<T>(path: string, method: string, token: string | null, body?: unknown): Promise<T> {
  let res: Response
  try {
    res = await fetch(`/api/webhooks${path}`, {
      method,
      headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    })
  } catch {
    throw new WebhookApiError('The webhook service is unreachable.', 0)
  }
  const data: unknown = await res.json().catch(() => ({}))
  if (!res.ok) throw new WebhookApiError((data as { error?: string }).error ?? `Request failed (${res.status})`, res.status)
  return data as T
}

export const signIn = (merchant: string, issuedAt: number, signature: string) =>
  call<{ token: string; expiresAt: number }>('/auth', 'POST', null, { merchant, issuedAt, signature })

export const getEndpoint = (token: string) => call<{ endpoint: EndpointInfo | null }>('/endpoint', 'GET', token)

export const saveEndpoint = (token: string, url: string, rotate = false) =>
  call<{ url: string; secret?: string }>('/endpoint', 'PUT', token, { url, rotate })

export const removeEndpoint = (token: string) => call<{ ok: true }>('/endpoint', 'DELETE', token)

export const sendTest = (token: string) => call<{ id: string }>('/test', 'POST', token)

export const listDeliveries = (token: string) => call<{ deliveries: DeliveryInfo[] }>('/deliveries', 'GET', token)

export const retryDelivery = (token: string, id: string) => call<{ ok: true }>('/deliveries/retry', 'POST', token, { id })

export const watchInvoice = (
  token: string,
  inv: { id: string; amountDue: string; createdBlock: string; memo: string; price: string; expiresAt: number | null },
) => call<{ ok: true }>('/invoices', 'POST', token, inv)

export const unwatchInvoice = (token: string, id: string) => call<{ ok: true }>('/invoices/cancel', 'POST', token, { id })
