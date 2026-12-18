import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

// Real spot prices from Kraken's public ticker API (no key required).
const PAIRS: Record<string, string> = {
  SOLUSD: "SOL",
  XXBTZUSD: "BTC",
  XETHZUSD: "ETH",
};

export async function GET() {
  try {
    const res = await fetch(
      "https://api.kraken.com/0/public/Ticker?pair=SOLUSD,XBTUSD,ETHUSD",
      { cache: "no-store" },
    );
    if (!res.ok) throw new Error(`Kraken ${res.status}`);
    const data = await res.json();
    if (data.error?.length) throw new Error(data.error.join(", "));
    const prices: Record<string, number> = {};
    for (const [pair, symbol] of Object.entries(PAIRS)) {
      const last = data.result?.[pair]?.c?.[0];
      if (last) prices[symbol] = parseFloat(last);
    }
    if (Object.keys(prices).length < 3) throw new Error("Incomplete price data");
    return NextResponse.json({ prices, source: "Kraken spot", ts: Date.now() });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "price fetch failed" },
      { status: 502 },
    );
  }
}
