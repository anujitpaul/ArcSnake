# ARC SNAKE ARENA

A neon arcade Snake game for the Arc ecosystem. Play instantly as a guest, or connect MetaMask to record server-verified scores on Arc Testnet and climb a global leaderboard. Free to play: no entry fees, no wagers.

Built with [Arc Studio](https://studio.arc.io)

## Features

- Smooth canvas Snake with glowing graphics, particles, synthesized sound and music, dark and light themes
- Easy, Medium and Hard difficulties, three food types, timed bonus food, obstacles in later levels
- Keyboard (arrows / WASD), swipe and on-screen D-pad controls, pause, restart and mute
- Dashboard with best score, games played, food collected, highest level, badges and recent games
- Local game history for guests and per-wallet history for connected players
- Six achievements, tracked locally and recorded onchain for verified games
- Global top 10 leaderboard read from the contract, with explorer links for verified records
- Payment Assistant: type a request such as "tip rank 1 0.10 USDC" or "send 0.25 USDC to 0x..." to send testnet USDC. It shows a summary and only sends after you confirm. Requests are understood with simple built-in command matching, not an external AI model
- Merchant Payment Gateway: connect a wallet, create USDC invoices and share a checkout link. Customers pay straight to your wallet (no fees, no custody) and the invoice turns "Paid" once the payment is detected on Arc Testnet. A tiny reference under 0.001 USDC is added to each invoice so payments can be matched. Invoices are stored in your browser
- Swap: swap between USDC, EURC and cirBTC on Arc Testnet with a reviewed quote, slippage control and an explorer link. Quotes come from a swap provider (a third-party aggregator or Circle) and testnet liquidity can be thin
- Smart Invoice Generator: build detailed invoices with line items, discount, tax, client details and due date, or describe one in plain words and let the form fill itself. Each invoice gets a pay link and a clean document you can print, save as PDF or download as HTML
- Payment Webhooks: register an https endpoint on the Merchant tab and get a signed request whenever one of your invoices is paid. Deliveries are retried with growing delays, and there is a test button, a delivery log and a secret you can rotate. Needs the score server running
- Payment Splitter: send one USDC amount to 2 to 10 wallets by percentage. Shares are shown as exact amounts that add up to the total, and each transfer is confirmed in your wallet and linked on the explorer. If one transfer fails you can retry the rest
- Wallet is optional. Guest play always works

Scores shown as "Local only" never reach the contract. Only runs replayed and signed by the score server can be submitted.

## Tech stack

React 18, TypeScript, Vite, Tailwind CSS, HTML5 Canvas, wagmi + viem, Solidity 0.8.28 (OpenZeppelin 5), Foundry, Bun.

## Development

Prerequisites: [Bun](https://bun.sh) and [Foundry](https://book.getfoundry.sh).

```bash
bun install
bun run server      # score verification server on 127.0.0.1:3001
bun run dev         # app on http://localhost:5173 (proxies /api to the server)
```

The app works without the server, but runs are then local only and cannot be submitted.

### Scripts

| Command | What it does |
| --- | --- |
| `bun run dev` | Start the app |
| `bun run server` | Start the score verification server |
| `bun run webhooks:test` | Self-test of webhook signing, retries and URL safety (no network needed) |
| `bun run e2e:verify` | Check the server against the deployed contract (no transaction is sent) |
| `bun run check` | Lint and typecheck |
| `bun run contracts:build` | Compile the contract |
| `bun run contracts:test` | Run the contract tests |

### Environment variables (`.env`)

| Name | Purpose |
| --- | --- |
| `VITE_ARC_SNAKE_ARENA_ADDRESS` | Deployed contract address. Without it the leaderboard and submissions are disabled |
| `VITE_ARC_SNAKE_ARENA_TX` | Optional. Deployment transaction hash, shown in Settings |
| `VITE_ARC_EURC_ADDRESS` | Optional. EURC token address on Arc Testnet, used to show your EURC balance in Swap |
| `VITE_SCORE_SIGNER_ADDRESS` | Public address of the score signer (informational) |
| `SCORE_SIGNER_PRIVATE_KEY` | Server only. Key of the score signer. Never commit it, never prefix it with `VITE_` |
| `SCORE_SERVER_PORT` | Optional. Score server port, default 3001 |
| `WEBHOOK_ALLOW_PRIVATE` | Optional, local development only. Set to `1` to let webhooks reach localhost. Leave unset otherwise |
| `RPC_URL_Arc_Testnet` | Optional. Your own Arc Testnet RPC for the server's payment watcher (falls back to the public endpoint) |

`.env` is git-ignored.

## Network

| | |
| --- | --- |
| Network | Arc Testnet |
| Chain ID | 5042002 |
| RPC | https://rpc.testnet.arc.io |
| Explorer | https://explorer.testnet.arc.io |
| Gas | USDC |

These values come from the current Arc documentation (docs.arc.io). Older write-ups list `rpc.testnet.arc.network` and `testnet.arcscan.app`; use the values above.

Get testnet USDC from the Circle faucet at https://faucet.circle.com (or "Get test USDC" inside Arc Studio).

## Deploying the contract yourself

1. Pick two addresses: an **owner** (can pause and rotate the signer) and a **score signer** (the address of the key in `SCORE_SIGNER_PRIVATE_KEY`).
2. Import a funded deployer key into a Foundry keystore, then deploy:

```bash
bun run contracts:build
bun run contracts:test
cast wallet import deployer --interactive
forge create contracts/ArcSnakeArena.sol:ArcSnakeArena \
  --rpc-url https://rpc.testnet.arc.io \
  --account deployer --broadcast \
  --constructor-args <OWNER_ADDRESS> <SCORE_SIGNER_ADDRESS>
```

3. Put the printed address in `.env` as `VITE_ARC_SNAKE_ARENA_ADDRESS`, restart `bun run server` and `bun run dev`.
4. Run `bun run e2e:verify` to confirm the server and contract agree.

The current testnet deployment used by this project is `0xfb901b1fcae4a9ec8347da00b904ee9271717849` (see `AGENTS.md`). It is owned by a shared platform wallet, so its owner functions are not usable by you. Deploy your own copy if you need to pause it or rotate the signer.

## Hosting

The app is a static site, but verified submissions need the score server running somewhere reachable at `/api` (for example behind the same domain). A static-only deployment still supports guest play and reading the leaderboard.

## Mainnet

Nothing here is configured for mainnet. Before any mainnet use, get an independent audit, move the score signer key into a managed signer, and review every address and permission yourself.
