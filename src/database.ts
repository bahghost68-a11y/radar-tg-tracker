import fs from "fs";
import { CONFIG } from "./config";

export interface TrackedWallet {
  address: string;
  label: string;
  addedAt: number;
}

let wallets: TrackedWallet[] = [];

export function loadWallets(): TrackedWallet[] {
  try {
    if (fs.existsSync(CONFIG.DATA_FILE)) {
      const data = fs.readFileSync(CONFIG.DATA_FILE, "utf-8");
      wallets = JSON.parse(data);
      console.log(`✓ ${wallets.length} wallet(s) restauré(s)`);
    }
  } catch (e: any) {
    console.warn(`⚠ Erreur lecture ${CONFIG.DATA_FILE}: ${e.message}`);
    wallets = [];
  }
  return wallets;
}

function saveWallets(): void {
  try {
    fs.writeFileSync(CONFIG.DATA_FILE, JSON.stringify(wallets, null, 2), "utf-8");
  } catch (e: any) {
    console.warn(`⚠ Erreur sauvegarde: ${e.message}`);
  }
}

export function addWallet(address: string, label: string = ""): boolean {
  if (wallets.some((w) => w.address === address)) return false;
  wallets.push({ address, label: label || address.slice(0, 8), addedAt: Date.now() });
  saveWallets();
  return true;
}

export function removeWallet(address: string): boolean {
  const before = wallets.length;
  wallets = wallets.filter((w) => w.address !== address);
  if (wallets.length < before) {
    saveWallets();
    return true;
  }
  return false;
}

export function getWallets(): TrackedWallet[] {
  return [...wallets];
}

export function isTracked(address: string): boolean {
  return wallets.some((w) => w.address === address);
}
