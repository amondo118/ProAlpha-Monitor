"use strict";

/* ---------- account managers ---------- */

// Sales figures here are HUF (net); other currencies are listed separately, never added in.
function managerColumns() {
  const totalCustomers = S.customers.length || 1;
  const totalHuf = [...S.managers.values()].reduce((s, m) => s + m.hufCur, 0);
  const cols = [
    { key: "name", label: t("col.manager"), value: (m) => pmName(m.key), html: (m) => pmLink(m.key), wrap: true },
    { key: "count", label: t("col.customers"), num: true, value: (m) => m.count,
      html: (m) => `<a href="#customers?pm=${encodeURIComponent(m.key)}">${esc(F.num(m.count))}</a>` },
  ];
  if (S.hasInvoices) {
    cols.push(
      { key: "active", label: t("mgr.col.active", { p: P.short }), num: true, value: (m) => m.active },
      ...salesColumns((m) => m.mixCur),
      { key: "prev", label: t("mgr.col.prev"), num: true, value: (m) => m.hufPrev / 100,
        html: (m) => `<span class="muted">${tipWrap(esc(F.money(m.hufPrev / 100, "HUF")), mixTip(m.mixPrev))}</span>` },
      { key: "salesShare", label: t("mgr.col.share"), num: true, value: (m) => (totalHuf ? m.hufCur / totalHuf : 0),
        html: (m) => esc(F.pct(totalHuf ? m.hufCur / totalHuf : 0)) },
      ...(S.hasOffers ? [{ key: "offers", label: t("off.col", { p: P.short }), num: true, value: (m) => m.offersYtd,
        html: (m) => (m.offersYtd ? `<a href="${managerHref(m.key)}" title="${esc(t("off.customersN", { n: F.num(m.offerCustomers.size) }))}">${esc(F.num(m.offersYtd))}</a>` : "0") }] : []),
    );
    if (S.hasPayments) cols.push({ key: "open", label: t("col.openNet"), num: true, value: (m) => hufOf(m.open), html: (m) => esc(moneyList(m.open)), csv: (m) => moneyList(m.open) });
  } else {
    cols.push({ key: "share", label: t("col.share"), num: true, value: (m) => m.count / totalCustomers, html: (m) => esc(F.pct(m.count / totalCustomers)) });
  }
  cols.push(
    ...(S.hasInvoices ? [{ key: "fx", label: t("col.fxCustomers"), num: true, value: (m) => m.fxCustomers,
      // hover: how many per currency
      html: (m) => (m.fxCustomers ? tipWrap(esc(F.num(m.fxCustomers)), [...m.fxByCur].sort((a, b) => b[1] - a[1]).map(([c, n]) => `${c}: ${t("ov.lostN", { n: F.num(n) })}`).join("\n"))
        : `<span class="muted">0</span>`) }] : [{ key: "foreign", label: t("col.foreign"), num: true, value: (m) => m.foreign }]),
    { key: "last", label: t("col.lastCreated"), value: (m) => m.last, html: (m) => esc(F.date(m.last)) },
  );
  return cols;
}
const MANAGER_TABLE = "managers-v5";   // new column set: old saved layouts don't apply

function renderManagers(main) {
  const p = current.params;
  const managers = [...S.managers.values()];
  const named = managers.filter((m) => m.key !== NONE);
  const none = S.managers.get(NONE);
  let rows = [];
  filteredView(main, fSearch("q", "f.searchManagers"), (host) => {
    const q = (p.get("q") || "").toLowerCase();
    rows = managers.filter((m) => !q || m._s.includes(q));
    rows = drawTable(host, { id: MANAGER_TABLE, columns: managerColumns(), rows, defaultSort: S.hasInvoices ? "-ytd" : "-count", total: managers.length,
      totals: S.hasInvoices ? esc(t("mgr.hufNote")) : "" });
  }, () => exportCsv("ugyintezok", layoutColumns(MANAGER_TABLE, managerColumns()), rows));

  // Summary above the table
  const tile = (label, value, sub, hl = false) => `<div class="kpi${hl ? " hl" : ""}"><div class="label">${esc(label)}</div><div class="value">${value}</div><div class="sub">${sub}</div></div>`;
  const big = (v) => { const x = F.compactParts(v, "HUF"); return `${esc(x.num)}<span class="unit">${esc(x.unit)}</span>`; };
  const totalYtd = managers.reduce((s, m) => s + m.hufCur, 0) / 100, totalPrev = managers.reduce((s, m) => s + m.hufPrev, 0) / 100;
  const totalMix = managers.reduce((mix, m) => mixMerge(mix, m.mixCur), new Map());
  // A few summary figures above the table (the table is the main content)
  main.insertAdjacentHTML("afterbegin", `
    <section class="kpis kpis-compact">
      ${tile(t("mgr.kpi.count"), esc(F.num(named.length)), esc(t("mgr.kpi.countSub", { n: F.num(S.customers.length) })))}
      ${S.hasInvoices ? tile(t("kpi.salesYtd", { p: P.short }), tipWrap(big(totalYtd), mixTip(totalMix)), changeHtml(totalYtd, totalPrev) + " " + esc(t("mgr.kpi.vsPrev")), true) : ""}
      ${S.hasOffers ? tile(t("off.kpi", { p: P.short }), esc(F.num(managers.reduce((s, m) => s + m.offersYtd, 0))), esc(t("off.kpiSub", { n: F.num(managers.reduce((s, m) => s + m.offersPrev, 0)) }))) : ""}
      ${tile(t("kpi.noManager"), esc(F.num(none?.count || 0)), S.hasInvoices && none ? esc(t("mgr.kpi.noneSales", { amount: compactMoney(none.hufCur / 100, "HUF") })) : esc(t("kpi.noManagerSub")))}
    </section>
    ${managerCharts(named)}`);
}

/* Three small charts above the Ügyintézők table: sales (HUF), offers, active
   customers in the viewed period; each bar's tooltip has the previous period. */
function managerCharts(named) {
  if (!S.hasInvoices) return "";
  const pct = (a, b) => (b ? ` (${F.signedPct((a - b) / Math.abs(b))})` : "");
  const items = (value, prev, fmt, mix = null) => named.map((m) => ({ m, v: value(m), p: prev(m) })).filter((x) => x.v || x.p)
    .sort((a, b) => b.v - a.v).map(({ m, v, p }) => ({ label: pmLink(m.key), value: v,
      tip: [pmName(m.key), `${P.short}: ${fmt(v)}`, `${t("sales.prevYear")}: ${fmt(p)}${pct(v, p)}`, mix ? mixTip(mix(m)) : ""].filter(Boolean).join("\n") }));
  const money = (v) => compactMoney(v, "HUF"), pcs = (v) => t("off.pcs", { n: F.num(v) }), num = (v) => F.num(v);
  const card = (title, sub, body) => `<section class="card"><div class="card-head"><h2>${esc(title)}</h2><span class="sub">${esc(sub)}</span></div>${body}</section>`;
  return `<div class="${S.hasOffers ? "grid-3" : "grid-2"}">
    ${card(t("ov.byManager", { p: P.short }), `${amtWord()}, HUF`, hbars(items((m) => m.hufCur / 100, (m) => m.hufPrev / 100, money, (m) => m.mixCur), money))}
    ${S.hasOffers ? card(t("off.byManager", { p: P.short }), t("mgr.chart.offersSub"), hbars(items((m) => m.offersYtd, (m) => m.offersPrev, pcs), pcs)) : ""}
    ${card(t("mgr.chart.active", { p: P.short }), t("mgr.chart.activeSub"), hbars(items((m) => m.active, (m) => m.activePrev, num), num))}
  </div>`;
}

registerView("managers", renderManagers, "ugyintezok");
