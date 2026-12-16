"use strict";

/* Bar chart over periods.
   mode "highlight": one series, the last (current) period in the accent colour;
   mode "compare":   previous year (muted) next to this period (accent). */
/* Link to the invoices behind one chart period: the Sales tab's invoice list on that date
   range (cut to `clip`, never past today), with its own finer breakdown and the filters in `extra`. */
function bucketHref(key, g, extra = {}, clip = null) {
  let from = periodStart(key, g), to = addDays(nextPeriodStart(key, g), -1);
  if (clip) { if (from < clip.from) from = clip.from; if (to > clip.to) to = clip.to; }
  if (to > TODAY) to = TODAY;
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(extra)) if (v && !["from", "to", "g", "isort"].includes(k)) q.set(k, v);
  q.set("from", from);
  q.set("to", to);
  q.set("list", "inv");
  return `#sales?${q}`;
}
function drawPeriodChart(host, { keys, g, values, prev = null, prevKeys = null, cur, mode = "highlight", label = "", height = 270, href = null, tipExtra = null }) {
  const n = keys.length;
  const W = Math.max(300, host.clientWidth), H = height;
  const m = { l: 56, r: 8, t: 24, b: 30 };
  const pw = W - m.l - m.r, ph = H - m.t - m.b;
  const all = [...values, ...(prev || [])];
  const hi = Math.max(...all, 0), lo = Math.min(...all, 0);
  const step = niceStep(Math.max(hi - lo, 1) / 4);
  const max = Math.ceil(hi / step) * step || step, min = Math.floor(lo / step) * step;
  const y = (v) => m.t + ((max - v) / (max - min)) * ph;
  const base = y(0), bw = pw / Math.max(n, 1);
  const pair = mode === "compare";
  const barW = Math.max(1, pair ? Math.min(28, bw * 0.38) : Math.min(64, bw * 0.6));
  const bar = (x, v, cls) => (v >= 0 ? barPath(x, barW, y(v), base, cls)
    : `<rect class="${cls}" x="${x}" y="${base}" width="${barW}" height="${y(v) - base}"/>`);
  let svg = "";
  for (let v = min; v <= max + step / 2; v += step) {
    if (v !== 0) svg += `<line class="gridline" x1="${m.l}" x2="${W - m.r}" y1="${y(v)}" y2="${y(v)}"/>`;
    svg += `<text class="axis-label" x="${m.l - 10}" y="${y(v) + 4}" text-anchor="end">${esc(v ? F.axis(v) : "0")}</text>`;
  }
  svg += `<line class="baseline" x1="${m.l}" x2="${W - m.r}" y1="${base}" y2="${base}"/>`;
  const every = Math.max(1, Math.ceil(n / Math.max(1, Math.floor(pw / 64))));
  const showValues = !pair && n <= 12;
  let lastYearShown = null;
  keys.forEach((k, i) => {
    const cx = m.l + bw * i + bw / 2;
    const now = mode === "highlight" && i === n - 1 ? " now" : "";
    if (pair) {
      if (prev) svg += bar(cx - barW - 1, prev[i], "bar");
      svg += bar(prev ? cx + 1 : cx - barW / 2, values[i], "bar now");
    } else svg += bar(cx - barW / 2, values[i], mode === "plain" ? "bar now" : `bar${now}`);
    if (showValues && values[i]) svg += `<text class="value-label${now}" x="${cx}" y="${values[i] >= 0 ? y(values[i]) - 8 : y(values[i]) + 14}" text-anchor="middle">${esc(F.axis(values[i]))}</text>`;
    if (i % every === 0) {
      // the year of a week is the year of its Monday (ISO week 1 can start in December)
      const yearOf = (key) => (g === "week" ? periodStart(key, g) : key).slice(0, 4);
      // shown on the first label of each year (labels may skip the bar where the year starts)
      const newYear = g !== "year" && yearOf(k) !== lastYearShown;
      lastYearShown = yearOf(k);
      const text = g === "year" ? k : `${newYear ? yearOf(k) + " " : ""}${periodLabel(k, g, true)}`;
      svg += `<text class="${g === "year" ? `year-label${now}` : "axis-label"}" x="${cx}" y="${H - 8}" text-anchor="middle">${esc(text)}</text>`;
    }
    const tipLines = [periodLabel(k, g), F.money(values[i], cur)];
    if (prev) {
      tipLines.push(`${t("sales.prevYear")}${prevKeys?.[i] ? ` (${periodLabel(prevKeys[i], g)})` : ""}: ${F.money(prev[i], cur)}`);
      if (prev[i]) tipLines.push(`${t("sales.col.change")}: ${F.signedPct((values[i] - prev[i]) / Math.abs(prev[i]))}`);
    }
    if (tipExtra) tipLines.push(...tipExtra(i));
    const link = href ? href(k) : null;
    if (link) tipLines.push(t("chart.click"));
    svg += `<rect class="band${link ? " link" : ""}" x="${m.l + bw * i}" y="${m.t}" width="${bw}" height="${ph}" data-tip="${esc(tipLines.join("\n"))}"${link ? ` data-href="${esc(link)}"` : ""}/>`;
  });
  host.innerHTML = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(label)}">${svg}</svg>`;
}

/* ---------- invoice chart over the last periods (customer and Ügyintéző pages) ---------- */

const FORMS = /^(kft\.?|zrt\.?|nyrt\.?|bt\.?|kkt\.?|e\.?v\.?|gmbh|ag|s\.?r\.?o\.?|s\.?r\.?l\.?|d\.?o\.?o\.?|b\.?v\.?|ltd\.?|inc\.?|és|and|-|&)$/i;

function initials(name) {
  const words = String(name || "?").split(/\s+/).filter((w) => w && !FORMS.test(w) && /\p{L}/u.test(w));
  return (words.slice(0, 2).map((w) => w.match(/\p{L}/u)[0]).join("") || "?").toUpperCase();
}

/* Customer sales chart: the last few periods, the current one highlighted. */
const CUST_GRANS = ["year", "half", "quarter", "month"];

const CUST_PERIODS = { year: 5, half: 8, quarter: 12, month: 24 };

/* Breakdown of the sales chart (customer and Ügyintéző page): from the link, else the last
   one chosen (remembered in this browser), else by month */
const custGran = () => (CUST_GRANS.includes(current.params.get("g")) ? current.params.get("g")
  : CUST_GRANS.includes(SETTINGS.chartGran) ? SETTINGS.chartGran : "month");

function granSwitch(active, grans) {
  return `<div class="seg" role="group" aria-label="${esc(t("sales.gran"))}">${grans.map((g) =>
    `<button type="button" data-gran="${g}" aria-pressed="${g === active}">${esc(t("gran." + g))}</button>`).join("")}</div>`;
}

/* The last few periods of these invoices in one currency, the current period highlighted. */
function drawInvoicePeriods(host, invoices, cur, extra = {}, all = false) {
  const g = custGran();
  const first = invoices.reduce((a, i) => (i.cur === cur && i.date && (!a || i.date < a) ? i.date : a), null) || TODAY;
  const keys = periodKeys(first, TODAY, g).slice(-CUST_PERIODS[g]);
  const sums = new Map();
  const mixes = new Map();
  for (const i of invoices) {
    if (!i.date || (!all && i.cur !== cur)) continue;
    const k = periodKey(i.date, g);
    addTo(sums, k, all ? hufVal(i) : val(i));
    mixAdd(mixes.get(k) || mixes.set(k, new Map()).get(k), i);
  }
  const extraLines = (k) => { const mix = mixes.get(k) || new Map(); return all ? (mixTip(mix) ? mixLines(mix) : [])
    : cur !== "HUF" && mix.get(cur) ? [`≈ ${F.money(mix.get(cur).h / 100, "HUF")}`] : []; };
  drawPeriodChart(host, { keys, g, values: keys.map((k) => (sums.get(k) || 0) / 100), cur, mode: "highlight", label: t("cust.revenueBy"),
    href: (k) => bucketHref(k, g, { cur, ...extra }), tipExtra: (i) => extraLines(keys[i]) });
}

/* Wire a year/half/quarter/month switch to a redraw function. */
function onGranSwitch(root, redraw) {
  root.querySelector(".seg[role=group]:not([data-param])")?.addEventListener("click", (e) => {
    const b = e.target.closest("button[data-gran]");
    if (!b) return;
    setParams({ g: b.dataset.gran });
    SETTINGS.chartGran = b.dataset.gran;   // the next customer opens the same way
    saveJson("settings", SETTINGS);
    b.parentElement.querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", x === b));
    redraw();
  });
}
