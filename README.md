# Radar TG Tracker

Bot Telegram de **Wallet Tracking** sur Solana. Surveille les achats (swaps) en temps réel et envoie des alertes avec des **boutons interactifs**.

## Fonctionnalités

- **Suivi en temps réel** via WebSocket FluxRPC (`logsSubscribe`)
- **Détection de swaps** : Raydium, Jupiter, Pump.fun, Orca
- **Alertes Telegram** avec boutons interactifs (Inline Keyboard)
  - 🛑 **Stopper ce wallet** — retire le wallet en un clic
  - 🎯 **Traquer le Dev** — trouve le créateur du token et l'ajoute automatiquement
- **Gestion via Telegram** : `/add`, `/remove`, `/list`
- **Persistance** : les wallets sont sauvegardés dans `tracked_wallets.json`
- **Reconnexion automatique** WebSocket avec backoff exponentiel
- **Validation** des adresses Solana (PublicKey)

## Architecture

```
src/
├── config.ts     — Configuration (.env), constantes (Program IDs)
├── database.ts   — Persistance JSON (tracked_wallets.json)
├── solana.ts     — WebSocket FluxRPC, détection swaps, getTransaction
├── telegram.ts   — Bot Telegraf, commandes, inline keyboards
└── index.ts      — Orchestration principale
```

## Prérequis

- Node.js 16+ (18+ recommandé)
- Clé API FluxRPC ([fluxrpc.com](https://fluxrpc.com))
- Bot Telegram (via [@BotFather](https://t.me/BotFather))

## Installation

```bash
git clone https://github.com/bahghost68-a11y/radar-tg-tracker.git
cd radar-tg-tracker
npm install
```

## Configuration

```bash
cp .env.example .env
```

Éditez `.env` :
```
TELEGRAM_BOT_TOKEN=votre-token-botfather
FLUXRPC_HTTP=https://eu.fluxrpc.com/votre-api-key
FLUXRPC_WS=wss://ws.eu.fluxrpc.com/votre-api-key
```

## Utilisation

```bash
# Build + lancement
npm run dev

# Ou séparément
npm run build
npm start
```

Puis sur Telegram :
1. Envoyez `/start` à votre bot
2. Ajoutez un wallet : `/add <adresse_solana> [label]`
3. Recevez les alertes d'achat avec boutons interactifs

## Commandes Telegram

| Commande | Description |
|---|---|
| `/start` | État du bot + bienvenue |
| `/add <adresse> [label]` | Ajouter un wallet à surveiller |
| `/remove <adresse>` | Retirer un wallet |
| `/list` | Wallets surveillés |
| `/help` | Aide |

## Alertes

Quand un wallet fait un achat (swap), vous recevez :

```
🚨 ACHAT DÉTECTÉ

👤 Wallet: ghost
   5idGj7LB...

🪙 Token: CwtfXM42dcu6n6Lh...
💰 Montant: 2.5000 SOL
📊 DEX: Raydium AMM
🔗 Voir TX | Voir Token

[🛑 Stopper ce wallet]  [🎯 Traquer le Dev]
```

## Variables d'environnement

| Variable | Description | Défaut |
|---|---|---|
| `TELEGRAM_BOT_TOKEN` | Token du bot Telegram | requis |
| `FLUXRPC_HTTP` | URL RPC HTTP FluxRPC (avec API key) | `https://eu.fluxrpc.com` |
| `FLUXRPC_WS` | URL WebSocket FluxRPC (avec API key) | `wss://ws.eu.fluxrpc.com` |
| `DATA_FILE` | Chemin du fichier de persistance | `tracked_wallets.json` |
| `RECONNECT_DELAY` | Délai reconnexion WS (ms) | `3000` |

## Déploiement Railway

1. Push sur GitHub
2. Railway → New Project → Deploy from GitHub → sélectionnez `radar-tg-tracker`
3. Ajoutez les variables d'environnement dans Railway
4. Le `Procfile` (worker) est inclus — pas besoin de port HTTP

## Stack

- **TypeScript** + Node.js
- **Telegraf** — API Telegram Bot (v4)
- **@solana/web3.js** — Validation PublicKey
- **WebSocket (ws)** — Connexion FluxRPC temps réel
- **dotenv** — Configuration
