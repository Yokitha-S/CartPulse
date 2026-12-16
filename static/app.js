/* CartPulse frontend — vanilla JS, wired to /api/* */
"use strict";

const $ = (id) => document.getElementById(id);
const api = async (path, { signal } = {}) => {
  const r = await fetch(path, { signal });
  if (!r.ok) {
    const body = await r.json().catch(() => ({}));
    const err = new Error(body.detail || `Request failed (${r.status})`);
    err.status = r.status;
    throw err;
  }
  return r.json();
};
const fmt = (n) => n.toLocaleString("en-US");

/* ---------------- notices ---------------- */
function renderNotice(el, msg, onRetry = null) {
  el.innerHTML = "";
  if (!msg) {
    el.hidden = true;
    return;
  }
  const span = document.createElement("span");
  span.textContent = msg;
  el.appendChild(span);

  if (typeof onRetry === "function") {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "btn-retry";
    btn.textContent = "Retry";
    btn.addEventListener("click", onRetry);
    el.appendChild(btn);
  }
  el.hidden = false;
}

function notify(msg, onRetry = null) {
  renderNotice($("notice"), msg, onRetry);
}

/* ---------------- live stats ---------------- */
async function loadStats() {
  try {
    const h = await api("/api/health");
    $("stat-users").textContent = fmt(h.users);
    $("stat-items").textContent = fmt(h.items);
    $("stat-interactions").textContent = fmt(h.interactions);
    $("stat-ndcg").textContent = h.ndcg_at_10.toFixed(3);
  } catch { /* stats are decorative; fail silently */ }
}

/* ---------------- reusable product card ---------------- */
const THUMB_THEMES = [
  { bg: "linear-gradient(135deg, #f0fdfa 0%, #ccfbf1 100%)", fg: "#0f766e" },
  { bg: "linear-gradient(135deg, #eff6ff 0%, #dbeafe 100%)", fg: "#1d4ed8" },
  { bg: "linear-gradient(135deg, #fef3c7 0%, #fde68a 100%)", fg: "#b45309" },
  { bg: "linear-gradient(135deg, #f1f5f9 0%, #e2e8f0 100%)", fg: "#334155" },
  { bg: "linear-gradient(135deg, #ecfdf5 0%, #d1fae5 100%)", fg: "#047857" },
];

function thumbTheme(code) {
  let h = 0;
  const s = String(code || "");
  for (let i = 0; i < s.length; i += 1) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return THUMB_THEMES[h % THUMB_THEMES.length];
}

function productInitials(name) {
  const words = String(name || "")
    .replace(/[^a-zA-Z0-9\s]/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length >= 2) return (words[0][0] + words[1][0]).toUpperCase();
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return "PR";
}

function createProductCard(item, opts = {}) {
  const {
    maxScore = 1,
    scoreValue = item.score,
    scoreLabel = "Match score",
    isTop = false,
    onFindSimilar = exploreSimilarProduct,
  } = opts;

  const theme = thumbTheme(item.stock_code);
  const initials = productInitials(item.name);
  const hasScore = typeof scoreValue === "number" && Number.isFinite(scoreValue);
  const pct = hasScore ? Math.max(4, Math.min(100, (scoreValue / (maxScore || 1e-9)) * 100)) : 0;

  const card = document.createElement("article");
  card.className = `product-card${isTop ? " is-top" : ""}`;

  card.innerHTML = `
    <div class="product-thumb" style="--thumb-bg:${theme.bg};--thumb-fg:${theme.fg}">
      <div class="product-thumb-pattern" aria-hidden="true"></div>
      ${item.rank != null ? `<span class="rank-badge">#${item.rank}</span>` : ""}
      <div class="product-thumb-icon" aria-hidden="true">
        <span class="product-thumb-initials">${esc(initials)}</span>
      </div>
    </div>
    <div class="product-body">
      <div class="product-code">SKU ${esc(item.stock_code)}</div>
      <h4 class="product-name">${esc(item.name || "Unnamed product")}</h4>
      ${
        hasScore
          ? `<div class="product-score-wrap">
              <div class="product-score-row">
                <span>${esc(scoreLabel)}</span>
                <span class="product-score-val">${scoreValue.toFixed(3)}</span>
              </div>
              <div class="meter"><span style="width:${pct.toFixed(1)}%"></span></div>
            </div>`
          : ""
      }
      <div class="product-actions">
        <button type="button" class="btn-find-similar" aria-label="Find similar products to ${esc(item.name || item.stock_code)}">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <circle cx="11" cy="11" r="8" /><path d="m21 21-4.3-4.3" />
          </svg>
          Find Similar
        </button>
      </div>
    </div>
  `;

  card.querySelector(".btn-find-similar").addEventListener("click", () => {
    onFindSimilar({ stock_code: item.stock_code, name: item.name });
  });

  return card;
}

function exploreSimilarProduct(item) {
  pickProduct(item);
  const target = $("discover");
  if (target) target.scrollIntoView({ behavior: "smooth", block: "start" });
}

/* ---------------- shopper chips ---------------- */
async function loadChips() {
  const box = $("customer-chips");
  box.innerHTML = '<span class="chip skeleton">Loading shoppers…</span>';
  try {
    const { customers } = await api("/api/customers/sample?n=8");
    box.innerHTML = "";
    customers.forEach((c) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "chip";
      b.setAttribute("role", "option");
      b.dataset.customerId = String(c.customer_id);
      b.innerHTML = `#${c.customer_id} <span class="chip-n">· ${c.n_products} items</span>`;
      b.addEventListener("click", () => {
        box.querySelectorAll(".chip").forEach((x) => x.removeAttribute("aria-selected"));
        b.setAttribute("aria-selected", "true");
        $("cust-input").value = String(c.customer_id);
        setFieldError(null);
        runCustomer(c.customer_id);
      });
      box.appendChild(b);
    });
  } catch {
    box.innerHTML = "";
    const msg = document.createElement("span");
    msg.className = "chip skeleton";
    msg.textContent = "Couldn\u2019t load sample shoppers";
    const retry = document.createElement("button");
    retry.type = "button";
    retry.className = "btn-retry";
    retry.textContent = "Retry";
    retry.addEventListener("click", loadChips);
    box.append(msg, retry);
  }
}

/* ---------------- validation & recommend flow ---------------- */
function setFieldError(msg) {
  const input = $("cust-input");
  const err = $("idform-error");
  if (!msg) {
    input.removeAttribute("aria-invalid");
    err.textContent = "";
    err.hidden = true;
    return;
  }
  input.setAttribute("aria-invalid", "true");
  err.textContent = msg;
  err.hidden = false;
}

function showDashboardSkeleton() {
  $("dashboard-empty").hidden = true;
  $("workbench").hidden = false;
  $("workbench").setAttribute("aria-busy", "true");
  $("receipt-cust").textContent = "LOADING…";
  $("history-meta").textContent = "Fetching history…";
  $("rec-meta").textContent = "Scoring catalog…";
  $("receipt-lines").innerHTML = Array.from({ length: 5 }, () => '<li class="skeleton-row"></li>').join("");
  $("tags").innerHTML = Array.from({ length: 4 }, () => '<div class="skeleton-card"></div>').join("");
}

let activeCustomerLoaded = false;
let customerAbort = null;
let customerReqId = 0;
let inFlightCustomerId = null;

async function runCustomer(id) {
  const idStr = String(id).trim();
  if (inFlightCustomerId === idStr) return;

  if (customerAbort) customerAbort.abort();
  customerAbort = new AbortController();
  const reqId = ++customerReqId;
  inFlightCustomerId = idStr;

  notify(null);
  const btn = $("recommend-btn");
  btn.disabled = true;
  btn.textContent = "Loading…";
  showDashboardSkeleton();

  try {
    const [hist, recs] = await Promise.all([
      api(`/api/customer/${encodeURIComponent(idStr)}/history?n=12`, { signal: customerAbort.signal }),
      api(`/api/recommend/${encodeURIComponent(idStr)}?n=8`, { signal: customerAbort.signal }),
    ]);
    if (reqId !== customerReqId) return;
    activeCustomerLoaded = true;
    renderHistory(hist);
    renderRecommendations(recs);
    updateSimilarNavButtons();
    $("workbench").hidden = false;
    $("dashboard-empty").hidden = true;
  } catch (e) {
    if (e.name === "AbortError" || reqId !== customerReqId) return;
    const retryFn = e.status === 404 ? null : () => runCustomer(idStr);
    notify(e.message, retryFn);
    if (!activeCustomerLoaded) {
      $("workbench").hidden = true;
      $("dashboard-empty").hidden = false;
      $("receipt-lines").innerHTML = "";
      $("tags").innerHTML = "";
    }
  } finally {
    if (reqId === customerReqId) {
      inFlightCustomerId = null;
      $("workbench").removeAttribute("aria-busy");
      btn.disabled = false;
      btn.textContent = "Get Recommendations";
    }
  }
}

function renderHistory(h) {
  $("receipt-cust").textContent = `CUSTOMER #${h.customer_id}`;
  $("history-meta").textContent = `Showing ${h.history.length} of ${h.n_products_total} products`;
  const list = $("receipt-lines");
  list.innerHTML = "";

  if (!h.history.length) {
    list.innerHTML = '<li class="panel-empty">No purchase history available for this shopper.</li>';
    return;
  }

  h.history.forEach((x) => {
    const li = document.createElement("li");
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "history-item-btn";
    btn.innerHTML = `
      <span class="history-item-main">
        <span class="history-item-name">${esc(x.name)}</span>
        <span class="history-item-meta">
          <span class="mono">SKU ${esc(x.stock_code)}</span>
          <span>· Find similar</span>
        </span>
      </span>
      <span class="history-item-right">
        <span class="weight-pill" title="Confidence weight">${x.weight}</span>
        <svg class="history-arrow" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M5 12h14" /><path d="m12 5 7 7-7 7" />
        </svg>
      </span>
    `;
    btn.addEventListener("click", () => exploreSimilarProduct({ stock_code: x.stock_code, name: x.name }));
    li.appendChild(btn);
    list.appendChild(li);
  });
}

function renderRecommendations(r) {
  const container = $("tags");
  container.innerHTML = "";
  const items = r.recommendations || [];
  $("rec-meta").textContent = `Top ${items.length} products · ${r.model || "Hybrid"}`;

  if (!items.length) {
    container.innerHTML = '<div class="panel-empty">No recommendations returned for this shopper.</div>';
    return;
  }

  const max = Math.max(...items.map((x) => x.score), 1e-9);
  items.forEach((x, idx) => {
    container.appendChild(
      createProductCard(x, {
        maxScore: max,
        scoreValue: x.score,
        scoreLabel: "Hybrid score",
        isTop: idx === 0,
      })
    );
  });
}

/* ---------------- product discovery & similar items (Stage 3 + Stage 5) ---------------- */
let searchTimer;
let currentAnchor = null;
const similarHistory = [];
let searchAbort = null;
let searchReqId = 0;
let similarAbort = null;
let similarReqId = 0;

function notifyDiscovery(msg, onRetry = null) {
  renderNotice($("discovery-notice"), msg, onRetry);
}

function syncSearchInputs(value) {
  if ($("prod-search").value !== value) $("prod-search").value = value;
  const hs = $("header-search");
  if (hs && hs.value !== value) hs.value = value;
  $("clear-search").hidden = !value.trim();
}

function updateCategoryPills(query) {
  const normalized = query.trim().toLowerCase();
  document.querySelectorAll("[data-category-query]").forEach((el) => {
    const isMatch = normalized && el.dataset.categoryQuery.toLowerCase() === normalized;
    if (el.tagName === "BUTTON") {
      el.setAttribute("aria-pressed", String(Boolean(isMatch)));
    }
  });
}

function updateDiscoveryEmptyState() {
  const hasSearch = !$("search-results-section").hidden;
  const hasSimilar = !$("similar-panel").hidden;
  $("discovery-empty").hidden = hasSearch || hasSimilar;
}

function clearProductSearch() {
  clearTimeout(searchTimer);
  syncSearchInputs("");
  updateCategoryPills("");
  notifyDiscovery(null);
  $("search-results").innerHTML = "";
  $("search-results-section").hidden = true;
  updateDiscoveryEmptyState();
}

async function runProductSearch(rawQuery, { scroll = false } = {}) {
  const q = rawQuery.trim();
  syncSearchInputs(rawQuery);
  updateCategoryPills(q);
  notifyDiscovery(null);

  if (q.length < 2) {
    if (searchAbort) searchAbort.abort();
    $("search-results").innerHTML = "";
    $("search-results-section").hidden = true;
    updateDiscoveryEmptyState();
    return;
  }

  if (scroll) {
    $("discover").scrollIntoView({ behavior: "smooth", block: "start" });
  }

  if (searchAbort) searchAbort.abort();
  searchAbort = new AbortController();
  const reqId = ++searchReqId;

  $("discovery-empty").hidden = true;
  $("search-results-section").hidden = false;
  $("search-results").setAttribute("aria-busy", "true");
  $("search-results-meta").textContent = `Searching for "${q}"…`;
  $("search-results").innerHTML = Array.from({ length: 4 }, () => '<div class="skeleton-card"></div>').join("");

  try {
    const { results = [] } = await api(
      `/api/products/search?q=${encodeURIComponent(q)}&n=8`,
      { signal: searchAbort.signal }
    );
    if (reqId !== searchReqId) return;
    const grid = $("search-results");
    grid.innerHTML = "";
    if (!results.length) {
      $("search-results-meta").textContent = `0 results for "${q}"`;
      grid.innerHTML = `<div class="panel-empty">No products matched "${esc(q)}". Try another keyword like lantern, heart, cake, or bag.</div>`;
    } else {
      $("search-results-meta").textContent = `Showing ${results.length} matching product${results.length === 1 ? "" : "s"} for "${q}"`;
      results.forEach((p) => {
        grid.appendChild(
          createProductCard(p, {
            scoreValue: null,
            onFindSimilar: (item) => pickProduct(item, { pushHistory: true }),
          })
        );
      });
    }
  } catch (e) {
    if (e.name === "AbortError" || reqId !== searchReqId) return;
    $("search-results").innerHTML = "";
    $("search-results-section").hidden = true;
    notifyDiscovery(e.message, () => runProductSearch(rawQuery));
    updateDiscoveryEmptyState();
  } finally {
    if (reqId === searchReqId) {
      $("search-results").removeAttribute("aria-busy");
    }
  }
}

function onSearchInput(sourceEl) {
  clearTimeout(searchTimer);
  const val = sourceEl.value;
  syncSearchInputs(val);
  updateCategoryPills(val);
  if (val.trim().length < 2) {
    $("search-results").innerHTML = "";
    $("search-results-section").hidden = true;
    notifyDiscovery(null);
    updateDiscoveryEmptyState();
    return;
  }
  searchTimer = setTimeout(() => {
    runProductSearch(val);
  }, 250);
}

function updateSimilarNavButtons() {
  $("similar-back").hidden = similarHistory.length === 0;
  $("similar-to-recs").hidden = !activeCustomerLoaded;
}

async function pickProduct(p, { pushHistory = true } = {}) {
  notifyDiscovery(null);
  if (pushHistory && currentAnchor && currentAnchor.stock_code !== p.stock_code) {
    similarHistory.push(currentAnchor);
  }
  currentAnchor = { stock_code: p.stock_code, name: p.name || "" };

  if (similarAbort) similarAbort.abort();
  similarAbort = new AbortController();
  const reqId = ++similarReqId;

  $("discovery-empty").hidden = true;
  $("similar-panel").hidden = false;
  $("anchor-name").textContent = p.name || "Loading…";
  $("anchor-code").textContent = `SKU ${p.stock_code}`;
  updateSimilarNavButtons();

  const list = $("similar-list");
  list.setAttribute("aria-busy", "true");
  list.innerHTML = Array.from({ length: 4 }, () => '<div class="skeleton-card"></div>').join("");

  try {
    const s = await api(
      `/api/similar/${encodeURIComponent(p.stock_code)}?n=8`,
      { signal: similarAbort.signal }
    );
    if (reqId !== similarReqId) return;
    currentAnchor = { stock_code: s.stock_code, name: s.name };
    $("anchor-name").textContent = s.name;
    $("anchor-code").textContent = `SKU ${s.stock_code}`;
    list.innerHTML = "";

    const items = s.similar || [];
    if (!items.length) {
      list.innerHTML = '<div class="panel-empty">No similar products found in the ALS latent space.</div>';
      return;
    }

    const max = Math.max(...items.map((x) => x.similarity), 1e-9);
    items.forEach((x, idx) => {
      list.appendChild(
        createProductCard(x, {
          maxScore: max,
          scoreValue: x.similarity,
          scoreLabel: "ALS similarity",
          isTop: idx === 0,
          onFindSimilar: (item) => pickProduct(item, { pushHistory: true }),
        })
      );
    });
  } catch (e) {
    if (e.name === "AbortError" || reqId !== similarReqId) return;
    list.innerHTML = "";
    $("similar-panel").hidden = true;
    notifyDiscovery(e.message, () => pickProduct(p, { pushHistory: false }));
    updateDiscoveryEmptyState();
  } finally {
    if (reqId === similarReqId) {
      list.removeAttribute("aria-busy");
    }
  }
}

/* ---------------- analytics & benchmark (Stage 4) ---------------- */
const METRIC_SPECS = [
  { key: "precision@k", label: "Precision@10", desc: "Share of top-10 recs purchased", fmt: (v) => v.toFixed(4) },
  { key: "recall@k", label: "Recall@10", desc: "Share of future purchases captured", fmt: (v) => v.toFixed(4) },
  { key: "ndcg@k", label: "NDCG@10", desc: "Position-weighted ranking quality", fmt: (v) => v.toFixed(4) },
  { key: "hit_rate@k", label: "Hit Rate@10", desc: "Users with ≥1 relevant rec", fmt: (v) => `${(v * 100).toFixed(1)}%` },
  { key: "map@k", label: "MAP@10", desc: "Mean Average Precision @10", fmt: (v) => v.toFixed(4) },
  { key: "catalog_coverage", label: "Catalog Coverage", desc: "Share of catalog recommended", fmt: (v) => `${(v * 100).toFixed(1)}%` },
];

const MODEL_SPECS = [
  { key: "popularity", label: "Popularity", role: "baseline", color: "#94a3b8" },
  { key: "item_knn", label: "Item-KNN", role: "model", color: "#0f766e" },
  { key: "als", label: "ALS (scratch)", role: "model", color: "#0f766e" },
  { key: "hybrid", label: "Hybrid", role: "hybrid", color: "#d97706" },
];

function numOrNull(v) {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

function computePctLift(target, baseline) {
  if (target == null || baseline == null || baseline <= 0) return null;
  return ((target - baseline) / baseline) * 100;
}

function formatLiftText(lift, baselineLabel = "Popularity") {
  if (lift == null) return `Baseline ${baselineLabel} unavailable or zero`;
  const sign = lift >= 0 ? "+" : "";
  return `${sign}${lift.toFixed(1)}% vs. ${baselineLabel}`;
}

function buildMetricSvg(spec, rows, maxVal) {
  const width = 320;
  const rowH = 30;
  const height = rows.length * rowH + 6;
  const labelW = 92;
  const valW = 54;
  const trackX = labelW + 4;
  const trackW = width - trackX - valW - 8;

  const bars = rows
    .map((r, i) => {
      const y = i * rowH + 4;
      const hasVal = r.v != null;
      const barW = hasVal && maxVal > 0 ? Math.max(3, (r.v / maxVal) * trackW) : 0;
      const valText = hasVal ? spec.fmt(r.v) : "N/A";
      const weight = r.key === "hybrid" || r.isBest ? "600" : "500";
      const labelFill = r.key === "hybrid" ? "#b45309" : "#0f172a";
      return `
        <g>
          <title>${esc(r.label)}: ${esc(valText)}</title>
          <text x="0" y="${y + 15}" font-family="Inter, sans-serif" font-size="11.5" font-weight="${weight}" fill="${labelFill}">${esc(r.label)}</text>
          <rect x="${trackX}" y="${y + 5}" width="${trackW}" height="12" rx="6" fill="#f1f5f9"></rect>
          ${barW > 0 ? `<rect x="${trackX}" y="${y + 5}" width="${barW.toFixed(1)}" height="12" rx="6" fill="${r.color}"></rect>` : ""}
          <text x="${width}" y="${y + 15}" text-anchor="end" font-family="IBM Plex Mono, monospace" font-size="11" font-weight="${weight}" fill="#0f172a">${esc(valText)}</text>
        </g>`;
    })
    .join("");

  const summaryDesc = rows.map((r) => `${r.label}: ${r.v != null ? spec.fmt(r.v) : "N/A"}`).join(", ");
  return `<svg class="bench-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(spec.label)} model comparison">
    <title>${esc(spec.label)}</title>
    <desc>${esc(summaryDesc)}</desc>
    ${bars}
  </svg>`;
}

function renderAnalyticsInsights(m) {
  const container = $("analytics-insights");
  const pop = m.popularity || {};
  const hyb = m.hybrid || {};

  const ndcgHyb = numOrNull(hyb["ndcg@k"]);
  const ndcgPop = numOrNull(pop["ndcg@k"]);
  const hrHyb = numOrNull(hyb["hit_rate@k"]);
  const hrPop = numOrNull(pop["hit_rate@k"]);
  const covHyb = numOrNull(hyb["catalog_coverage"]);
  const covPop = numOrNull(pop["catalog_coverage"]);

  const covLeader = MODEL_SPECS
    .map((ms) => ({ label: ms.label, v: numOrNull(m[ms.key]?.["catalog_coverage"]) }))
    .filter((x) => x.v != null)
    .sort((a, b) => b.v - a.v)[0];

  const cards = [
    {
      label: "Hybrid NDCG@10",
      value: ndcgHyb != null ? ndcgHyb.toFixed(4) : "—",
      detail: formatLiftText(computePctLift(ndcgHyb, ndcgPop)),
    },
    {
      label: "Hybrid Hit Rate@10",
      value: hrHyb != null ? `${(hrHyb * 100).toFixed(1)}%` : "—",
      detail: formatLiftText(computePctLift(hrHyb, hrPop)),
    },
    {
      label: "Hybrid Catalog Coverage",
      value: covHyb != null ? `${(covHyb * 100).toFixed(1)}%` : "—",
      detail: covLeader
        ? `Highest coverage: ${covLeader.label} (${(covLeader.v * 100).toFixed(1)}%)`
        : formatLiftText(computePctLift(covHyb, covPop)),
    },
  ];

  container.innerHTML = cards
    .map(
      (c) => `
      <div class="insight-card">
        <span class="insight-label">${esc(c.label)}</span>
        <span class="insight-value">${esc(c.value)}</span>
        <span class="insight-detail">${esc(c.detail)}</span>
      </div>`
    )
    .join("");
  container.hidden = false;
}

async function loadBench() {
  const grid = $("bench-grid");
  const errEl = $("analytics-error");
  const insightsEl = $("analytics-insights");
  renderNotice(errEl, null);
  grid.setAttribute("aria-busy", "true");
  grid.innerHTML = Array.from({ length: 3 }, () => '<div class="skeleton-card"></div>').join("");

  try {
    const m = await api("/api/metrics");
    const hasModels = m && MODEL_SPECS.some((ms) => m[ms.key] && typeof m[ms.key] === "object");

    if (!hasModels) {
      grid.innerHTML = '<div class="panel-empty">No evaluation metrics available from the backend.</div>';
      insightsEl.hidden = true;
      return;
    }

    const testUsers = numOrNull(m.hybrid?.n_test_users ?? m.popularity?.n_test_users);
    if (testUsers != null) {
      $("analytics-sub").textContent = `Temporal 30-day holdout across ${fmt(testUsers)} test users. All six ranking and catalog-diversity metrics from /api/metrics.`;
    }

    renderAnalyticsInsights(m);
    grid.innerHTML = "";

    METRIC_SPECS.forEach((spec) => {
      const rows = MODEL_SPECS.map((ms) => ({
        ...ms,
        v: numOrNull(m[ms.key]?.[spec.key]),
        isBest: false,
      }));
      const validRows = rows.filter((r) => r.v != null);
      const maxVal = validRows.length ? Math.max(...validRows.map((r) => r.v), 0) : 0;
      const bestRow = validRows.length
        ? validRows.reduce((a, b) => (b.v > a.v ? b : a))
        : null;
      if (bestRow && bestRow.v > 0) bestRow.isBest = true;

      const card = document.createElement("article");
      card.className = "bench-card";
      card.innerHTML = `
        <div class="bench-card-head">
          <div>
            <h3>${esc(spec.label)}</h3>
            <p class="bench-desc">${esc(spec.desc)}</p>
          </div>
          ${bestRow ? `<span class="best-pill">Top: ${esc(bestRow.label)}</span>` : ""}
        </div>
        ${buildMetricSvg(spec, rows, maxVal)}
      `;
      grid.appendChild(card);
    });
  } catch (e) {
    grid.innerHTML = "";
    insightsEl.hidden = true;
    renderNotice(errEl, e.message || "Unable to load evaluation metrics.", loadBench);
  } finally {
    grid.removeAttribute("aria-busy");
  }
}

/* ---------------- utils & init ---------------- */
function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

$("cust-input").addEventListener("input", () => {
  setFieldError(null);
});
$("idform").addEventListener("submit", (e) => {
  e.preventDefault();
  const v = $("cust-input").value.trim();
  if (!v) {
    setFieldError("Please enter a numeric Customer ID (e.g. 17850).");
    $("cust-input").focus();
    return;
  }
  if (!/^\d+$/.test(v)) {
    setFieldError("Customer ID must contain digits only.");
    $("cust-input").focus();
    return;
  }
  setFieldError(null);
  $("customer-chips").querySelectorAll(".chip").forEach((x) => x.removeAttribute("aria-selected"));
  runCustomer(v);
});
$("reshuffle").addEventListener("click", loadChips);

/* ---------------- Stage 3: search & similar-nav listeners ---------------- */
$("prod-search").addEventListener("input", () => onSearchInput($("prod-search")));
$("prod-search").addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    e.preventDefault();
    clearProductSearch();
  }
});
$("search-form").addEventListener("submit", (e) => {
  e.preventDefault();
  clearTimeout(searchTimer);
  runProductSearch($("prod-search").value);
});
$("clear-search").addEventListener("click", () => {
  clearProductSearch();
  $("prod-search").focus();
});
$("clear-results-btn").addEventListener("click", () => {
  clearProductSearch();
  $("prod-search").focus();
});

const headerSearch = $("header-search");
if (headerSearch) {
  headerSearch.addEventListener("input", () => onSearchInput(headerSearch));
  headerSearch.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      clearTimeout(searchTimer);
      runProductSearch(headerSearch.value, { scroll: true });
    } else if (e.key === "Escape") {
      e.preventDefault();
      clearProductSearch();
      headerSearch.blur();
    }
  });
}

document.querySelectorAll("[data-category-query]").forEach((el) => {
  el.addEventListener("click", (e) => {
    e.preventDefault();
    clearTimeout(searchTimer);
    runProductSearch(el.dataset.categoryQuery, { scroll: true });
  });
});

$("similar-back").addEventListener("click", () => {
  const prev = similarHistory.pop();
  if (prev) pickProduct(prev, { pushHistory: false });
});
$("similar-to-recs").addEventListener("click", () => {
  $("recommendations").scrollIntoView({ behavior: "smooth", block: "start" });
});
$("similar-close").addEventListener("click", () => {
  similarHistory.length = 0;
  currentAnchor = null;
  $("similar-panel").hidden = true;
  $("similar-list").innerHTML = "";
  updateDiscoveryEmptyState();
});

/* ---------------- Stage 1: mobile nav toggle ---------------- */
const navToggle = $("nav-toggle");
const navLinks = $("nav-links");
if (navToggle && navLinks) {
  navToggle.addEventListener("click", () => {
    const isOpen = navLinks.classList.toggle("open");
    navToggle.setAttribute("aria-expanded", String(isOpen));
  });
  navLinks.querySelectorAll("a").forEach((link) => {
    link.addEventListener("click", () => {
      navLinks.classList.remove("open");
      navToggle.setAttribute("aria-expanded", "false");
    });
  });
}

loadStats();
loadChips();
loadBench();
