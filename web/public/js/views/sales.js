"use strict";

/* ---------- sales view ---------- */

const BREAKDOWNS = ["customer", "manager", "region", "industry", "country", "clerk"];

/* The sales tab shows the period picked in the top bar, unless custom dates are
   set here. Comparison: the period right before it, like everywhere else. */
function salesRange(p) {
  if (p.get("from") || p.get("to")) {
    const from = p.get("from") || S.firstDate || TODAY, to = p.get("to") || TODAY;
    return { from, to, ...prevRange(from, to), custom: true };
  }
  return { from: P.from, to: P.to, prevFrom: P.prevFrom, prevTo: P.prevTo, custom: false };
}

function breakdownKey(by, i) {
  const c = i.c;
  if (by === "manager") return [pmKey(c), pmName(pmKey(c)), pmKey(c) === NONE ? null : `#customers?pm=${encodeURIComponent(pmKey(c))}`];
  if (by === "region") return [c.regionLabel || "", c.regionLabel || t("none"), null];
  if (by === "industry") return [c.industryLabel || "", c.industryLabel || t("none"), null];
  if (by === "country") return [c.country || "", c.country ? `${F.country(c.country)} (${c.country})` : t("none"), null];
  if (by === "clerk") return [i.clerk || "", i.clerk || t("none"), null];
  return [c.id, c.name || c.id, customerHref(c.id)];
}

/* Button group: one choice of a URL parameter. */
const pills = (param, options, active, cls = "") =>
  `<div class="seg seg-lg ${cls}" role="group" data-param="${param}">${options.map(([v, l]) =>
    `<button type="button" data-value="${esc(v)}" aria-pressed="${v === active}">${esc(l)}</button>`).join("")}</div>`;

function renderSales(main) {
  if (!S.hasInvoices) {
    main.innerHTML = `<section class="card"><div class="empty-state">${esc(t("sales.noInvoices"))}</div></section>`;
    return;
  }
  const p = current.params;
  const currencies = currencyOrder();
  const pms = [...S.managers.keys()].filter((k) => k !== NONE).sort((a, b) => a.localeCompare(b, F.loc));
  const sortedSet = (key) => [...new Set(S.customers.map((c) => c[key]).filter(Boolean))].sort((a, b) => a.localeCompare(b, F.loc));
  const countries = [...new Set(S.customers.map((c) => c.country).filter(Boolean))].sort();
  const range0 = salesRange(p);
  const rangeChip = (r) => `<span class="chip"><b>${esc(t("sales.ctl.range"))}</b>${esc(r.custom ? t("range.custom") : P.short)}</span>
    <span class="muted range-dates">${esc(`${F.date(r.from)} – ${F.date(r.to)}`)}</span>
    ${r.custom ? `<button type="button" class="link-btn" data-act="clear-dates">${esc(t("sales.backToPeriod", { p: P.short }))}</button>`
      : `<span class="muted">${esc(t("sales.periodHint"))}</span>`}`;

  main.innerHTML = `<div class="sales-view" style="display:contents">
    <div class="cur-host"></div>
    <section class="card sales-controls">
      <div class="ctl-row">
        <span class="range-info">${rangeChip(range0)}</span>
        <span class="ctl-dates">${fDate("from", "f.fromDate")}${fDate("to", "f.toDate")}</span>
        ${p.get("cust") ? `<span class="chip cust-chip"><b>${esc(t("sales.custFilter"))}</b>${esc(S.byId.get(p.get("cust"))?.name || p.get("cust"))}
          <button type="button" class="link-btn" data-act="clear-cust" aria-label="${esc(t("f.reset"))}">✕</button></span>` : ""}
      </div>
      <div class="ctl-row">
        <span class="ctl-label">${esc(t("sales.gran"))}</span>
        ${pills("g", GRANS.map((g) => [g, t("gran." + g)]), p.get("g") || autoGran(range0.from, range0.to))}
      </div>
      <div class="filters">
        ${fSearch("q", "f.searchSales")}
        ${fSelect("pm", "f.allManagers", [...pms.map((k) => [k, k]), ...(S.managers.has(NONE) ? [[NONE, t("none")]] : [])])}
        ${fSelect("region", "f.allRegions", sortedSet("regionLabel").map((r) => [r, r]))}
        ${fSelect("industry", "f.allIndustries", sortedSet("industryLabel").map((i) => [i, i]))}
        ${fSelect("country", "f.allCountries", countries.map((c) => [c, `${c} – ${F.country(c)}`]))}
        <span class="spacer"></span>
        <button type="button" class="secondary" data-act="reset">${esc(t("f.reset"))}</button>
        ${can("export") ? `<button type="button" data-act="export">${esc(t("f.export"))}</button>` : ""}
      </div>
    </section>
    <div class="results sales-results"></div>
  </div>`;
  const view = main.firstElementChild, host = $(".results", view), controls = $(".sales-controls", view);
  let state = {};
  const draw = () => {
    // Redrawing replaces the results; keep the reader where they are (e.g. at the
    // breakdown buttons). The results area never shrinks while on this tab, so a
    // shorter table (e.g. "Ország") can't pull the page up under the mouse.
    const y = window.scrollY;
    const tallest = Math.max(parseFloat(host.dataset.tallest || 0), host.scrollHeight);
    host.dataset.tallest = tallest;
    host.style.minHeight = `${tallest}px`;
    state = drawSales(host, currencies);
    window.scrollTo(0, y);
    // reflect the effective choices (defaults, custom dates) on the controls
    $(".range-info", controls).innerHTML = rangeChip(state.range);
    controls.querySelectorAll('.seg[data-param="g"] button').forEach((b) => b.setAttribute("aria-pressed", b.dataset.value === state.g));
  };
  const set = (updates) => { setParams(updates); tablePage["sales-by"] = 0; tablePage["sales-invoices"] = 0; draw(); };

  // buttons: range, breakdown, amount, currency, "by"
  view.addEventListener("click", (e) => {
    const btn = e.target.closest(".seg[data-param] button, .cur-switch[data-param] button");
    if (btn) {
      const group = btn.closest("[data-param]"), param = group.dataset.param, value = btn.dataset.value;
      set({ [param]: param === "list" && value === "by" ? "" : value });   // the breakdown is the default: no ?list=by
      group.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", b === btn));
      return;
    }
    const act = e.target.closest("[data-act]")?.dataset.act;
    if (act === "clear-cust") {
      e.target.closest(".cust-chip")?.remove();
      set({ cust: "" });
    } else if (act === "export-inv") {
      exportCsv(`szamlak_${state.range.from}_${state.range.to}_${state.cur}`, layoutColumns("sales-invoices", state.invColumns), state.invRows);
    } else if (act === "clear-dates") {
      controls.querySelectorAll('input[data-param="from"], input[data-param="to"]').forEach((i) => { i.value = ""; });
      set({ from: "", to: "", g: "" });
    } else if (act === "reset") {
      for (const k of [...current.params.keys()]) setParams({ [k]: "" });
      route();
    } else if (act === "export") {
      exportCsv(`ertekesites_${state.g}_${state.cur}`, [
        { label: t("sales.col.period"), value: (r) => periodLabel(r.key, state.g) },
        { label: t("sales.col.from"), value: (r) => periodStart(r.key, state.g) },
        { label: `${t("sales.col.amount")} (${state.curLabel})`, value: (r) => r.v / 100 },
        ...(state.sum ? ["HUF", "EUR"].map((c) => ({ label: c, value: (r) => (r.mix.get(c)?.v || 0) / 100 })) : []),
        { label: `${t("sales.prevYear")} (${state.curLabel})`, value: (r) => r.prev / 100 },
        { label: t("sales.col.count"), value: (r) => r.n },
        { label: t("sales.col.credits"), value: (r) => r.credits },
      ], state.periods);
    }
  });
  // search, dropdowns, custom dates
  let timer;
  controls.addEventListener("input", (e) => {
    const el = e.target;
    if (!el.dataset.param) return;
    clearTimeout(timer);
    timer = setTimeout(() => set({ [el.dataset.param]: el.value.trim() }), el.type === "search" ? 200 : 0);
  });
  draw();
}

const SUM = "SUM";   // currency switch value: every currency, converted to HUF
function drawSales(host, currencies) {
  const p = current.params;
  const range = salesRange(p);
  const g = GRANS.includes(p.get("g")) ? p.get("g") : autoGran(range.from, range.to);
  const cur = p.get("cur") === SUM ? SUM : currencies.includes(p.get("cur")) ? p.get("cur") : (currencies.includes("HUF") ? "HUF" : currencies[0]);
  // SUM: every currency together, converted to HUF at each invoice's rate (the split by currency on hover)
  const sum = cur === SUM, unit = sum ? "HUF" : cur, curLabel = sum ? t("sales.sumLabel") : cur;
  const amt = isGross() ? "gross" : "net";
  const by = BREAKDOWNS.includes(p.get("by")) ? p.get("by") : "customer";
  // one card: the breakdown or the invoice list, switched in its head (?list=inv)
  const shown = p.get("list") === "inv" ? "inv" : "by";
  const amount = sum ? hufVal : val;
  const words = searchWords(p.get("q") || "");
  const customerOk = (c) => (!p.get("cust") || c.id === p.get("cust")) &&
    (!p.get("pm") || pmKey(c) === p.get("pm")) && (!p.get("region") || c.regionLabel === p.get("region")) &&
    (!p.get("industry") || c.industryLabel === p.get("industry")) && (!p.get("country") || c.country === p.get("country"));
  // the search box: the customer (name, number, tax no. …) or the invoice number (core/search.js)
  const textOk = (i) => !words.length || searchMatch(words, i.c._s, i._k || (i._k = searchKey(i.id)));
  const pFrom = range.prevFrom, pTo = range.prevTo;

  const keys = periodKeys(range.from, range.to, g);
  const per = new Map(keys.map((k) => [k, { key: k, v: 0, prev: 0, n: 0, credits: 0, h: 0, hPrev: 0, mix: new Map(), mixPrev: new Map() }]));
  const totalMix = new Map(), prevMix = new Map();
  const { prevKeys, toCur } = prevBuckets(keys, pFrom, pTo, g);
  const groups = new Map(), byCur = new Map();
  let total = 0, prevTotal = 0, count = 0, credits = 0, positive = 0;
  let hTotal = 0, hPrevTotal = 0, hPositive = 0;
  const list = [], hufByCur = new Map();
  for (const i of S.invoices) {
    if (!i.date || !customerOk(i.c) || !textOk(i)) continue;
    const inRange = i.date >= range.from && i.date <= range.to;
    const inPrev = !!pFrom && i.date >= pFrom && i.date <= pTo;
    if (!inRange && !inPrev) continue;
    // the currency buttons: always in their own currency (also with SUM), HUF value on hover
    if (inRange) { addTo(byCur, i.cur, val(i)); addTo(hufByCur, i.cur, hufVal(i)); }
    if (!sum && i.cur !== cur) continue;
    const v = amount(i), h = hufVal(i);
    const [gk, glabel, ghref] = breakdownKey(by, i);
    if (!groups.has(gk)) groups.set(gk, { key: gk, label: glabel, href: ghref, v: 0, prev: 0, n: 0, h: 0, hPrev: 0, mix: new Map(), mixPrev: new Map() });
    const grp = groups.get(gk);
    if (inRange) {
      const row = per.get(periodKey(i.date, g));
      if (row) { row.v += v; row.h += h; mixAdd(row.mix, i); if (i.credit) row.credits++; else row.n++; }
      total += v; grp.v += v; hTotal += h; grp.h += h;
      mixAdd(totalMix, i); mixAdd(grp.mix, i);
      list.push(i);
      if (i.credit) credits++; else { count++; grp.n++; positive += v; hPositive += h; }
    }
    if (inPrev) {
      const row = per.get(toCur.get(periodKey(i.date, g)));
      if (row) { row.prev += v; row.hPrev += h; mixAdd(row.mixPrev, i); }
      prevTotal += v; grp.prev += v; hPrevTotal += h; grp.hPrev += h;
      mixAdd(prevMix, i); mixAdd(grp.mixPrev, i);
    }
  }
  const periods = [...per.values()];
  const keep = { ...Object.fromEntries(p), cur };   // filters kept when opening one period
  // hover: a foreign currency shows its HUF value; SUM shows the split by currency (pass the mix)
  const huf = (h) => (cur === "HUF" || sum ? "" : `≈ ${F.money(h / 100, "HUF")}`);
  const money = (c, h, mix = null) => (sum ? tipWrap(esc(F.money(c / 100, "HUF")), mix ? mixTip(mix) : "") : fx(F.money(c / 100, cur), cur, h));
  const big = (c, h = null, mix = null) => bigAmount(c / 100, unit, sum ? (mix ? mixTip(mix) : "") : h == null ? "" : huf(h));
  const tile = (label, value, sub, hl) => `<div class="kpi${hl ? " hl" : ""}"><div class="label">${esc(label)}</div><div class="value">${value}</div><div class="sub">${sub}</div></div>`;
  // SUM: right after the total, the HUF and the EUR part in their own currency (EUR: HUF value on hover)
  const partOf = (mix, c) => mix?.get(c) || { v: 0, h: 0 };
  const partHtml = (mix, c) => { const x = partOf(mix, c);
    return x.v ? (c === "HUF" ? esc(F.money(x.v / 100, "HUF")) : fx(F.money(x.v / 100, c), c, x.h)) : `<span class="muted">–</span>`; };
  const change = (a, b) => changeHtml(a, b, unit);   // in the shown currency (SUM: HUF); hover: how much
  const rangeText = `${F.date(range.from)} – ${F.date(range.to)}`;
  const prevText = pFrom ? `${F.date(pFrom)} – ${F.date(pTo)}` : t("sales.noCompare");

  // currency switch, above the filters: one button per currency and SUM (all of them in HUF)
  let allHuf = 0; for (const h of hufByCur.values()) allHuf += h;
  const allMix = new Map([...byCur.keys()].map((c) => [c, { v: byCur.get(c), h: hufByCur.get(c) || 0 }]));
  const curHost = host.parentElement.querySelector(".cur-host");
  if (curHost) curHost.innerHTML = `
    <section class="cur-switch" data-param="cur" role="group" aria-label="${esc(t("sales.ctl.currency"))}">
      <span class="ctl-label">${esc(t("sales.ctl.currency"))}</span>
      ${currencies.map((c) => `<button type="button" data-value="${esc(c)}" aria-pressed="${c === cur}">
        <b>${esc(c)}</b><span>${byCur.get(c) ? fx(compactMoney(byCur.get(c) / 100, c), c, hufByCur.get(c)) : "–"}</span></button>`).join("")}
      <button type="button" class="cur-sum" data-value="${SUM}" aria-pressed="${sum}">
        <b>SUM</b><span>${allHuf ? tipWrap(esc(compactMoney(allHuf / 100, "HUF")), mixTip(allMix)) : "–"}</span></button>
      <span class="cur-hint">${esc(t(sum ? "sales.sumHint" : "sales.curHint"))}</span>
    </section>`;
  host.innerHTML = `
    <section class="kpis">
      ${tile(t(amt === "gross" ? "sales.kpi.gross" : "sales.kpi.net"), big(total, hTotal, totalMix), esc(rangeText), true)}
      ${tile(t("sales.kpi.prev"), big(prevTotal, hPrevTotal, prevMix), prevTotal ? `${change(total, prevTotal)} · ${esc(prevText)}` : esc(prevText))}
      ${tile(t("sales.kpi.count"), esc(F.num(count)), esc(credits ? t("cust.creditCount", { n: F.num(credits) }) : ""))}
      ${tile(t("sales.kpi.avg"), count ? big(Math.round(positive / count), Math.round(hPositive / count)) : "–", esc(t("sales.kpi.avgSub")))}
    </section>
    <div class="grid-2 sales-pair">
      <section class="card chart">
        <div class="card-head"><h2>${esc(t("sales.chart"))}</h2><span class="sub">${esc(`${t(amt === "gross" ? "sales.gross" : "sales.net")}, ${curLabel}`)}</span></div>
        <div class="legend"><span><i style="background:var(--bar)"></i>${esc(rangeText)}</span><span><i style="background:var(--bar-muted)"></i>${esc(t("sales.prevYear"))}</span></div>
        <div id="sales-chart"></div>
      </section>
      <section class="card">
        <div class="card-head"><h2>${esc(t("sales.periods"))}</h2><span class="sub">${esc(`${t("gran." + g)}, ${curLabel}`)}</span></div>
        <div class="table-wrap plain periods"><table>
          <thead><tr><th>${esc(t("sales.col.period"))}</th><th class="num">${esc(t("sales.col.amount"))}</th>${sum ? `<th class="num">HUF</th><th class="num">EUR</th>` : ""}<th class="num">${esc(t("sales.prevYear"))}</th><th class="num">${esc(t("sales.col.change"))}</th><th class="num">${esc(t("sales.col.count"))}</th></tr></thead>
          <tbody>${[...periods].reverse().map((r) => `<tr><td><a href="${esc(bucketHref(r.key, g, keep, range))}" title="${esc(t("chart.click"))}">${esc(periodLabel(r.key, g))}</a></td><td class="num">${money(r.v, r.h, r.mix)}</td>${sum ? `<td class="num">${partHtml(r.mix, "HUF")}</td><td class="num">${partHtml(r.mix, "EUR")}</td>` : ""}
            <td class="num muted">${money(r.prev, r.hPrev, r.mixPrev)}</td><td class="num">${change(r.v, r.prev)}</td><td class="num">${esc(F.num(r.n))}${r.credits ? ` <span class="muted">(−${r.credits})</span>` : ""}</td></tr>`).join("")}</tbody>
        </table></div>
      </section>
    </div>
    <section class="card" id="${shown === "inv" ? "sales-inv-card" : "sales-by-card"}">
      <div class="card-head">${pills("list", [["by", t("sales.breakdown")], ["inv", t("sales.invoices")]], shown, "list-switch")}
        ${shown === "inv" ? `<span class="sub">${esc(`${rangeText} · ${curLabel}, ${amtWord().toLowerCase()}`)}</span>
        ${can("export") ? `<button type="button" class="secondary small" data-act="export-inv">${esc(t("f.export"))}</button>` : ""}`
        : pills("by", BREAKDOWNS.map((b) => [b, t("byShort." + b)]), by)}</div>
      <div id="${shown === "inv" ? "sales-inv" : "sales-by"}"></div>
    </section>`;

  drawPeriodChart($("#sales-chart", host), { keys, g, values: periods.map((r) => r.v / 100), prev: pFrom ? periods.map((r) => r.prev / 100) : null,
    prevKeys, cur: unit, mode: "compare", label: t("sales.chart"), height: 240,
    tipExtra: (i) => (sum ? (mixTip(periods[i].mix) ? mixLines(periods[i].mix) : []) : cur === "HUF" ? [] : [`${rangeText}: ≈ ${F.money(periods[i].h / 100, "HUF")}`]), href: (k) => bucketHref(k, g, keep, range) });
  const rows = [...groups.values()].filter((r) => r.v || r.prev);
  if (shown === "by") drawTable($("#sales-by", host), {
    id: "sales-by", defaultSort: "-amount", rows, total: rows.length,
    columns: [
      { key: "name", label: t("by." + by), value: (r) => r.label, html: (r) => (r.href ? `<a href="${r.href}">${esc(r.label)}</a>` : esc(r.label)), wrap: true },
      { key: "amount", label: `${t("sales.col.amount")} (${curLabel})`, num: true, value: (r) => r.v / 100, html: (r) => money(r.v, r.h, r.mix) },
      ...(sum ? ["HUF", "EUR"].map((c) => ({ key: `part${c}`, label: c, num: true, value: (r) => partOf(r.mix, c).v / 100 || null,
        csv: (r) => partOf(r.mix, c).v / 100, html: (r) => partHtml(r.mix, c) })) : []),
      { key: "share", label: t("sales.col.share"), num: true, value: (r) => (total ? r.v / total : 0), html: (r) => esc(F.pct(total ? r.v / total : 0)) },
      { key: "count", label: t("sales.col.count"), num: true, value: (r) => r.n },
      { key: "prev", label: t("sales.prevYear"), num: true, value: (r) => r.prev / 100, html: (r) => `<span class="muted">${money(r.prev, r.hPrev, r.mixPrev)}</span>` },
      { key: "change", label: t("sales.col.change"), num: true, value: (r) => (r.prev ? (r.v - r.prev) / Math.abs(r.prev) : null), html: (r) => change(r.v, r.prev) },
    ],
  });
  const invColumns = [
    { key: "date", label: t("col.invDate"), value: (i) => i.date, html: (i) => esc(F.date(i.date)) },
    { key: "id", label: t("col.invNumber"), value: (i) => i.id, html: (i) => `<span class="mono">${esc(i.id)}</span>` },
    { key: "customer", label: t("off.customer"), value: (i) => i.c.name || i.c.id, html: (i) => custLink(i.c), wrap: true },
    // in its own currency (hover: HUF); with SUM sorted by the HUF value
    { key: "amount", label: `${amtWord()} (${sum ? t("sales.ownCur") : cur})`, num: true, value: (i) => (sum ? hufAmt(i) ?? 0 : amtOf(i)), html: (i) => fxInv(i) },
    { key: "type", label: t("sales.col.type"), value: (i) => `${i.origin || ""}${i.credit ? " " + t("cust.credit") : ""}`,
      html: (i) => `${i.origin ? `<span class="pill ok">${esc(i.origin)}</span>` : ""}${i.credit ? ` <span class="pill warn">${esc(t("cust.credit"))}</span>` : ""}` },
    { key: "manager", label: t("col.manager"), value: (i) => pmName(pmKey(i.c)), html: (i) => pmLink(pmKey(i.c)) },
    { key: "clerk", label: t("byShort.clerk"), value: (i) => i.clerk || "" },
  ];
  const invRows = shown !== "inv" ? list : drawTable($("#sales-inv", host), { id: "sales-invoices", sortParam: "isort", defaultSort: "-date", rows: list, pageSize: 25,
    columns: invColumns, totals: esc(`${t("sales.invTotal")}: ${F.money(total / 100, unit)}`) });
  return { g, cur, curLabel, sum, periods, range, invColumns, invRows };
}

registerView("sales", renderSales, "ertekesites");
