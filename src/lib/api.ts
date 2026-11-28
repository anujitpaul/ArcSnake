/** Client for the score verification server (proxied at /api by Vite). */
import type { Difficulty, InputEvent } from '@/game/engine'
import type { HealthResponse, SessionResponse, SubmitResponse } from './protocol'

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message)
  }
}

async function call<T>(path: string, init: RequestInit, timeoutMs: number): Promise<T> {
  const ctrl = new AbortController()
  const timer = window.setTimeout(() => ctrl.abort(), timeoutMs)
  try {
    const res = await fetch(`/api${path}`, { ...init, signal: ctrl.signal })
    const body: unknown = await res.json().catch(() => ({}))
    if (!res.ok) {
      const msg = (body as { error?: string }).error ?? `Request failed (${res.status})`
      throw new ApiError(msg, res.status)
    }
    return body as T
  } catch (e) {
    if (e instanceof ApiError) throw e
    throw new ApiError('Score server is unreachable', 0)
  } finally {
    window.clearTimeout(timer)
  }
}

export const getHealth = (): Promise<HealthResponse> => call('/health', { method: 'GET' }, 3000)

export const createSession = (player: string, difficulty: Difficulty): Promise<SessionResponse> =>
  call('/session', { method: 'POST', body: JSON.stringify({ player, difficulty }) }, 2500)

export const requestAttestation = (sessionId: string, inputs: InputEvent[]): Promise<SubmitResponse> =>
  call('/submit', { method: 'POST', body: JSON.stringify({ sessionId, inputs }) }, 20000)
