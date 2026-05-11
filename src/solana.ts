import WebSocket from "ws";
import https from "https";
import http from "http";
import { CONFIG, SWAP_PROGRAMS, WRAPPED_SOL, getHttpUrl, getWsUrl } from "./config";

// ─── Types ──────────────────────────────────────────────────────────────────

export interface SwapEvent {
  wallet: string;
  signature: string;
  tokenMint: string;
  amountSOL: number;
  dex: string;
  slot: number;
}

type SwapCallback = (event: SwapEvent) => void;

// ─── State ──────────────────────────────────────────────────────────────────

let ws: WebSocket | null = null;
let rpcId = 1;
let reconnectDelay = CONFIG.RECONNECT_DELAY;
let isConnecting = false;
let onSwapCallback: SwapCallback | null = null;
let onConnectedCallback: (() => void) | null = null;

const subIdToWallet = new Map<number, string>();
const walletToSubId = new Map<string, number>();
const pendingRequests = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void }>();
const processedSignatures = new Set<string>();

// Cache cleanup
setInterval(() => {
  if (processedSignatures.size > 5000) {
    const arr = [...processedSignatures];
    arr.splice(0, arr.length - 2000);
    processedSignatures.clear();
    arr.forEach((s) => processedSignatures.add(s));
  }
}, 60000);

// ─── Public API ─────────────────────────────────────────────────────────────

export function onSwap(cb: SwapCallback): void {
  onSwapCallback = cb;
}

export function onConnected(cb: () => void): void {
  onConnectedCallback = cb;
}

export function connect(): void {
  if (isConnecting || (ws && ws.readyState === WebSocket.OPEN)) return;
  isConnecting = true;

  const wsUrl = getWsUrl();
  console.log(`[Solana] Connexion WSS: ${CONFIG.RPC_WS}...`);

  ws = new WebSocket(wsUrl, {
    headers: { "Content-Type": "application/json" },
  });

  ws.on("open", () => {
    console.log("[Solana] ✓ WebSocket connecté!");
    isConnecting = false;
    reconnectDelay = CONFIG.RECONNECT_DELAY;
    onConnectedCallback?.();
  });

  ws.on("message", (data: WebSocket.Data) => {
    handleMessage(data).catch((e) => console.warn(`[Solana] Erreur message: ${e.message}`));
  });

  ws.on("close", () => {
    console.log("[Solana] WebSocket fermé, reconnexion...");
    isConnecting = false;
    subIdToWallet.clear();
    walletToSubId.clear();
    scheduleReconnect();
  });

  ws.on("error", (err: Error) => {
    console.warn(`[Solana] Erreur WS: ${err.message}`);
    isConnecting = false;
  });
}

function scheduleReconnect(): void {
  setTimeout(() => {
    reconnectDelay = Math.min(reconnectDelay * 1.5, CONFIG.MAX_RECONNECT_DELAY);
    connect();
  }, reconnectDelay);
}

export async function subscribeWallet(address: string): Promise<void> {
  if (walletToSubId.has(address)) return;
  if (!ws || ws.readyState !== WebSocket.OPEN) return;

  try {
    const id = await wsSend({
      method: "logsSubscribe",
      params: [{ mentions: [address] }, { commitment: "confirmed" }],
    });

    // The response will map this id to the subscription
    console.log(`[Solana] logsSubscribe envoyé pour ${address.slice(0, 8)}...`);
  } catch (e: any) {
    console.warn(`[Solana] Erreur subscribe ${address.slice(0, 8)}...: ${e.message}`);
  }
}

export async function unsubscribeWallet(address: string): Promise<void> {
  const subId = walletToSubId.get(address);
  if (subId === undefined) return;

  try {
    await wsSend({ method: "logsUnsubscribe", params: [subId] });
  } catch {
    // ignore
  }
  subIdToWallet.delete(subId);
  walletToSubId.delete(address);
  console.log(`[Solana] Unsubscribed ${address.slice(0, 8)}...`);
}

export function isConnected(): boolean {
  return ws !== null && ws.readyState === WebSocket.OPEN;
}

// ─── RPC HTTP Call ──────────────────────────────────────────────────────────

export function rpcCall(method: string, params: any[]): Promise<any> {
  return new Promise((resolve, reject) => {
    const body = JSON.stringify({ jsonrpc: "2.0", id: rpcId++, method, params });
    const url = new URL(getHttpUrl());
    const transport = url.protocol === "https:" ? https : http;

    const req = transport.request(
      {
        hostname: url.hostname,
        port: url.port || (url.protocol === "https:" ? 443 : 80),
        path: url.pathname + url.search,
        method: "POST",
        headers: { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(body) },
      },
      (res) => {
        let data = "";
        res.on("data", (chunk: Buffer) => (data += chunk));
        res.on("end", () => {
          try {
            const json = JSON.parse(data);
            if (json.error) reject(new Error(`RPC ${method}: ${json.error.message}`));
            else resolve(json.result);
          } catch (e: any) {
            reject(new Error(`RPC parse error: ${e.message}`));
          }
        });
      }
    );

    req.on("error", reject);
    req.write(body);
    req.end();
  });
}

// ─── Find Token Creator ─────────────────────────────────────────────────────

export async function findTokenCreator(mint: string): Promise<string | null> {
  try {
    const sigs = await rpcCall("getSignaturesForAddress", [
      mint,
      { limit: 20, commitment: "confirmed" },
    ]);
    if (!sigs || sigs.length === 0) return null;

    // Get the earliest signature (last in the list = oldest)
    const earliest = sigs[sigs.length - 1];
    const tx = await rpcCall("getTransaction", [
      earliest.signature,
      { encoding: "jsonParsed", commitment: "confirmed", maxSupportedTransactionVersion: 0 },
    ]);

    if (!tx?.transaction?.message?.accountKeys) return null;

    const keys = tx.transaction.message.accountKeys;
    const firstSigner = keys.find((k: any) => (typeof k === "object" ? k.signer : false));
    return firstSigner ? (typeof firstSigner === "string" ? firstSigner : firstSigner.pubkey) : null;
  } catch (e: any) {
    console.warn(`[Solana] Erreur findTokenCreator: ${e.message}`);
    return null;
  }
}

// ─── Internal WebSocket ─────────────────────────────────────────────────────

function wsSend(payload: any): Promise<number> {
  return new Promise((resolve, reject) => {
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      reject(new Error("WebSocket non connecté"));
      return;
    }
    const id = rpcId++;
    const msg = JSON.stringify({ jsonrpc: "2.0", id, ...payload });
    pendingRequests.set(id, { resolve, reject });
    ws.send(msg);

    setTimeout(() => {
      if (pendingRequests.has(id)) {
        pendingRequests.delete(id);
        reject(new Error("WS timeout"));
      }
    }, 15000);
  });
}

async function handleMessage(data: WebSocket.Data): Promise<void> {
  let msg: any;
  try {
    msg = JSON.parse(data.toString());
  } catch {
    return;
  }

  // RPC response (subscribe confirmation)
  if (msg.id !== undefined && pendingRequests.has(msg.id)) {
    const { resolve } = pendingRequests.get(msg.id)!;
    pendingRequests.delete(msg.id);
    resolve(msg.result);
    return;
  }

  // Subscription confirmation — map subId to wallet
  if (msg.id !== undefined && typeof msg.result === "number") {
    // This is a subscription confirmation from a logsSubscribe
    // We need to figure out which wallet this belongs to
    // For simplicity, we handle it in the pending request above
    return;
  }

  // Notification
  if (msg.method === "logsNotification") {
    const subId: number = msg.params?.subscription;
    const result = msg.params?.result;
    if (!result?.value) return;

    const { signature, logs, err } = result.value;
    if (err || !signature || !logs) return;
    if (processedSignatures.has(signature)) return;
    processedSignatures.add(signature);

    const walletAddress = subIdToWallet.get(subId);
    if (!walletAddress) return;

    await processLogs(walletAddress, signature, logs);
  }
}

async function processLogs(wallet: string, signature: string, logs: string[]): Promise<void> {
  const logText = logs.join("\n");

  // Detect which DEX is invoked
  let detectedDex = "";
  for (const [programId, name] of Object.entries(SWAP_PROGRAMS)) {
    if (logText.includes(programId)) {
      detectedDex = name;
      break;
    }
  }

  if (!detectedDex) return;

  // Look for swap-related log patterns
  const isSwap =
    logText.includes("Instruction: Swap") ||
    logText.includes("Instruction: Route") ||
    logText.includes("Instruction: Buy") ||
    logText.includes("Instruction: SwapExactIn") ||
    logText.includes("Instruction: SwapBaseIn") ||
    logText.includes("Instruction: SwapBaseOut") ||
    logText.includes("Program log: ray_log");

  if (!isSwap) return;

  // Fetch transaction details to get token mint and amount
  try {
    await new Promise((r) => setTimeout(r, 1500));

    const tx = await rpcCall("getTransaction", [
      signature,
      { encoding: "jsonParsed", commitment: "confirmed", maxSupportedTransactionVersion: 0 },
    ]);

    if (!tx || !tx.meta || tx.meta.err) return;

    // Find the token mint (non-SOL) from postTokenBalances
    let tokenMint = "";
    let amountSOL = 0;

    const postBalances = tx.meta.postTokenBalances || [];
    const preBalances = tx.meta.preTokenBalances || [];

    for (const post of postBalances) {
      if (post.mint && post.mint !== WRAPPED_SOL) {
        // Check if wallet gained this token (it's a buy)
        const pre = preBalances.find(
          (p: any) => p.mint === post.mint && p.accountIndex === post.accountIndex
        );
        const postAmount = parseFloat(post.uiTokenAmount?.uiAmountString || "0");
        const preAmount = pre ? parseFloat(pre.uiTokenAmount?.uiAmountString || "0") : 0;

        if (postAmount > preAmount) {
          tokenMint = post.mint;
          break;
        }
      }
    }

    if (!tokenMint) return;

    // Calculate SOL spent: check SOL balance change for the wallet signer
    const accountKeys = (tx.transaction?.message?.accountKeys || []).map((k: any) =>
      typeof k === "string" ? k : k.pubkey
    );
    const walletIndex = accountKeys.indexOf(wallet);
    if (walletIndex >= 0) {
      const preSol = tx.meta.preBalances[walletIndex] || 0;
      const postSol = tx.meta.postBalances[walletIndex] || 0;
      amountSOL = Math.max(0, (preSol - postSol) / 1e9);
    }

    const event: SwapEvent = {
      wallet,
      signature,
      tokenMint,
      amountSOL,
      dex: detectedDex,
      slot: tx.slot,
    };

    console.log(
      `[Solana] 🔔 Swap détecté: ${wallet.slice(0, 8)}... → ${tokenMint.slice(0, 12)}... (${amountSOL.toFixed(4)} SOL via ${detectedDex})`
    );

    onSwapCallback?.(event);
  } catch (e: any) {
    console.warn(`[Solana] Erreur getTransaction: ${e.message}`);
  }
}

// ─── Enhanced Subscribe (with subId tracking) ───────────────────────────────

export async function subscribeWalletTracked(address: string): Promise<void> {
  if (walletToSubId.has(address)) return;
  if (!ws || ws.readyState !== WebSocket.OPEN) return;

  try {
    const subId = await wsSend({
      method: "logsSubscribe",
      params: [{ mentions: [address] }, { commitment: "confirmed" }],
    });

    if (typeof subId === "number") {
      subIdToWallet.set(subId, address);
      walletToSubId.set(address, subId);
      console.log(`[Solana] ✓ Subscribed ${address.slice(0, 8)}... (subId=${subId})`);
    }
  } catch (e: any) {
    console.warn(`[Solana] Erreur subscribe ${address.slice(0, 8)}...: ${e.message}`);
  }
}

export async function resubscribeAll(addresses: string[]): Promise<void> {
  subIdToWallet.clear();
  walletToSubId.clear();
  for (const addr of addresses) {
    await subscribeWalletTracked(addr);
  }
}
