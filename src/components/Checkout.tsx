import { useMemo, useState } from 'react'
import { AlertCircle, CheckCircle2, ExternalLink, Loader2, Store, Wallet } from 'lucide-react'
import { TokenUSDC } from '@web3icons/react'
import { addressUrl, arcChain, shortAddress, txUrl } from '@/chain/arena'
import { savePayment, useUsdcPayment, type PayPhase } from '@/assistant/usePayment'
import { decodePayload, isExpired, readCheckoutToken } from '@/merchant/invoices'
import { formatUsdc } from '@/onchain-money'
import { useApp } from '@/state/AppContext'
import { EmptyState } from './parts'

const PAID_KEY = 'asa:paid-invoice:'

const PHASE_TEXT: Record<PayPhase, string> = {
  switching: `Approve the switch to ${arcChain.name} in your wallet...`,
  signing: 'Confirm the payment in your wallet...',
  confirming: `Waiting for ${arcChain.name} to confirm...`,
}

export function Checkout() {
  const { wallet, go, identity } = useApp()
  const pay = useUsdcPayment()
  const payload = useMemo(() => {
    const t = readCheckoutToken()
    return t ? decodePayload(t) : null
  }, [])
  const previous = payload ? localStorage.getItem(PAID_KEY + payload.i) : null
  const [phase, setPhase] = useState<PayPhase | 'idle' | 'success' | 'error'>(previous ? 'success' : 'idle')
  const [tx, setTx] = useState<string | null>(previous)
  const [error, setError] = useState<string | null>(null)

  if (!payload) {
    return (
      <div className="mx-auto w-full max-w-md px-4 pb-24 pt-6">
        <EmptyState
          title="This payment link is not valid"
          body="The link is incomplete or has been changed. Ask the merchant to send a new checkout link."
          action={
            <button className="btn mt-2" onClick={() => go('home')}>
              Back to the arena
            </button>
          }
        />
      </div>
    )
  }

  const amount = BigInt(payload.a)
  const expired = isExpired(payload.e || null)
  const isMerchant = wallet.address?.toLowerCase() === payload.m.toLowerCase()
  const short = pay.balanceRaw !== undefined && amount > pay.balanceRaw
  const working = phase === 'switching' || phase === 'signing' || phase === 'confirming'
  const paid = phase === 'success'

  const onPay = async () => {
    if (!wallet.isConnected) return void wallet.connect()
    setError(null)
    const out = await pay.send(payload.m, amount, (p, hash) => {
      setPhase(p)
      if (hash) setTx(hash)
    })
    if (out.hash && !out.error) {
      localStorage.setItem(PAID_KEY + payload.i, out.hash)
      savePayment(identity, {
        id: payload.i,
        at: Date.now(),
        to: payload.m,
        amount: formatUsdc(amount),
        txHash: out.hash,
        label: payload.n || 'Merchant checkout',
      })
      setTx(out.hash)
      setPhase('success')
    } else {
      setPhase('error')
      setError(out.cancelled ? 'You cancelled the payment in your wallet.' : (out.error ?? 'The payment failed.'))
    }
  }

  return (
    <div className="mx-auto w-full max-w-md px-4 pb-24 pt-6">
      <section className="panel enter overflow-hidden">
        <div className="h-1" style={{ background: 'linear-gradient(90deg, rgb(var(--blue)), rgb(var(--purple)), rgb(var(--green)))' }} />
        <div className="p-6">
          <div className="flex items-center gap-2 text-sm text-muted">
            <Store size={16} /> Checkout
          </div>
          <div className="label mt-4">Amount due</div>
          <div className="font-display font-mono-num mt-1 flex items-center gap-2 text-4xl font-bold">
            <TokenUSDC variant="branded" size={30} /> {formatUsdc(amount)}
            <span className="text-lg text-muted">USDC</span>
          </div>
          {payload.n && <p className="mt-2 text-sm">{payload.n}</p>}

          <dl className="panel-inner mt-5 space-y-2 px-4 py-3 text-sm">
            <div className="flex justify-between gap-4">
              <dt className="text-muted">Pay to</dt>
              <dd className="text-right">
                <a className="font-mono-num break-all text-xs text-neon-blue underline" href={addressUrl(payload.m)} target="_blank" rel="noopener noreferrer">
                  {payload.m}
                </a>
              </dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-muted">Network</dt>
              <dd>{arcChain.name}</dd>
            </div>
            {wallet.isConnected && pay.balanceRaw !== undefined && (
              <div className="flex justify-between gap-4">
                <dt className="text-muted">Your balance</dt>
                <dd className="font-mono-num">{formatUsdc(pay.balanceRaw)} USDC</dd>
              </div>
            )}
          </dl>

          <p className="mt-3 text-xs text-muted">
            The payment goes directly to {shortAddress(payload.m)} and cannot be reversed. The last digits of the amount
            identify this invoice, so pay the exact amount.
          </p>

          <div className="mt-5 space-y-3">
            {paid && (
              <div className="flex items-start gap-2 rounded-xl border border-neon-green/50 bg-neon-green/10 px-4 py-3 text-sm">
                <CheckCircle2 size={18} className="mt-0.5 shrink-0 text-neon-green" />
                <div>
                  <div className="font-semibold">Payment sent</div>
                  <div className="text-xs text-muted">The merchant sees it as soon as it is confirmed. Keep this receipt.</div>
                  {tx && (
                    <a className="mt-1 inline-flex items-center gap-1 text-xs text-neon-blue underline" href={txUrl(tx)} target="_blank" rel="noopener noreferrer">
                      View receipt <ExternalLink size={12} />
                    </a>
                  )}
                </div>
              </div>
            )}
            {expired && !paid && (
              <p className="flex items-center gap-2 text-sm text-neon-danger" role="alert">
                <AlertCircle size={16} /> This invoice has expired. Ask the merchant for a new link.
              </p>
            )}
            {isMerchant && !paid && (
              <p className="text-sm text-neon-warn" role="alert">
                You are connected as the merchant. Open this link with a customer wallet to pay it.
              </p>
            )}
            {short && !paid && !working && (
              <p className="flex items-center gap-2 text-sm text-neon-danger" role="alert">
                <AlertCircle size={16} /> Not enough USDC. Use Get test USDC in the sidebar.
              </p>
            )}
            {phase === 'error' && error && (
              <p className="flex items-start gap-2 text-sm text-neon-danger" role="alert">
                <AlertCircle size={16} className="mt-0.5 shrink-0" /> {error}
              </p>
            )}
            {working && (
              <p className="flex items-center gap-2 text-sm text-muted" role="status">
                <Loader2 size={16} className="animate-spin" /> {PHASE_TEXT[phase]}
              </p>
            )}

            {!paid && (
              <button
                className="btn btn-primary min-h-[52px] w-full text-base"
                onClick={() => void onPay()}
                disabled={working || expired || isMerchant || (wallet.isConnected && short)}
              >
                {working ? <Loader2 size={18} className="animate-spin" /> : <Wallet size={18} />}
                {!wallet.isConnected ? 'Connect wallet to pay' : working ? 'Processing...' : `Pay ${formatUsdc(amount)} USDC`}
              </button>
            )}
            {wallet.wrongNetwork && !working && !paid && (
              <p className="text-center text-xs text-muted">Your wallet will be asked to switch to {arcChain.name}.</p>
            )}
            <button className="btn w-full" onClick={() => go('home')}>
              {paid ? 'Back to the arena' : 'Cancel'}
            </button>
          </div>
        </div>
      </section>
    </div>
  )
}
