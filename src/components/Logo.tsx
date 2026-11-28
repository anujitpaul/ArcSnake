export function LogoMark({ size = 36 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id="asa-g" x1="4" y1="4" x2="44" y2="44">
          <stop stopColor="rgb(var(--blue))" />
          <stop offset="0.55" stopColor="rgb(var(--purple))" />
          <stop offset="1" stopColor="rgb(var(--green))" />
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="44" height="44" rx="13" fill="rgb(var(--surface))" stroke="url(#asa-g)" strokeWidth="2" />
      <path
        d="M12 33h10a4 4 0 0 0 4-4v-3a4 4 0 0 1 4-4h6"
        stroke="url(#asa-g)"
        strokeWidth="5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="36" cy="22" r="4.2" fill="rgb(var(--green))" />
      <circle cx="37.2" cy="20.8" r="1.1" fill="rgb(var(--on-accent))" />
    </svg>
  )
}

export function Logo({ compact = false }: { compact?: boolean }) {
  return (
    <div className="flex items-center gap-3">
      <LogoMark />
      <div className="leading-none">
        <div className="font-display text-[17px] font-bold tracking-tight">
          ARC <span className="neon-text">SNAKE</span> ARENA
        </div>
        {!compact && <div className="label mt-1 text-[10px]">Arcade on Arc Testnet</div>}
      </div>
    </div>
  )
}
