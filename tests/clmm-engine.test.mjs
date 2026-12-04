import test from "node:test";
import assert from "node:assert/strict";
import {
  FALLBACK_SOLANA_POOLS,
  computeCapitalEfficiency,
  computeClmmPosition,
  simulatePayoffCurve,
  generateRebalancePlan,
} from "../src/clmm-engine.mjs";

test("computeCapitalEfficiency rewards tighter price ranges cleanly", () => {
  const narrow = computeCapitalEfficiency(-8, 10);
  const wide = computeCapitalEfficiency(-35, 65);
  assert.ok(narrow > wide * 2, `Expected narrow (${narrow}) > 2 * wide (${wide})`);
});

test("computeClmmPosition has near-zero IL at 0% shock and grows negative IL on big move", () => {
  const pool = FALLBACK_SOLANA_POOLS[0];
  const zeroShock = computeClmmPosition({
    depositUsd: 10000,
    lowerPct: -15,
    upperPct: 25,
    shockPct: 0,
    volume24hUsd: pool.volume24hUsd,
    tvlUsd: pool.tvlUsd,
    feeTierBps: pool.feeTierBps,
  });
  assert.equal(zeroShock.inRange, true);
  assert.equal(Math.round(zeroShock.impermanentLossUsd), 0);
  assert.ok(zeroShock.projectedFeesUsd > 0);
  assert.ok(zeroShock.netVsHodlUsd > 0);

  const bigRally = computeClmmPosition({
    depositUsd: 10000,
    lowerPct: -15,
    upperPct: 25,
    shockPct: 60,
    volume24hUsd: pool.volume24hUsd,
    tvlUsd: pool.tvlUsd,
    feeTierBps: pool.feeTierBps,
  });
  assert.equal(bigRally.inRange, false);
  assert.equal(bigRally.status, "OUT_OF_RANGE");
  assert.equal(bigRally.outOfRangeRisk, 100);
  assert.ok(bigRally.impermanentLossUsd < 0);
});

test("simulatePayoffCurve produces 19 deterministic steps from -60% to +120%", () => {
  const curve = simulatePayoffCurve({ depositUsd: 5000, lowerPct: -20, upperPct: 30 });
  assert.equal(curve.length, 19);
  assert.equal(curve[0].shockPct, -60);
  assert.equal(curve[18].shockPct, 120);
  assert.equal(curve[6].shockPct, 0);
  assert.equal(curve[6].inRange, true);
});

test("generateRebalancePlan outputs actionable rules and structured Markdown brief", () => {
  const pool = FALLBACK_SOLANA_POOLS[1];
  const evalRes = computeClmmPosition({
    depositUsd: 10000,
    lowerPct: -12,
    upperPct: 18,
    shockPct: 35,
    volume24hUsd: pool.volume24hUsd,
    tvlUsd: pool.tvlUsd,
    feeTierBps: pool.feeTierBps,
  });
  const plan = generateRebalancePlan(pool, evalRes);
  assert.equal(plan.actions.length, 3);
  assert.match(plan.markdown, /SolLP Guard — Solana CLMM Risk & Backtest Brief/);
  assert.match(plan.markdown, /OUT_OF_RANGE/);
});
