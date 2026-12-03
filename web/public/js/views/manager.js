"use strict";

/* ---------- account manager page ---------- */

function renderManager(main) {
  const key = current.params.get("id");
  const m = S.managers.get(key);
  if (!m) {
    main.innerHTML = `<div class="notice bad">${esc(t("mgr.notFound", { name: key }))}</div><a class="back" href="#managers">${esc(t("mgr.back"))}</a>`;
    return;
  }
  const name = pmName(key);
  document.title = `${name} – ${t("app.title")}`;
  const tile = (label, value, sub, hl = false) => `<div class="kpi${hl ? " hl" : ""}"><div class="label">${esc(label)}</div><div class="value">${value}</div><div class="sub">${sub}</div></div>`;
  const deltaText = (a, b, k = "cust.vsPrev") => (b ? `<span ${deltaAttrs(a, b, "HUF", 100)}>${esc(t(k, { pct: F.signedPct((a - b) / Math.abs(b)) }))}</span>` : "");

  // last month (HUF), active customers, industries, top customer
  const lmKey = periodKey(isoDate(new Date(YEAR, NOW.getMonth() - 1, 1)), "month"), lmPrevKey = periodKey(isoDate(new Date(YEAR, NOW.getMonth() - 2, 1)), "month");
  let lm = 0, lmPrev = 0;
  const byIndustry = new Map();
  const lmMix = new Map();
  for (const i of m.invoices) {
    if (!i.date) continue;
    const k = periodKey(i.date, "month");
    if (k === lmKey) { lm += hufVal(i); mixAdd(lmMix, i); }
    if (k === lmPrevKey) lmPrev += hufVal(i);
    if (inCur(i.date)) addTo(byIndustry, i.c.industryLabel || "", hufVal(i));
  }
  const top = [...m.customers].sort((a, b) => b.st.hufCur - a.st.hufCur)[0];
  const topIndustry = [...byIndustry.entries()].sort((a, b) => b[1] - a[1])[0];
  const latest = [...m.customers].filter((c) => c.created).sort((a, b) => b.created.localeCompare(a.created)).slice(0, 6);
  const chip = (label, value, href) => `<a class="chip" href="${href}"><b>${esc(label)}</b>${esc(value)}</a>`;

  const kpis = S.hasInvoices ? [
    tile(t("kpi.salesYtd", { p: P.short }), bigAmount(m.hufCur / 100, "HUF", mixTip(m.mixCur)), deltaText(m.hufCur, m.hufPrev), true),
    tile(t("ov.lastMonth", { month: F.monthYear(lmKey) }), bigAmount(lm / 100, "HUF", mixTip(lmMix)), deltaText(lm, lmPrev, "ov.vsPrevMonth")),
    tile(t("ov.active", { p: P.short }), esc(F.num(m.active)), esc(t("mgr.activeSub", { n: F.num(m.activePrev), all: F.num(m.count) }))),
    tile(t("kpi.newYtd", { p: P.short }), esc(F.num(m.newYtd)), esc(t("mgr.new30", { n: F.num(m.new30) }))),
  ] : [
    tile(t("col.customers"), esc(F.num(m.count)), esc(t("kpi.foreignSub", { n: m.foreign })), true),
    tile(t("kpi.newYtd", { p: P.short }), esc(F.num(m.newYtd)), esc(t("mgr.new30", { n: F.num(m.new30) }))),
  ];

  main.innerHTML = `
    <a class="back" href="#managers">${esc(t("mgr.back"))}</a>
    <section class="cust-head">
      <div class="avatar" aria-hidden="true">${esc(key === NONE ? "?" : initials(name))}</div>
      <div>
        <div class="eyebrow">${esc(t("mgr.label"))}</div>
        <h1>${esc(name)}</h1>
        <div class="chips">
          ${chip(t("col.customers"), F.num(m.count), `#customers?pm=${encodeURIComponent(key)}`)}
          ${S.hasInvoices ? chip(t("mgr.chipActive", { p: P.short }), F.num(m.active), `#sales?pm=${encodeURIComponent(key)}`) : ""}
          ${chip(t("col.foreign"), F.num(m.foreign), `#customers?pm=${encodeURIComponent(key)}&sort=country`)}
          ${S.hasReceivables ? (() => {
            const late = S.receivables.filter((r) => r.late > 0 && pmKey(r.c) === key);
            return late.length ? chip(t("rv.chip"), compactMoney(late.reduce((s, r) => s + cents(r.rest_huf), 0) / 100, "HUF"),
              `#receivables?pm=${encodeURIComponent(key)}&age=late`) : "";
          })() : ""}
        </div>
      </div>
      <div class="cust-contact">
        ${S.hasInvoices ? `<div class="eyebrow">${esc(t("mgr.topCustomer", { p: P.short }))}</div><div>${top && top.st.hufCur ? `${custLink(top)} · ${tipWrap(esc(compactMoney(top.st.hufCur / 100, "HUF")), mixTip(top.st.mixCur))}` : "–"}</div>
        <div class="eyebrow">${esc(t("mgr.topIndustry", { p: P.short }))}</div><div>${topIndustry ? `${esc(topIndustry[0] || t("none"))} · ${esc(compactMoney(topIndustry[1] / 100, "HUF"))}` : "–"}</div>` : ""}
      </div>
    </section>
    <section class="kpis">${kpis.join("")}</section>
    <div class="cust-grid">
      <div class="stack">
        ${S.hasInvoices ? `<section class="card chart">
          <div class="card-head"><h2>${esc(t("cust.revenueBy"))}</h2>${granSwitch(custGran(), CUST_GRANS)}</div>
          <div id="mgr-chart"></div><div class="card-foot">${esc(t("mgr.chartFoot"))}</div>
        </section>` : ""}
        ${S.hasOffers ? safeCard("offers", () => offersCard(m)) : ""}
        <section class="card">
          <div class="card-head"><h2>${esc(t("d.customersOf"))} (${esc(F.num(m.count))})</h2>${S.hasInvoices && P.prevFrom
            ? `<span class="sub">${esc(t("mgr.prevNote", { p: P.short, from: F.date(P.prevFrom), to: F.date(P.prevTo) }))}</span>` : ""}<a class="sub" href="#sales?by=customer&pm=${encodeURIComponent(key)}">${S.hasInvoices ? esc(t("mgr.toSales")) : ""}</a></div>
          <div id="mgr-customers"></div>
        </section>
      </div>
      <div class="stack">
        ${S.hasInvoices ? `<section class="card"><div class="card-head"><h2>${esc(t("ov.byCurrency", { p: P.short }))}</h2></div>
          <dl class="rows">${currencyOrder().filter((c) => m.ytd.has(c)).map((c) => `<div><dt><a href="#sales?cur=${encodeURIComponent(c)}&pm=${encodeURIComponent(key)}"><b>${esc(c)}</b></a></dt>
            <dd>${fx(F.money(m.ytd.get(c) / 100, c), c, m.mixCur.get(c)?.h)}</dd></div>`).join("") || `<div><dt>${esc(t("t.empty"))}</dt><dd></dd></div>`}</dl></section>
        <section class="card"><div class="card-head"><h2>${esc(t("ov.byIndustry", { p: P.short }))}</h2><span class="sub">${esc(t("mgr.hufShort"))}</span></div>
          ${hbars([...byIndustry.entries()].sort((a, b) => b[1] - a[1]).map(([k, v]) => ({ label: esc(k || t("none")), value: v / 100, tip: `${k || t("none")}\n${F.money(v / 100, "HUF")}` })), (v) => compactMoney(v, "HUF"))}</section>` : ""}
        ${typeof managerArticlesCard === "function" ? safeCard(t("art.mgrTitle"), () => managerArticlesCard(key)) : ""}
        <section class="card"><div class="card-head"><h2>${esc(t("chart.latest"))}</h2></div>
          <dl class="rows">${latest.map((c) => `<div><dt>${custLink(c)}</dt><dd class="none">${newBadge(c)}</dd></div>`).join("") || `<div><dt>${esc(t("t.empty"))}</dt><dd></dd></div>`}</dl></section>
      </div>
    </div>`;

  if (S.hasInvoices) {
    drawInvoicePeriods($("#mgr-chart"), m.invoices, "HUF", { pm: key }, true);
    onGranSwitch(main, () => drawInvoicePeriods($("#mgr-chart"), m.invoices, "HUF", { pm: key }, true));
  }
  const cols = [
    { key: "name", label: t("col.name"), value: (c) => c.name, html: (c) => custLink(c), wrap: true },
    ...(S.hasInvoices ? [
      ...salesColumns((c) => c.st.mixCur, { prev: (c) => c.st.mixPrev }),
      { key: "inv", label: t("mgr.col.invoices", { p: P.short }), num: true, value: (c) => c.st.ytdCount },
    ] : []),
    { key: "industry", label: t("col.industry"), value: (c) => c.industryLabel, html: (c) => codeLabel(c.industry, c.industry_code) },
  ];
  // offers: partner / one-by-one switch (kept in the URL)
  const onOffView = (e) => {
    const b = e.target.closest("button[data-value]");
    if (!b) return;
    setParams({ off: b.dataset.value === "items" ? "items" : "" });
    main.querySelector("#offers").outerHTML = safeCard("offers", () => offersCard(m));
    main.querySelector("[data-offview]")?.addEventListener("click", onOffView);
  };
  main.querySelector("[data-offview]")?.addEventListener("click", onOffView);
  drawTable($("#mgr-customers"), { id: "manager-customers-v3", columns: cols, rows: m.customers, defaultSort: S.hasInvoices ? "-ytd" : "name", pageSize: 25 });
}

registerView("manager", renderManager, "ugyintezok");

/* ---------- offers card ---------- */

/* Offers of an Ügyintéző in the viewed period: how many, and to whom. The amount is shown
   quietly; offers never count as sales. */
function offersCard(m) {
  const list = m.offers.filter((o) => inCur(o.date));
  const shown = list.slice(0, 200);
  // by partner: how many offers each customer got, the latest one, their total value
  const byCustomer = new Map();
  for (const o of list) {
    const r = byCustomer.get(o.c) || byCustomer.set(o.c, { c: o.c, n: 0, last: null, mix: new Map() }).get(o.c);
    r.n++;
    if (!r.last || o.date > r.last) r.last = o.date;
    mixAdd(r.mix, o);
  }
  const partners = [...byCustomer.values()].sort((a, b) => b.n - a.n || (b.last || "").localeCompare(a.last || ""));
  const mode = current.params.get("off") === "items" ? "items" : "partners";
  const toggle = `<div class="seg" role="group" data-offview>${[["partners", t("off.byPartner")], ["items", t("off.items")]].map(([v, l]) =>
    `<button type="button" data-value="${v}" aria-pressed="${v === mode}">${esc(l)}</button>`).join("")}</div>`;
  const partnerTable = `<table>
      <thead><tr><th>${esc(t("off.customer"))}</th><th class="num">${esc(t("off.countCol"))}</th><th>${esc(t("off.last"))}</th><th class="num">${esc(t("off.value"))}</th></tr></thead>
      <tbody>${partners.map((r) => `<tr><td class="cell-wrap">${custLink(r.c)}</td><td class="num"><b>${esc(t("off.pcs", { n: F.num(r.n) }))}</b></td>
        <td>${esc(F.date(r.last))}</td><td class="num muted">${mixHuf(r.mix) ? tipWrap(esc(F.money(mixHuf(r.mix) / 100, "HUF")), mixTip(r.mix)) : "–"}</td></tr>`).join("")}</tbody></table>`;
  const itemTable = `<table>
      <thead><tr><th>${esc(t("col.invDate"))}</th><th>${esc(t("off.number"))}</th><th>${esc(t("off.customer"))}</th><th class="num">${esc(t("off.amount"))}</th></tr></thead>
      <tbody>${shown.map((o) => `<tr><td>${esc(F.date(o.date))}</td><td class="mono">${esc(o.id)}</td><td class="cell-wrap">${custLink(o.c)}</td>
        <td class="num muted">${amtOf(o) ? fxInv(o) : "–"}</td></tr>`).join("")}</tbody></table>
      ${list.length > shown.length ? `<div class="card-foot">+${esc(F.num(list.length - shown.length))}</div>` : ""}`;
  return `<section class="card" id="offers">
    <div class="card-head"><h2>${esc(t("off.title", { p: P.short }))}</h2>${list.length ? toggle : ""}
      <span class="sub" style="flex-basis:100%">${esc(t("off.summary", { n: F.num(list.length), c: F.num(m.offerCustomers.size), prev: F.num(m.offersPrev) }))}</span></div>
    ${list.length ? `<div class="table-wrap plain" style="max-height:360px;overflow:auto">${mode === "items" ? itemTable : partnerTable}</div>`
      : `<div class="empty-state">${esc(t("off.none"))}</div>`}
    <div class="card-foot">${esc(t("off.note"))}</div>
  </section>`;
}
