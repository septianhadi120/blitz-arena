export const PROGRAM_ID = "3XWY9gE5SN1DjJ8WesX5Ln2E3E5Y4KewxzTxkKMhoP6K";
export const ROUND_SECONDS = 45;

export type Asset = "SOL" | "BTC" | "ETH";
export const ASSETS: Asset[] = ["SOL", "BTC", "ETH"];

export interface Shock {
  kind: number;
  name: string;
  emoji: string;
  description: string;
  multiplierBps: number;
}

export const SHOCKS: Record<number, Omit<Shock, "kind" | "multiplierBps">> = {
  0: { name: "No Shock", emoji: "🎴", description: "A clean round. Win pays 1.9x." },
  1: { name: "Bull Surge", emoji: "🐂", description: "UP wins pay double (3.8x). DOWN wins pay 1.9x." },
  2: { name: "Bear Trap", emoji: "🐻", description: "DOWN wins pay double (3.8x). UP wins pay 1.9x." },
  3: { name: "Volatility Storm", emoji: "🌩️", description: "Any win pays 2.85x, but a loss costs 1.5x your stake." },
  4: { name: "Shield", emoji: "🛡️", description: "Lose the round and your stake is refunded. Win pays 1.9x." },
  5: { name: "Golden Blitz", emoji: "⚡", description: "Rare! Any win pays 5.7x." },
};

export function shockFrom(kind: number, multiplierBps: number): Shock {
  const base = SHOCKS[kind] ?? SHOCKS[0];
  return { kind, multiplierBps, ...base };
}

/** Paper-chip payout for a settled round. Returns chips returned to balance. */
export function settlePayout(
  stake: number,
  direction: "UP" | "DOWN",
  startPrice: number,
  endPrice: number,
  shockKind: number,
): { won: boolean; returned: number; note: string } {
  const movedUp = endPrice > startPrice;
  const movedDown = endPrice < startPrice;
  const won = (direction === "UP" && movedUp) || (direction === "DOWN" && movedDown);
  if (endPrice === startPrice) return { won: false, returned: stake, note: "Flat market — stake refunded." };
  if (!won) {
    if (shockKind === 4) return { won, returned: stake, note: "Shield saved your stake." };
    if (shockKind === 3) return { won, returned: -Math.round(stake * 0.5), note: "Volatility Storm took an extra 50%." };
    return { won, returned: 0, note: "Stake lost to the arena." };
  }
  let mult = 1.9;
  if ((shockKind === 1 && direction === "UP") || (shockKind === 2 && direction === "DOWN")) mult = 3.8;
  else if (shockKind === 3) mult = 2.85;
  else if (shockKind === 5) mult = 5.7;
  return { won, returned: Math.round(stake * mult), note: `Paid ${mult}x.` };
}
