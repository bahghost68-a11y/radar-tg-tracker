import { CONFIG, validate } from "./config";
import * as db from "./database";
import * as solana from "./solana";
import * as telegram from "./telegram";

// ─── State ──────────────────────────────────────────────────────────────────

let activeChatId = "";

// ─── Main ───────────────────────────────────────────────────────────────────

async function main(): Promise<void> {
  console.log(`
╔══════════════════════════════════════════════════════════╗
║          RADAR WALLET TRACKER                            ║
║          Telegraf + FluxRPC                               ║
╚══════════════════════════════════════════════════════════╝
`);

  validate();

  // Load persisted wallets
  const wallets = db.loadWallets();

  // Print config
  console.log(`[Config] RPC HTTP: ${CONFIG.RPC_HTTP}`);
  console.log(`[Config] RPC WS:   ${CONFIG.RPC_WS}`);
  console.log(`[Config] API Key:  ${CONFIG.API_KEY ? CONFIG.API_KEY.slice(0, 8) + "..." : "(none)"}`);
  console.log(`[Config] Wallets:  ${wallets.length}`);
  console.log();

  // Setup Telegram bot
  const bot = telegram.createBot();

  // Track active chat ID from any incoming message
  bot.use(async (ctx, next) => {
    if (ctx.chat?.id) {
      activeChatId = ctx.chat.id.toString();
    }
    await next();
  });

  // Setup Solana swap callback
  solana.onSwap((event) => {
    if (activeChatId) {
      telegram.sendSwapAlert(event, activeChatId);
    }
  });

  // On WebSocket connect, subscribe all wallets
  solana.onConnected(async () => {
    const current = db.getWallets();
    if (current.length > 0) {
      console.log(`[Main] Subscribing ${current.length} wallet(s)...`);
      await solana.resubscribeAll(current.map((w) => w.address));
    }
  });

  // Connect to Solana WebSocket
  solana.connect();

  // Launch Telegram bot
  console.log("[Telegram] Démarrage du bot...");
  bot.launch({
    dropPendingUpdates: true,
  });
  console.log("[Telegram] ✓ Bot lancé! Envoyez /start sur Telegram.");

  // Graceful shutdown
  const shutdown = (signal: string) => {
    console.log(`\n[Main] ${signal} reçu, arrêt...`);
    bot.stop(signal);
    process.exit(0);
  };

  process.once("SIGINT", () => shutdown("SIGINT"));
  process.once("SIGTERM", () => shutdown("SIGTERM"));
}

main().catch((e) => {
  console.error(`[Fatal] ${e.message}`);
  process.exit(1);
});
