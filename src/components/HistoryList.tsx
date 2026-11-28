import { ExternalLink } from 'lucide-react'
import { txUrl } from '@/chain/arena'
import type { GameRecord } from '@/lib/storage'
import { DIFFICULTY_LABEL, EmptyState, formatDate, StatusChip } from './parts'

export function HistoryList({ records, limit }: { records: GameRecord[]; limit?: number }) {
  const rows = limit ? records.slice(0, limit) : records
  if (rows.length === 0) {
    return <EmptyState title="No games yet" body="Finish a game and it will show up here with its verification status." />
  }
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[520px] border-separate border-spacing-y-1.5 text-left text-sm">
        <thead>
          <tr className="label">
            <th className="px-3 pb-1 font-bold">Date</th>
            <th className="px-3 pb-1 font-bold">Score</th>
            <th className="px-3 pb-1 font-bold">Food</th>
            <th className="px-3 pb-1 font-bold">Level</th>
            <th className="px-3 pb-1 font-bold">Mode</th>
            <th className="px-3 pb-1 font-bold">Status</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className="panel-inner">
              <td className="rounded-l-xl px-3 py-2.5 text-muted">{formatDate(r.at)}</td>
              <td className="font-mono-num px-3 py-2.5 font-bold">{r.score}</td>
              <td className="font-mono-num px-3 py-2.5">{r.food}</td>
              <td className="font-mono-num px-3 py-2.5">{r.level}</td>
              <td className="px-3 py-2.5">{DIFFICULTY_LABEL[r.difficulty]}</td>
              <td className="rounded-r-xl px-3 py-2.5">
                <span className="flex items-center gap-2">
                  <StatusChip status={r.status} />
                  {r.txHash && (
                    <a
                      href={txUrl(r.txHash)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-xs text-neon-blue underline"
                      aria-label="View transaction on explorer"
                    >
                      Tx <ExternalLink size={12} />
                    </a>
                  )}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
