import { Telegraf, Markup } from "telegraf";
import { PublicKey } from "@solana/web3.js";
import { CONFIG } from "./config";
import * as db from "./database";
import * as solana from "./solana";

let bot: Telegraf | null = null;
const startTime = Date.now();

// ─── Initialize Bot ─────────────────────────────────────────────────────────

export function createBot(): Telegraf {
  bot = new Telegraf(CONFIG.TELEGRAM_BOT_TOKEN);

  // ─── /start ─────────────────────────────────────────────────────────────
  bot.command("start", async (ctx) => {
    const wallets = db.getWallets();
    await ctx.replyWithHTML(
      `🟢 <b>Radar Wallet Tracker</b>\n\n` +
        `📡 Statut: En ligne\n` +
        `👛 Wallets suivis: ${wallets.length}\n` +
        `⏱ Uptime: ${formatUptime()}\n` +
        `🔗 RPC: FluxRPC\n\n` +
        `<b>Commandes:</b>\n` +
        `/add <code>&lt;adresse&gt;</code> — Ajouter un wallet\n` +
        `/remove <code>&lt;adresse&gt;</code> — Retirer un wallet\n` +
        `/list — Wallets surveillés\n` +
        `/help — Aide`
    );
  });

  // ─── /help ──────────────────────────────────────────────────────────────
  bot.command("help", async (ctx) => {
    await ctx.replyWithHTML(
      `📖 <b>Aide — Radar Tracker</b>\n\n` +
        `<b>Commandes:</b>\n` +
        `/add <code>&lt;adresse&gt;</code> [label] — Ajouter un wallet à surveiller\n` +
        `/remove <code>&lt;adresse&gt;</code> — Retirer un wallet\n` +
        `/list — Afficher tous les wallets\n` +
        `/start — État du bot\n\n` +
        `<b>Fonctionnement:</b>\n` +
        `• Le bot surveille les achats (swaps) des wallets en temps réel\n` +
        `• Détecte: Raydium, Jupiter, Pump.fun, Orca\n` +
        `• Alerte avec boutons interactifs:\n` +
        `  — 🛑 Stopper le wallet\n` +
        `  — 🎯 Traquer le dev du token`
    );
  });

  // ─── /add ───────────────────────────────────────────────────────────────
  bot.command("add", async (ctx) => {
    const args = ctx.message.text.split(/\s+/).slice(1);
    const address = args[0];
    const label = args.slice(1).join(" ");

    if (!address) {
      await ctx.replyWithHTML("❌ Usage: /add <code>&lt;adresse_solana&gt;</code> [label]");
      return;
    }

    // Validate Solana address
    try {
      new PublicKey(address);
    } catch {
      await ctx.reply("❌ Adresse Solana invalide.");
      return;
    }

    if (db.isTracked(address)) {
      await ctx.reply("⚠️ Ce wallet est déjà surveillé.");
      return;
    }

    db.addWallet(address, label);
    await solana.subscribeWalletTracked(address);

    await ctx.replyWithHTML(
      `✅ <b>Wallet ajouté!</b>\n\n` +
        `👛 <code>${address}</code>\n` +
        `🏷 Label: ${label || address.slice(0, 8)}\n\n` +
        `📡 Surveillance active — vous recevrez les alertes d'achat ici.`
    );
  });

  // ─── /remove ────────────────────────────────────────────────────────────
  bot.command("remove", async (ctx) => {
    const address = ctx.message.text.split(/\s+/)[1];

    if (!address) {
      await ctx.replyWithHTML("❌ Usage: /remove <code>&lt;adresse_solana&gt;</code>");
      return;
    }

    if (!db.isTracked(address)) {
      await ctx.reply("⚠️ Ce wallet n'est pas dans la liste.");
      return;
    }

    await solana.unsubscribeWallet(address);
    db.removeWallet(address);

    await ctx.replyWithHTML(`🗑 Wallet retiré: <code>${address.slice(0, 16)}...</code>`);
  });

  // ─── /list ──────────────────────────────────────────────────────────────
  bot.command("list", async (ctx) => {
    const wallets = db.getWallets();

    if (wallets.length === 0) {
      await ctx.reply("📋 Aucun wallet surveillé.\n\nUtilisez /add pour en ajouter.");
      return;
    }

    let msg = `📋 <b>Wallets surveillés (${wallets.length}):</b>\n\n`;
    for (const w of wallets) {
      const age = formatAge(w.addedAt);
      msg += `👛 <code>${w.address}</code>\n`;
      msg += `   🏷 ${w.label} • ajouté ${age}\n\n`;
    }

    await ctx.replyWithHTML(msg);
  });

  // ─── Callback Queries (Button Clicks) ─────────────────────────────────
  bot.on("callback_query", async (ctx) => {
    try {
      const data = (ctx.callbackQuery as any).data as string;
      if (!data) return;

      if (data.startsWith("stop:")) {
        const address = data.slice(5);
        await solana.unsubscribeWallet(address);
        db.removeWallet(address);
        await ctx.answerCbQuery(`✓ Wallet ${address.slice(0, 8)}... retiré`);
        await ctx.editMessageReplyMarkup(undefined);
        await ctx.replyWithHTML(`🛑 Surveillance arrêtée pour <code>${address.slice(0, 12)}...</code>`);
      } else if (data.startsWith("track_dev:")) {
        const mint = data.slice(10);
        await ctx.answerCbQuery("🔍 Recherche du créateur...");

        const creator = await solana.findTokenCreator(mint);
        if (!creator) {
          await ctx.reply("❌ Impossible de trouver le créateur de ce token.");
          return;
        }

        if (db.isTracked(creator)) {
          await ctx.replyWithHTML(`⚠️ Le dev <code>${creator.slice(0, 12)}...</code> est déjà traqué.`);
          return;
        }

        db.addWallet(creator, `dev-${mint.slice(0, 6)}`);
        await solana.subscribeWalletTracked(creator);

        await ctx.replyWithHTML(
          `🎯 <b>Dev traqué!</b>\n\n` +
            `👤 <code>${creator}</code>\n` +
            `🪙 Token: <code>${mint.slice(0, 16)}...</code>\n\n` +
            `📡 Surveillance active.`
        );
      }
    } catch (e: any) {
      console.warn(`[Telegram] Erreur callback: ${e.message}`);
      try {
        await ctx.answerCbQuery("❌ Erreur, réessayez.");
      } catch {
        // ignore
      }
    }
  });

  return bot;
}

// ─── Send Swap Alert ────────────────────────────────────────────────────────

export async function sendSwapAlert(event: solana.SwapEvent, chatId?: string): Promise<void> {
  if (!bot) return;

  const walletInfo = db.getWallets().find((w) => w.address === event.wallet);
  const label = walletInfo?.label || event.wallet.slice(0, 8);

  const solscanUrl = `https://solscan.io/tx/${event.signature}`;
  const tokenUrl = `https://solscan.io/token/${event.tokenMint}`;

  const msg =
    `🚨 <b>ACHAT DÉTECTÉ</b>\n\n` +
    `👤 Wallet: <b>${label}</b>\n` +
    `   <code>${event.wallet}</code>\n\n` +
    `🪙 Token: <code>${event.tokenMint}</code>\n` +
    `💰 Montant: <b>${event.amountSOL.toFixed(4)} SOL</b>\n` +
    `📊 DEX: ${event.dex}\n` +
    `🔗 <a href="${solscanUrl}">Voir TX</a> | <a href="${tokenUrl}">Voir Token</a>`;

  const keyboard = Markup.inlineKeyboard([
    [
      Markup.button.callback("🛑 Stopper ce wallet", `stop:${event.wallet}`),
      Markup.button.callback("🎯 Traquer le Dev", `track_dev:${event.tokenMint}`),
    ],
  ]);

  try {
    // Send to all chats that have started the bot
    // For simplicity, we broadcast to the chat that last used /start
    // In production, you'd maintain a list of chat IDs
    if (chatId) {
      await bot.telegram.sendMessage(chatId, msg, {
        parse_mode: "HTML",
        link_preview_options: { is_disabled: true },
        ...keyboard,
      });
    }
  } catch (e: any) {
    console.warn(`[Telegram] Erreur envoi alerte: ${e.message}`);
  }
}

// ─── Send Generic Message ───────────────────────────────────────────────────

export async function sendMessage(chatId: string, text: string): Promise<void> {
  if (!bot) return;
  try {
    await bot.telegram.sendMessage(chatId, text, {
      parse_mode: "HTML",
      link_preview_options: { is_disabled: true },
    });
  } catch (e: any) {
    console.warn(`[Telegram] Erreur envoi: ${e.message}`);
  }
}

// ─── Utilities ──────────────────────────────────────────────────────────────

function formatUptime(): string {
  const ms = Date.now() - startTime;
  const s = Math.floor(ms / 1000) % 60;
  const m = Math.floor(ms / 60000) % 60;
  const h = Math.floor(ms / 3600000);
  return h > 0 ? `${h}h ${m}m` : `${m}m ${s}s`;
}

function formatAge(timestamp: number): string {
  const ms = Date.now() - timestamp;
  const m = Math.floor(ms / 60000);
  const h = Math.floor(ms / 3600000);
  const d = Math.floor(ms / 86400000);
  if (d > 0) return `il y a ${d}j`;
  if (h > 0) return `il y a ${h}h`;
  return `il y a ${m}m`;
}
