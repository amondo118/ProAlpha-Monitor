"use strict";

/* ---------- Nem véglegesített számlák ----------
   The invoices still open (not finalized) in proALPHA: a yes/no column of the invoice
   export (importer/invoices.py, [szamlak] open_flag). How long each has been waiting
   counts from its performance date (teljesítés, Adódátum#3), or from the document date
   when that is empty. Tiles: the age groups; over DR_LATE days is red. */

const DR_WARN = 8;    // from this many days: yellow
const DR_LATE = 31;   // from this many days: red
const DR_GROUPS = [
  { key: "new", test: (x) => x.days < DR_WARN },
  { key: "warn", test: (x) => x.days >= DR_WARN && x.days < DR_LATE },
  { key: "late", test: (x) => x.days >= DR_LATE, alert: true },
];

function drDaysPill(x) {
  const cls = x.days >= DR_LATE ? "bad" : x.days >= DR_WARN ? "warn" : "";
  const text = t("cust.days", { n: F.num(x.days) });
  return cls ? `<span class="pill ${cls}">${esc(text)}</span>` : esc(text);
}

function renderDrafts(main) {
  if (!S.hasDrafts) {
    main.innerHTML = `<section class="card"><div class="empty-state">${esc(t("dr.noColumn"))}</div></section>`;
    return;
  }
  const p = current.params;
  const all = S.drafts;
  const names = (f) => [...new Set(all.map(f).filter(Boolean))].sort((a, b) => a.localeCompare(b, "hu")).map((v) => [v, v]);
  let shown = [], shownCols = [];
  filteredView(main, [
    fSearch("q", "dr.search"),
    fSelect("clerk", "dr.allClerks", names((x) => x.clerk)),
    fSelect("creator", "dr.allCreators", names((x) => x.creator)),
  ].join(""), (host) => {
    const words = searchWords(p.get("q") || "");
    const clerk = p.get("clerk"), creator = p.get("creator"), age = p.get("age");
    // everything but the age filter: the tiles count within this
    const base = all.filter((x) => (!words.length || searchMatch(words, x._s))
      && (!clerk || x.clerk === clerk) && (!creator || x.creator === creator));
    const grp = DR_GROUPS.find((g) => g.key === age);
    const rows = grp ? base.filter(grp.test) : base;
    const huf = (list) => F.money(list.reduce((s, x) => s + hufVal(x), 0) / 100, "HUF");
    const tiles = [{ key: "", label: t("dr.kpi.all"), list: base },
      ...DR_GROUPS.map((g) => ({ key: g.key, label: t("dr.kpi." + g.key), list: base.filter(g.test), alert: g.alert }))];
    const src = S.meta.sources?.invoices || {};
    host.innerHTML = `
      <section class="kpis kpis-compact nav-kpis">${tiles.map((x) => {
        const on = (age || "") === x.key && (x.key || !age);
        return `<a class="kpi${on && x.key ? " hl" : ""}" href="#drafts" data-drtile="${x.key}" aria-pressed="${!!(on && x.key)}">
          <div class="label">${esc(x.label)}</div><div class="value${x.alert && x.list.length ? " delta-down" : ""}">${esc(F.num(x.list.length))}</div>
          <div class="sub">${esc(huf(x.list))}</div></a>`;
      }).join("")}</section>
      <section class="card">
        <div class="row rv-viewrow"><span class="muted rv-note">${esc(t("dr.note", { date: F.dateTime(new Date(src.exported_at || S.meta.generated_at)) }))}</span></div>
        <div id="dr-body"></div>
      </section>`;
    shownCols = draftColumns();
    shown = drawTable($("#dr-body", host), { id: "drafts", columns: shownCols, rows, defaultSort: "-days", pageSize: 50 });
  }, () => exportCsv("nem-veglegesitett", shownCols, shown), { outside: true });

  const results = $(".results", main);
  results.addEventListener("click", (e) => {
    const tile = e.target.closest("[data-drtile]");
    if (!tile) return;
    e.preventDefault();
    const k = tile.dataset.drtile;
    setParams({ age: !k || p.get("age") === k ? "" : k });   // the same tile again, or "all": off
    tablePage[current.view] = 0;
    viewUpdate();
  });
}

function draftColumns() {
  return [
    { key: "days", label: t("dr.col.days"), num: true, value: (x) => x.days, html: drDaysPill },
    { key: "perf", label: t("dr.col.perf"), value: (x) => x.since || "",
      html: (x) => `${esc(F.date(x.since))}${x.fromDoc ? `<span class="cell-sub">${esc(t("dr.fromDoc"))}</span>` : ""}` },
    { key: "id", label: t("col.invNumber"), value: (x) => x.id,
      html: (x) => `${can("page:sales") ? refLink({ t: "inv", id: x.id, c: x.customer_id, d: x.date, cur: x.cur }) : esc(x.id)}${
        x.credit ? `<span class="cell-sub">${esc(t("dr.credit"))}</span>` : ""}` },
    { key: "customer", label: t("off.customer"), value: (x) => x.c?.name || x.customer_id || "",
      html: (x) => (x.c ? custLink(x.c) : esc(x.customer_id || "")), wrap: true },
    { key: "clerk", label: t("dr.col.clerk"), value: (x) => x.clerk || "", html: (x) => esc(x.clerk || "") },
    { key: "creator", label: t("dr.col.creator"), value: (x) => x.creator || "", html: (x) => `<span class="mono">${esc(x.creator || "")}</span>` },
    { key: "amount", label: amtWord(), num: true, value: (x) => amtOf(x), html: fxInv },
    { key: "currency", label: t("col.currency"), value: (x) => x.cur || "", csvOnly: true },
    { key: "date", label: t("col.invDate"), value: (x) => x.date || "", csvOnly: true },
  ];
}

registerView("drafts", renderDrafts, "nem_veglegesitett");
