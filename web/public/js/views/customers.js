"use strict";

/* ---------- customers list ---------- */

/* Default order: name, industry, Ügyintéző, tax no., currency, payment terms,
   sales this year, country, region, city (+ open invoices with payment data). */
function customerColumns() {
  const cols = [
    { key: "name", label: t("col.name"), value: (c) => c.name, html: (c) => custLink(c), wrap: true },
    { key: "industry", label: t("col.industry"), value: (c) => c.industryLabel, html: (c) => codeLabel(c.industry, c.industry_code) },
    { key: "pm", label: t("col.manager"), value: (c) => c.account_manager, html: (c) => pmLink(pmKey(c)) },
    { key: "tax", label: t("col.taxNumber"), value: (c) => c.tax_number, html: (c) => `<span class="mono">${esc(c.tax_number)}</span>` },
    { key: "currency", label: t("col.currency"), value: (c) => c.currencyLabel, html: (c) => codeLabel(c.currency, c.currency_code) },
    { key: "terms", label: t("col.paymentTerms"), num: true, value: (c) => c.payment_terms, html: (c) => esc(days(c.payment_terms)) },
  ];
  if (S.hasInvoices) {
    cols.push(...salesColumns((c) => c.st.mixCur));
    if (S.hasPayments) cols.push({ key: "open", label: t("col.openNet"), num: true, value: (c) => c.st.main(c.st.open) || null,
      html: (c) => (c.st.openN ? `${c.st.overdueN ? `<span class="pill bad">${c.st.overdueN}</span> ` : ""}${esc(money(c, c.st.open))}` : ""), csv: (c) => moneyList(c.st.open) });
  }
  cols.push(
    { key: "country", label: t("col.country"), value: (c) => c.country, html: (c) => `<span title="${esc(F.country(c.country))}">${esc(c.country)}</span>` },
    { key: "region", label: t("col.region"), value: (c) => c.regionLabel, html: (c) => codeLabel(c.region, c.region_code) },
    { key: "city", label: t("col.city"), value: (c) => c.city },
  );
  return cols;
}
// New column set: a fresh saved-layout key, so old saved orders don't hide the new default
const CUSTOMER_TABLE = "customers-v3";

function renderCustomers(main) {
  const p = current.params;
  const pms = [...S.managers.keys()].filter((k) => k !== NONE).sort((a, b) => a.localeCompare(b, F.loc));
  const sortedSet = (key) => [...new Set(S.customers.map((c) => c[key]).filter(Boolean))].sort((a, b) => a.localeCompare(b, F.loc));
  const countries = [...new Set(S.customers.map((c) => c.country).filter(Boolean))].sort();
  let rows = [];
  filteredView(main, [
    fSearch("q", "f.searchCustomers"),
    fSelect("pm", "f.allManagers", [...pms.map((k) => [k, k]), ...(S.managers.has(NONE) ? [[NONE, t("none")]] : [])]),
    fSelect("country", "f.allCountries", countries.map((c) => [c, `${c} – ${F.country(c)}`])),
    fSelect("region", "f.allRegions", sortedSet("regionLabel").map((r) => [r, r])),
    fSelect("industry", "f.allIndustries", sortedSet("industryLabel").map((i) => [i, i])),
    fDate("from", "f.from"), fDate("to", "f.to"),
  ].join(""), (host) => {
    const words = (p.get("q") || "").toLowerCase().split(/\s+/).filter(Boolean);
    rows = S.customers.filter((c) =>
      (!p.get("pm") || pmKey(c) === p.get("pm")) &&
      (!p.get("country") || c.country === p.get("country")) &&
      (!p.get("region") || c.regionLabel === p.get("region")) &&
      (!p.get("industry") || c.industryLabel === p.get("industry")) &&
      (!p.get("from") || (c.created && c.created >= p.get("from"))) &&
      (!p.get("to") || (c.created && c.created <= p.get("to"))) &&
      words.every((w) => c._s.includes(w)));
    rows = drawTable(host, { id: CUSTOMER_TABLE, columns: customerColumns(), rows, defaultSort: S.hasInvoices ? "-ytd" : "name",
      total: S.customers.length, totals: S.hasInvoices ? esc(t("t.mixed")) : "" });
  }, () => exportCsv("vevok", layoutColumns(CUSTOMER_TABLE, customerColumns()), rows));
}

registerView("customers", renderCustomers);
