"use strict";

/* ---------- NAV (Online Számla, OSZLA) ----------
   Whether each invoice was sent to the tax authority: the OSZLA export, joined to the
   invoices by the internal document ID (importer/nav.py). Status codes and their names
   come from kodlistak.toml [oszla_allapotok]; codes not named there yet show as the code.
   Done: accepted (2) or processed by hand (6). "Stuck": not done for more than NAV_STUCK_DAYS days. */

const NAV_ACCEPTED = "2";
const NAV_DONE = ["2", "6"];   // accepted by NAV, or processed by hand
const NAV_STUCK_DAYS = 3;
/* the tiles: statuses in groups, the ones needing attention first, the accepted ones last */
const NAV_GROUPS = [
  { key: "failed", codes: ["3", "5"], alert: true },   // rejected by NAV, sending failed
  { key: "pending", codes: ["0", "1"] },               // not sent yet, sent (no answer yet)
  { key: "done", codes: NAV_DONE },                    // accepted, processed by hand
];
const navGroupOf = (key) => NAV_GROUPS.find((g) => g.key === key);

const navStatusName = (code) => (code == null ? t("oszla.st.none") : S.navCodes[code] || t("oszla.st.unknown", { c: code }));
/* the status as a coloured pill: accepted green, sent blue-ish (warn), not sent / unknown red */
function navPill(code) {
  const cls = NAV_DONE.includes(code) ? "ok" : code === "1" ? "warn" : "bad";
  return `<span class="pill ${cls}" title="${esc(`OSZLA St ${code ?? "–"}`)}">${esc(code ?? "–")} · ${esc(navStatusName(code))}</span>`;
}
const navStuck = (x) => !NAV_DONE.includes(x.status) && x.date && daysBetween(x.date, TODAY) > NAV_STUCK_DAYS;
/* a status without a name in kodlistak.toml yet (3, 5, …) */
const navOther = (x) => x.status == null || !S.navCodes[x.status];
/* short tile title of a status: the known ones have one, the rest use their name */
const navShort = (c) => (["0", "1", "2", "3", "5", "6"].includes(c) ? t("oszla.short." + c) : navStatusName(c));
const navWhen = (iso) => (iso ? `${F.date(iso.slice(0, 10))}${iso.length > 10 ? ` ${iso.slice(11, 16)}` : ""}` : "");

function renderNav(main) {
  if (!S.hasNav) {
    main.innerHTML = `<section class="card"><div class="empty-state">${esc(t("oszla.noExport"))}</div></section>`;
    return;
  }
  const p = current.params;
  const all = S.nav;
  const codes = [...new Set([...Object.keys(S.navCodes), ...all.map((x) => x.status).filter((c) => c != null)])]
    .sort((a, b) => +a - +b);
  let shown = [], shownCols = [];
  filteredView(main, [
    fSearch("q", "oszla.search"),
    fSelect("st", "oszla.allStatuses", [["stuck", t("oszla.stuck", { n: NAV_STUCK_DAYS })],
      ...NAV_GROUPS.map((g) => [g.key, `${t("oszla.grp." + g.key)} (${g.codes.join(", ")})`]),
      ...codes.map((c) => [c, `${c} · ${navStatusName(c)}`]), ["missing", t("oszla.kpi.missing")], ["other", t("oszla.kpi.other")]]),
    fDate("from", "f.fromDate"), fDate("to", "f.toDate"),
  ].join(""), (host) => {
    const words = searchWords(p.get("q") || "");
    const from = p.get("from"), to = p.get("to"), st = p.get("st");
    // everything but the status filter: the tiles count within this
    const base = all.filter((x) => (!words.length || searchMatch(words, x._s))
      && (!from || (x.date && x.date >= from)) && (!to || (x.date && x.date <= to)));
    const grp = navGroupOf(st);
    const rows = base.filter((x) => !st || (st === "stuck" ? navStuck(x) : st === "other" ? navOther(x) : st === "missing" ? !x.id
      : grp ? grp.codes.includes(x.status) : x.status === st));
    const n = (f) => base.filter(f).length;
    const other = codes.filter((c) => !S.navCodes[c]);
    // a group's tile: its count, and under it the count of each status in it ("3 elutasítva · 2 sikertelen")
    const group = (g) => ({ label: t("oszla.grp." + g.key), count: n((x) => g.codes.includes(x.status)), set: g.key, alert: g.alert,
      sub: g.codes.map((c) => `${F.num(n((x) => x.status === c))} ${navShort(c).toLowerCase()}`).join(" · ") });
    const [failed, pending, done] = NAV_GROUPS.map(group);
    const tiles = [
      failed,
      { label: t("oszla.kpi.stuck"), count: n(navStuck), sub: t("oszla.kpi.stuckSub", { n: NAV_STUCK_DAYS }), set: "stuck", alert: true },
      pending,
      ...(n((x) => !x.id) ? [{ label: t("oszla.kpi.missing"), count: n((x) => !x.id), sub: t("oszla.kpi.missingSub"), set: "missing" }] : []),
      ...(other.length ? [{ label: t("oszla.kpi.other"), count: n(navOther), sub: t("oszla.kpi.otherSub", { c: other.join(", ") }), set: "other" }] : []),
      done,
    ];
    host._navTiles = tiles;
    const src = S.meta.sources?.nav || {};
    host.innerHTML = `
      <section class="kpis kpis-compact nav-kpis">${tiles.map((x, i) => {
        const on = st === x.set;
        return `<a class="kpi${on ? " hl" : ""}" href="#nav" data-navtile="${i}" aria-pressed="${on}">
          <div class="label">${esc(x.label)}</div><div class="value${x.alert && x.count ? " delta-down" : ""}">${esc(F.num(x.count))}</div><div class="sub">${esc(x.sub)}</div></a>`;
      }).join("")}</section>
      <section class="card">
        <div class="row rv-viewrow"><span class="muted rv-note">${esc(t("oszla.note", { date: F.dateTime(new Date(src.exported_at || S.meta.generated_at)) }))}</span></div>
        <div id="nav-body"></div>
      </section>`;
    shownCols = navColumns();
    shown = drawTable($("#nav-body", host), { id: "nav", columns: shownCols, rows, defaultSort: "-date", pageSize: 50,
      rowClass: (x) => (navStuck(x) ? "nav-stuck" : "") });
  }, () => exportCsv("nav", shownCols, shown), { outside: true });

  const results = $(".results", main);
  results.addEventListener("click", (e) => {
    const tile = e.target.closest("[data-navtile]");
    if (!tile) return;
    e.preventDefault();
    const x = results._navTiles[+tile.dataset.navtile];
    const v = (p.get("st") || "") === x.set ? "" : x.set;   // again: off
    setParams({ st: v });
    const el = main.querySelector('[data-param="st"]');
    if (el) el.value = v;
    tablePage[current.view] = 0;
    viewUpdate();
  });
}

function navColumns() {
  return [
    { key: "date", label: t("col.invDate"), value: (x) => x.date || "", html: (x) => esc(F.date(x.date)) },
    { key: "id", label: t("col.invNumber"), value: (x) => x.id || "",
      html: (x) => (x.id ? refLink({ t: "inv", id: x.id, c: x.customer_id, d: x.date, cur: x.inv?.cur })
        : `<span class="muted" data-tip="${esc(`Owning_Obj: ${x.obj}`)}">${esc(t("oszla.notInInvoices"))}</span>`) },
    { key: "customer", label: t("off.customer"), value: (x) => x.c?.name || x.customer_id || "", html: (x) => (x.c ? custLink(x.c) : esc(x.customer_id || "")), wrap: true },
    { key: "obj", label: "Owning_Obj", value: (x) => x.obj || "", csvOnly: true },
    { key: "amount", label: amtWord(), num: true, value: (x) => (x.inv ? amtOf(x.inv) : null), html: (x) => (x.inv ? fxInv(x.inv) : "") },
    { key: "currency", label: t("col.currency"), value: (x) => x.inv?.cur || "", csvOnly: true },
    { key: "status", label: t("oszla.col.status"), value: (x) => `${x.status ?? ""} ${navStatusName(x.status)}`, html: (x) => navPill(x.status) },
    { key: "transaction", label: t("oszla.col.transaction"), value: (x) => x.transaction || "", html: (x) => `<span class="mono">${esc(x.transaction || "")}</span>` },
    { key: "changed", label: t("oszla.col.changed"), value: (x) => x.changed || x.created || "",
      html: (x) => `${esc(navWhen(x.changed || x.created))}<span class="cell-sub">${esc(x.changed ? x.changer || "" : x.creator || "")}</span>` },
    { key: "created", label: t("oszla.col.created"), value: (x) => x.created || "", csvOnly: true },
    { key: "creator", label: t("oszla.col.creator"), value: (x) => x.creator || "", csvOnly: true },
    { key: "changer", label: t("oszla.col.changer"), value: (x) => x.changer || "", csvOnly: true },
    { key: "comment", label: t("oszla.col.comment"), value: (x) => x.comment || "", csvOnly: true },
  ];
}

registerView("nav", renderNav, "oszla");
