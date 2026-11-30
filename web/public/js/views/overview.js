"use strict";

/* ---------- overview ---------- */

function renderOverview(main) {
  const all = S.customers;
  const between = (c, from, to) => c.created && c.created >= from && c.created <= to;
  const new30 = all.filter((c) => between(c, PERIOD.new, TODAY)).length;
  const prev30 = all.filter((c) => between(c, PERIOD.prevNew, daysAgo(CONFIG.newDays))).length;
  const newYtd = all.filter((c) => between(c, P.from, P.to)).length;
  const prevYtd = all.filter((c) => !!P.prevFrom && between(c, P.prevFrom, P.prevTo)).length;
  const foreign = all.filter((c) => c.country && c.country !== CONFIG.homeCountry);
  const pmCount = [...S.managers.keys()].filter((k) => k !== NONE).length;

  const tile = (href, label, value, sub, hl = false) =>
    `<a class="kpi${hl ? " hl" : ""}" href="${href}"><div class="label">${esc(label)}</div><div class="value">${value}</div><div class="sub">${sub}</div></a>`;
  const deltaHtml = (now, prev, key = "cust.vsPrev") => (prev
    ? `<span class="${now >= prev ? "delta-up" : "delta-down"}">${esc(t(key, { pct: F.signedPct((now - prev) / Math.abs(prev)) }))}</span>` : "");
  const big = (v) => { const p = F.compactParts(v, "HUF"); return `${esc(p.num)}<span class="unit">${esc(p.unit)}</span>`; };
  const pmItems = [...S.managers.values()].filter((m) => m.key !== NONE).sort((a, b) => b.count - a.count).map((m) => ({
    label: pmLink(m.key), value: m.count,
    tip: `${pmName(m.key)}\n${t("chart.customersN", { n: F.num(m.count) })}\n${t("kpi.newYtd", { p: P.short })}: ${m.newYtd}`,
  }));
  const latest = [...all].filter((c) => c.created).sort((a, b) => b.created.localeCompare(a.created) || b.id.localeCompare(a.id)).slice(0, 8);
  const latestCard = `<section class="card">
      <div class="card-head"><h2>${esc(t("chart.latest"))}</h2><a class="sub" href="#customers?from=${PERIOD.new}">${esc(t("ov.allNew"))}</a></div>
      <div class="table-wrap plain"><table><thead><tr><th>${esc(t("col.name"))}</th><th>${esc(t("col.manager"))}</th><th>${esc(t("col.created"))}</th></tr></thead>
      <tbody>${latest.map((c) => `<tr><td class="wrap">${custLink(c)}</td><td>${pmLink(pmKey(c))}</td><td>${newBadge(c)}</td></tr>`).join("")}</tbody></table></div>
    </section>`;
  const newChartCard = `<section class="card chart">
      <div class="card-head"><h2>${esc(t("chart.newMonthly"))}</h2><span class="sub">${esc(t("chart.newMonthlySub"))}</span></div>
      <div id="monthly"></div>
    </section>`;
  const customerTiles = `
      ${tile(`#customers?from=${PERIOD.new}`, t("kpi.new30", { n: CONFIG.newDays }), esc(F.num(new30)), esc(t("kpi.vsPrev30", { n: F.num(prev30), d: CONFIG.newDays })))}`;

  if (!S.hasInvoices) {
    // Customer data only: the customer dashboard
    const groupItems = (key, param, label) => countBy(all, (c) => c[key]).slice(0, CONFIG.topN).map(([k, n]) => ({
      label: k ? `<a href="#customers?${param}=${encodeURIComponent(k)}">${esc(label(k))}</a>` : `<span class="muted">${esc(t("none"))}</span>`,
      value: n, tip: `${k ? label(k) : t("none")}\n${t("chart.customersN", { n: F.num(n) })}`,
    }));
    main.innerHTML = `
      <section class="kpis">
        ${tile("#customers", t("kpi.customers"), esc(F.num(all.length)), esc(t("kpi.customersSub", { n: pmCount })), true)}
        ${customerTiles}
        ${tile(`#customers?from=${P.from}&to=${P.to}`, t("kpi.newYtd"), esc(F.num(newYtd)), esc(t("kpi.vsPrevYtd", { n: F.num(prevYtd) })))}
        ${tile("#customers?sort=country", t("kpi.foreign"), esc(F.num(foreign.length)), esc(t("kpi.foreignSub", { n: new Set(foreign.map((c) => c.country)).size })))}
      </section>
      ${newChartCard}
      <div class="grid-2">
        <section class="card"><div class="card-head"><h2>${esc(t("chart.byManager"))}</h2></div>${hbars(pmItems)}</section>
        ${latestCard}
      </div>
      <div class="grid-3">
        <section class="card"><div class="card-head"><h2>${esc(t("chart.byIndustry"))}</h2></div>${hbars(groupItems("industryLabel", "industry", (k) => k))}</section>
        <section class="card"><div class="card-head"><h2>${esc(t("chart.byRegion"))}</h2></div>${hbars(groupItems("regionLabel", "region", (k) => k))}</section>
        <section class="card"><div class="card-head"><h2>${esc(t("chart.byCountry"))}</h2></div>${hbars(groupItems("country", "country", (k) => `${F.country(k)} (${k})`))}</section>
      </div>`;
    drawMonthly($("#monthly"), all);
    return;
  }

  // ---- With invoices: the sales dashboard (net, HUF invoices; other currencies on the Sales tab) ----
  const lmStart = isoDate(new Date(YEAR, NOW.getMonth() - 1, 1));
  const lmKey = periodKey(lmStart, "month"), lmPrevKey = periodKey(addMonthsIso(lmStart, -1), "month");
  // sales chart over the viewed period, breakdown by its length, vs the comparison period
  const g = autoGran(P.from, P.to);
  const keys = periodKeys(P.from, P.to, g);
  const per = new Map(keys.map((k) => [k, { v: 0, prev: 0, mix: new Map(), mixPrev: new Map() }]));
  const { prevKeys, toCur } = prevBuckets(keys, P.prevFrom, P.prevTo, g);
  let ytd = 0, prevYtdSales = 0, lm = 0, lmPrev = 0;
  const curMix = new Map(), prevMix = new Map(), lmMix = new Map(), byIndustryMix = new Map(), byRegionMix = new Map();
  const mixOf = (map, key) => map.get(key) || map.set(key, new Map()).get(key);
  const active = new Set(), activePrev = new Set();
  const byIndustry = new Map(), byRegion = new Map(), byCurrency = new Map(), hufByCurrency = new Map(), curCount = new Map();
  for (const i of S.invoices) {
    if (!i.date) continue;
    if (inCur(i.date)) {
      active.add(i.c);
      addTo(byCurrency, i.cur, val(i));
      addTo(hufByCurrency, i.cur, hufVal(i));
      if (!i.credit) curCount.set(i.cur, (curCount.get(i.cur) || 0) + 1);
    } else if (inPrev(i.date)) activePrev.add(i.c);
    // every currency counts, converted to forints at the invoice's own rate
    const v = hufVal(i), k = periodKey(i.date, g), km = periodKey(i.date, "month");
    if (inCur(i.date)) {
      ytd += v;
      mixAdd(curMix, i);
      addTo(byIndustry, i.c.industryLabel || "", v);
      addTo(byRegion, i.c.regionLabel || "", v);
      mixAdd(mixOf(byIndustryMix, i.c.industryLabel || ""), i);
      mixAdd(mixOf(byRegionMix, i.c.regionLabel || ""), i);
    } else if (inPrev(i.date)) { prevYtdSales += v; mixAdd(prevMix, i); }
    if (km === lmKey) { lm += v; mixAdd(lmMix, i); }
    if (km === lmPrevKey) lmPrev += v;
    if (inCur(i.date) && per.has(k)) { per.get(k).v += v; mixAdd(per.get(k).mix, i); }
    if (inPrev(i.date)) { const row = per.get(toCur.get(k)); if (row) { row.prev += v; mixAdd(row.mixPrev, i); } }
  }
  const money = (v) => compactMoney(v, "HUF");
  // tooltip: name, forint total, share, then the split by currency
  const itemTip = (name, v, mix) => [name, F.money(v / 100, "HUF"), F.pct(ytd ? v / ytd : 0), mixTip(mix)].filter(Boolean).join("\n");
  const salesItems = (map, mixes, param, label) => [...map.entries()].sort((a, b) => b[1] - a[1]).slice(0, CONFIG.topN).map(([k, v]) => ({
    label: k ? `<a href="#sales?${param}=${encodeURIComponent(k)}">${esc(label(k))}</a>` : `<span class="muted">${esc(t("none"))}</span>`,
    value: v / 100, tip: itemTip(k ? label(k) : t("none"), v, mixes.get(k) || new Map()),
  }));
  const topCustomers = all.map((c) => [c, c.st.hufCur]).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).slice(0, CONFIG.topN)
    .map(([c, v]) => ({ label: custLink(c), value: v / 100, tip: itemTip(c.name, v, c.st.mixCur) }));
  const managerSales = [...S.managers.values()].filter((m) => m.key !== NONE).map((m) => [m, m.hufCur]).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1])
    .map(([m, v]) => ({ label: pmLink(m.key), value: v / 100, tip: itemTip(pmName(m.key), v, m.mixCur) }));
  const lmLabel = F.monthYear(lmKey);
  const offerTop = [...S.managers.values()].filter((m) => m.offersYtd).sort((a, b) => b.offersYtd - a.offersYtd)
    .map((m) => ({ label: pmLink(m.key), value: m.offersYtd, tip: `${pmName(m.key)}\n${t("off.count", { n: F.num(m.offersYtd) })}\n${t("off.customersN", { n: F.num(m.offerCustomers.size) })}` }));

  // sales in one currency, in that currency (EUR: its HUF value under it and on hover)
  const curTile = (cur) => {
    const now = curMix.get(cur) || { v: 0, h: 0 }, before = prevMix.get(cur) || { v: 0, h: 0 };
    const p = F.compactParts(now.v / 100, cur);
    const value = `${esc(p.num)}<span class="unit">${esc(p.unit)}</span>`;
    const huf = cur === "HUF" ? "" : `≈ ${compactMoney(now.h / 100, "HUF")}`;
    return tile(`#sales?cur=${cur}`, t("kpi.salesCur", { p: P.short, cur }), tipWrap(value, cur === "HUF" ? "" : `≈ ${F.money(now.h / 100, "HUF")}`),
      [deltaHtml(now.v, before.v), huf ? `<span class="muted">${esc(huf)}</span>` : ""].filter(Boolean).join("<br>"));
  };
  main.innerHTML = `
    <section class="kpis">
      ${tile("#sales", t("kpi.salesTotal", { p: P.short }), tipWrap(big(ytd / 100), mixTip(curMix)), deltaHtml(ytd, prevYtdSales), true)}
      ${curTile("HUF")}
      ${curTile("EUR")}
      ${tile(`#sales?from=${lmStart}&to=${addDays(periodStart(periodKey(TODAY, "month"), "month"), -1)}&g=day`, t("ov.lastMonth", { month: lmLabel }), tipWrap(big(lm / 100), mixTip(lmMix)), deltaHtml(lm, lmPrev, "ov.vsPrevMonth"))}
      ${tile("#sales?by=customer", t("ov.active", { p: P.short }), esc(F.num(active.size)), esc(t("ov.activeSub", { n: F.num(activePrev.size) })))}
    </section>
    <section class="card chart">
      <div class="card-head"><h2>${esc(t("ov.monthly", { p: P.short, g: t("gran." + g).toLowerCase() }))}</h2><a class="sub" href="#sales">${esc(t("ov.details"))}</a></div>
      <div class="legend"><span><i style="background:var(--bar)"></i>${esc(`${P.short} (${F.date(P.from)} – ${F.date(P.to)})`)}</span>${P.prevFrom ? `<span><i style="background:var(--bar-muted)"></i>${esc(`${t("sales.prevYear")} (${F.date(P.prevFrom)} – ${F.date(P.prevTo)})`)}</span>` : ""}</div>
      <div id="ov-monthly"></div>
      <div class="card-foot">${esc(t("ov.hufNote"))}</div>
    </section>
    ${feature("havi_tabla") ? safeCard(t("ov.table"), () => periodTableCard(keys, g, per, prevKeys)) : ""}
    <div class="${S.hasOffers ? "grid-3" : "grid-2"}">
      <section class="card"><div class="card-head"><h2>${esc(t("ov.topCustomers", { p: P.short }))}</h2><a class="sub" href="#sales?by=customer">${esc(t("ov.all"))}</a></div>${hbars(topCustomers, money)}</section>
      <section class="card"><div class="card-head"><h2>${esc(t("ov.byManager", { p: P.short }))}</h2><a class="sub" href="#sales?by=manager">${esc(t("ov.all"))}</a></div>${hbars(managerSales, money)}</section>
      ${S.hasOffers ? `<section class="card"><div class="card-head"><h2>${esc(t("off.byManager", { p: P.short }))}</h2><a class="sub" href="#managers?sort=-offers">${esc(t("ov.all"))}</a></div>
        ${hbars(offerTop, (v) => t("off.pcs", { n: F.num(v) }))}<div class="card-foot">${esc(t("off.note"))}</div></section>` : ""}
    </div>
    <div class="grid-3">
      <section class="card"><div class="card-head"><h2>${esc(t("ov.byIndustry", { p: P.short }))}</h2></div>${hbars(salesItems(byIndustry, byIndustryMix, "industry", (k) => k), money)}</section>
      <section class="card"><div class="card-head"><h2>${esc(t("ov.byRegion", { p: P.short }))}</h2></div>${hbars(salesItems(byRegion, byRegionMix, "region", (k) => k), money)}</section>
      <section class="card"><div class="card-head"><h2>${esc(t("ov.byCurrency", { p: P.short }))}</h2></div>
        <dl class="rows">${currencyOrder().filter((c) => byCurrency.has(c)).map((c) => `<div><dt><a href="#sales?cur=${encodeURIComponent(c)}"><b>${esc(c)}</b></a>
          <span class="muted"> · ${esc(t("ov.invoicesN", { n: F.num(curCount.get(c) || 0) }))}</span></dt><dd>${fx(F.money(byCurrency.get(c) / 100, c), c, hufByCurrency.get(c))}${c === "HUF" ? ""
            : `<br><span class="muted">≈ ${esc(F.money(hufByCurrency.get(c) / 100, "HUF"))}</span>`}</dd></div>`).join("")}</dl>
        <div class="card-foot">${esc(t("ov.curNote"))}</div></section>
    </div>
    ${feature("valtozasok") ? `<div class="grid-2">
      ${safeCard(t("ov.movers", { p: P.short }), moversCard)}
      ${safeCard(t("ov.lost", { p: P.short }), lostCard)}
    </div>` : ""}`;
  drawPeriodChart($("#ov-monthly"), { keys, g, values: keys.map((k) => per.get(k).v / 100), prev: P.prevFrom ? keys.map((k) => per.get(k).prev / 100) : null,
    prevKeys, cur: "HUF", mode: "compare", label: t("ov.monthly"), href: (k) => bucketHref(k, g, { cur: "HUF" }, P),
    tipExtra: (i) => mixLines(per.get(keys[i]).mix).length > 1 ? mixLines(per.get(keys[i]).mix) : [] });
}

/* Dashboard: sales per period of the viewed range as a table: HUF and EUR in their own
   currency, EUR and the other currencies also in forints, the total in forints of
   every currency, the previous period and the change. A row opens that period. */
function periodTableCard(keys, g, per, prevKeys) {
  const others = (mix) => [...mix].filter(([c]) => c !== "HUF" && c !== "EUR");
  const othersH = (mix) => others(mix).reduce((s, [, x]) => s + x.h, 0);
  const cell = (v, cur, cls = "") => `<td class="num ${cls}">${v ? esc(F.money(v / 100, cur)) : `<span class="muted">–</span>`}</td>`;
  const sum = { hufV: 0, eurV: 0, eurH: 0, otherH: 0, total: 0, prev: 0, mix: new Map() };
  const rows = keys.map((k, i) => {
    const r = per.get(k), mix = r.mix, eur = mix.get("EUR") || { v: 0, h: 0 }, huf = mix.get("HUF") || { v: 0, h: 0 };
    const total = mixHuf(mix), prev = mixHuf(r.mixPrev), oth = othersH(mix);
    sum.hufV += huf.v; sum.eurV += eur.v; sum.eurH += eur.h; sum.otherH += oth; sum.total += total; sum.prev += prev; mixMerge(sum.mix, mix);
    const otherTip = others(mix).map(([c, x]) => `${c}: ${F.money(x.v / 100, c)} = ${F.money(x.h / 100, "HUF")}`).join("\n");
    return `<tr><td><a href="${esc(bucketHref(k, g, { cur: "HUF" }, P))}" title="${esc(t("chart.click"))}">${esc(periodLabel(k, g))}</a></td>
      ${cell(huf.v, "HUF")}${cell(eur.v, "EUR")}${cell(eur.h, "HUF", "muted")}
      <td class="num muted">${oth ? tipWrap(esc(F.money(oth / 100, "HUF")), otherTip) : "–"}</td>
      <td class="num"><b>${tipWrap(esc(F.money(total / 100, "HUF")), mixTip(mix))}</b></td>
      ${P.prevFrom ? `<td class="num muted" title="${esc(prevKeys?.[i] ? periodLabel(prevKeys[i], g) : "")}">${esc(F.money(prev / 100, "HUF"))}</td>
      <td class="num">${changeHtml(total, prev)}</td>` : ""}</tr>`;
  });
  return `<section class="card">
    <div class="card-head"><h2>${esc(t("ov.table"))}</h2><span class="sub">${esc(`${amtWord()}, ${P.short} (${F.date(P.from)} – ${F.date(P.to)})`)}</span></div>
    <div class="table-wrap plain"><table class="period-table">
      <thead><tr><th>${esc(t("sales.col.period"))}</th><th class="num">HUF</th><th class="num">EUR</th><th class="num">${esc(t("ov.t.eurHuf"))}</th>
        <th class="num">${esc(t("ov.t.otherHuf"))}</th><th class="num">${esc(t("col.totalHuf"))}</th>
        ${P.prevFrom ? `<th class="num">${esc(t("mgr.col.prev"))}</th><th class="num">${esc(t("sales.col.change"))}</th>` : ""}</tr></thead>
      <tbody>${rows.join("")}</tbody>
      <tfoot><tr><th>${esc(t("ov.t.total"))}</th>${cell(sum.hufV, "HUF")}${cell(sum.eurV, "EUR")}${cell(sum.eurH, "HUF", "muted")}
        <td class="num muted">${sum.otherH ? esc(F.money(sum.otherH / 100, "HUF")) : "–"}</td>
        <td class="num"><b>${tipWrap(esc(F.money(sum.total / 100, "HUF")), mixTip(sum.mix))}</b></td>
        ${P.prevFrom ? `<td class="num muted">${esc(F.money(sum.prev / 100, "HUF"))}</td><td class="num">${changeHtml(sum.total, sum.prev)}</td>` : ""}</tr></tfoot>
    </table></div>
    <div class="card-foot">${esc(t("ov.t.note"))}</div>
  </section>`;
}

/* Dashboard: customers whose sales (HUF) changed most against the previous period. */
function moversCard() {
  const head = `<div class="card-head"><h2>${esc(t("ov.movers", { p: P.short }))}</h2><span class="sub">${esc(`${amtWord()}, HUF`)}</span></div>`;
  if (!P.prevFrom) return `<section class="card">${head}<div class="empty-state">${esc(t("sales.noCompare"))}</div></section>`;
  const diffs = S.customers.map((c) => ({ c, v: c.st.hufCur, p: c.st.hufPrev })).map((x) => ({ ...x, d: x.v - x.p }));
  const up = diffs.filter((x) => x.d > 0).sort((a, b) => b.d - a.d).slice(0, 5);
  const down = diffs.filter((x) => x.d < 0).sort((a, b) => a.d - b.d).slice(0, 5);
  const money = (c) => compactMoney(c / 100, "HUF");
  const row = (x) => `<tr><td class="wrap">${custLink(x.c)}</td><td class="num">${tipWrap(esc(money(x.v)), mixTip(x.c.st.mixCur))}</td>
    <td class="num muted">${tipWrap(esc(money(x.p)), mixTip(x.c.st.mixPrev))}</td>
    <td class="num"><span class="${x.d >= 0 ? "delta-up" : "delta-down"}">${esc((x.d > 0 ? "+" : "") + money(x.d))}</span></td></tr>`;
  const group = (label, list) => `<tr class="group-row"><th colspan="4">${esc(label)}</th></tr>${list.map(row).join("") || `<tr class="empty-row"><td colspan="4">${esc(t("t.empty"))}</td></tr>`}`;
  return `<section class="card">${head}
    <div class="table-wrap plain"><table>
      <thead><tr><th>${esc(t("off.customer"))}</th><th class="num">${esc(P.short)}</th><th class="num">${esc(t("sales.prevYear"))}</th><th class="num">${esc(t("sales.col.change"))}</th></tr></thead>
      <tbody>${group(t("ov.moversUp"), up)}${group(t("ov.moversDown"), down)}</tbody></table></div>
    <div class="card-foot"><a href="#sales?by=customer">${esc(t("ov.details"))}</a></div></section>`;
}

/* Dashboard: customers who bought in the previous period but not in this one. */
function lostCard() {
  const head = (n) => `<div class="card-head"><h2>${esc(t("ov.lost", { p: P.short }))}</h2><span class="sub">${esc(n == null ? "" : t("ov.lostN", { n: F.num(n) }))}</span></div>`;
  if (!P.prevFrom) return `<section class="card">${head()}<div class="empty-state">${esc(t("sales.noCompare"))}</div></section>`;
  const lost = S.customers.filter((c) => c.st.prevCount && !c.st.ytdCount && !c.st.ytdCredits)
    .map((c) => ({ c, p: c.st.hufPrev, last: c.invoices.find((i) => i.date)?.date }))
    .sort((a, b) => b.c.st.hufPrev - a.c.st.hufPrev);
  return `<section class="card">${head(lost.length)}
    ${lost.length ? `<div class="table-wrap plain" style="max-height:420px;overflow:auto"><table>
      <thead><tr><th>${esc(t("off.customer"))}</th><th>${esc(t("col.manager"))}</th><th class="num">${esc(t("sales.prevYear"))}</th><th>${esc(t("ov.lastInvoice"))}</th></tr></thead>
      <tbody>${lost.map((x) => `<tr><td class="wrap">${custLink(x.c)}</td><td>${pmLink(pmKey(x.c))}</td>
        <td class="num">${tipWrap(esc(compactMoney(x.p / 100, "HUF")), mixTip(x.c.st.mixPrev))}</td><td>${esc(F.date(x.last))}</td></tr>`).join("")}</tbody></table></div>`
      : `<div class="empty-state">${esc(t("ov.lostNone"))}</div>`}
    <div class="card-foot">${esc(t("ov.lostNote"))}</div></section>`;
}

/* New customers per month, last 24 months. Single series, SVG sized to its container. */
function drawMonthly(host, rows) {
  const months = [];
  for (let k = 23; k >= 0; k--) {
    const d = new Date(YEAR, NOW.getMonth() - k, 1);
    months.push(`${d.getFullYear()}-${pad(d.getMonth() + 1)}`);
  }
  const counts = new Map(months.map((m) => [m, 0]));
  for (const c of rows) { const k = c.created?.slice(0, 7); if (counts.has(k)) counts.set(k, counts.get(k) + 1); }
  const vals = months.map((m) => counts.get(m));
  const W = Math.max(320, host.clientWidth), H = 220;
  const m = { l: 40, r: 8, t: 10, b: 24 };
  const pw = W - m.l - m.r, ph = H - m.t - m.b, base = m.t + ph;
  const rawMax = Math.max(...vals, 1);
  const step = niceStep(rawMax / 4);
  const max = Math.ceil(rawMax / step) * step;
  const y = (v) => m.t + ph - (v / max) * ph;
  const bw = pw / months.length;
  const barW = Math.min(24, bw * 0.6);
  let svg = "";
  for (let v = 0; v <= max; v += step) {
    svg += `<line class="gridline" x1="${m.l}" x2="${W - m.r}" y1="${y(v)}" y2="${y(v)}"/>
      <text class="axis-label" x="${m.l - 8}" y="${y(v) + 4}" text-anchor="end">${esc(F.num(v))}</text>`;
  }
  const labelEvery = W < 700 ? 3 : 1;
  months.forEach((mo, k) => {
    const cx = m.l + bw * k + bw / 2;
    svg += barPath(cx - barW / 2, barW, y(vals[k]), base, "bar-out");
    if (k % labelEvery === 0) svg += `<text class="axis-label" x="${cx}" y="${H - 6}" text-anchor="middle">${esc(F.month(mo))}</text>`;
    const link = `#customers?from=${mo}-01&to=${addDays(nextPeriodStart(mo, "month"), -1)}`;
    svg += `<rect class="band link" x="${m.l + bw * k}" y="${m.t}" width="${bw}" height="${ph}" data-href="${esc(link)}"
      data-tip="${esc(`${F.monthYear(mo)}\n${t("chart.newN", { n: vals[k] })}\n${t("chart.clickNew")}`)}"/>`;
  });
  host.innerHTML = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(t("chart.newMonthly"))}">${svg}</svg>`;
}

registerView("overview", renderOverview);
