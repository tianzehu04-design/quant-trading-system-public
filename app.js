const state = {
  data: null,
};

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => Array.from(document.querySelectorAll(selector));

function fmtPct(value) {
  const number = Number(value || 0);
  return `${(number * 100).toFixed(2)}%`;
}

function fmtNum(value, digits = 2) {
  if (value === null || value === undefined || value === "") return "-";
  return Number(value).toFixed(digits);
}

function fmtMoney(value) {
  return `$${Number(value || 0).toLocaleString(undefined, { maximumFractionDigits: 0 })}`;
}

function fmtQuoteTime(value) {
  if (!value) return "Not checked";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function sourceLabel(value) {
  const labels = {
    yfinance_1m_prepost_delayed: "Provider 1m pre/post",
    yfinance_1m_regular_delayed: "Provider 1m regular",
    yfinance_daily_delayed: "Provider daily",
  };
  if (!value) return "Provider";
  return labels[value] || String(value).replaceAll("_", " ");
}

function chipClass(value) {
  return String(value || "unknown").toLowerCase().replace(/\s+/g, "-");
}

function liveLabel(status) {
  const labels = {
    in_range: "In range",
    below_range: "Below range",
    above_range: "Above range",
    no_buy: "No buy",
    blocked: "Blocked",
    unavailable: "No quote",
    review: "Review",
  };
  return labels[status] || "Not checked";
}

function strategyLabel(value) {
  const labels = {
    moving_average_crossover: "MA Crossover",
    adaptive: "Adaptive",
    mean_reversion: "Mean Reversion",
    multi_factor: "Multi-Factor",
    momentum: "Momentum",
    breakout: "Breakout",
  };
  return labels[value] || value || "-";
}

function strategyDescription(value) {
  const descriptions = {
    adaptive: "Adaptive picks the best walk-forward strategy separately for each ticker.",
    moving_average_crossover: "MA Crossover follows the 20-day vs 50-day trend.",
    momentum: "Momentum buys strong recent winners that are still above trend.",
    mean_reversion: "Mean Reversion looks for oversold pullbacks.",
    breakout: "Breakout looks for price pushing above recent resistance.",
    multi_factor: "Multi-Factor combines trend, momentum, MACD, RSI, and volume.",
  };
  return descriptions[value] || "Strategy rule set.";
}

function validationForTicker(ticker) {
  return (state.data.walkForward || []).find((row) => row.ticker === ticker) || {};
}

function buyingPower() {
  return Math.max(0, Number($("#buyingPower")?.value || 0));
}

function riskProfile() {
  return $("#riskProfile")?.value || "balanced";
}

function allocationModel() {
  const models = {
    conservative: {
      safe: 0.45,
      core: 0.40,
      bonds: 0.10,
      active: 0.05,
      maxTrade: 0.03,
      label: "Conservative",
    },
    balanced: {
      safe: 0.32,
      core: 0.48,
      bonds: 0.12,
      active: 0.08,
      maxTrade: 0.08,
      label: "Balanced",
    },
    aggressive: {
      safe: 0.20,
      core: 0.45,
      bonds: 0.05,
      active: 0.30,
      maxTrade: 0.12,
      label: "Aggressive paper",
    },
  };
  return models[riskProfile()] || models.balanced;
}

function actionForSignal(row) {
  const validation = validationForTicker(row.ticker);
  const signal = row.signal || "Hold";
  const blocked = row.event_blocked === true || row.passed_risk === false;
  const hasSize = Number(row.position_size || 0) > 0;
  const validationStatus = validation.validation_status || "unknown";

  if (signal === "Buy" && !blocked && hasSize && ["pass", "watch"].includes(validationStatus)) {
    const power = buyingPower();
    const model = allocationModel();
    const activeBudget = power * model.active;
    const maxTradeValue = power * model.maxTrade;
    const rawTradeValue = Math.min(activeBudget, maxTradeValue);
    const entry = Number(row.entry_high || row.entry_low || 0);
    const shares = entry > 0 ? Math.floor(rawTradeValue / entry) : 0;
    const tradeValue = shares * entry;
    const liveStatus = row.live_status;
    const liveText = liveStatus
      ? ` Live check: ${liveLabel(liveStatus)}${row.live_price ? ` at ${fmtNum(row.live_price)}` : ""}. ${row.live_message || ""}`
      : " Live check: not checked yet. Use Refresh Everything before entering.";
    return {
      type: "candidate",
      title: `Paper-buy candidate: ${row.ticker}`,
      badge: validationStatus === "pass" ? "Pass" : "Watch",
      body: shares > 0
        ? `Buy ${shares} shares/units only if price is between ${fmtNum(row.entry_low)} and ${fmtNum(row.entry_high)}. Estimated trade value: ${fmtMoney(tradeValue)}.`
        : `Buying power is too low for a full share/unit inside ${fmtNum(row.entry_low)}-${fmtNum(row.entry_high)}.`,
      sell: `Sell at ${fmtNum(row.stop_loss)} stop, take profit near ${fmtNum(row.take_profit)}, or exit if the signal changes to Sell/Blocked.`,
      detail: `Uses ${model.label} active-trading budget. Validation action: ${validation.recommended_action || "review manually"}.${liveText}`,
    };
  }

  if (signal !== "Buy") {
    return {
      type: "avoid",
      title: `Do not buy: ${row.ticker}`,
      badge: signal,
      body: `The current signal is ${signal}, not Buy.`,
      sell: "If you already hold it in a paper test, this is an exit/review signal.",
      detail: row.reason || "No active buy setup.",
    };
  }

  if (blocked) {
    return {
      type: "avoid",
      title: `Do not buy: ${row.ticker}`,
      badge: "Blocked",
      body: "A risk filter blocked this Buy signal, so the app sets size to zero.",
      sell: "If you already hold it in a paper test, review the stop and consider exiting if risk remains blocked.",
      detail: row.risk_notes || "Risk filter blocked the trade.",
    };
  }

  if (!["pass", "watch"].includes(validationStatus)) {
    return {
      type: "wait",
      title: `Wait: ${row.ticker}`,
      badge: validationStatus === "fail" ? "Fail" : "Review",
      body: "The technical signal says Buy, but validation is not strong enough.",
      sell: "No entry. Wait for validation to improve before paper trading.",
      detail: `Validation action: ${validation.recommended_action || "review manually"}.`,
    };
  }

  return {
    type: "wait",
    title: `Wait: ${row.ticker}`,
    badge: "No Size",
    body: "The setup did not receive a usable position size.",
    sell: "No entry.",
    detail: row.risk_notes || "Manual review required.",
  };
}

function renderAllocationPlan() {
  const power = buyingPower();
  const model = allocationModel();
  const buckets = [
    ["Safety cash", model.safe, "Keep available; do not trade."],
    ["Core ETFs", model.core, "Long-term broad ETFs such as VOO/VTI/VXUS."],
    ["Treasury/bond", model.bonds, "Short-term Treasury/bond or money-market style bucket."],
    ["Active trades", model.active, "Paper/aggressive signals from this app."],
  ];
  const container = $("#allocationPlan");
  container.innerHTML = buckets.map(([name, pct, note]) => `
    <div class="allocation-card">
      <span>${name}</span>
      <strong>${fmtMoney(power * pct)}</strong>
      <em>${Math.round(pct * 100)}% - ${note}</em>
    </div>
  `).join("");
}

function setBusy(text) {
  $("#busy").textContent = text;
}

async function request(path, options = {}, busyText = "Working") {
  const staticSnapshot = path.startsWith("/api/");
  setBusy(staticSnapshot ? "Loading public snapshot" : busyText);
  const buttons = $$("button");
  buttons.forEach((button) => { button.disabled = true; });
  try {
    const response = await fetch(staticSnapshot ? "data/state.json" : path, {
      cache: "no-store",
      ...(staticSnapshot ? {} : {
        headers: { "Content-Type": "application/json" },
        ...options,
      }),
    });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || "Request failed");
    state.data = payload;
    render();
    setBusy(staticSnapshot ? "Public snapshot" : "Ready");
  } catch (error) {
    setBusy(error.message);
  } finally {
    buttons.forEach((button) => { button.disabled = false; });
  }
}

function renderStrategySelect() {
  const select = $("#strategySelect");
  if (!select) return;
  if (select.children.length) return;
  for (const strategy of state.data.strategies || []) {
    const option = document.createElement("option");
    option.value = strategy;
    option.textContent = strategyLabel(strategy);
    select.appendChild(option);
  }
}

function renderMetrics() {
  const plan = state.data.recommendationPlan || {};
  const picks = plan.portfolio || [];
  $("#mode").textContent = state.data.mode || "research";
  $("#watchlistCount").textContent = String(plan.universeSize || (state.data.watchlist || []).length);
  $("#buyCount").textContent = String(plan.qualifiedCount || 0);
  $("#blockCount").textContent = String(plan.rejectedCount || 0);
  const top = picks[0];
  const topStrategy = $("#topStrategy");
  topStrategy.textContent = top ? `${top.ticker} / ${fmtNum(top.score, 0)}` : "-";
  topStrategy.classList.toggle("compact", Boolean(top));
}

function renderDataStatus() {
  const rows = state.data.dataFreshness || [];
  const okRows = rows.filter((row) => row.latest_date);
  const latestDates = [...new Set(okRows.map((row) => row.latest_date))].sort();
  const newest = latestDates[latestDates.length - 1] || "missing";
  const oldest = latestDates[0] || "missing";
  const missing = rows.filter((row) => row.status !== "ok").length;
  $("#dataStatus").textContent = `${okRows.length}/${rows.length} tickers loaded. Latest bar: ${newest}. Oldest loaded date among tickers: ${oldest}. Missing/errors: ${missing}.`;
}

function renderSignals() {
  const grid = $("#signalGrid");
  grid.innerHTML = "";
  const picks = state.data.recommendationPlan?.portfolio || [];
  if (!picks.length) {
    grid.innerHTML = `
      <article class="signal-card">
        <div class="ticker">No Qualified Investment Candidate</div>
        <div class="reason">Nothing currently passes every filter: Buy signal, risk checks, low event risk, pass/watch validation, and acceptable provider quote. Wait, refresh later, or run full revalidation outside the normal fast refresh.</div>
      </article>
    `;
    return;
  }
  for (const row of picks) {
    const tradeBudget = Number(row.target_dollars || buyingPower() * Number(row.target_weight || 0));
    const entry = Number(row.entry_high || row.entry_low || 0);
    const units = Number(row.estimated_shares || (entry > 0 ? tradeBudget / entry : 0));
    const tradeValue = tradeBudget;
    const card = document.createElement("article");
    card.className = "signal-card recommended";
    card.innerHTML = `
      <div class="card-head">
        <div>
          <div class="ticker">${row.ticker}</div>
          <span class="chip buy">Qualified</span>
        </div>
        <span class="chip low">Score ${fmtNum(row.score, 0)}</span>
      </div>
      <div class="card-grid">
        <div class="datum"><span>Entry</span><strong>${fmtNum(row.entry_low)} - ${fmtNum(row.entry_high)}</strong></div>
        <div class="datum"><span>Confidence</span><strong>${fmtNum(row.confidence, 1)}</strong></div>
        <div class="datum"><span>Stop</span><strong>${fmtNum(row.stop_loss)}</strong></div>
        <div class="datum"><span>Target</span><strong>${fmtNum(row.take_profit)}</strong></div>
        <div class="datum"><span>Allocation</span><strong>${fmtMoney(tradeValue)} / ${fmtNum(units, 3)}</strong></div>
        <div class="datum"><span>R/R</span><strong>${fmtNum(row.risk_reward_ratio, 2)}</strong></div>
        <div class="datum"><span>Strategy</span><strong>${strategyLabel(row.strategy)}</strong></div>
        <div class="datum"><span>Latest Price</span><strong>${fmtNum(row.last_price || row.live_price)}</strong></div>
        <div class="datum"><span>60D Return</span><strong>${fmtPct(row.return_60d)}</strong></div>
      </div>
      <div class="reason">${row.reason || ""}</div>
      <div class="reason">${(row.exit_rules || []).join(" ")}</div>
    `;
    grid.appendChild(card);
  }
}

function renderActionPlan() {
  const plan = $("#actionPlan");
  const recommendation = state.data.recommendationPlan || {};
  const picks = recommendation.portfolio || [];

  $("#actionSummary").textContent = picks.length
    ? `${picks.length} qualified pick${picks.length === 1 ? "" : "s"}`
    : "No qualified pick";
  plan.innerHTML = "";

  const method = document.createElement("div");
  method.className = "action-empty info";
  method.innerHTML = `
    <strong>How picks are selected</strong>
    <span>${recommendation.method || "The model filters and ranks all tickers before showing candidates."}</span>
  `;
  plan.appendChild(method);

  if (!picks.length) {
    const empty = document.createElement("div");
    empty.className = "action-empty";
    empty.innerHTML = `
      <strong>Hold cash for now.</strong>
      <span>All 19 tickers were filtered out by signal, risk, validation, event risk, or live-entry checks. Suggested active portfolio: 0%. Keep funds in cash/core buckets until a ticker passes every filter.</span>
    `;
    plan.appendChild(empty);
    return;
  }

  const totalActive = picks.reduce((sum, item) => sum + Number(item.target_weight || 0), 0);
  const summary = document.createElement("article");
  summary.className = "action-card candidate";
  summary.innerHTML = `
    <div class="card-head">
      <h3>Suggested Portfolio</h3>
      <span class="chip buy">${fmtPct(totalActive)} active</span>
    </div>
    <p>Use up to ${fmtPct(totalActive)} of buying power across these qualified research positions. Keep the rest in cash/core buckets.</p>
    <p class="reason">${recommendation.warning || ""}</p>
  `;
  plan.appendChild(summary);

  for (const item of picks) {
    const budget = Number(item.target_dollars || buyingPower() * Number(item.target_weight || 0));
    const entry = Number(item.entry_high || item.entry_low || 0);
    const units = Number(item.estimated_shares || (entry > 0 ? budget / entry : 0));
    const card = document.createElement("article");
    card.className = "action-card candidate";
    card.innerHTML = `
      <div class="card-head">
        <h3>${item.ticker}</h3>
        <span class="chip buy">Score ${fmtNum(item.score, 0)}</span>
      </div>
      <p>Allocate up to ${fmtMoney(budget)} (${fmtNum(units, 3)} shares/units estimated) only if broker price is inside ${fmtNum(item.entry_low)}-${fmtNum(item.entry_high)}.</p>
      <p><strong>Exit:</strong> stop near ${fmtNum(item.stop_loss)}, take profit near ${fmtNum(item.take_profit)}, or exit/review when a refreshed signal stops passing all filters.</p>
      <p class="reason">${item.reason || ""} Latest screened price ${fmtNum(item.last_price)}.</p>
    `;
    plan.appendChild(card);
  }
}

function renderComparison() {
  if (!$("#comparisonPath") || !$("#comparisonRows")) return;
  $("#comparisonPath").textContent = state.data.paths?.comparison || "";
  const body = $("#comparisonRows");
  body.innerHTML = "";
  for (const row of state.data.comparison || []) {
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td>${row.strategy}</td>
      <td>${row.ticker}</td>
      <td>${fmtPct(row.total_return)}</td>
      <td>${fmtPct(row.average_monthly_return)}</td>
      <td>${fmtPct(row.months_over_target_pct)}</td>
      <td>${fmtNum(row.sharpe_ratio, 2)}</td>
      <td>${fmtPct(row.max_drawdown)}</td>
    `;
    body.appendChild(tr);
  }
}

function renderWalkForward() {
  if (!$("#walkPath") || !$("#walkRows")) return;
  $("#walkPath").textContent = state.data.paths?.walk_forward || "";
  const body = $("#walkRows");
  body.innerHTML = "";
  for (const row of state.data.walkForward || []) {
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td>${row.ticker}</td>
      <td>${fmtNum(row.folds, 0)}</td>
      <td>${row.best_strategy || "-"}</td>
      <td>${fmtPct(row.average_test_return)}</td>
      <td>${fmtNum(row.average_test_sharpe, 2)}</td>
      <td>${fmtPct(row.worst_test_drawdown)}</td>
      <td>${fmtPct(row.positive_fold_pct)}</td>
      <td><span class="chip ${chipClass(row.validation_status)}">${row.validation_status || "-"}</span></td>
      <td>${row.recommended_action || "-"}</td>
    `;
    body.appendChild(tr);
  }
}

function renderPortfolio() {
  if (!$("#portfolioPath") || !$("#portfolioRows")) return;
  $("#portfolioPath").textContent = state.data.paths?.portfolio || "";
  const body = $("#portfolioRows");
  body.innerHTML = "";
  for (const row of state.data.portfolio || []) {
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td>${fmtPct(row.total_return)}</td>
      <td>${fmtPct(row.average_monthly_return)}</td>
      <td>${fmtNum(row.sharpe_ratio, 2)}</td>
      <td>${fmtPct(row.max_drawdown)}</td>
      <td>${fmtPct(row.max_portfolio_exposure)}</td>
      <td>${fmtNum(row.average_open_positions, 1)}</td>
      <td>${fmtNum(row.number_of_trades, 0)}</td>
      <td>${fmtPct(row.strategy_vs_benchmark)}</td>
    `;
    body.appendChild(tr);
  }
}

function renderRisk() {
  if (!$("#riskPath") || !$("#riskGrid")) return;
  $("#riskPath").textContent = state.data.paths?.event_risk || "";
  const grid = $("#riskGrid");
  grid.innerHTML = "";
  for (const row of state.data.eventRisk || []) {
    const card = document.createElement("article");
    const risk = row.risk_level || "unknown";
    card.className = "risk-card";
    card.innerHTML = `
      <div class="card-head">
        <div class="ticker">${row.ticker}</div>
        <span class="chip ${row.blocked ? "blocked" : chipClass(risk)}">${row.blocked ? "Blocked" : risk}</span>
      </div>
      <div class="card-grid">
        <div class="datum"><span>Earnings</span><strong>${row.earnings_date || "-"}</strong></div>
        <div class="datum"><span>Days</span><strong>${row.days_to_earnings ?? "-"}</strong></div>
        <div class="datum"><span>Headlines</span><strong>${row.headline_count ?? 0}</strong></div>
        <div class="datum"><span>Flagged</span><strong>${row.flagged_headline_count ?? 0}</strong></div>
      </div>
      <div class="reason">${row.reasons || ""}</div>
    `;
    grid.appendChild(card);
  }
}

function render() {
  renderStrategySelect();
  renderMetrics();
  renderDataStatus();
  renderAllocationPlan();
  renderActionPlan();
  renderSignals();
  renderComparison();
  renderWalkForward();
  renderPortfolio();
  renderRisk();
}

function bindEvents() {
  $$(".nav-item").forEach((button) => {
    button.addEventListener("click", () => {
      $$(".nav-item").forEach((item) => item.classList.remove("active"));
      $$(".view").forEach((view) => view.classList.remove("active"));
      button.classList.add("active");
      $(`#${button.dataset.view}`).classList.add("active");
    });
  });
  $("#refreshEverything").addEventListener("click", () => {
    request("/api/refresh-everything", {
      method: "POST",
      body: JSON.stringify({ buyingPower: buyingPower() }),
    }, "Loading snapshot");
  });
  $("#liveCheck").addEventListener("click", () => {
    request("/api/live-check", { method: "POST" }, "Loading snapshot");
  });
  $("#buyingPower").addEventListener("input", render);
  $("#riskProfile").addEventListener("change", render);
  $("#strategySelect")?.addEventListener("change", render);
}

bindEvents();
request("/api/state");
