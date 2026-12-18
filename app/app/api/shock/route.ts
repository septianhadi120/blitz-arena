import { NextResponse } from "next/server";
import { AnchorProvider, Program, Wallet, BN } from "@coral-xyz/anchor";
import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import fs from "fs";
import os from "os";
import path from "path";
import idl from "../../../lib/idl.json";
import { PROGRAM_ID, shockFrom } from "../../../lib/game";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const RPC = process.env.SOLANA_DEVNET_RPC || "https://api.devnet.solana.com";
const ORACLE_QUEUE = new PublicKey("Cuj97ggrhhidhbu39TijNVqE74xvKJ69gDervRUXAxGh");

// Serialize shock requests: one pending VRF round at a time on the arena PDA.
let lock: Promise<unknown> = Promise.resolve();

function loadAuthority(): Keypair {
  const secret = process.env.ARENA_AUTHORITY_SECRET;
  if (secret) return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(secret)));
  // Local development fallback: the Solana CLI default keypair (devnet burner).
  const p = path.join(os.homedir(), ".config/solana/id.json");
  return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(p, "utf8"))));
}

async function requestShock() {
  const connection = new Connection(RPC, "confirmed");
  const authority = loadAuthority();
  const provider = new AnchorProvider(connection, new Wallet(authority), {
    commitment: "confirmed",
  });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const program = new Program(idl as any, provider);
  const programId = new PublicKey(PROGRAM_ID);
  const [arena] = PublicKey.findProgramAddressSync([Buffer.from("arena")], programId);

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const before: any = await (program.account as any).arena.fetch(arena);
  const roundId = Date.now();
  const clientSeed = Math.floor(Math.random() * 256);

  const requestSig: string = await program.methods
    .requestShock(clientSeed, new BN(roundId))
    .accounts({ payer: authority.publicKey, arena, oracleQueue: ORACLE_QUEUE })
    .rpc({ skipPreflight: true, commitment: "confirmed" });

  // Wait for the VRF callback to land in the arena account (typically 1-5s).
  const deadline = Date.now() + 45_000;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let state: any = before;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 1200));
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    state = await (program.account as any).arena.fetch(arena);
    if (Number(state.roundId) === roundId && Number(state.shock) !== 0) break;
  }
  if (Number(state.roundId) !== roundId) {
    throw new Error("VRF callback did not land in time; try again");
  }

  // Find the callback transaction signature for the proof panel.
  let callbackSig: string | null = null;
  try {
    const sigs = await connection.getSignaturesForAddress(arena, { limit: 5 }, "confirmed");
    callbackSig = sigs.find((s) => s.signature !== requestSig)?.signature ?? null;
  } catch {
    /* proof link is best-effort */
  }

  const shock = shockFrom(Number(state.shock), Number(state.multiplierBps));
  return {
    roundId,
    shock,
    requestSig,
    callbackSig,
    arena: arena.toBase58(),
    programId: PROGRAM_ID,
    requestCount: Number(state.requestCount),
    randomness: Buffer.from(state.lastRandomness).toString("hex"),
  };
}

export async function POST() {
  const run = lock.then(requestShock, requestShock);
  lock = run.catch(() => undefined);
  try {
    const result = await run;
    return NextResponse.json(result);
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "shock request failed" },
      { status: 502 },
    );
  }
}

export async function GET() {
  // Read-only arena state for the proof panel.
  try {
    const connection = new Connection(RPC, "confirmed");
    const programId = new PublicKey(PROGRAM_ID);
    const [arena] = PublicKey.findProgramAddressSync([Buffer.from("arena")], programId);
    const info = await connection.getAccountInfo(arena);
    return NextResponse.json({
      programId: PROGRAM_ID,
      arena: arena.toBase58(),
      deployed: info !== null,
      cluster: "devnet",
    });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "state fetch failed" },
      { status: 502 },
    );
  }
}
