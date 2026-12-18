import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Blitz Arena — Play the Market",
  description:
    "45-second rounds on real SOL, BTC and ETH prices. Every round's Market Shock card is decided by MagicBlock VRF on Solana devnet. Paper chips, no wallet needed.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
