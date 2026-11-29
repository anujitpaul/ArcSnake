/** Wire types shared by the browser and the score verification server. */
import type { InputEvent } from '@/game/engine'

export interface SessionRequest {
  player: string
  difficulty: 'easy' | 'medium' | 'hard'
}

export interface SessionResponse {
  sessionId: `0x${string}`
  seed: number
  expiresAt: number
}

export interface SubmitRequest {
  sessionId: `0x${string}`
  inputs: InputEvent[]
}

export interface Attestation {
  player: `0x${string}`
  score: number
  foodCollected: number
  level: number
  difficulty: number
  sessionId: `0x${string}`
  /** Unix seconds, serialised as a string because it is a uint64. */
  deadline: string
}

export interface SubmitResponse {
  attestation: Attestation
  signature: `0x${string}`
}

export interface HealthResponse {
  ok: boolean
  signer: string
  contract: string
  chainId: number
}

export const ATTESTATION_TYPES = {
  ScoreAttestation: [
    { name: 'player', type: 'address' },
    { name: 'score', type: 'uint32' },
    { name: 'foodCollected', type: 'uint32' },
    { name: 'level', type: 'uint16' },
    { name: 'difficulty', type: 'uint8' },
    { name: 'sessionId', type: 'bytes32' },
    { name: 'deadline', type: 'uint64' },
  ],
} as const

/** Message a merchant wallet signs to get webhook access. Shared by browser and server. */
export const webhookAuthMessage = (merchant: string, issuedAt: number): string =>
  `ARC SNAKE ARENA webhook access\nMerchant: ${merchant.toLowerCase()}\nIssued: ${issuedAt}\nChain: 5042002`
