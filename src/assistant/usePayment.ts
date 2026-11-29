/** Real USDC transfers on Arc Testnet for the Payment Assistant. Nothing is simulated. */
import { useCallback } from 'react'
import { erc20Abi } from 'viem'
import { useAccount, usePublicClient, useReadContract, useSwitchChain, useWriteContract } from 'wagmi'
import { ARC_CHAIN_ID, describeError } from '@/chain/arena'
import { getUsdc } from '@/onchain-facts'

export type PayPhase = 'switching' | 'signing' | 'confirming'

export interface PayOutcome {
  hash?: `0x${string}`
  error?: string
  cancelled?: boolean
}

export interface PaymentRecord {
  id: string
  at: number
  to: `0x${string}`
  amount: string
  txHash: `0x${string}`
  label?: string
}

const KEY = 'asa:payments:v1:'

export function loadPayments(identity: string): PaymentRecord[] {
  try {
    const raw = localStorage.getItem(KEY + identity)
    const parsed: unknown = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? (parsed as PaymentRecord[]) : []
  } catch {
    return []
  }
}

export function savePayment(identity: string, rec: PaymentRecord): void {
  try {
    localStorage.setItem(KEY + identity, JSON.stringify([rec, ...loadPayments(identity)].slice(0, 50)))
  } catch {
    /* storage unavailable: the payment is still onchain */
  }
}

export function useUsdcPayment() {
  const { address, chainId } = useAccount()
  const { switchChainAsync } = useSwitchChain()
  const { writeContractAsync } = useWriteContract()
  const client = usePublicClient({ chainId: ARC_CHAIN_ID })
  const usdc = getUsdc(ARC_CHAIN_ID)
  const usdcAddress = usdc?.address as `0x${string}` | undefined

  const balance = useReadContract({
    address: usdcAddress,
    abi: erc20Abi,
    functionName: 'balanceOf',
    args: address ? [address] : undefined,
    chainId: ARC_CHAIN_ID,
    query: { enabled: Boolean(address && usdcAddress) },
  })

  const refetchBalance = balance.refetch

  const send = useCallback(
    async (to: `0x${string}`, amountRaw: bigint, onPhase: (p: PayPhase, hash?: `0x${string}`) => void): Promise<PayOutcome> => {
      if (!client || !usdcAddress || !address) return { error: 'Wallet is not ready.' }
      try {
        if (chainId !== ARC_CHAIN_ID) {
          onPhase('switching')
          await switchChainAsync({ chainId: ARC_CHAIN_ID })
        }
        onPhase('signing')
        const hash = await writeContractAsync({
          address: usdcAddress,
          abi: erc20Abi,
          functionName: 'transfer',
          args: [to, amountRaw],
          chainId: ARC_CHAIN_ID,
        })
        onPhase('confirming', hash)
        const receipt = await client.waitForTransactionReceipt({ hash })
        void refetchBalance()
        if (receipt.status !== 'success') return { hash, error: 'The transfer was reverted onchain.' }
        return { hash }
      } catch (e) {
        const { message, cancelled } = describeError(e)
        return { error: message, cancelled }
      }
    },
    [address, chainId, client, refetchBalance, switchChainAsync, usdcAddress, writeContractAsync],
  )

  return { balanceRaw: balance.data, balanceLoading: balance.isLoading, refetchBalance, send, address }
}
