"use strict";

/* ---------- Cikkek (article master) ----------
   The article export, as it is in proALPHA: the list with filters (kind, group and
   branch trees, product manager, state), a breakdown by group / branch / manager, and
   each article's own page. Only the fields that carry values are shown. */

const artName = (a) => a.name || a.id;
const artHref = (id) => `#article?id=${encodeURIComponent(id)}`;
const artLink = (a, text = artName(a)) => `<a href="${artHref(a.id)}">${esc(text)}</a>`;
const ART_STATES = [
  ["stats", (a) => !a.nostats],
  ["nostats", (a) => !!a.nostats],
];
/* The article type by the start of the number (kodlistak [cikkszam_fajtak]): shown as "Cikkfajta" */
const artType = (a) => a.type || t("art.typeUnknown", { c: a.type_code || "?" });
/* the proALPHA Cikkfajta (CF): "9 · Végtermék" */
const artCf = (a) => (a.kind_code != null ? `${a.kind_code} · ${a.kind || a.kind_code}` : "");
/* "Gyártott" / "Beszerzett" (by the number's start, else the CF's group) */
/* Késztermék (article numbers 91…): they show the unit weight in grams instead of the unit */
const ART_FINISHED = "91";
const isFinished = (a) => a.type_code === ART_FINISHED;
/* "343,1 g/db": the weight of one unit in grams, not rounded; "" for no weight */
const gramsText = (a) => (a.grams ? `${F.exact(a.grams)} g/${a.unit || "db"}` : "");
const madeLabel = (a) => (a.made === true ? t("art.made") : a.made === false ? t("art.bought") : "");
/* The tree path of a code as text: "Extruder › Extruder lemez › PET lemez" */
const treePath = (path, names, from = 1) => path.slice(from).map((c) => names[c] || c).join(" › ");
/* the badges of an article's state */
const artBadges = (a) => (a.nostats ? `<span class="pill">${esc(t("art.st.nostats"))}</span>` : "");

/* Options of a tree filter: every code used by an article and its parents, indented, with counts */
function treeOptions(list, key, names) {
  const count = new Map();
  for (const a of list) for (const c of a[key]) count.set(c, (count.get(c) || 0) + 1);
  const codes = [...count.keys()].filter((c) => c !== "P").sort();
  const depth = (c) => list.find((a) => a[key].includes(c))?.[key].indexOf(c) ?? 1;
  return codes.map((c) => [c, `${"   ".repeat(Math.max(0, depth(c) - 1))}${names[c] || c} (${F.num(count.get(c))})`]);
}

function renderArticles(main) {
  if (!S.hasArticles) {
    main.innerHTML = `<section class="card"><div class="empty-state">${esc(t("art.noExport"))}</div></section>`;
    return;
  }
  const p = current.params;
  const all = S.articles;
  // the types (by the number's start), most articles first; the proALPHA CFs for their own filter
  const typeCount = new Map();
  for (const a of all) typeCount.set(a.type_code, (typeCount.get(a.type_code) || 0) + 1);
  const types = [...typeCount].sort((x, y) => y[1] - x[1]).map(([c]) => c);
  const typeName = (c) => S.articleCodes.type?.[c] || t("art.typeUnknown", { c });
  const cfs = new Map();
  for (const a of all) if (a.kind_code != null) cfs.set(a.kind_code, a.kind || a.kind_code);
  const managers = [...new Set(all.map((a) => a.manager).filter(Boolean))].sort((x, y) => x.localeCompare(y, F.loc));
  let shown = [], shownCols = [];
  filteredView(main, [
    fSearch("q", "art.search"),
    fSelect("kind", "art.allKinds", [...types.map((c) => [c, `${typeName(c)} (${c}…)`]),
      ["made", `${t("art.made")} (${t("art.allOf")})`], ["bought", `${t("art.bought")} (${t("art.allOf")})`]]),
    fSelect("cf", "art.allCfs", [...cfs].sort((a, b) => +a[0] - +b[0]).map(([c, n]) => [c, `${c} · ${n}`])),
    fSelect("group", "art.allGroups", treeOptions(all, "groupPath", S.articleCodes.group)),
    fSelect("branch", "art.allBranches", treeOptions(all, "branchPath", S.articleCodes.branch)),
    fSelect("pm", "art.allManagers", managers.map((m) => [m, m])),
    fSelect("state", "art.allStates", ART_STATES.map(([k]) => [k, t("art.st." + k)])),
    fSelect("w", "art.allWeights", [["set", t("art.w.set")], ["empty", t("art.w.empty")]]),
  ].join(""), (host) => {
    const words = searchWords(p.get("q") || "");
    const kind = p.get("kind"), state = ART_STATES.find(([k]) => k === p.get("state"));
    // the unit weight filter is only for Késztermék: hidden (and cleared) for any other kind
    const wSel = main.querySelector('[data-param="w"]');
    if (kind !== ART_FINISHED && p.get("w")) setParams({ w: "" });
    if (wSel) { wSel.style.display = kind === ART_FINISHED ? "" : "none"; wSel.value = p.get("w") || ""; }
    const w = p.get("w");
    // everything but the kind and state filters: the tiles count within this, so clicking one doesn't empty the others
    const base = all.filter((a) => (!words.length || searchMatch(words, a._s))
      && (!p.get("group") || a.groupPath.includes(p.get("group")))
      && (!p.get("branch") || a.branchPath.includes(p.get("branch")))
      && (!p.get("pm") || a.manager === p.get("pm"))
      && (!p.get("cf") || a.kind_code === p.get("cf")));
    const rows = base.filter((a) => (!kind || (kind === "made" ? a.made === true : kind === "bought" ? a.made === false : a.type_code === kind))
      && (!state || state[1](a))
      && (!w || (isFinished(a) && (w === "set" ? !!a.grams : !a.grams))));
    const n = (f) => base.filter(f).length;
    // clickable tiles: all, then one per type (number start); each sets the kind filter (again: off)
    const tiles = [
      { label: t("art.kpi.all"), count: base.length, sub: base.length === all.length ? t("art.kpi.allSub") : t("art.kpi.ofAll", { n: F.num(all.length) }),
        set: { kind: "", state: "", w: "" }, on: !kind && !state },
      ...types.flatMap((c) => [
        { label: typeName(c), count: n((a) => a.type_code === c), sub: t("art.kpi.start", { c }), set: { kind: c, state: "", w: "" }, on: kind === c && w !== "empty" },
        // right after Késztermék: how many have no unit weight (0 g)
        ...(c === ART_FINISHED ? [{ label: t("art.kpi.noGrams"), count: n((a) => isFinished(a) && !a.grams), sub: t("art.kpi.noGramsSub"), unit: true,
          set: { kind: ART_FINISHED, state: "", w: "empty" }, on: kind === ART_FINISHED && w === "empty" }] : []),
      ]),
    ];
    const tileHtml = (x, i) => `<a class="kpi${x.on ? " hl" : ""}" href="#articles" data-arttile="${i}" aria-pressed="${x.on}">
      <div class="label"${x.unit ? ' style="text-transform:none"' : ""}>${esc(x.label)}</div><div class="value">${esc(F.num(x.count))}</div><div class="sub">${esc(x.sub)}</div></a>`;
    // how many articles per group / branch / product manager (the first level of the trees), click: filter
    const by = (label, keyOf, param) => {
      const m = new Map();
      for (const a of rows) { const k = keyOf(a); if (k) m.set(k, (m.get(k) || 0) + 1); }
      const items = [...m].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, v]) => ({
        label: `<a href="#articles" data-artset="${esc(param)}" data-artval="${esc(k)}">${esc(label(k))}</a>`, value: v, tip: `${label(k)}: ${F.num(v)}` }));
      return items.length ? hbars(items, (v) => F.num(v)) : `<div class="empty-state">–</div>`;
    };
    const g = S.articleCodes.group, br = S.articleCodes.branch;
    // Tételesen / Bontás: the table or the breakdown in the same card; the choice is remembered
    let saved = null;
    try { saved = localStorage.getItem("artView"); } catch { /* no storage */ }
    const view = (p.get("v") || saved) === "by" ? "by" : "list";
    host.innerHTML = `
      <section class="kpis kpis-compact art-kpis">${tiles.map(tileHtml).join("")}</section>
      <section class="card">
        <div class="row rv-viewrow"><div class="seg" role="group">${[["list", t("art.view.list")], ["by", t("art.view.by")]].map(([v, l]) =>
          `<button type="button" data-artv="${v}" aria-pressed="${v === view}">${esc(l)}</button>`).join("")}</div>
          <span class="muted rv-note">${esc(t("art.note", { date: F.dateTime(new Date(S.meta.sources?.articles?.exported_at || S.meta.generated_at)) }))}</span></div>
        <div id="art-body"></div>
      </section>`;
    host._artTiles = tiles;
    shownCols = articleColumns();
    const body = $("#art-body", host);
    if (view === "by") {
      body.innerHTML = `<div class="grid-3">
          <div><h3>${esc(t("art.col.group"))}</h3>${by((c) => g[c] || c, (a) => a.groupPath[1], "group")}</div>
          <div><h3>${esc(t("art.col.branch"))}</h3>${by((c) => br[c] || c, (a) => a.branchPath[1], "branch")}</div>
          <div><h3>${esc(t("art.col.manager"))}</h3>${by((m) => m, (a) => a.manager, "pm")}</div></div>`;
      shown = rows;
      return;
    }
    shown = drawTable(body, { id: "articles", columns: shownCols, rows, defaultSort: "id", pageSize: 50 });
  }, () => exportCsv("cikkek", shownCols, shown), { outside: true });

  // tiles and breakdown bars set a filter, and the filter row shows it
  const results = $(".results", main);
  results.addEventListener("click", (e) => {
    const vb = e.target.closest("[data-artv]");
    if (vb) {
      const v = vb.dataset.artv === "by" ? "by" : "list";
      try { localStorage.setItem("artView", v); } catch { /* no storage */ }
      setParams({ v: v === "by" ? "by" : "" });
      viewUpdate();
      return;
    }
    const tile = e.target.closest("[data-arttile]"), bar = e.target.closest("[data-artset]");
    if (!tile && !bar) return;
    e.preventDefault();
    const x = tile && results._artTiles[+tile.dataset.arttile];
    const set = tile ? (x.on && +tile.dataset.arttile ? { kind: "", state: "", w: "" } : x.set) : { [bar.dataset.artset]: bar.dataset.artval };
    setParams({ ...set, v: "" });
    if (bar) try { localStorage.setItem("artView", "list"); } catch { /* no storage */ }
    for (const [k, v] of Object.entries(set)) {
      const el = main.querySelector(`[data-param="${k}"]`);
      if (el) el.value = v;
    }
    tablePage[current.view] = 0;
    viewUpdate();
  });
}

function articleColumns() {
  const g = S.articleCodes.group, b = S.articleCodes.branch;
  return [
    { key: "id", label: t("art.col.id"), value: (a) => a.id, html: (a) => `<a class="mono" href="${artHref(a.id)}">${esc(a.id)}</a>` },
    { key: "name", label: t("art.col.name"), value: (a) => artName(a), wrap: true,
      html: (a) => `${artLink(a)}${a.old_code ? `<span class="cell-sub mono">${esc(a.old_code)}</span>` : ""}` },
    { key: "kind", label: t("art.col.kind"), value: (a) => artType(a),
      html: (a) => `${esc(artType(a))}<span class="cell-sub">${esc(madeLabel(a))}</span>` },
    { key: "cf", label: t("art.col.cf"), value: (a) => artCf(a), html: (a) => esc(a.kind || a.kind_code || ""), wrap: true },
    { key: "grams", label: t("art.col.grams"), value: (a) => (isFinished(a) ? a.grams ?? "" : ""), num: true,
      html: (a) => (isFinished(a) ? (a.grams ? esc(gramsText(a)) : `<span class="muted">–</span>`) : "") },
    { key: "group", label: t("art.col.group"), value: (a) => a.group || "", wrap: true,
      html: (a) => `<span title="${esc(treePath(a.groupPath, g))}">${esc(a.group || a.group_code || "")}</span><span class="cell-sub">${esc(g[a.groupPath[1]] || "")}</span>` },
    { key: "branch", label: t("art.col.branch"), value: (a) => a.branch || "", wrap: true,
      html: (a) => `<span title="${esc(treePath(a.branchPath, b))}">${esc(a.branch || a.branch_code || "")}</span><span class="cell-sub">${esc(b[a.branchPath[1]] || "")}</span>` },
    { key: "pm", label: t("art.col.manager"), value: (a) => a.manager || "",
      html: (a) => (a.manager ? (S.managers.has(a.manager) ? pmLink(a.manager) : esc(a.manager)) : "") },
    { key: "selection", label: t("art.col.selection"), value: (a) => a.selection || "", csvOnly: true },
    { key: "unit", label: t("art.col.unit"), value: (a) => a.unit || "" },
    { key: "weight", label: t("art.col.gramsAll"), value: (a) => a.grams ?? "", csvOnly: true },
    { key: "old", label: t("art.col.old"), value: (a) => a.old_code || "", csvOnly: true },
    { key: "search", label: t("art.col.search"), value: (a) => a.search_term || "", csvOnly: true },
    { key: "made", label: t("art.col.made"), value: (a) => madeLabel(a), csvOnly: true },
    { key: "state", label: t("art.col.state"), value: (a) => (a.nostats ? t("art.st.nostats") : ""), csvOnly: true },
  ];
}

/* ---------- one article ---------- */

function renderArticle(main) {
  const id = current.params.get("id");
  const a = S.articleById?.get(id);
  if (!a) {
    main.innerHTML = `<div class="notice bad">${esc(t("art.notFound", { id }))}</div><a class="back" href="#articles">${esc(t("art.back"))}</a>`;
    return;
  }
  document.title = `${artName(a)} – ${t("app.title")}`;
  const g = S.articleCodes.group, b = S.articleCodes.branch;
  const row = (label, value) => (value ? `<div><dt>${esc(label)}</dt><dd>${value}</dd></div>` : "");
  const chip = (label, value, href) => (value ? `<a class="chip" href="${href}"><b>${esc(label)}</b>${esc(value)}</a>` : "");
  const tree = (path, names, param) => path.slice(1).map((c) => `<a href="#articles?${param}=${encodeURIComponent(c)}">${esc(names[c] || c)}</a>`).join(" › ");
  const src = S.meta.sources?.articles;
  const same = a.search_term ? S.articles.filter((x) => x !== a && x.search_term === a.search_term) : [];
  const tile = (label, value, sub) => `<div class="kpi"><div class="label">${esc(label)}</div><div class="value">${value}</div><div class="sub">${sub}</div></div>`;
  main.innerHTML = `
    <a class="back" href="#articles">← ${esc(t("art.back"))}</a>
    <section class="cust-head">
      <div class="avatar" aria-hidden="true">${esc(initials(artName(a)))}</div>
      <div>
        <div class="eyebrow">${esc(t("art.label"))} · ${esc(a.id)}</div>
        <h1>${esc(artName(a))}</h1>
        <div class="chips">
          ${chip(t("art.col.kind"), artType(a), `#articles?kind=${encodeURIComponent(a.type_code || "")}`)}
          ${chip(t("art.col.cf"), a.kind, `#articles?cf=${encodeURIComponent(a.kind_code || "")}`)}
          ${chip(t("art.col.group"), a.group, `#articles?group=${encodeURIComponent(a.group_code || "")}`)}
          ${chip(t("art.col.branch"), a.branch, `#articles?branch=${encodeURIComponent(a.branch_code || "")}`)}
          ${a.nostats ? `<span class="chip"><b>${esc(t("art.st.nostats"))}</b></span>` : ""}
        </div>
      </div>
      <div class="cust-contact">
        ${a.old_code ? `<div class="eyebrow">${esc(t("art.col.old"))}</div><div class="mono">${esc(a.old_code)}</div>` : ""}
        ${a.manager ? `<div class="eyebrow">${esc(t("art.col.manager"))}</div><div>${S.managers.has(a.manager) ? pmLink(a.manager) : esc(a.manager)}</div>` : ""}
      </div>
    </section>
    <section class="kpis">
      ${tile(t("art.col.kind"), esc(artType(a)), esc([madeLabel(a), a.kind && `CF: ${a.kind}`].filter(Boolean).join(" · ")))}
      ${isFinished(a) ? tile(t("art.col.grams"), esc(gramsText(a) || "–"), a.grams ? "" : esc(t("art.w.empty")))
        : tile(t("art.col.unit"), esc(a.unit || "–"), a.grams ? esc(gramsText(a)) : "")}
      ${tile(t("art.col.group"), esc(a.group || "–"), esc(g[a.groupPath[1]] || ""))}
      ${tile(t("art.col.branch"), esc(a.branch || "–"), esc(b[a.branchPath[1]] || ""))}
    </section>
    <div class="cust-grid">
      <div class="stack">
        <section class="card">
          <div class="card-head"><h2>${esc(t("art.basic"))}</h2>${src ? `<span class="src">${esc(src.file)}</span>` : ""}</div>
          <dl class="rows">
            ${row(t("art.col.name"), esc(artName(a)))}
            ${row(t("art.col.kind"), `${esc(artType(a))} <span class="muted mono">${esc(a.type_code || "")}…</span>`)}
            ${row(t("art.col.cf"), esc(artCf(a)))}
            ${row(t("art.col.group"), a.groupPath.length ? `${tree(a.groupPath, g, "group")} <span class="muted mono">${esc(a.group_code)}</span>` : "")}
            ${row(t("art.col.branch"), a.branchPath.length ? `${tree(a.branchPath, b, "branch")} <span class="muted mono">${esc(a.branch_code)}</span>` : "")}
            ${isFinished(a) ? row(t("art.col.grams"), esc(gramsText(a)) || `<span class="muted">${esc(t("art.w.empty"))}</span>`)
              : `${row(t("art.col.unit"), esc(a.unit))}${row(t("art.col.weight"), esc(gramsText(a)))}`}
            ${row(t("art.col.volume"), a.volume ? `${esc(F.num(a.volume))} dm³` : "")}
          </dl>
        </section>
        <section class="card">
          <div class="card-head"><h2>${esc(t("art.material"))}</h2></div>
          <dl class="rows">
            ${row(t("art.col.batch"), esc(a.batch))}
            ${row(t("art.col.material"), a.material ? `<span class="mono">${esc(a.material)}</span>` : "")}
            ${row(t("art.col.origin"), a.origin_country ? esc(F.country(a.origin_country)) : "")}
          </dl>
        </section>
        ${same.length ? `<section class="card">
          <div class="card-head"><h2>${esc(t("art.same"))}</h2><span class="src">${esc(a.search_term)}</span></div>
          <div class="table-wrap plain"><table><tbody>${same.slice(0, 20).map((x) => `<tr><td class="mono"><a href="${artHref(x.id)}">${esc(x.id)}</a></td>
            <td class="cell-wrap">${artLink(x)} ${artBadges(x)}</td><td class="muted">${esc(x.group || "")}</td></tr>`).join("")}</tbody></table></div>
          ${same.length > 20 ? `<div class="card-foot"><a href="#articles?q=${encodeURIComponent(a.search_term)}">+${F.num(same.length - 20)}</a></div>` : ""}
        </section>` : ""}
      </div>
      <div class="stack">
        <section class="card">
          <div class="card-head"><h2>${esc(t("art.ids"))}</h2></div>
          <dl class="rows">
            ${row(t("art.col.id"), `<span class="mono">${esc(a.id)}</span>`)}
            ${row(t("art.col.old"), a.old_code ? `<span class="mono">${esc(a.old_code)}</span>` : "")}
            ${row(t("art.col.selection"), esc(a.selection))}
            ${row(t("art.col.search"), esc(a.search_term))}
          </dl>
        </section>
        <section class="card">
          <div class="card-head"><h2>${esc(t("art.sales"))}</h2></div>
          <dl class="rows">
            ${row(t("art.col.manager"), a.manager ? `${S.managers.has(a.manager) ? pmLink(a.manager) : esc(a.manager)}${a.manager_user && a.manager_user !== a.manager ? ` <span class="muted mono">${esc(a.manager_user)}</span>` : ""}` : "")}
            ${row(t("art.stats"), esc(t(a.nostats ? "art.statsNo" : "art.statsYes")))}
          </dl>
        </section>
        <section class="card">
          <div class="card-head"><h2>${esc(t("art.log"))}</h2></div>
          <dl class="rows">
            ${row(t("art.created"), a.created ? `${esc(F.date(a.created))}${a.creator ? ` · ${esc(a.creator)}` : ""}` : "")}
            ${row(t("art.changed"), a.changed ? `${esc(F.date(a.changed))}${a.changer ? ` · ${esc(a.changer)}` : ""}` : "")}
          </dl>
          <div class="card-foot">${esc(t("art.logNote"))}</div>
        </section>
      </div>
    </div>`;
}

/* The Ügyintéző page: the articles they are the product manager of */
function managerArticlesCard(key) {
  const m = S.managers.get(key);
  if (!S.hasArticles || !m?.articles?.length) return "";
  const list = m.articles;
  const byGroup = new Map();
  for (const a of list) { const k = S.articleCodes.group[a.groupPath[1]] || "–"; byGroup.set(k, (byGroup.get(k) || 0) + 1); }
  return `<section class="card">
    <div class="card-head"><h2>${esc(t("art.mgrTitle"))}</h2><span class="sub">${esc(t("art.mgrSub", { n: F.num(list.length) }))}</span></div>
    <dl class="rows">${[...byGroup].sort((x, y) => y[1] - x[1]).map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(F.num(v))}</dd></div>`).join("")}</dl>
    <div class="card-foot"><a href="#articles?pm=${encodeURIComponent(key)}">${esc(t("art.mgrAll"))}</a></div>
  </section>`;
}

registerView("articles", renderArticles, "cikkek");
registerView("article", renderArticle, "cikkek");
