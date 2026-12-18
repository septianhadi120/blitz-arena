# ⚡ Blitz Arena — Play the Market

A 45-second market game on real prices, where every round's **Market Shock card**
is decided by **MagicBlock VRF** on Solana devnet.

**Solana Blitz v11 by MagicBlock · Theme: "Play the Market"**

## How it works

1. **Draw the shock.** The game's Anchor program requests randomness from the
   MagicBlock VRF program (devnet). The VRF proof is verified on-chain, then the
   callback writes the shock card (Bull Surge, Bear Trap, Volatility Storm,
   Shield, or the rare Golden Blitz) into the arena account.
2. **Call the market.** Pick UP or DOWN on SOL, BTC, or ETH (live Kraken spot
   prices) and stake paper chips.
3. **45 seconds.** Finish on the right side of your line to win; the shock card
   can double, boost, or shield your payout.
4. **Verify.** Every round shows its VRF request + callback transaction links
   on Solana Explorer. No wallet, no real money, no rigged cards.

## Why VRF

Random game events are only fun if players trust them. With MagicBlock VRF the
shock is unpredictable before the round, tamper-proof during it, and publicly
verifiable after it — the exact property a market game needs, because the
house (us) cannot quietly reroll a bad card.

## Architecture

- `program/` — Anchor program (`blitz-arena`) using
  `ephemeral-rollups-sdk@0.18` with the `vrf` feature:
  `initialize`, `request_shock` (CPI to MagicBlock VRF),
  `callback_shock` (`#[vrf_callback]`, only the VRF program can call it).
- `app/` — Next.js game. A server-side devnet burner signs shock requests so
  players never need a wallet. Prices come from Kraken's public spot API.
  Paper chips, streaks, and round history live in the browser.

## Run locally

```bash
# Program (Anchor 1.0.2, Solana 3.1.x)
cd program && anchor build && anchor deploy --provider.cluster devnet

# Web app
cd app && npm install && npm run dev
```

The web app expects the arena authority keypair in `ARENA_AUTHORITY_SECRET`
(JSON byte array, devnet only) or falls back to `~/.config/solana/id.json`.

## Notes

Paper trading game for entertainment. Prices are real spot quotes; chips have
no value. Devnet only — no mainnet funds are involved anywhere.
