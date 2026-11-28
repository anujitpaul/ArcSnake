# ARC SNAKE ARENA

> Built with Arc Studio - money-powered apps in minutes

Project memory for future agents and humans.

## What This App Does

Premium neon Snake arcade game. Guest play works without a wallet. Connected MetaMask users on Arc Testnet can submit server-verified scores to the `ArcSnakeArena` contract (best score, games, achievements, top-10 leaderboard). No fees, no wagers.

## Tech Stack

- Frontend: React 18, Vite, TypeScript, Tailwind CSS (CSS-variable tokens in `src/index.css`, dark + light)
- Game: HTML5 Canvas. Deterministic engine in `src/game/engine.ts` (shared with the server), renderer `src/game/renderer.ts`, loop/input `src/game/controller.ts`, synthesized audio `src/game/audio.ts`
- Web3: wagmi v2 + viem, injected (MetaMask) connector. Chain code lives in `src/chain/`, contract ABI in `src/contract/abi.ts` (generated from the forge artifact)
- Server: `server/index.ts` (Bun). Issues one-time sessions with a server seed, replays inputs with the same engine, signs an EIP-712 `ScoreAttestation`. Proxied at `/api` by Vite.
- Contracts: Solidity 0.8.28 + Foundry in `contracts/`, tests in `contracts/test/`

## Architecture rules

- Game logic (`src/game/`) never imports wallet code. Chain code (`src/chain/`) never imports the renderer.
- Scores reach the contract only through a signed attestation from the server. Never add a contract path that accepts a client-supplied score.
- Achievement thresholds in `src/lib/achievements.ts` mirror the contract constants. Change both together.
- Changing engine rules changes replay results: restart the server after any edit to `src/game/engine.ts`.
- ABI regeneration after a contract change: `forge build`, then rewrite `src/contract/abi.ts` from `contracts/out/ArcSnakeArena.sol/ArcSnakeArena.json`.

## Deployment (Arc Testnet, chain 5042002)

- ArcSnakeArena: `0xfb901b1fcae4a9ec8347da00b904ee9271717849`
- Deploy tx: `0x6871adc2f70716cf6d84119df2e032615fb11d189a91d8ce5b69ae42950e2cb7`
- Owner: shared platform deployer wallet (not user-controlled; pause/signer rotation unavailable). Redeploy with your own owner if needed.
- Score signer: `0x2094AABaDDC8DF9c12032B22876134f9C97362cB` (private key only in `.env` as `SCORE_SIGNER_PRIVATE_KEY`)
- Verified via read calls: owner and scoreSigner match the constructor arguments. `bun run e2e:verify` confirms the server's signatures pass the contract's checks via eth_call.

## Network facts

RPC `https://rpc.testnet.arc.io`, explorer `https://explorer.testnet.arc.io` (from Arc docs and `src/onchain-facts.ts`). The brief listed `rpc.testnet.arc.network` / `testnet.arcscan.app`; those are not the current official endpoints.

## Share links

- Starter apps already ship `getShareBase`, `buildShareLink` and `installShareSync` in `src/lib/share.ts`; import them instead of rewriting them.
- Never put a secret in a URL path or query. Keep the `installShareSync()` call in `src/main.tsx`.

## To Run

```bash
bun install
bun run server   # score server (needed for verifiable runs)
bun run dev
```
