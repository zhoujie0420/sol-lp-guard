# 🛡️ SolLP Guard — Solana CLMM IL Backtester & Risk Terminal

**Superteam Earn × CoinGecko Long Tail Hackathon — Track: `Trading & Financial Markets`**
- **Live Terminal**: https://zhoujie0420.github.io/sol-lp-guard/

## What It Does
Providing concentrated liquidity (CLMM) on **Orca Whirlpools**, **Raydium CLMM**, or **Meteora DLMM** amplifies fee APR—but tight ranges can rapidly suffer impermanent loss (IL) and stop earning fees once spot leaves your band. **SolLP Guard** pairs **CoinGecko Onchain GeckoTerminal Solana Pool data**, **CoinGecko Market Price feeds**, and **Solana Mainnet RPC telemetry** with an exact CLMM payoff & IL backtest engine:

1. **Live CoinGecko Onchain + Solana Integration**:
   - Fetches trending Solana DEX pools from **CoinGecko Onchain GeckoTerminal** (`api.geckoterminal.com/api/v2/networks/solana/trending_pools`) + **CoinGecko v3** prices + **Solana Mainnet RPC** (`getEpochInfo` & `getRecentPrioritizationFees`), with resilient snapshot fallback.
2. **Exact CLMM Payoff & Impermanent Loss Engine (`src/clmm-engine.mjs`)**:
   - Calculates exact concentrated reserve split, HODL benchmark, IL ($ & %), capital efficiency multiplier (`1x`–`25x`), 30-day fee APR, and Out-of-Range Risk Score (`0–100`).
3. **Interactive Payoff & Rebalance Terminal (`docs/`)**:
   - Drag range bounds (`-60%` to `+120%` price shock slider, `Narrow` / `Balanced` / `Wide` presets) to inspect live **CLMM Net PnL vs. HODL** across the `-60%..+120%` Canvas payoff curve and export a Markdown LP Risk Playbook.

## Run Locally & Test
```bash
npm test
npx serve docs
```

## License
MIT
