import { useEffect, useRef, useState } from 'react'
import { AlertTriangle, ExternalLink, Loader2, LogOut, Wallet } from 'lucide-react'
import { TokenUSDC } from '@web3icons/react'
import { toast } from 'sonner'
import { addressUrl, arcChain, shortAddress } from '@/chain/arena'
import { useApp } from '@/state/AppContext'

export function WalletButton() {
  const { wallet } = useApp()
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [open])

  if (!wallet.hasProvider && !wallet.isConnected) {
    return (
      <a className="btn" href="https://metamask.io/download/" target="_blank" rel="noopener noreferrer">
        <Wallet size={16} /> Install MetaMask
      </a>
    )
  }

  if (!wallet.isConnected || !wallet.address) {
    return (
      <button className="btn" onClick={() => void wallet.connect()} disabled={wallet.isConnecting}>
        {wallet.isConnecting ? <Loader2 size={16} className="animate-spin" /> : <Wallet size={16} />}
        {wallet.isConnecting ? 'Connecting' : 'Connect Wallet'}
      </button>
    )
  }

  if (wallet.wrongNetwork) {
    return (
      <div className="flex items-center gap-2">
        <button className="btn btn-danger" onClick={() => void wallet.switchToArc()} disabled={wallet.switching}>
          {wallet.switching ? <Loader2 size={16} className="animate-spin" /> : <AlertTriangle size={16} />}
          Switch to {arcChain.name}
        </button>
        <button className="btn px-3" onClick={wallet.disconnect} aria-label="Disconnect wallet">
          <LogOut size={16} />
        </button>
      </div>
    )
  }

  return (
    <div className="relative" ref={ref}>
      <button className="btn font-mono-num" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        <span className="h-2 w-2 rounded-full bg-neon-green" />
        {shortAddress(wallet.address)}
      </button>
      {open && (
        <div className="panel enter absolute right-0 z-50 mt-2 w-64 p-3">
          <div className="label">Connected to {arcChain.name}</div>
          <div className="font-mono-num mt-1 break-all text-xs">{wallet.address}</div>
          <div className="panel-inner mt-3 flex items-center justify-between px-3 py-2">
            <span className="flex items-center gap-2 text-sm">
              <TokenUSDC variant="branded" size={18} /> USDC
            </span>
            <span className="font-mono-num text-sm font-bold">{wallet.usdcBalance ?? '...'}</span>
          </div>
          <div className="mt-3 grid gap-2">
            <button
              className="btn text-[13px]"
              onClick={() => {
                void navigator.clipboard.writeText(wallet.address ?? '').then(() => toast.success('Address copied'))
              }}
            >
              Copy address
            </button>
            <a className="btn text-[13px]" href={addressUrl(wallet.address)} target="_blank" rel="noopener noreferrer">
              View on explorer <ExternalLink size={14} />
            </a>
            <button
              className="btn btn-danger text-[13px]"
              onClick={() => {
                wallet.disconnect()
                setOpen(false)
              }}
            >
              <LogOut size={14} /> Disconnect
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
