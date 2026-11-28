/** Contract reads: leaderboard (with tx hashes of best scores) and per-player verified stats. */
import { useQuery } from '@tanstack/react-query'
import { usePublicClient } from 'wagmi'
import { ARC_CHAIN_ID, ARENA_ADDRESS, arenaContract } from './arena'
import { arcSnakeArenaAbi } from '@/contract/abi'

export interface BoardEntry {
  rank: number
  player: `0x${string}`
  bestScore: number
  totalGames: number
  achievements: number
  bestScoreBlock: bigint
  /** Transaction that recorded the best score, when it could be resolved from logs. */
  txHash?: `0x${string}`
}

export interface Board {
  entries: BoardEntry[]
  totalPlayers: number
  fetchedAt: number
}

export function useLeaderboard() {
  const client = usePublicClient({ chainId: ARC_CHAIN_ID })
  return useQuery<Board>({
    queryKey: ['arena', 'leaderboard', ARENA_ADDRESS],
    enabled: Boolean(client && arenaContract),
    refetchInterval: 30_000,
    queryFn: async () => {
      if (!client || !arenaContract) throw new Error('Contract is not configured')
      const contract = arenaContract
      const [rows, total] = await Promise.all([
        client.readContract({ ...arenaContract, functionName: 'getLeaderboard' }),
        client.readContract({ ...arenaContract, functionName: 'totalPlayers' }),
      ])
      const entries: BoardEntry[] = await Promise.all(
        rows.map(async (row, i) => {
          let txHash: `0x${string}` | undefined
          try {
            const logs = await client.getContractEvents({
              address: contract.address,
              abi: arcSnakeArenaAbi,
              eventName: 'ScoreSubmitted',
              args: { player: row.player },
              fromBlock: row.bestScoreBlock,
              toBlock: row.bestScoreBlock,
            })
            txHash = logs.find((l) => l.args.newBest && l.args.score === row.bestScore)?.transactionHash
          } catch {
            txHash = undefined
          }
          return {
            rank: i + 1,
            player: row.player,
            bestScore: row.bestScore,
            totalGames: row.totalGames,
            achievements: row.achievements,
            bestScoreBlock: row.bestScoreBlock,
            txHash,
          }
        }),
      )
      return { entries, totalPlayers: Number(total), fetchedAt: Date.now() }
    },
  })
}

export interface OnchainPlayer {
  registered: boolean
  bestScore: number
  totalGames: number
  totalFood: number
  highestLevel: number
  achievements: number
}

export function useOnchainPlayer(address: `0x${string}` | undefined) {
  const client = usePublicClient({ chainId: ARC_CHAIN_ID })
  return useQuery<OnchainPlayer>({
    queryKey: ['arena', 'player', ARENA_ADDRESS, address],
    enabled: Boolean(client && arenaContract && address),
    refetchInterval: 30_000,
    queryFn: async () => {
      if (!client || !arenaContract || !address) throw new Error('Not available')
      const p = await client.readContract({ ...arenaContract, functionName: 'getPlayer', args: [address] })
      return {
        registered: p.registered,
        bestScore: p.bestScore,
        totalGames: p.totalGames,
        totalFood: Number(p.totalFood),
        highestLevel: p.highestLevel,
        achievements: p.achievements,
      }
    },
  })
}
