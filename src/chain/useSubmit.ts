/**
 * Onchain actions: submit a server-verified score, or register the wallet.
 * Every phase shown to the user is a real state: nothing here is simulated.
 */
import { useCallback, useState } from 'react'
import { useAccount, usePublicClient, useSwitchChain, useWriteContract } from 'wagmi'
import { useQueryClient } from '@tanstack/react-query'
import type { InputEvent } from '@/game/engine'
import { requestAttestation } from '@/lib/api'
import { ARC_CHAIN_ID, arenaContract, describeError } from './arena'

export type TxPhase = 'idle' | 'switching' | 'verifying' | 'signing' | 'confirming' | 'success' | 'error'

export interface TxState {
  phase: TxPhase
  txHash?: `0x${string}`
  error?: string
  cancelled?: boolean
}

export interface SubmitOutcome {
  hash?: `0x${string}`
  cancelled?: boolean
}

export function useSubmitScore() {
  const { chainId, address } = useAccount()
  const { switchChainAsync } = useSwitchChain()
  const { writeContractAsync } = useWriteContract()
  const client = usePublicClient({ chainId: ARC_CHAIN_ID })
  const queryClient = useQueryClient()
  const [state, setState] = useState<TxState>({ phase: 'idle' })

  const reset = useCallback(() => setState({ phase: 'idle' }), [])

  const submit = useCallback(
    async (sessionId: string, inputs: InputEvent[]): Promise<SubmitOutcome> => {
      if (!arenaContract || !client || !address) {
        setState({ phase: 'error', error: 'Wallet or contract is not ready.' })
        return {}
      }
      try {
        if (chainId !== ARC_CHAIN_ID) {
          setState({ phase: 'switching' })
          await switchChainAsync({ chainId: ARC_CHAIN_ID })
        }
        setState({ phase: 'verifying' })
        const { attestation, signature } = await requestAttestation(sessionId, inputs)
        if (attestation.player.toLowerCase() !== address.toLowerCase()) {
          throw new Error('Connected wallet differs from the wallet that played this game.')
        }
        setState({ phase: 'signing' })
        const hash = await writeContractAsync({
          ...arenaContract,
          functionName: 'submitVerifiedScore',
          args: [{ ...attestation, deadline: BigInt(attestation.deadline) }, signature],
          chainId: ARC_CHAIN_ID,
        })
        setState({ phase: 'confirming', txHash: hash })
        const receipt = await client.waitForTransactionReceipt({ hash })
        if (receipt.status !== 'success') {
          setState({ phase: 'error', txHash: hash, error: 'The transaction was reverted onchain.' })
          return {}
        }
        setState({ phase: 'success', txHash: hash })
        void queryClient.invalidateQueries({ queryKey: ['arena'] })
        return { hash }
      } catch (e) {
        const { message, cancelled } = describeError(e)
        setState({ phase: 'error', error: message, cancelled })
        return { cancelled }
      }
    },
    [address, chainId, client, queryClient, switchChainAsync, writeContractAsync],
  )

  return { state, submit, reset }
}

export function useRegisterPlayer() {
  const { chainId } = useAccount()
  const { switchChainAsync } = useSwitchChain()
  const { writeContractAsync } = useWriteContract()
  const client = usePublicClient({ chainId: ARC_CHAIN_ID })
  const queryClient = useQueryClient()
  const [state, setState] = useState<TxState>({ phase: 'idle' })

  const register = useCallback(async () => {
    if (!arenaContract || !client) return
    try {
      if (chainId !== ARC_CHAIN_ID) {
        setState({ phase: 'switching' })
        await switchChainAsync({ chainId: ARC_CHAIN_ID })
      }
      setState({ phase: 'signing' })
      const hash = await writeContractAsync({ ...arenaContract, functionName: 'registerPlayer', chainId: ARC_CHAIN_ID })
      setState({ phase: 'confirming', txHash: hash })
      const receipt = await client.waitForTransactionReceipt({ hash })
      if (receipt.status !== 'success') {
        setState({ phase: 'error', txHash: hash, error: 'The transaction was reverted onchain.' })
        return
      }
      setState({ phase: 'success', txHash: hash })
      void queryClient.invalidateQueries({ queryKey: ['arena'] })
    } catch (e) {
      const { message, cancelled } = describeError(e)
      setState({ phase: 'error', error: message, cancelled })
    }
  }, [chainId, client, queryClient, switchChainAsync, writeContractAsync])

  return { state, register }
}
