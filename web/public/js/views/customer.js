"use strict";

/* ---------- customer page ---------- */

function kpiTile(label, valueHtml, sub, hl = false) {
  return `<div class="kpi${hl ? " hl" : ""}"><div class="label">${esc(label)}</div><div class="value">${valueHtml}</div><div class="sub">${sub}</div></div>`;
}
function bigMoney(v, cur) {
  const p = F.compactParts(v, cur);
  return `${esc(p.num)}<span class="unit">${esc(p.unit)}</span>`;
}

function renderCustomer(main) {
  const id = current.params.get("id");
  const c = S.byId.get(id);
  if (!c) {
    main.innerHTML = `<div class="notice bad">${esc(t("cust.notFound", { id }))}</div><a class="back" href="#customers">${esc(t("cust.back"))}</a>`;
    return;
  }
  document.title = `${c.name || c.id} – ${t("app.title")}`;
  const st = c.st;
  const chip = (label, value, href) => (value ? `<a class="chip" href="${href}"><b>${esc(label)}</b>${esc(value)}</a>` : "");
  const address = [[c.street, c.house_number].filter(Boolean).join(" "), [c.postal_code, c.city].filter(Boolean).join(" "), c.country]
    .filter(Boolean).join(", ");
  const contact = [c.email && `<a href="mailto:${esc(c.email)}">${esc(c.email)}</a>`, c.phone && `<a href="tel:${esc(c.phone.replace(/\s/g, ""))}">${esc(c.phone)}</a>`]
    .filter(Boolean).join(" · ");

  // KPI tiles (invoice-based ones show an empty state without the invoice export)
  let kpis;
  const termsTile = kpiTile(t("cust.paymentTerms"), c.payment_terms != null ? esc(days(c.payment_terms)) : `<span class="empty">–</span>`,
    esc(c.payment_method || c.payment_method_code || ""));
  if (S.hasInvoices) {
    const ytd = st.main(st.ytd), prev = st.main(st.prev);
    const delta = prev ? (ytd - prev) / Math.abs(prev) : null;
    const others = (map) => (st.others(map).size ? `<br>${esc(t("cust.otherCur", { list: moneyList(st.others(map)) }))}` : "");
    // in forints, all currencies together (only when it isn't just HUF)
    const hufLine = (mix) => (mixTip(mix) ? `<br>${tipWrap(esc(t("cust.hufTotal", { amount: F.money(mixHuf(mix) / 100, "HUF") })), mixTip(mix))}` : "");
    const yearsSpan = st.firstYear ? (st.firstYear === st.lastYear ? `${st.firstYear}` : `${st.firstYear}–${st.lastYear}`) : "";
    kpis = [
      kpiTile(t("cust.revenueYtd", { p: P.short }), tipWrap(bigMoney(ytd, st.cur), st.cur === "HUF" ? "" : `≈ ${F.money((st.mixCur.get(st.cur)?.h || 0) / 100, "HUF")}`),
        (delta == null ? esc(t("cust.noPrev")) : `<span class="${delta >= 0 ? "delta-up" : "delta-down"}">${esc(t("cust.vsPrev", { pct: F.signedPct(delta) }))}</span>`) + others(st.ytd) + hufLine(st.mixCur), true),
      S.hasPayments
        ? kpiTile(t("cust.openInvoices"), bigMoney(st.main(st.open), st.cur),
          esc(st.overdueN ? t("cust.overdueCount", { n: st.openN, o: st.overdueN }) : t("cust.openCount", { n: st.openN })) + others(st.open))
        : kpiTile(t("cust.invoicesYtd", { p: P.short }), esc(F.num(st.ytdCount)),
          esc([st.ytdCredits ? t("cust.creditCount", { n: st.ytdCredits }) : "", t("cust.invoiceCountAll", { n: F.num(st.count) })].filter(Boolean).join(" · "))),
      termsTile,
      kpiTile(t("cust.revenueTotal"), tipWrap(bigMoney(st.main(st.total), st.cur), st.cur === "HUF" ? "" : `≈ ${F.money((st.mixTotal.get(st.cur)?.h || 0) / 100, "HUF")}`),
        esc(yearsSpan) + others(st.total) + hufLine(st.mixTotal)),
    ];
  } else {
    const empty = (label) => kpiTile(label, `<span class="empty">–</span>`, esc(t("cust.noExport")));
    kpis = [empty(t("cust.revenueYtd", { p: P.short })), empty(t("cust.invoicesYtd", { p: P.short })), termsTile, empty(t("cust.revenueTotal"))];
  }

  const src = (key) => S.meta.sources?.[key];
  const srcTag = (key) => (src(key) ? `<span class="src">${esc(src(key).file)}</span>` : "");
  const row = (label, value) => `<div><dt>${esc(label)}</dt><dd${value ? "" : ' class="none"'}>${value || esc(t("none"))}</dd></div>`;
  const same = c.group ? (S.groups.get(c.group) || []).filter((x) => x !== c) : [];

  main.innerHTML = `
    <a class="back" href="#customers">${esc(t("cust.back"))}</a>
    ${customerIssues(c)}
    <section class="cust-head">
      <div class="avatar" aria-hidden="true">${esc(initials(c.name))}</div>
      <div>
        <div class="eyebrow">${esc(t("cust.label"))} · ${esc(c.id)}</div>
        <h1>${esc(c.name || c.id)}</h1>
        <div class="chips">
          ${chip(t("col.industry"), c.industryLabel, `#customers?industry=${encodeURIComponent(c.industryLabel || "")}`)}
          ${chip(t("col.region"), c.regionLabel, `#customers?region=${encodeURIComponent(c.regionLabel || "")}`)}
          ${chip(t("col.currency"), c.currencyLabel, `#customers?q=${encodeURIComponent(c.currencyLabel || "")}`)}
          ${chip(t("col.country"), c.country && F.country(c.country), `#customers?country=${encodeURIComponent(c.country || "")}`)}
        </div>
      </div>
      <div class="cust-contact">
        <div class="eyebrow">${esc(t("cust.address"))}</div><div>${esc(address) || `<span class="muted">${esc(t("none"))}</span>`}</div>
        <div class="eyebrow">${esc(t("cust.contact"))}</div><div>${contact || `<span class="muted">${esc(t("none"))}</span>`}</div>
      </div>
    </section>
    <section class="kpis">${kpis.join("")}</section>
    <div class="cust-grid">
      <div class="stack">
        ${typeof customerReceivablesCard === "function" ? safeCard(t("nav.receivables"), () => customerReceivablesCard(c)) : ""}
        <section class="card chart">
          <div class="card-head"><h2>${esc(t("cust.revenueBy"))}</h2>${S.hasInvoices && c.invoices.length ? granSwitch(custGran(), CUST_GRANS) : srcTag("invoices")}</div>
          ${!S.hasInvoices ? `<div class="empty-state">${esc(t("cust.noInvoiceExport"))}</div>`
            : !c.invoices.length ? `<div class="empty-state">${esc(t("cust.noInvoices"))}</div>`
            : `<div id="years"></div><div class="card-foot">${esc(t("cust.revenueFoot", { cur: st.cur }))}</div>`}
        </section>
        <section class="card">
          <div class="card-head"><h2>${esc(t(S.hasPayments || !S.hasInvoices ? "cust.openTitle" : "cust.latest"))}</h2>${srcTag("invoices")}</div>
          ${S.hasPayments || !S.hasInvoices ? openInvoicesHtml(c) : latestInvoicesHtml(c)}
        </section>
      </div>
      <div class="stack">
        <section class="card">
          <div class="card-head"><h2>${esc(t("cust.terms"))}</h2>${srcTag("customers")}</div>
          <dl class="rows">
            ${row(t("cust.paymentTerms"), c.payment_terms != null ? esc(days(c.payment_terms)) : "")}
            ${row(t("col.paymentMethod"), codeLabel(c.payment_method, c.payment_method_code))}
            ${row(t("col.currency"), codeLabel(c.currency, c.currency_code))}
            ${row(t("col.association"), esc(c.association))}
            ${row(t("col.manager"), c.account_manager ? pmLink(c.account_manager) : "")}
          </dl>
        </section>
        <section class="card">
          <div class="card-head"><h2>${esc(t("cust.ids"))}</h2></div>
          <dl class="rows">
            ${row(t("col.id"), `<span class="mono">${esc(c.id)}</span>`)}
            ${row(t("col.searchTerm"), esc(c.search_term))}
            ${row(t("col.taxNumber"), c.tax_number ? `<span class="mono">${esc(c.tax_number)}</span>` : "")}
            ${row(t("col.euVat"), c.eu_vat_number ? `<span class="mono">${esc(c.eu_vat_number)}</span>` : "")}
            ${row(t("col.group"), c.group ? `<span class="mono">${esc(c.group)}</span>` : "")}
            ${row(t("col.supplierId"), c.supplier_id ? `<span class="mono">${esc(c.supplier_id)}</span>` : "")}
            ${row(t("col.created"), esc(F.date(c.created)))}
          </dl>
        </section>
        ${same.length ? `<section class="card">
          <div class="card-head"><h2>${esc(t("cust.sameGroup"))}</h2><span class="src">${esc(c.group)}</span></div>
          <dl class="rows">${same.slice(0, 12).map((x) => `<div><dt>${custLink(x)}</dt><dd class="none mono">${esc(x.id)}</dd></div>`).join("")}</dl>
          ${same.length > 12 ? `<div class="card-foot"><a href="#customers?q=${encodeURIComponent(c.group)}">+${same.length - 12}</a></div>` : ""}
        </section>` : ""}
      </div>
    </div>
    <footer class="sources">
      <span>${esc(t("cust.sources"))}${S.meta.fake ? ` · <b>${esc(t("fake"))}</b>` : ""}</span>
      ${["customers", "invoices"].map((k) => (src(k) ? `<code title="${esc(F.dateTime(new Date(src(k).exported_at)))}">${esc(src(k).file)}</code>` : "")).join("")}
      ${src("invoices") ? "" : `<code>${esc(t("cust.noFile"))}</code>`}
    </footer>`;
  if (S.hasInvoices && c.invoices.length) drawCustomerPeriods($("#years"), c);
  onGranSwitch(main, () => drawCustomerPeriods($("#years"), c));
}

/* Latest invoices (when the export has no payment data, open invoices can't be shown). */
function latestInvoicesHtml(c) {
  if (!c.invoices.length) return `<div class="empty-state">${esc(t("cust.noInvoices"))}</div>`;
  const shown = c.invoices.slice(0, 15);
  return `<div class="table-wrap plain"><table>
    <thead><tr><th>${esc(t("col.invNumber"))}</th><th>${esc(t("col.invDate"))}</th><th class="num">${esc(amtWord())}</th><th></th></tr></thead>
    <tbody>${shown.map((i) => `<tr><td class="mono">${esc(i.id)}</td><td>${esc(F.date(i.date))}</td>
      <td class="num">${fxInv(i)}</td><td>${i.credit ? `<span class="pill warn">${esc(t("cust.credit"))}</span>` : ""}${i.origin && i.origin !== "R" ? ` <span class="pill ok">${esc(i.origin)}</span>` : ""}</td></tr>`).join("")}</tbody>
  </table></div>
  <div class="card-foot"><a href="#sales?from=${esc(c.st.firstDate || TODAY)}&to=${TODAY}&cur=${encodeURIComponent(c.st.cur)}&cust=${encodeURIComponent(c.id)}">${esc(t("cust.allSales", { n: F.num(c.invoices.length) }))}</a></div>`;
}

function drawCustomerPeriods(host, c) { drawInvoicePeriods(host, c.invoices, c.st.cur, { cust: c.id }); }

function openInvoicesHtml(c) {
  if (!S.hasInvoices) return `<div class="empty-state">${esc(t("cust.noInvoiceExport"))}</div>`;
  const open = c.invoices.filter((i) => i.open).sort((a, b) => (a.dueEff || "9999").localeCompare(b.dueEff || "9999"));
  if (!open.length) return `<div class="empty-state">${esc(t("cust.noOpen"))}</div>`;
  const pill = (i) => {
    if (i.daysOverdue == null) return "";
    if (i.daysOverdue > 0) return `<span class="pill bad">${esc(t("pill.overdue", { n: i.daysOverdue }))}</span>`;
    if (i.daysOverdue === 0) return `<span class="pill warn">${esc(t("pill.today"))}</span>`;
    return `<span class="pill ${-i.daysOverdue <= CONFIG.dueSoonDays ? "warn" : "ok"}">${esc(t("pill.inDays", { n: -i.daysOverdue }))}</span>`;
  };
  const shown = open.slice(0, CONFIG.openInvoicesShown);
  const estimated = shown.some((i) => i.dueEstimated);
  return `<div class="table-wrap plain"><table>
    <thead><tr><th>${esc(t("col.invNumber"))}</th><th>${esc(t("col.invDate"))}</th><th class="num">${esc(amtWord())}</th><th>${esc(t("col.due"))}</th><th>${esc(t("col.state"))}</th></tr></thead>
    <tbody>${shown.map((i) => `<tr><td class="mono">${esc(i.id)}</td><td>${esc(F.date(i.date))}</td>
      <td class="num">${fxInv(i)}</td><td>${esc(F.date(i.dueEff))}${i.dueEstimated ? "*" : ""}</td><td>${pill(i)}</td></tr>`).join("")}</tbody>
  </table></div>
  ${open.length > shown.length ? `<div class="card-foot">+${open.length - shown.length}</div>` : ""}
  <div class="card-foot">${esc(estimated ? t("cust.openFoot") : t("cust.openFoot").split(" * ")[0])}</div>`;
}

/* Import warnings that name this customer or one of its invoices (from the ⚠ page) */
function customerIssues(c) {
  const mine = (S.meta.warnings || []).map((w) => ({ w, refs: warnRefs(w).filter((r) => r.id === c.id && r.t === "cust" || r.c === c.id) }))
    .filter((x) => x.refs.length);
  if (!mine.length) return "";
  return `<div class="notice issue"><b>${esc(t("ref.customerIssues"))}</b>
    <ul>${mine.map((x) => `<li>${esc(warnTitle(x.w))}${x.refs.some((r) => r.t === "inv") ? refList(x.refs.filter((r) => r.t === "inv")) : ""}</li>`).join("")}</ul>
    <a href="#status">${esc(t("ref.allWarnings"))}</a></div>`;
}

registerView("customer", renderCustomer);
