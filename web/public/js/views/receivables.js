"use strict";

/* ---------- Kintlévőségek (open items) ----------
   A snapshot of what customers owe today, from the open-items exports (see
   importer/receivables.py). Overdue = the due date is before today and something
   is still unpaid; dunnable = the dunning date (due + 10 days in proALPHA) has
   passed too. Amounts: what is still open, in the item's currency and in HUF.
   An open invoice and its open corrective invoice (named in the invoice export) are
   linked (importer: classify_items): both rows stay, together; the invoice shows the corrected part
   and what is left ("Maradék"), and only what is left counts as overdue. */

/* The buttons above the table (key in the URL: age=…) */
const RV_AGES = [
  ["", (r) => true],                                          // Összes
  ["late", (r) => r.late > 0],                                // Lejárt: the due date has passed (negative items too)
  ["recent", (r) => r.late > 0 && r.rest > 0 && !r.dunnable], // Éppen lejárt: overdue, the dunning date not yet passed
  ["dun", (r) => r.dunnable],                                 // Felszólítható
  ["notdue", (r) => r.rest > 0 && r.late === 0],              // Nem lejárt
  ["credit", (r) => r.rest < 0],                              // Negatív tételek
  ["linked", (r) => !!r.pair],
];
const rvAge = (k) => (RV_AGES.find(([x]) => x === k) || RV_AGES[0])[1];
/* what is owed (after linked credits), in HUF cents */
const rvHuf = (rows) => rows.reduce((s, r) => s + cents(r.rest_huf), 0);
const rvMoney = (c) => F.money(c / 100, "HUF");
/* A negative item: its kind (importer: classify_items); hover: the invoice it corrects or its old number */
function negPill(r) {
  const label = r.link_kind === "offset" ? t("rv.offsetItem")
    : r.doc && r.doc !== "unknown" && r.doc !== "invoice" ? t("rv.doc." + r.doc) : t("rv.credit");
  const tip = r.corrects ? t("rv.docOf", { id: r.corrects }) : r.external ? t("rv.docOld", { id: r.external }) : "";
  return `<span class="pill ok"${tip ? ` title="${esc(tip)}"` : ""}>${esc(label)}</span>`;
}
/* Days late as a coloured pill: up to 30 days amber, beyond red */
const latePill = (r) => (r.pair && !r.credit && r.rest <= 0 ? `<span class="pill ok">${esc(t(r.link_kind === "offset" ? "rv.offsetDone" : "rv.credited"))}</span>`
  : r.credit ? (r.late > 0 ? `<span class="muted">${esc(t("rv.days", { n: F.num(r.late) }))}</span> ` : "") + negPill(r)
  : r.late > 0 ? `<span class="pill ${r.late > 30 ? "bad" : "warn"}">${esc(t("rv.days", { n: F.num(r.late) }))}</span>`
  : `<span class="muted">${esc(t("rv.notDue"))}</span>`);

/* An invoice of the invoice export by number (e.g. the paid original of a corrective
   invoice): a link to it in the sales list, or just the number if it isn't there */
let invIdx = { of: null, map: null };
function invoiceLink(c, id) {
  if (invIdx.of !== S.invoices) invIdx = { of: S.invoices, map: new Map(S.invoices.map((i) => [`${i.c?.id}:${i.id}`, i])) };
  const i = invIdx.map.get(`${c.id}:${id}`);
  return i ? refLink({ t: "inv", id, c: c.id, d: i.date, cur: i.cur }) : esc(id);
}

/* "Állapot": days overdue, and whether it can be dunned (or from when) */
function stateCell(r) {
  const dun = r.dunnable ? ` <span class="pill bad" title="${esc(t("rv.dunSince", { d: F.date(r.dunning_due) }))}">${esc(t("rv.dunShort"))}</span>`
    : r.late > 0 && r.dunning_due && !r.credit ? `<span class="cell-sub" title="${esc(t("rv.dunFrom", { d: F.date(r.dunning_due) }))}">${esc(t("rv.dunFromShort", { d: F.date(r.dunning_due) }))}</span>` : "";
  // a corrective invoice: the invoice it corrects; if that is no longer open, the amount is owed back
  const of = r.pair && r.credit ? `<span class="cell-sub">${creditedCell(r)}</span>`
    : r.credit && r.corrects ? `<span class="cell-sub" title="${esc(t("rv.origClosedHint"))}">↑ ${invoiceLink(r.c, r.corrects)} · ${esc(t("rv.origClosed"))}</span>` : "";
  return `<span class="state">${latePill(r)}${dun}</span>${of}${dunnedMark(r.c, r)}`;
}

/* "Helyesbítve": on the invoice the corrected part, on the corrective invoice the invoice it corrects */
function creditedCell(r) {
  if (!r.pair) return "";
  const to = `#receivables?q=${encodeURIComponent(r.pair.split(":")[1])}&age=linked`;
  const tip = r.partners.map((p) => `${t(p.credit ? (p.link_kind === "offset" ? "rv.offsetItem" : "rv.doc.corrective") : "rv.invoice")} ${p.id} · ${F.date(p.date)} · ${F.money(p.open, p.cur)}`).join("\n");
  return r.credit
    ? `<a href="${to}" class="rv-link" data-tip="${esc(t(r.link_kind === "offset" ? "rv.offsetOf" : "rv.creditFor", { id: r.corrects || r.offsets || r.id }) + "\n" + tip)}">↑ ${esc(r.corrects || r.offsets || r.id)}</a>`
    : `<a href="${to}" class="rv-link" data-tip="${esc(tip)}">${esc(F.money(-r.credited, r.cur))}</a>`;
}

function renderReceivables(main) {
  if (!S.hasReceivables) {
    main.innerHTML = `<section class="card"><div class="empty-state">${esc(t("rv.noExport"))}</div></section>`;
    return;
  }
  const p = current.params;
  const pms = [...S.managers.keys()].filter((k) => k !== NONE).sort((a, b) => a.localeCompare(b, F.loc));
  let shown = [], shownCols = [];
  filteredView(main, [
    fSearch("q", "rv.search"),
    fSelect("pm", "f.allManagers", [...pms.map((k) => [k, k]), ...(S.managers.has(NONE) ? [[NONE, t("none")]] : [])]),
  ].join(""), (host) => {
    const words = (p.get("q") || "").toLowerCase().split(/\s+/).filter(Boolean);
    // the filters (Ügyintéző, search) apply to everything below; the age choice only to the table
    const base = S.receivables.filter((r) => (!p.get("pm") || pmKey(r.c) === p.get("pm")) &&
      words.every((w) => r.c._s.includes(w) || String(r.id).toLowerCase().includes(w) || (r.pair || "").toLowerCase().includes(w)));
    const age = RV_AGES.find(([k]) => k === (p.get("age") || "")) || RV_AGES[0];
    const rows = base.filter(age[1]);
    const late = base.filter((r) => r.late > 0), dun = base.filter((r) => r.dunnable);
    const notDue = base.filter(rvAge("notdue"));
    const oldest = late.filter((r) => r.rest > 0).reduce((a, r) => (!a || r.late > a.late ? r : a), null);
    const tile = (label, value, sub, hl = false) => `<div class="kpi${hl ? " hl" : ""}"><div class="label">${esc(label)}</div><div class="value">${value}</div><div class="sub">${sub}</div></div>`;
    const big = (c, mixRows) => bigAmount(c / 100, "HUF", mixTip(recvMix(mixRows)));
    const ageBtn = ([k], label) => {
      const list = base.filter(RV_AGES.find(([x]) => x === k)[1]);
      return `<button type="button" data-age="${k}" aria-pressed="${k === age[0]}"><b>${esc(label)}</b>
        <span>${esc(F.num(list.length))} · ${esc(compactMoney(rvHuf(list) / 100, "HUF"))}</span></button>`;
    };
    const byPartner = p.get("rv") === "partners";
    host.innerHTML = `
      <section class="kpis">
        ${tile(t("rv.kpi.late"), big(rvHuf(late), late), esc(t("rv.kpi.lateSub", { n: F.num(late.length), c: F.num(new Set(late.map((r) => r.c)).size) })), true)}
        ${tile(t("rv.kpi.dun"), big(rvHuf(dun), dun), esc(t("rv.kpi.dunSub", { n: F.num(dun.length) })))}
        ${tile(t("rv.kpi.notDue"), big(rvHuf(notDue), notDue), esc(t("rv.kpi.notDueSub", { n: F.num(notDue.length) })))}
        ${tile(t("rv.kpi.oldest"), oldest ? esc(t("rv.days", { n: F.num(oldest.late) })) : "–",
          oldest ? `${custLink(oldest.c)} · ${esc(oldest.id)}` : "")}
      </section>
      <section class="card rv-ages">
        <div class="seg rv-age" role="group">${[
          [RV_AGES[0], t("rv.age.all")], [RV_AGES[1], t("rv.age.late")], [RV_AGES[2], t("rv.age.recent")], [RV_AGES[3], t("rv.age.dun")],
          [RV_AGES[4], t("rv.age.notDue")], [RV_AGES[5], t("rv.age.credit")],
          ...(base.some((r) => r.pair) ? [[RV_AGES[6], t("rv.age.linked")]] : []),
        ].map(([a, l]) => ageBtn(a, l)).join("")}</div>
        <div class="row rv-viewrow">
          <div class="seg" role="group">${[["", t("rv.view.items")], ["partners", t("rv.view.partners")]].map(([v, l]) =>
            `<button type="button" data-rv="${v}" aria-pressed="${(v === "partners") === byPartner}">${esc(l)}</button>`).join("")}</div>
          <span class="muted rv-note">${esc(t("rv.note", { date: F.dateTime(new Date(S.meta.sources?.receivables?.exported_at || S.meta.generated_at)) }))}</span>
        </div>
      </section>
      <section class="card"><div id="rv-table"></div></section>`;

    if (byPartner) {
      const groups = new Map();
      for (const r of rows) {
        const g = groups.get(r.c) || groups.set(r.c, { c: r.c, rows: [] }).get(r.c);
        g.rows.push(r);
      }
      const list = [...groups.values()].map((g) => {
        const lt = g.rows.filter((r) => r.late > 0);
        return { ...g, lateN: lt.length, lateHuf: rvHuf(lt), oldest: Math.max(0, ...lt.filter((r) => r.rest > 0).map((r) => r.late)), dunHuf: rvHuf(g.rows.filter((r) => r.dunnable)),
          notDueHuf: rvHuf(g.rows.filter(rvAge("notdue"))), creditHuf: rvHuf(g.rows.filter(rvAge("credit"))), balance: rvHuf(g.rows) };
      });
      const m = (k) => (g) => (g[k] ? tipWrap(esc(rvMoney(g[k])), "") : `<span class="muted">–</span>`);
      shownCols = [
        { key: "name", label: t("off.customer"), value: (g) => g.c.name, html: (g) => custLink(g.c), wrap: true },
        { key: "pm", label: t("col.manager"), value: (g) => pmName(pmKey(g.c)), html: (g) => pmLink(pmKey(g.c)) },
        { key: "lateN", label: t("rv.col.lateN"), num: true, value: (g) => g.lateN },
        { key: "lateHuf", label: t("rv.col.lateHuf"), num: true, value: (g) => g.lateHuf / 100, html: (g) => (g.lateHuf ? `<b>${tipWrap(esc(rvMoney(g.lateHuf)), mixTip(recvMix(g.rows.filter((r) => r.late > 0))))}</b>` : `<span class="muted">–</span>`) },
        { key: "oldest", label: t("rv.col.oldest"), num: true, value: (g) => g.oldest || null, html: (g) => (g.oldest ? latePill({ late: g.oldest }) : "") },
        { key: "dunHuf", label: t("rv.col.dunHuf"), num: true, value: (g) => g.dunHuf / 100, html: m("dunHuf") },
        { key: "notDueHuf", label: t("rv.col.notDueHuf"), num: true, value: (g) => g.notDueHuf / 100, html: m("notDueHuf") },
        { key: "creditHuf", label: t("rv.col.creditHuf"), num: true, value: (g) => g.creditHuf / 100, html: m("creditHuf") },
        { key: "balance", label: t("rv.col.balance"), num: true, value: (g) => g.balance / 100, html: (g) => tipWrap(esc(rvMoney(g.balance)), mixTip(recvMix(g.rows))) },
        ...(can("dunning") ? [{ key: "dunAct", label: "", value: () => "", noCsv: true, html: (g) => dunButton(g.c) }] : []),
      ];
      shown = drawTable($("#rv-table", host), { id: "receivables-partners", sortParam: "psort", columns: shownCols, rows: list, defaultSort: "-lateHuf", pageSize: 50,
        totals: esc(t("rv.total", { n: F.num(rows.length), amount: rvMoney(rvHuf(rows)) })) });
    } else {
      shownCols = [
        // what the screen shows; the CSV has every detail (csvOnly columns)
        { key: "name", label: t("off.customer"), value: (r) => r.c.name, html: (r) => custLink(r.c), wrap: true },
        { key: "pm", label: t("col.manager"), value: (r) => pmName(pmKey(r.c)), html: (r) => pmLink(pmKey(r.c)) },
        { key: "id", label: t("rv.col.doc"), value: (r) => r.id,
          html: (r) => `${refLink({ t: "inv", id: r.id, c: r.c.id, d: r.date, cur: r.cur })}<span class="cell-sub">${esc(F.date(r.date))}</span>` },
        { key: "date", label: t("col.invDate"), value: (r) => r.date, csvOnly: true },
        { key: "due", label: t("rv.col.due"), value: (r) => r.due, html: (r) => esc(F.date(r.due)) },
        { key: "late", label: t("rv.col.state"), value: (r) => (r.pair ? r.pairLate : r.credit && !r.late ? -1 : r.late), html: stateCell,
          csv: (r) => r.late || 0, csvLabel: t("rv.col.lateDays") },
        { key: "dun", label: t("rv.col.dun"), value: (r) => (r.dunnable ? F.date(r.dunning_due) : ""), csvOnly: true },
        { key: "open", label: t("rv.col.open"), num: true, value: (r) => r.open_huf, csv: (r) => r.open,
          html: (r) => `${fx(F.money(r.open, r.cur), r.cur, cents(r.open_huf))}${r.pair && !r.credit
            ? `<span class="cell-sub">${esc(t(r.link_kind === "offset" ? "rv.offsetBy" : "rv.correctedBy"))} ${creditedCell(r)}</span>`
            : r.partly && !r.credit ? `<span class="cell-sub" title="${esc(t("rv.partly"))}">${esc(t("rv.ofAmount", { a: F.money(r.amount, r.cur) }))}</span>` : ""}` },
        { key: "credited", label: t("rv.col.credited"), num: true, value: (r) => (r.pair ? r.credited : null), csvOnly: true },
        { key: "rest", label: t("rv.col.rest"), num: true, value: (r) => r.rest_huf, csv: (r) => r.rest,
          html: (r) => `<b>${esc(F.money(r.rest, r.cur))}</b>${r.cur !== "HUF" ? `<span class="cell-sub">${esc(F.money(r.rest_huf, "HUF"))}</span>` : ""}` },
        { key: "cur", label: t("col.currency"), value: (r) => r.cur, csvOnly: true },
        { key: "openHuf", label: t("rv.col.openHuf"), num: true, value: (r) => r.rest_huf, csvOnly: true },
        { key: "amount", label: t("rv.col.amount"), num: true, value: (r) => r.amount, csvOnly: true },
        { key: "kind", label: t("rv.col.kind"), value: (r) => (r.credit ? t("rv.doc." + (r.doc && r.doc !== "unknown" && r.doc !== "invoice" ? r.doc : "other")) : t("rv.invoice")), csvOnly: true },
        { key: "level", label: t("rv.col.level"), num: true, value: (r) => r.level || null, csvOnly: !rows.some((r) => r.level) },
        { key: "remark", label: t("rv.col.remark"), value: (r) => r.remark || r.external || "", wrap: true, csvOnly: !rows.some((r) => r.remark || r.external) },
        ...(can("dunning") ? [{ key: "dunAct", label: "", value: () => "", noCsv: true,
          html: (r) => (r.rest > 0 && r.late > 0 ? dunButton(r.c, t("dun.button"), r) : "") }] : []),
      ];
      shown = drawTable($("#rv-table", host), { id: "receivables-items", columns: shownCols, rows, defaultSort: "-late", pageSize: 50,
        group: (r) => r.pair, groupSort: rvPairSort, rowClass: (r) => (r.pair ? `rv-linked${r.credit ? " rv-linked-credit" : ""}` : ""),
        totals: esc(t("rv.total", { n: F.num(rows.length), amount: rvMoney(rvHuf(rows)) })) });
    }
  }, () => exportCsv(p.get("rv") === "partners" ? "kintlevosegek_partnerenkent" : "kintlevosegek", shownCols, shown), { outside: true });

  // age buttons and the items / partners switch (they redraw the results only)
  $(".results", main).addEventListener("click", (e) => {
    const age = e.target.closest("[data-age]"), view = e.target.closest("[data-rv]");
    if (!age && !view) return;
    if (age) setParams({ age: age.dataset.age });
    if (view) setParams({ rv: view.dataset.rv });
    tablePage["receivables-items"] = tablePage["receivables-partners"] = 0;
    viewUpdate();
  });
}

/* Customer page: what this customer owes today (only when there is something) */
function customerReceivablesCard(c) {
  if (!S.hasReceivables || !c.recv?.length) return "";
  // most overdue first; a credit right below the invoice it is linked to
  const key = (r) => (r.pair ? r.pairLate : r.late);
  const rows = [...c.recv].sort((a, b) => key(b) - key(a) || (a.pair || a.id).localeCompare(b.pair || b.id) || rvPairSort(a, b));
  const late = rows.filter((r) => r.late > 0);
  const anyLinked = rows.some((r) => r.pair);
  return `<section class="card">
    <div class="card-head"><h2>${esc(t("rv.custTitle"))}</h2>
      <span class="head-right"><span class="sub">${esc(t("rv.custSub", { late: rvMoney(rvHuf(late)), n: F.num(late.length), all: rvMoney(rvHuf(rows)) }))}</span>
      ${dunButton(c, t("dun.buttonLong"))}</span></div>
    <div class="table-wrap plain" style="max-height:360px;overflow:auto"><table>
      <thead><tr><th>${esc(t("col.invNumber"))}</th><th>${esc(t("rv.col.due"))}</th><th>${esc(t("rv.col.late"))}</th><th class="num">${esc(t("rv.col.open"))}</th>
        ${anyLinked ? `<th class="num">${esc(t("rv.col.credited"))}</th><th class="num">${esc(t("rv.col.rest"))}</th>` : ""}</tr></thead>
      <tbody>${rows.map((r) => `<tr${r.pair ? ` class="rv-linked${r.credit ? " rv-linked-credit" : ""}"` : ""}><td class="mono">${esc(r.id)}</td><td>${esc(F.date(r.due))}</td>
        <td>${stateCell(r)}</td>
        <td class="num">${fx(F.money(r.open, r.cur), r.cur, cents(r.open_huf))}</td>
        ${anyLinked ? `<td class="num">${creditedCell(r)}</td><td class="num"><b>${fx(F.money(r.rest, r.cur), r.cur, cents(r.rest_huf))}</b></td>` : ""}</tr>`).join("")}</tbody></table></div>
    <div class="card-foot"><a href="#receivables?q=${encodeURIComponent(c.id)}">${esc(t("rv.toTab"))}</a></div>
  </section>`;
}

registerView("receivables", renderReceivables, "kintlevosegek");
