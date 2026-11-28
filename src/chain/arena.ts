import { isAddress } from 'viem'
import { arcSnakeArenaAbi } from '@/contract/abi'
import { buildAddressExplorerUrl, buildTxExplorerUrl, requireChain } from '@/onchain-facts'

export const ARC_CHAIN_ID = 5042002
export const arcChain = requireChain(ARC_CHAIN_ID)

const rawAddress = import.meta.env.VITE_ARC_SNAKE_ARENA_ADDRESS as string | undefined

/** Deployed ArcSnakeArena address (from .env), or undefined when not configured. */
export const ARENA_ADDRESS: `0x${string}` | undefined =
  rawAddress && isAddress(rawAddress) ? (rawAddress) : undefined

export const arenaContract = ARENA_ADDRESS ? ({ address: ARENA_ADDRESS, abi: arcSnakeArenaAbi } as const) : undefined

export const txUrl = (hash: string): string => buildTxExplorerUrl(ARC_CHAIN_ID, hash)
export const addressUrl = (address: string): string => buildAddressExplorerUrl(ARC_CHAIN_ID, address)

export const shortAddress = (a: string): string => `${a.slice(0, 6)}...${a.slice(-4)}`

/** Turns wallet / RPC / contract errors into short, actionable copy. */
export function describeError(error: unknown): { message: string; cancelled: boolean } {
  const e = error as { code?: number; shortMessage?: string; message?: string; cause?: { code?: number } } | null
  const text = `${e?.shortMessage ?? ''} ${e?.message ?? ''}`.toLowerCase()
  const code = e?.code ?? e?.cause?.code
  if (code === 4001 || text.includes('user rejected') || text.includes('user denied')) {
    return { message: 'You cancelled the request in your wallet.', cancelled: true }
  }
  if (code === -32002 || text.includes('already pending')) {
    return { message: 'A wallet request is already open. Check MetaMask.', cancelled: false }
  }
  if (text.includes('sessionalreadyused')) return { message: 'This game is already recorded onchain.', cancelled: false }
  if (text.includes('attestationexpired')) return { message: 'This attestation expired. Play a new game to submit.', cancelled: false }
  if (text.includes('invalidsignature')) return { message: 'The contract rejected the score signature.', cancelled: false }
  if (text.includes('playermismatch')) return { message: 'Submit from the wallet that played this game.', cancelled: false }
  if (text.includes('enforcedpause') || text.includes('paused')) return { message: 'Score submissions are paused by the contract owner.', cancelled: false }
  if (text.includes('insufficient funds') || text.includes('exceeds balance') || text.includes('insufficient balance')) {
    return { message: 'Not enough testnet USDC for gas. Use Get test USDC in the sidebar.', cancelled: false }
  }
  if (text.includes('network') || text.includes('timeout') || text.includes('fetch')) {
    return { message: 'Network issue. Check your connection and try again.', cancelled: false }
  }
  if (text.includes('replay rejected') || text.includes('score server')) {
    return { message: (e?.message ?? 'Score server rejected this run.').replace(/^Error:\s*/, ''), cancelled: false }
  }
  return { message: e?.shortMessage ?? 'Something went wrong. Please try again.', cancelled: false }
}
