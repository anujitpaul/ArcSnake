import { useState } from 'react'
import { AlertCircle, ArrowDownUp, CheckCircle2, ExternalLink, Info, Loader2, Wallet } from 'lucide-react'
import { TokenEURC, TokenUSDC } from '@web3icons/react'
import { erc20Abi, formatUnits, isAddress, parseUnits, type EIP1193Provider } from 'viem'
import { useAccount, useReadContract, useSwitchChain } from 'wagmi'
import type { SwapEstimate, SwapResult } from '@circle-fin/app-kit'
import { ARC_CHAIN_ID, arcChain, describeError, txUrl } from '@/chain/arena'
import { getUsdc } from '@/onchain-facts'
import { useApp } from '@/state/AppContext'

type Token = 'USDC' | 'EURC' | 'CIRBTC'

const TOKENS: { id: Token; label: string; decimals: number }[] = [
  { id: 'USDC', label: 'USDC', decimals: 6 },
  { id: 'EURC', label: 'EURC', decimals: 6 },
  { id: 'CIRBTC', label: 'cirBTC', decimals: 8 },
]
const SLIPPAGE = [
  { bps: 50, label: '0.5%' },
  { bps: 100, label: '1%' },
  { bps: 300, label: '3%' },
]
/** Arc gas is paid in USDC, so a max swap of USDC keeps a little back for fees. */
const GAS_RESERVE = 50_000n

const eurcRaw = import.meta.env.VITE_ARC_EURC_ADDRESS as string | undefined
const EURC_ADDRESS = eurcRaw && isAddress(eurcRaw) ? (eurcRaw) : undefined

const meta = (t: Token) => TOKENS.find((x) => x.id === t) as (typeof TOKENS)[number]

function TokenIcon({ token, size = 22 }: { token: Token; size?: number }) {
  if (token === 'USDC') return <TokenUSDC variant="branded" size={size} />
  if (token === 'EURC') return <TokenEURC variant="branded" size={size} />
  return (
    <span className="flex items-center justify-center rounded-full bg-neon-warn/20 font-bold text-neon-warn" style={{ width: size, height: size, fontSize: size * 0.5 }}>
      B
    </span>
  )
}

interface Reviewed {
  key: string
  estimate: SwapEstimate
  account: string | undefined
}

type Phase = 'idle' | 'quoting' | 'switching' | 'swapping'

export function Swap() {
  const { wallet } = useApp()
  const { connector, address, chainId } = useAccount()
  const { switchChainAsync } = useSwitchChain()
  const [tokenIn, setTokenIn] = useState<Token>('USDC')
  const [tokenOut, setTokenOut] = useState<Token>('EURC')
  const [amount, setAmount] = useState('')
  const [slippage, setSlippage] = useState(100)
  const [reviewed, setReviewed] = useState<Reviewed | null>(null)
  const [phase, setPhase] = useState<Phase>('idle')
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<SwapResult | null>(null)

  const usdc = getUsdc(ARC_CHAIN_ID)
  const usdcBal = useReadContract({
    address: usdc?.address as `0x${string}` | undefined,
    abi: erc20Abi,
    functionName: 'balanceOf',
    args: address ? [address] : undefined,
    chainId: ARC_CHAIN_ID,
    query: { enabled: Boolean(address && usdc) },
  })
  const eurcBal = useReadContract({
    address: EURC_ADDRESS,
    abi: erc20Abi,
    functionName: 'balanceOf',
    args: address ? [address] : undefined,
    chainId: ARC_CHAIN_ID,
    query: { enabled: Boolean(address && EURC_ADDRESS) },
  })
  const balanceOf = (t: Token): bigint | undefined => (t === 'USDC' ? usdcBal.data : t === 'EURC' ? eurcBal.data : undefined)

  const inMeta = meta(tokenIn)
  const bal = balanceOf(tokenIn)
  const amountOk = new RegExp(`^\\d+(\\.\\d{1,${inMeta.decimals}})?$`).test(amount.trim()) && Number(amount) > 0
  const raw = amountOk ? parseUnits(amount.trim(), inMeta.decimals) : null
  const tooMuch = raw !== null && bal !== undefined && raw > bal
  const key = `${tokenIn}|${tokenOut}|${amount.trim()}|${slippage}`
  const fresh = reviewed !== null && reviewed.key === key && reviewed.account === address
  const busy = phase !== 'idle'

  const edit = (fn: () => void) => {
    fn()
    setReviewed(null)
    setResult(null)
    setError(null)
  }

  const flip = () =>
    edit(() => {
      setTokenIn(tokenOut)
      setTokenOut(tokenIn)
    })

  const pick = (side: 'in' | 'out', t: Token) =>
    edit(() => {
      if (side === 'in') {
        if (t === tokenOut) setTokenOut(tokenIn)
        setTokenIn(t)
      } else {
        if (t === tokenIn) setTokenIn(tokenOut)
        setTokenOut(t)
      }
    })

  const getKitAndAdapter = async () => {
    if (!connector) throw new Error('Wallet not connected')
    if (chainId !== ARC_CHAIN_ID) {
      setPhase('switching')
      await switchChainAsync({ chainId: ARC_CHAIN_ID })
    }
    const [{ AppKit }, { createViemAdapterFromProvider }] = await Promise.all([
      import('@circle-fin/app-kit'),
      import('@circle-fin/adapter-viem-v2'),
    ])
    const provider = (await connector.getProvider()) as EIP1193Provider
    const adapter = await createViemAdapterFromProvider({ provider })
    return { kit: new AppKit(), adapter }
  }

  const failWith = (e: unknown) => {
    const d = describeError(e)
    const generic = d.message === 'Something went wrong. Please try again.'
    const detail = e instanceof Error && e.message ? e.message.slice(0, 220) : ''
    setError(d.cancelled ? d.message : generic && detail ? detail : d.message)
  }

  const review = async () => {
    if (!wallet.isConnected) return void wallet.connect()
    if (!amountOk || tokenIn === tokenOut) return
    setError(null)
    setResult(null)
    setPhase('quoting')
    try {
      const { kit, adapter } = await getKitAndAdapter()
      setPhase('quoting')
      const estimate = await kit.estimateSwap({
        from: { adapter, chain: 'Arc_Testnet' },
        tokenIn,
        tokenOut,
        amountIn: amount.trim(),
        config: { slippageBps: slippage },
      })
      setReviewed({ key, estimate, account: address })
    } catch (e) {
      setReviewed(null)
      failWith(e)
    } finally {
      setPhase('idle')
    }
  }

  // Called only from the user's click on the Swap button, after a displayed quote.
  const execute = async () => {
    if (!reviewed || !fresh) return
    setError(null)
    setPhase('swapping')
    try {
      const { kit, adapter } = await getKitAndAdapter()
      setPhase('swapping')
      const res = await kit.swap({
        from: { adapter, chain: 'Arc_Testnet' },
        tokenIn,
        tokenOut,
        amountIn: amount.trim(),
        config: { slippageBps: slippage },
      })
      setResult(res)
      setReviewed(null)
      void usdcBal.refetch()
      void eurcBal.refetch()
    } catch (e) {
      failWith(e)
    } finally {
      setPhase('idle')
    }
  }

  const est = fresh ? reviewed.estimate : null

  return (
    <div className="mx-auto w-full max-w-md px-4 pb-24 pt-4">
      <section className="panel enter overflow-hidden">
        <div className="h-1" style={{ background: 'linear-gradient(90deg, rgb(var(--blue)), rgb(var(--purple)), rgb(var(--green)))' }} />
        <div className="p-5 sm:p-6">
          <div className="flex items-center justify-between">
            <h1 className="font-display text-xl font-bold">Swap</h1>
            <span className="chip">{arcChain.name}</span>
          </div>

          <div className="panel-inner mt-4 p-4">
            <div className="flex items-center justify-between">
              <span className="label">You pay</span>
              {bal !== undefined && (
                <button
                  className="text-xs text-muted hover:text-ink"
                  onClick={() => {
                    const max = tokenIn === 'USDC' && bal > GAS_RESERVE ? bal - GAS_RESERVE : bal
                    edit(() => setAmount(formatUnits(max, inMeta.decimals)))
                  }}
                >
                  Balance {Number(formatUnits(bal, inMeta.decimals)).toLocaleString(undefined, { maximumFractionDigits: 4 })} · <b className="text-neon-blue">Max</b>
                </button>
              )}
            </div>
            <div className="mt-2 flex items-center gap-3">
              <input
                aria-label="Amount to swap"
                inputMode="decimal"
                value={amount}
                onChange={(e) => edit(() => setAmount(e.target.value.replace(',', '.')))}
                placeholder="0.00"
                className="font-display font-mono-num min-w-0 flex-1 bg-transparent text-3xl font-bold text-ink outline-none placeholder:text-muted/50"
              />
              <TokenSelect value={tokenIn} onChange={(t) => pick('in', t)} label="Token to pay with" />
            </div>
          </div>

          <div className="relative z-10 -my-3 flex justify-center">
            <button className="btn h-10 w-10 rounded-full bg-bg px-0" onClick={flip} aria-label="Swap direction">
              <ArrowDownUp size={16} />
            </button>
          </div>

          <div className="panel-inner p-4">
            <span className="label">You receive (estimate)</span>
            <div className="mt-2 flex items-center gap-3">
              <div className="font-display font-mono-num min-w-0 flex-1 truncate text-3xl font-bold" style={{ opacity: est ? 1 : 0.4 }}>
                {est ? est.estimatedOutput.amount : '0.00'}
              </div>
              <TokenSelect value={tokenOut} onChange={(t) => pick('out', t)} label="Token to receive" />
            </div>
          </div>

          <div className="mt-4">
            <div className="label mb-2">Slippage tolerance</div>
            <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Slippage tolerance">
              {SLIPPAGE.map((s) => (
                <button
                  key={s.bps}
                  role="radio"
                  aria-checked={slippage === s.bps}
                  className="btn min-h-[40px] text-[13px]"
                  style={slippage === s.bps ? { borderColor: 'rgb(var(--green))', background: 'rgb(var(--green) / 0.12)' } : undefined}
                  onClick={() => edit(() => setSlippage(s.bps))}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>

          {est && (
            <dl className="panel-inner mt-4 space-y-1.5 px-4 py-3 text-sm" aria-live="polite">
              <div className="flex justify-between">
                <dt className="text-muted">Rate</dt>
                <dd className="font-mono-num">
                  1 {meta(tokenIn).label} ≈ {(Number(est.estimatedOutput.amount) / Number(est.amountIn)).toLocaleString(undefined, { maximumFractionDigits: 6 })} {meta(tokenOut).label}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted">Minimum received</dt>
                <dd className="font-mono-num">
                  {est.stopLimit.amount} {meta(tokenOut).label}
                </dd>
              </div>
              {(est.fees ?? []).map((f, i) => (
                <div key={i} className="flex justify-between">
                  <dt className="text-muted">Fee{f.type ? ` (${f.type})` : ''}</dt>
                  <dd className="font-mono-num">{f.amount ?? 'n/a'} {f.token}</dd>
                </div>
              ))}
              <div className="flex justify-between">
                <dt className="text-muted">Slippage</dt>
                <dd>{slippage / 100}%</dd>
              </div>
            </dl>
          )}

          {tooMuch && (
            <p className="mt-3 flex items-center gap-1.5 text-xs text-neon-danger" role="alert">
              <AlertCircle size={14} /> Amount is above your balance. Use Get test USDC in the sidebar.
            </p>
          )}
          {error && (
            <p className="mt-3 flex items-start gap-1.5 text-xs text-neon-danger" role="alert">
              <AlertCircle size={14} className="mt-px shrink-0" /> {error}
            </p>
          )}

          <div className="mt-4">
            {!wallet.isConnected ? (
              <button className="btn btn-primary min-h-[52px] w-full text-base" onClick={() => void wallet.connect()}>
                <Wallet size={18} /> Connect wallet
              </button>
            ) : fresh && est ? (
              <button className="btn btn-primary min-h-[52px] w-full text-base" onClick={() => void execute()} disabled={busy}>
                {phase === 'swapping' || phase === 'switching' ? <Loader2 size={18} className="animate-spin" /> : null}
                {phase === 'switching' ? 'Switching network...' : phase === 'swapping' ? 'Confirm in your wallet...' : `Swap ${amount.trim()} ${meta(tokenIn).label} to ${meta(tokenOut).label}`}
              </button>
            ) : (
              <button className="btn btn-primary min-h-[52px] w-full text-base" onClick={() => void review()} disabled={busy || !amountOk || tooMuch || tokenIn === tokenOut}>
                {busy ? <Loader2 size={18} className="animate-spin" /> : null}
                {phase === 'switching' ? 'Switching network...' : phase === 'quoting' ? 'Getting quote...' : 'Review quote'}
              </button>
            )}
          </div>

          {result && (
            <div className="mt-4 rounded-xl border border-neon-green/50 bg-neon-green/10 px-4 py-3 text-sm" role="status">
              <div className="flex items-center gap-2 font-semibold">
                <CheckCircle2 size={18} className="text-neon-green" />
                {result.progress.status === 'DONE' ? 'Swap complete' : `Swap ${result.progress.status.toLowerCase()}`}
              </div>
              <div className="mt-1 text-xs text-muted">
                Paid {result.amountIn} {result.tokenIn}
                {result.amountOut ? `, received ${result.amountOut} ${result.tokenOut}` : ''}
              </div>
              <a className="mt-1 inline-flex items-center gap-1 text-xs text-neon-blue underline" href={result.explorerUrl ?? txUrl(result.txHash)} target="_blank" rel="noopener noreferrer">
                View transaction <ExternalLink size={12} />
              </a>
            </div>
          )}

          <div className="mt-4 flex items-start gap-2 text-[11px] leading-snug text-muted">
            <Info size={14} className="mt-px shrink-0" />
            <p>
              Swaps are routed through a swap provider (a third-party aggregator such as LiFi, or Circle) that can vary by route, and you are subject to its terms.
              Testnet liquidity can be thin, so a quote may fail or move. The quote is an estimate, not a guarantee. Testnet tokens only.
            </p>
          </div>
        </div>
      </section>
    </div>
  )
}

function TokenSelect({ value, onChange, label }: { value: Token; onChange: (t: Token) => void; label: string }) {
  return (
    <div className="relative shrink-0">
      <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2">
        <TokenIcon token={value} />
      </span>
      <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value as Token)} className="min-w-[116px] pl-11 font-semibold">
        {TOKENS.map((t) => (
          <option key={t.id} value={t.id}>
            {t.label}
          </option>
        ))}
      </select>
    </div>
  )
}
