"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  ASSETS,
  Asset,
  PROGRAM_ID,
  ROUND_SECONDS,
  Shock,
  settlePayout,
} from "../lib/game";

type Phase = "idle" | "drawing" | "pick" | "running" | "settled";

interface RoundRecord {
  asset: Asset;
  direction: "UP" | "DOWN";
  stake: number;
  start: number;
  end: number;
  shock: string;
  net: number;
  won: boolean;
}

interface Proof {
  roundId: number;
  requestSig: string;
  callbackSig: string | null;
  arena: string;
  randomness: string;
}

const fmt = (n: number, d = 2) =>
  n.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });

export default function Page() {
  const [asset, setAsset] = useState<Asset>("SOL");
  const [prices, setPrices] = useState<Record<string, number>>({});
  const [history, setHistory] = useState<Record<string, number[]>>({ SOL: [], BTC: [], ETH: [] });
  const [phase, setPhase] = useState<Phase>("idle");
  const [shock, setShock] = useState<Shock | null>(null);
  const [proof, setProof] = useState<Proof | null>(null);
  const [stake, setStake] = useState(50);
  const [direction, setDirection] = useState<"UP" | "DOWN" | null>(null);
  const [startPrice, setStartPrice] = useState<number | null>(null);
  const [secondsLeft, setSecondsLeft] = useState(ROUND_SECONDS);
  const [balance, setBalance] = useState(1000);
  const [streak, setStreak] = useState(0);
  const [bestStreak, setBestStreak] = useState(0);
  const [rounds, setRounds] = useState<RoundRecord[]>([]);
  const [lastResult, setLastResult] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stateRef = useRef({ phase, asset, direction, stake, startPrice, shock, balance });
  stateRef.current = { phase, asset, direction, stake, startPrice, shock, balance };

  // Live real prices (Kraken spot via our API), polled every 2s.
  useEffect(() => {
    let alive = true;
    const tick = async () => {
      try {
        const res = await fetch("/api/prices");
        const data = await res.json();
        if (!alive || !data.prices) return;
        setPrices(data.prices);
        setHistory((h) => {
          const next = { ...h };
          for (const a of ASSETS) {
            next[a] = [...(h[a] ?? []), data.prices[a]].slice(-90);
          }
          return next;
        });
      } catch {
        /* keep last prices */
      }
    };
    tick();
    const id = setInterval(tick, 2000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, []);

  // Persist paper balance / streak locally.
  useEffect(() => {
    const saved = localStorage.getItem("blitz-arena");
    if (saved) {
      try {
        const s = JSON.parse(saved);
        if (typeof s.balance === "number") setBalance(s.balance);
        if (typeof s.bestStreak === "number") setBestStreak(s.bestStreak);
      } catch { /* ignore */ }
    }
  }, []);
  useEffect(() => {
    localStorage.setItem("blitz-arena", JSON.stringify({ balance, bestStreak }));
  }, [balance, bestStreak]);

  const price = prices[asset];
  const series = history[asset] ?? [];
  const delta = series.length > 1 ? price - series[0] : 0;

  // Chart
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || series.length < 2) return;
    const dpr = window.devicePixelRatio || 1;
    const w = canvas.clientWidth, h = canvas.clientHeight;
    canvas.width = w * dpr; canvas.height = h * dpr;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.scale(dpr, dpr);
    const min = Math.min(...series), max = Math.max(...series);
    const pad = (max - min) * 0.15 || 1;
    const x = (i: number) => (i / (series.length - 1)) * (w - 8) + 4;
    const y = (v: number) => h - 8 - ((v - (min - pad)) / (max - min + pad * 2)) * (h - 16);
    ctx.clearRect(0, 0, w, h);
    if (startPrice && phase === "running") {
      ctx.strokeStyle = "#ffc94d"; ctx.setLineDash([5, 5]); ctx.beginPath();
      ctx.moveTo(0, y(startPrice)); ctx.lineTo(w, y(startPrice)); ctx.stroke(); ctx.setLineDash([]);
    }
    ctx.strokeStyle = delta >= 0 ? "#2ee6a8" : "#ff5d7a";
    ctx.lineWidth = 2.5; ctx.beginPath();
    series.forEach((v, i) => (i === 0 ? ctx.moveTo(x(i), y(v)) : ctx.lineTo(x(i), y(v))));
    ctx.stroke();
    const last = series[series.length - 1];
    ctx.fillStyle = "#fff"; ctx.beginPath();
    ctx.arc(x(series.length - 1), y(last), 4, 0, Math.PI * 2); ctx.fill();
  }, [series, delta, startPrice, phase]);

  const drawShock = useCallback(async () => {
    setError(null);
    setLastResult(null);
    setDirection(null);
    setPhase("drawing");
    try {
      const res = await fetch("/api/shock", { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "VRF request failed");
      setShock(data.shock);
      setProof({
        roundId: data.roundId,
        requestSig: data.requestSig,
        callbackSig: data.callbackSig,
        arena: data.arena,
        randomness: data.randomness,
      });
      setPhase("pick");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not draw the shock card");
      setPhase("idle");
    }
  }, []);

  const pick = (dir: "UP" | "DOWN") => {
    if (!price || stake > balance) return;
    setDirection(dir);
    setStartPrice(price);
    setBalance((b) => b - stake);
    setSecondsLeft(ROUND_SECONDS);
    setPhase("running");
  };

  // Round countdown + settlement
  useEffect(() => {
    if (phase !== "running") return;
    if (secondsLeft <= 0) {
      const s = stateRef.current;
      const end = prices[s.asset];
      if (s.startPrice && s.direction && s.shock && end) {
        const r = settlePayout(s.stake, s.direction, s.startPrice, end, s.shock.kind);
        setBalance((b) => Math.max(0, b + r.returned));
        const newStreak = r.won ? streak + 1 : 0;
        setStreak(newStreak);
        setBestStreak((b) => Math.max(b, newStreak));
        setRounds((prev) => [
          {
            asset: s.asset, direction: s.direction!, stake: s.stake,
            start: s.startPrice!, end, shock: s.shock!.name,
            net: r.returned - s.stake, won: r.won,
          },
          ...prev,
        ].slice(0, 8));
        setLastResult(
          `${r.won ? "🏆 You called it!" : "💥 Market wins this one."} ${s.asset} ${fmt(s.startPrice)} → ${fmt(end)}. ${r.note} Net ${r.returned - s.stake >= 0 ? "+" : ""}${r.returned - s.stake} chips.`,
        );
      }
      setPhase("settled");
      return;
    }
    const id = setTimeout(() => setSecondsLeft((v) => v - 1), 1000);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, secondsLeft]);

  const explorer = (sig: string) => `https://explorer.solana.com/tx/${sig}?cluster=devnet`;

  return (
    <div className="wrap">
      <header className="top">
        <div>
          <div className="logo">⚡ BLITZ <span>ARENA</span></div>
          <div className="tag">Play the Market — 45-second rounds on real prices, shocks decided by verifiable randomness.</div>
        </div>
        <div className="badges">
          <span className="badge">🪙 Paper chips — <b>no wallet, no real money</b></span>
          <span className="badge">🎲 MagicBlock <b>VRF</b> · Solana devnet</span>
          <span className="badge">📈 Live spot · Kraken</span>
        </div>
      </header>

      <div className="stats">
        <div className="stat"><div className="v">{fmt(balance, 0)}</div><div className="k">Chips</div></div>
        <div className="stat"><div className="v">🔥 {streak}</div><div className="k">Win streak</div></div>
        <div className="stat"><div className="v">{bestStreak}</div><div className="k">Best streak</div></div>
        <div className="stat"><div className="v">{rounds.filter((r) => r.won).length}/{rounds.length}</div><div className="k">Rounds won</div></div>
      </div>

      <div className="grid">
        <section className="card">
          <div className="assets">
            {ASSETS.map((a) => (
              <button key={a} className={`asset-btn ${asset === a ? "active" : ""}`}
                disabled={phase === "running" || phase === "pick"}
                onClick={() => setAsset(a)}>
                {a}/USD {prices[a] ? `· $${fmt(prices[a], a === "BTC" ? 0 : 2)}` : ""}
              </button>
            ))}
          </div>
          <div className="price-row">
            <div className="price">{price ? `$${fmt(price, asset === "BTC" ? 0 : 2)}` : "Loading…"}</div>
            <div className={`delta ${delta >= 0 ? "up" : "down"}`}>
              {series.length > 1 ? `${delta >= 0 ? "▲" : "▼"} $${fmt(Math.abs(delta), asset === "BTC" ? 0 : 2)} this session` : ""}
            </div>
          </div>
          <canvas ref={canvasRef} className="chart" />
          <div className="muted">
            {phase === "running" && startPrice
              ? `Your line: $${fmt(startPrice, asset === "BTC" ? 0 : 2)} — finish ${direction === "UP" ? "above" : "below"} it to win.`
              : "Real market, real movement. The arena cannot move this price — and neither can the shock card."}
          </div>

          {phase === "running" && (
            <>
              <div className="countdown">{secondsLeft}s</div>
              <div className="progress"><div style={{ width: `${(secondsLeft / ROUND_SECONDS) * 100}%` }} /></div>
            </>
          )}
          {phase === "settled" && lastResult && (
            <div className="result"><div className="headline">{lastResult}</div></div>
          )}
          {error && <p className="error">{error}</p>}
        </section>

        <section className="card">
          <h2>🎴 Market Shock card</h2>
          <div className="shock">
            {phase === "drawing" ? (
              <>
                <div className="emoji">🎲</div>
                <div className="name">Asking MagicBlock VRF…</div>
                <div className="muted">Requesting verifiable randomness on Solana devnet. The proof is checked on-chain before the card is revealed.</div>
              </>
            ) : shock ? (
              <>
                <div className="emoji">{shock.emoji}</div>
                <div className="name">{shock.name}</div>
                <div className="muted">{shock.description}</div>
              </>
            ) : (
              <>
                <div className="emoji">🃏</div>
                <div className="name">No card drawn yet</div>
                <div className="muted">Each round, MagicBlock VRF decides the shock — Bull Surge, Bear Trap, Shield, even a rare Golden Blitz. Nobody can rig it, not even us.</div>
              </>
            )}
          </div>

          {(phase === "idle" || phase === "settled") && (
            <button className="big-btn" style={{ marginTop: 14 }} onClick={drawShock} disabled={balance <= 0}>
              {balance <= 0 ? "Out of chips — refresh for a new stack" : phase === "settled" ? "▶ Next round — draw shock card" : "▶ Start round — draw shock card"}
            </button>
          )}

          {phase === "pick" && (
            <>
              <div className="muted" style={{ marginTop: 14 }}>Stake (paper chips)</div>
              <div className="stakes">
                {[25, 50, 100, 250].map((v) => (
                  <button key={v} className={`stake-btn ${stake === v ? "active" : ""}`}
                    disabled={v > balance} onClick={() => setStake(v)}>{v}</button>
                ))}
              </div>
              <div className="muted" style={{ marginBottom: 8 }}>
                Where will {asset} be in {ROUND_SECONDS} seconds?
              </div>
              <div className="dir-row">
                <button className="dir-btn up-btn" onClick={() => pick("UP")}>▲ UP</button>
                <button className="dir-btn down-btn" onClick={() => pick("DOWN")}>▼ DOWN</button>
              </div>
            </>
          )}

          {phase === "running" && (
            <p className="muted" style={{ textAlign: "center", marginTop: 16 }}>
              You staked {stake} chips on {asset} {direction}. Hold on…
            </p>
          )}

          {proof && (
            <div className="proof" style={{ marginTop: 16 }}>
              <h2>🔎 On-chain proof</h2>
              <div>Round <b>#{proof.roundId}</b> · Arena PDA <b>{proof.arena.slice(0, 8)}…</b></div>
              <div>VRF request: <a href={explorer(proof.requestSig)} target="_blank" rel="noreferrer">{proof.requestSig.slice(0, 16)}…</a></div>
              {proof.callbackSig && (
                <div>VRF callback: <a href={explorer(proof.callbackSig)} target="_blank" rel="noreferrer">{proof.callbackSig.slice(0, 16)}…</a></div>
              )}
              <div>Randomness: <b>{proof.randomness.slice(0, 24)}…</b></div>
              <div>Program: <a href={`https://explorer.solana.com/address/${PROGRAM_ID}?cluster=devnet`} target="_blank" rel="noreferrer">{PROGRAM_ID.slice(0, 16)}…</a> (devnet)</div>
            </div>
          )}
        </section>
      </div>

      <div className="grid">
        <section className="card">
          <h2>🏟️ How it works</h2>
          <ol className="how">
            <li><b>Draw the shock.</b> Our Anchor program requests randomness from MagicBlock VRF on Solana devnet. The VRF proof is verified on-chain, then the callback writes the shock card into the arena account.</li>
            <li><b>Call the market.</b> Pick UP or DOWN on a real asset (live Kraken spot) and stake paper chips.</li>
            <li><b>45 seconds.</b> If the price finishes on your side of the line, you win — the shock card can double, boost, or shield your payout.</li>
            <li><b>Verify everything.</b> Every round links its VRF request + callback transactions. No wallet, no real money, no rigged cards.</li>
          </ol>
        </section>
        <section className="card">
          <h2>📜 Recent rounds</h2>
          {rounds.length === 0 ? (
            <p className="muted">No rounds yet. Draw your first shock card.</p>
          ) : (
            <table className="history">
              <thead><tr><th>Asset</th><th>Call</th><th>Shock</th><th>Net</th></tr></thead>
              <tbody>
                {rounds.map((r, i) => (
                  <tr key={i}>
                    <td>{r.asset}</td>
                    <td className={r.direction === "UP" ? "up" : "down"}>{r.direction} {r.stake}</td>
                    <td>{r.shock}</td>
                    <td className={r.net >= 0 ? "up" : "down"}>{r.net >= 0 ? "+" : ""}{r.net}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      </div>

      <footer>
        Blitz Arena · Solana Blitz v11 by MagicBlock · Theme: Play the Market<br />
        Paper trading game for entertainment. Prices are real spot quotes; chips have no value. Shock cards use MagicBlock VRF on Solana devnet.
      </footer>
    </div>
  );
}
