import { useCallback } from 'react'
import { useAccount, useConnect, useDisconnect, useReadContract, useSwitchChain } from 'wagmi'
import { erc20Abi } from 'viem'
import { toast } from 'sonner'
import { getUsdc } from '@/onchain-facts'
import { formatUsdc } from '@/onchain-money'
import { ARC_CHAIN_ID, describeError } from './arena'

export interface WalletState {
  address: `0x${string}` | undefined
  isConnected: boolean
  isConnecting: boolean
  hasProvider: boolean
  wrongNetwork: boolean
  switching: boolean
  /** USDC (ERC-20 view, 6 decimals) formatted for display; also pays gas on Arc. */
  usdcBalance: string | undefined
  connect: () => Promise<void>
  disconnect: () => void
  switchToArc: () => Promise<boolean>
}

export function useWallet(): WalletState {
  const { address, isConnected, isConnecting, chainId } = useAccount()
  const { connectAsync, connectors } = useConnect()
  const { disconnect } = useDisconnect()
  const { switchChainAsync, isPending: switching } = useSwitchChain()
  const hasProvider = typeof window !== 'undefined' && Boolean((window as { ethereum?: unknown }).ethereum)
  const wrongNetwork = isConnected && chainId !== ARC_CHAIN_ID

  const usdc = getUsdc(ARC_CHAIN_ID)
  const { data: rawBalance } = useReadContract({
    address: usdc?.address as `0x${string}` | undefined,
    abi: erc20Abi,
    functionName: 'balanceOf',
    args: address ? [address] : undefined,
    chainId: ARC_CHAIN_ID,
    query: { enabled: Boolean(address && usdc), refetchInterval: 20_000 },
  })

  const connect = useCallback(async () => {
    if (!hasProvider) {
      toast.error('MetaMask was not found in this browser.')
      return
    }
    const connector = connectors.find((c) => c.name === 'MetaMask') ?? connectors[0]
    if (!connector) return
    try {
      await connectAsync({ connector, chainId: ARC_CHAIN_ID })
    } catch (e) {
      const { message, cancelled } = describeError(e)
      if (!cancelled) toast.error(message)
    }
  }, [connectAsync, connectors, hasProvider])

  const switchToArc = useCallback(async () => {
    try {
      await switchChainAsync({ chainId: ARC_CHAIN_ID })
      return true
    } catch (e) {
      const { message, cancelled } = describeError(e)
      toast.error(cancelled ? 'Network switch cancelled.' : message)
      return false
    }
  }, [switchChainAsync])

  return {
    address,
    isConnected,
    isConnecting,
    hasProvider,
    wrongNetwork,
    switching,
    usdcBalance: rawBalance !== undefined ? formatUsdc(rawBalance) : undefined,
    connect,
    disconnect,
    switchToArc,
  }
}
