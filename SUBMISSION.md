# Solana Blitz v11 — Proof of Work (DRAFT, do not submit before Septian/Gibran approval)

## Title
Blitz Arena — Play the Market with Verifiable Shock Cards

## One-liner
45-second UP/DOWN rounds on real SOL/BTC/ETH prices, where every round's
Market Shock card is decided by MagicBlock VRF on Solana devnet — no wallet,
no real money, no rigged cards.

## Description
Blitz Arena turns real market movement into a game anyone can play in under a
minute. Each round, our Anchor program requests randomness from MagicBlock
VRF; the proof is verified on-chain and the callback writes the round's
Market Shock card (Bull Surge, Bear Trap, Volatility Storm, Shield, or the
rare Golden Blitz) into the arena account. Players then call UP or DOWN on a
live asset (Kraken spot), stake paper chips, and settle 45 seconds later —
with the shock modifying payouts.

Why this needs MagicBlock: random game events are only fun if players trust
them. VRF makes the shock unpredictable before the round, tamper-proof during
it, and publicly verifiable after it. Every round in the UI links its VRF
request and callback transactions on Solana Explorer, so anyone can audit
that the house never rerolled a card.

Technical notes:
- Anchor program using ephemeral-rollups-sdk 0.18 (`vrf` feature):
  initialize / request_shock (CPI to MagicBlock VRF) / callback_shock
  (#[vrf_callback] — only the VRF program's scoped identity can invoke it).
- Stale-callback protection via pending round + seed checks in state.
- Next.js frontend; a server-side devnet burner signs shock requests so
  players need no wallet and no funds. Serialized requests, one pending
  round at a time.
- Live prices from Kraken's public spot API; paper-chip balance, streaks,
  and round history in the browser.

## Links (fill after deploy)
- Live demo: https://blitz-arena-eight.vercel.app
- GitHub repo: TBD (local git ready, commit 4251202; needs Septian to create repo + add Muse GitHub App access, or push via his route)
- Demo video: TBD
- Program (devnet): 3XWY9gE5SN1DjJ8WesX5Ln2E3E5Y4KewxzTxkKMhoP6K
- Example VRF request tx: TBD
- Example VRF callback tx: TBD

## Team
Septian Hadi (solo)
