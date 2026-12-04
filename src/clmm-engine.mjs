/**
 * SolLP Guard — Deterministic Solana CLMM (Whirlpool / Raydium CLMM)
 * Impermanent Loss, Fee Yield, and Rebalance Risk Engine.
 * Zero external dependencies; runs identically in Node.js tests and browser UI.
 */

export const FALLBACK_SOLANA_POOLS = [
  {
    id: "sol-usdc-orca",
    pair: "SOL / USDC",
    dex: "Orca Whirlpools",
    baseSymbol: "SOL",
    quoteSymbol: "USDC",
    spotPrice: 228.5,
    volume24hUsd: 194500000,
    tvlUsd: 82400000,
    feeTierBps: 4,
    change24hPct: 5.4,
  },
  {
    id: "jup-sol-ray",
    pair: "JUP / SOL",
    dex: "Raydium CLMM",
    baseSymbol: "JUP",
    quoteSymbol: "SOL",
    spotPrice: 0.0054,
    volume24hUsd: 43200000,
    tvlUsd: 19800000,
    feeTierBps: 25,
    change24hPct: 9.8,
  },
  {
    id: "ray-usdc-ray",
    pair: "RAY / USDC",
    dex: "Raydium CLMM",
    baseSymbol: "RAY",
    quoteSymbol: "USDC",
    spotPrice: 5.18,
    volume24hUsd: 31800000,
    tvlUsd: 26500000,
    feeTierBps: 25,
    change24hPct: 7.2,
  },
  {
    id: "pyth-usdc-meteora",
    pair: "PYTH / USDC",
    dex: "Meteora DLMM",
    baseSymbol: "PYTH",
    quoteSymbol: "USDC",
    spotPrice: 0.44,
    volume24hUsd: 22900000,
    tvlUsd: 14100000,
    feeTierBps: 20,
    change24hPct: 11.1,
  },
  {
    id: "kmno-sol-orca",
    pair: "KMNO / SOL",
    dex: "Orca Whirlpools",
    baseSymbol: "KMNO",
    quoteSymbol: "SOL",
    spotPrice: 0.00062,
    volume24hUsd: 14600000,
    tvlUsd: 7800000,
    feeTierBps: 30,
    change24hPct: 14.3,
  },
  {
    id: "bonk-sol-ray",
    pair: "BONK / SOL",
    dex: "Raydium CLMM",
    baseSymbol: "BONK",
    quoteSymbol: "SOL",
    spotPrice: 0.00000019,
    volume24hUsd: 38400000,
    tvlUsd: 16200000,
    feeTierBps: 25,
    change24hPct: 6.5,
  },
];

/**
 * Computes concentrated liquidity capital efficiency multiplier vs full-range Uniswap v2.
 */
export function computeCapitalEfficiency(lowerPct = -15, upperPct = 25) {
  const lowFactor = Math.max(0.05, 1 + Number(lowerPct) / 100);
  const highFactor = Math.max(lowFactor + 0.02, 1 + Number(upperPct) / 100);
  const ratioSqrt = Math.sqrt(lowFactor / highFactor);
  const denom = Math.max(0.04, 1 - ratioSqrt);
  return +Math.min(25, 1 / denom).toFixed(2);
}

/**
 * Evaluates a concentrated liquidity position at a given price shock %.
 */
export function computeClmmPosition(params = {}) {
  const depositUsd = Math.max(100, Number(params.depositUsd) || 10000);
  const lowerPct = Math.max(-85, Math.min(-2, Number(params.lowerPct) ?? -15));
  const upperPct = Math.max(5, Math.min(300, Number(params.upperPct) ?? 25));
  const shockPct = Math.max(-80, Math.min(250, Number(params.shockPct) ?? 0));
  const volume24hUsd = Math.max(0, Number(params.volume24hUsd) || 50000000);
  const tvlUsd = Math.max(10000, Number(params.tvlUsd) || 25000000);
  const feeTierBps = Math.max(1, Number(params.feeTierBps) || 25);
  const horizonDays = Math.max(1, Number(params.horizonDays) || 30);

  const p0 = 1.0;
  const pLow = Math.max(0.05, 1 + lowerPct / 100);
  const pHigh = Math.max(pLow + 0.05, 1 + upperPct / 100);
  const p1 = Math.max(0.02, 1 + shockPct / 100);

  // Virtual Uniswap v3 / CLMM liquidity L calibrated to depositUsd at entry price p0 = 1.0
  const sqrtP0 = Math.sqrt(p0);
  const sqrtLow = Math.sqrt(pLow);
  const sqrtHigh = Math.sqrt(pHigh);

  const unitV0 = (sqrtP0 - sqrtLow) + p0 * (1 / sqrtP0 - 1 / sqrtHigh);
  const L = unitV0 > 0 ? depositUsd / unitV0 : depositUsd;

  // Entry base/quote asset split for HODL benchmark
  const entryBaseUnits = L * (1 / sqrtP0 - 1 / sqrtHigh);
  const entryQuoteUsd = L * (sqrtP0 - sqrtLow);
  const hodlValueUsd = +(entryBaseUnits * p1 + entryQuoteUsd).toFixed(2);

  // Exact CLMM token reserves at shocked price p1
  const clampedSqrtP1 = Math.min(sqrtHigh, Math.max(sqrtLow, Math.sqrt(p1)));
  const curBaseUnits = L * (1 / clampedSqrtP1 - 1 / sqrtHigh);
  const curQuoteUsd = L * (clampedSqrtP1 - sqrtLow);
  const lpPrincipalUsd = +(curBaseUnits * p1 + curQuoteUsd).toFixed(2);

  const inRange = p1 >= pLow && p1 <= pHigh;
  const impermanentLossUsd = +(lpPrincipalUsd - hodlValueUsd).toFixed(2);
  const impermanentLossPct = hodlValueUsd > 0 ? +((impermanentLossUsd / hodlValueUsd) * 100).toFixed(2) : 0;

  const capitalEfficiency = computeCapitalEfficiency(lowerPct, upperPct);

  // Projected fee yield scales with pool turnover * feeTier * concentrated efficiency, attenuated when out of range
  const poolDailyFeeRate = (volume24hUsd / tvlUsd) * (feeTierBps / 10000);
  const activeTimeShare = inRange
    ? 1.0
    : Math.max(0.18, 1 - Math.abs(shockPct) / 100);
  const effectiveMultiplier = Math.min(8, 1 + (capitalEfficiency - 1) * 0.42);
  const projectedFeesUsd = +(depositUsd * poolDailyFeeRate * horizonDays * effectiveMultiplier * activeTimeShare).toFixed(2);
  const estimatedAprPct = +((projectedFeesUsd / depositUsd) * (365 / horizonDays) * 100).toFixed(1);

  const lpTotalValueUsd = +(lpPrincipalUsd + projectedFeesUsd).toFixed(2);
  const netVsHodlUsd = +(lpTotalValueUsd - hodlValueUsd).toFixed(2);
  const netPnlPct = +(((lpTotalValueUsd - depositUsd) / depositUsd) * 100).toFixed(2);

  // Out-of-range risk score (0 = comfortable margin, 100 = already outside or razor-thin range)
  const distToLow = Math.max(0, (p1 - pLow) / p1);
  const distToHigh = Math.max(0, (pHigh - p1) / p1);
  const minMargin = Math.min(distToLow, distToHigh);
  const outOfRangeRisk = !inRange
    ? 100
    : Math.min(96, Math.max(8, Math.round((1 - Math.min(1, minMargin / 0.25)) * 100)));

  return {
    depositUsd,
    lowerPct,
    upperPct,
    shockPct,
    inRange,
    capitalEfficiency,
    hodlValueUsd,
    lpPrincipalUsd,
    projectedFeesUsd,
    lpTotalValueUsd,
    impermanentLossUsd,
    impermanentLossPct,
    netVsHodlUsd,
    netPnlPct,
    estimatedAprPct,
    outOfRangeRisk,
    status: !inRange ? "OUT_OF_RANGE" : outOfRangeRisk >= 70 ? "EDGE_WARNING" : "EARNING_FEES",
  };
}

/**
 * Generates an 19-point payoff curve across price shocks [-60%, +120%].
 */
export function simulatePayoffCurve(params = {}) {
  const points = [];
  for (let shock = -60; shock <= 120; shock += 10) {
    const res = computeClmmPosition({ ...params, shockPct: shock });
    points.push({
      shockPct: shock,
      lpTotalValueUsd: res.lpTotalValueUsd,
      hodlValueUsd: res.hodlValueUsd,
      netVsHodlUsd: res.netVsHodlUsd,
      inRange: res.inRange,
    });
  }
  return points;
}

/**
 * Produces actionable rebalance rules & Markdown Risk Playbook.
 */
export function generateRebalancePlan(pool, evalRes) {
  const pair = pool?.pair || "SOL / USDC";
  const spot = Number(pool?.spotPrice) || 100;
  const lowPrice = +(spot * (1 + evalRes.lowerPct / 100)).toPrecision(4);
  const highPrice = +(spot * (1 + evalRes.upperPct / 100)).toPrecision(4);

  const actions = [
    evalRes.inRange
      ? `Position ACTIVE in [${lowPrice}, ${highPrice}] earning ~${evalRes.estimatedAprPct}% annualized fee APR (${evalRes.capitalEfficiency}x capital efficiency).`
      : `OUT OF RANGE at ${evalRes.shockPct >= 0 ? "+" : ""}${evalRes.shockPct}% shock — swap fees halted! Recenter band around new spot immediately.`,
    `Downside Rebalance Trigger: Set alert at ${evalRes.lowerPct + 3}% move; if breached, widen lower bound by -10% to limit single-sided quote drift.`,
    evalRes.netVsHodlUsd >= 0
      ? `Projected 30d Fees ($${evalRes.projectedFeesUsd.toLocaleString()}) outweigh IL ($${Math.abs(evalRes.impermanentLossUsd).toLocaleString()}), net +$${evalRes.netVsHodlUsd.toLocaleString()} vs HODL.`
      : `Fee Deficit Warning: IL ($${Math.abs(evalRes.impermanentLossUsd).toLocaleString()}) exceeds 30d projected fees ($${evalRes.projectedFeesUsd.toLocaleString()}) by $${Math.abs(evalRes.netVsHodlUsd).toLocaleString()}. Widen range or hedge 25% delta.`,
  ];

  const markdown = [
    `# SolLP Guard — Solana CLMM Risk & Backtest Brief (${pair})`,
    `- **DEX / Pool**: ${pool?.dex || "Orca/Raydium"} (${pair})`,
    `- **Deposit Capital**: $${evalRes.depositUsd.toLocaleString()} | **Band**: ${evalRes.lowerPct}% to +${evalRes.upperPct}% (${evalRes.capitalEfficiency}x efficiency)`,
    `- **Simulated Shock**: ${evalRes.shockPct >= 0 ? "+" : ""}${evalRes.shockPct}% | **Status**: ${evalRes.status}`,
    `- **30d Projected Fees**: $${evalRes.projectedFeesUsd.toLocaleString()} (${evalRes.estimatedAprPct}% APR)`,
    `- **Impermanent Loss vs HODL**: $${evalRes.impermanentLossUsd.toLocaleString()} (${evalRes.impermanentLossPct}%)`,
    `- **LP Total Value**: $${evalRes.lpTotalValueUsd.toLocaleString()} vs **HODL**: $${evalRes.hodlValueUsd.toLocaleString()}`,
    ``,
    `## Actionable Rebalance Protocol`,
    ...actions.map((a, i) => `${i + 1}. ${a}`),
  ].join("\n");

  return { actions, markdown, lowPrice, highPrice };
}
