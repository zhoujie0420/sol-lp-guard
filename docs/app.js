import {
  FALLBACK_SOLANA_POOLS,
  computeClmmPosition,
  simulatePayoffCurve,
  generateRebalancePlan,
} from "./clmm-engine.mjs";

const GECKOTERMINAL_URL = "https://api.geckoterminal.com/api/v2/networks/solana/trending_pools";
const SOLANA_RPC_URL = "https://api.mainnet-beta.solana.com";

let pools = structuredClone(FALLBACK_SOLANA_POOLS);
let selectedPoolId = pools[0].id;
let depositUsd = 10000;
let lowerPct = -15;
let upperPct = 25;
let shockPct = 0;
let feeTierBps = 25;

const canvas = document.getElementById("payoff-canvas");
const ctx = canvas.getContext("2d");

function fmtUsd(n) {
  if (!Number.isFinite(n)) return "$0";
  if (Math.abs(n) >= 1_000_000) return `$${(n / 1_000_000).toFixed(1)}M`;
  if (Math.abs(n) >= 1_000) return `$${Math.round(n).toLocaleString()}`;
  return `$${n.toFixed(2)}`;
}

function showToast(msg) {
  const el = document.getElementById("toast");
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => el.classList.remove("show"), 2300);
}

function populatePoolSelect() {
  const sel = document.getElementById("sel-pool");
  sel.innerHTML = pools
    .map((p) => `<option value="${p.id}" ${p.id === selectedPoolId ? "selected" : ""}>${p.pair} (${p.dex})</option>`)
    .join("");
}

function drawPayoffChart(curve, params) {
  const W = canvas.width;
  const H = canvas.height;
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = "#050911";
  ctx.fillRect(0, 0, W, H);

  const pad = { top: 24, right: 28, bottom: 38, left: 68 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;

  const minVal = Math.min(...curve.map((c) => Math.min(c.lpTotalValueUsd, c.hodlValueUsd))) * 0.94;
  const maxVal = Math.max(...curve.map((c) => Math.max(c.lpTotalValueUsd, c.hodlValueUsd))) * 1.05;
  const valSpan = Math.max(100, maxVal - minVal);

  const xAtShock = (s) => pad.left + ((s - -60) / 180) * plotW;
  const yAtVal = (v) => pad.top + plotH - ((v - minVal) / valSpan) * plotH;

  // Shaded Active Fee-Earning Range [lowerPct, upperPct]
  const rx1 = Math.max(pad.left, xAtShock(params.lowerPct));
  const rx2 = Math.min(pad.left + plotW, xAtShock(params.upperPct));
  if (rx2 > rx1) {
    ctx.fillStyle = "rgba(20, 241, 149, 0.09)";
    ctx.fillRect(rx1, pad.top, rx2 - rx1, plotH);
    ctx.strokeStyle = "rgba(20, 241, 149, 0.4)";
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(rx1, pad.top); ctx.lineTo(rx1, pad.top + plotH);
    ctx.moveTo(rx2, pad.top); ctx.lineTo(rx2, pad.top + plotH);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // Horizontal value grid
  ctx.strokeStyle = "rgba(141, 165, 196, 0.13)";
  ctx.lineWidth = 1;
  ctx.font = "11px Inter, sans-serif";
  ctx.fillStyle = "#8da5c4";
  ctx.textAlign = "right";
  for (let i = 0; i <= 4; i++) {
    const val = minVal + (valSpan / 4) * i;
    const y = yAtVal(val);
    ctx.beginPath();
    ctx.moveTo(pad.left, y);
    ctx.lineTo(W - pad.right, y);
    ctx.stroke();
    ctx.fillText(`$${Math.round(val).toLocaleString()}`, pad.left - 8, y + 4);
  }

  // X shock ticks
  ctx.textAlign = "center";
  for (let s = -60; s <= 120; s += 30) {
    const x = xAtShock(s);
    ctx.fillStyle = s === 0 ? "#14f195" : "#8da5c4";
    ctx.fillText(`${s > 0 ? "+" : ""}${s}%`, x, H - 12);
  }

  // Draw HODL curve
  ctx.save();
  ctx.strokeStyle = "#9945ff";
  ctx.lineWidth = 2.5;
  ctx.setLineDash([6, 5]);
  ctx.beginPath();
  curve.forEach((pt, idx) => {
    const x = xAtShock(pt.shockPct);
    const y = yAtVal(pt.hodlValueUsd);
    if (idx === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  });
  ctx.stroke();
  ctx.restore();

  // Draw CLMM Total Value curve
  ctx.save();
  ctx.strokeStyle = "#14f195";
  ctx.lineWidth = 3;
  ctx.shadowColor = "#14f195";
  ctx.shadowBlur = 8;
  ctx.beginPath();
  curve.forEach((pt, idx) => {
    const x = xAtShock(pt.shockPct);
    const y = yAtVal(pt.lpTotalValueUsd);
    if (idx === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  });
  ctx.stroke();
  ctx.restore();

  // Current Shock Crosshair Line
  const curX = xAtShock(params.shockPct);
  ctx.save();
  ctx.strokeStyle = "#f59e0b";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(curX, pad.top);
  ctx.lineTo(curX, pad.top + plotH);
  ctx.stroke();
  ctx.fillStyle = "#f59e0b";
  ctx.font = "bold 11px Inter, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText(`Shock ${params.shockPct > 0 ? "+" : ""}${params.shockPct}%`, curX, pad.top + 14);
  ctx.restore();
}

function render() {
  const pool = pools.find((p) => p.id === selectedPoolId) || pools[0];
  const params = {
    depositUsd,
    lowerPct,
    upperPct,
    shockPct,
    volume24hUsd: pool.volume24hUsd,
    tvlUsd: pool.tvlUsd,
    feeTierBps,
  };
  const evalRes = computeClmmPosition(params);
  const curve = simulatePayoffCurve(params);
  const plan = generateRebalancePlan(pool, evalRes);

  document.getElementById("lbl-low").textContent = `${lowerPct}%`;
  document.getElementById("lbl-high").textContent = `+${upperPct}%`;
  document.getElementById("lbl-shock").textContent = `${shockPct > 0 ? "+" : ""}${shockPct}%`;

  document.getElementById("kpi-fees").textContent = fmtUsd(evalRes.projectedFeesUsd);
  document.getElementById("kpi-apr").textContent = `${evalRes.estimatedAprPct}% APR · ${evalRes.capitalEfficiency}x efficiency`;
  document.getElementById("kpi-il").textContent = `${evalRes.impermanentLossUsd >= 0 ? "+" : "-"}$${Math.abs(Math.round(evalRes.impermanentLossUsd)).toLocaleString()}`;
  document.getElementById("kpi-il-pct").textContent = `${evalRes.impermanentLossPct}% vs HODL`;
  document.getElementById("kpi-net").textContent = `${evalRes.netVsHodlUsd >= 0 ? "+" : "-"}$${Math.abs(Math.round(evalRes.netVsHodlUsd)).toLocaleString()}`;
  document.getElementById("kpi-total").textContent = `LP: ${fmtUsd(evalRes.lpTotalValueUsd)} vs HODL: ${fmtUsd(evalRes.hodlValueUsd)}`;
  document.getElementById("kpi-risk").textContent = `${evalRes.outOfRangeRisk} / 100`;
  document.getElementById("kpi-status").textContent = `${evalRes.status} · ${evalRes.inRange ? "Active Band" : "Halted Fees"}`;

  const badge = document.getElementById("badge-status");
  badge.textContent = evalRes.status;
  badge.className = `status-badge ${evalRes.status}`;

  document.getElementById("action-list").innerHTML = plan.actions.map((a) => `<li>${a}</li>`).join("");
  document.getElementById("plan-pre").textContent = plan.markdown;

  document.getElementById("pools-mini-list").innerHTML = pools
    .slice(0, 6)
    .map(
      (p) => `
      <div class="pool-mini ${p.id === selectedPoolId ? "selected" : ""}" data-pool-id="${p.id}">
        <strong>${p.pair}</strong>
        <span>${p.dex} · 24h Vol ${fmtUsd(p.volume24hUsd)}</span>
      </div>`
    )
    .join("");

  document.querySelectorAll("[data-pool-id]").forEach((el) => {
    el.addEventListener("click", () => {
      selectedPoolId = el.getAttribute("data-pool-id");
      const nextPool = pools.find((x) => x.id === selectedPoolId);
      if (nextPool?.feeTierBps) feeTierBps = nextPool.feeTierBps;
      populatePoolSelect();
      render();
    });
  });

  drawPayoffChart(curve, params);
}

async function syncLiveSolanaAndCoinGecko() {
  try {
    const [gtRes, rpcEpoch, rpcFees] = await Promise.allSettled([
      fetch(GECKOTERMINAL_URL, { headers: { Accept: "application/json" } }),
      fetch(SOLANA_RPC_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getEpochInfo" }),
      }),
      fetch(SOLANA_RPC_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "getRecentPrioritizationFees" }),
      }),
    ]);

    if (gtRes.status === "fulfilled" && gtRes.value.ok) {
      const gtData = await gtRes.value.json();
      const livePools = (gtData?.data || []).slice(0, 6).map((row) => ({
        id: row.id,
        pair: row.attributes?.name || "SOL / USDC",
        dex: row.relationships?.dex?.data?.id || "Solana CLMM",
        spotPrice: Number(row.attributes?.base_token_price_usd) || 1,
        volume24hUsd: Math.max(500000, Number(row.attributes?.volume_usd?.h24) || 10000000),
        tvlUsd: Math.max(250000, Number(row.attributes?.reserve_in_usd) || 5000000),
        feeTierBps: 25,
        change24hPct: Number(row.attributes?.price_change_percentage?.h24) || 0,
      }));
      if (livePools.length >= 3) {
        pools = livePools;
        selectedPoolId = pools[0].id;
        populatePoolSelect();
        const gtPill = document.getElementById("gt-pill");
        gtPill.textContent = `CoinGecko Onchain: LIVE (${pools.length} Solana Pools)`;
        gtPill.className = "pill pill-live";
      }
    }

    if (rpcEpoch.status === "fulfilled" && rpcEpoch.value.ok) {
      const ep = await rpcEpoch.value.json();
      if (ep?.result?.epoch) {
        const pill = document.getElementById("rpc-pill");
        pill.textContent = `Solana Epoch ${ep.result.epoch} · Slot ${ep.result.absoluteSlot.toLocaleString()}`;
        pill.className = "pill pill-live";
      }
    }

    if (rpcFees.status === "fulfilled" && rpcFees.value.ok) {
      const feesJson = await rpcFees.value.json();
      const fees = Array.isArray(feesJson?.result) ? feesJson.result : [];
      if (fees.length > 0) {
        const medianFee = fees[Math.floor(fees.length / 2)].prioritizationFee || 0;
        document.getElementById("solana-prio-fee").textContent = `Solana Priority Fee: ${medianFee} µLamports`;
      }
    }
  } catch {
    // Graceful snapshot fallback
  } finally {
    render();
  }
}

window.__sollpDemo = (mode) => {
  if (mode === "stress") {
    lowerPct = -15; upperPct = 25; shockPct = 45;
  } else if (mode === "narrow") {
    lowerPct = -8; upperPct = 10; shockPct = 5;
  } else {
    lowerPct = -15; upperPct = 25; shockPct = 0;
  }
  document.getElementById("in-low").value = String(lowerPct);
  document.getElementById("in-high").value = String(upperPct);
  document.getElementById("in-shock").value = String(shockPct);
  render();
};

document.getElementById("sel-pool").addEventListener("change", (e) => {
  selectedPoolId = e.target.value;
  render();
});
document.getElementById("in-deposit").addEventListener("input", (e) => {
  depositUsd = Math.max(100, Number(e.target.value) || 10000);
  render();
});
document.getElementById("sel-fee").addEventListener("change", (e) => {
  feeTierBps = Number(e.target.value) || 25;
  render();
});
document.getElementById("in-low").addEventListener("input", (e) => {
  lowerPct = Number(e.target.value);
  render();
});
document.getElementById("in-high").addEventListener("input", (e) => {
  upperPct = Number(e.target.value);
  render();
});
document.getElementById("in-shock").addEventListener("input", (e) => {
  shockPct = Number(e.target.value);
  render();
});
document.querySelectorAll("[data-preset]").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll("[data-preset]").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    const p = btn.dataset.preset;
    if (p === "narrow") { lowerPct = -8; upperPct = 10; }
    else if (p === "wide") { lowerPct = -35; upperPct = 65; }
    else { lowerPct = -15; upperPct = 25; }
    document.getElementById("in-low").value = String(lowerPct);
    document.getElementById("in-high").value = String(upperPct);
    render();
  });
});
document.getElementById("btn-sync").addEventListener("click", syncLiveSolanaAndCoinGecko);
document.getElementById("btn-copy-plan").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(document.getElementById("plan-pre").textContent);
    showToast("📋 LP Risk Playbook copied!");
  } catch {
    showToast("📋 Playbook ready to copy.");
  }
});

populatePoolSelect();
render();
syncLiveSolanaAndCoinGecko();
