import dotenv from "dotenv";
import path from "path";

dotenv.config();

export const CONFIG = {
  // Telegram
  TELEGRAM_BOT_TOKEN: process.env.TELEGRAM_BOT_TOKEN || "",

  // FluxRPC endpoints (include API key in URL)
  RPC_HTTP: process.env.FLUXRPC_HTTP || "https://eu.fluxrpc.com",
  RPC_WS: process.env.FLUXRPC_WS || "wss://ws.eu.fluxrpc.com",

  // Persistence
  DATA_FILE: process.env.DATA_FILE || path.join(process.cwd(), "tracked_wallets.json"),

  // WebSocket reconnect
  RECONNECT_DELAY: parseInt(process.env.RECONNECT_DELAY || "3000", 10),
  MAX_RECONNECT_DELAY: 30000,
};

// Known DEX / Swap Program IDs
export const SWAP_PROGRAMS: Record<string, string> = {
  "675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8": "Raydium AMM",
  "CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK": "Raydium CLMM",
  "CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C": "Raydium CPMM",
  "JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4": "Jupiter v6",
  "JUP4Fb2cqiRUcaTHdrPC8h2gNsA2ETXiPDD33WcPX73": "Jupiter v4",
  "6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P": "Pump.fun",
  "pumpkinfCnfqEjbTPAdw3XAhpbxU2sEgxRTmEJBGFP3": "Pump.fun v2",
  "whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc": "Orca Whirlpool",
};

export const WRAPPED_SOL = "So11111111111111111111111111111111111111112";

export function validate(): void {
  if (!CONFIG.TELEGRAM_BOT_TOKEN) {
    console.error("❌ TELEGRAM_BOT_TOKEN manquant dans .env");
    process.exit(1);
  }
  if (CONFIG.RPC_HTTP === "https://eu.fluxrpc.com" || CONFIG.RPC_WS === "wss://ws.eu.fluxrpc.com") {
    console.warn("⚠ FluxRPC URLs sans API key — ajoutez votre clé dans .env");
  }
}
