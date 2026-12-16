"use strict";

/* ---------- data ---------- */

const S = {
  meta: null, customers: [], byId: new Map(), managers: new Map(), groups: new Map(),
  hasInvoices: false, invoiceCount: 0,
  hasPayments: false,   // only with a payment (cleared) column: open-invoice views
  hasOffers: false, offers: [],  // offers (BF = A): counted per Ügyintéző, never sales
  invoices: [],         // every invoice, with .c = its customer (for the sales view)
};

async function fetchJson(url) {
  const res = await fetch(url, { cache: "no-cache" });
  if (res.status === 401) toSignIn();   // the session ended: sign in again
  if (!res.ok) throw Object.assign(new Error(`${url}: HTTP ${res.status}`), { status: res.status });
  return res.json();
}

async function load() {
  try {
    if (!S.userChecked) { await loadUser(); S.userChecked = true; renderUserMenu(); applyModuleColors(); }
    await loadDunningLog();   // "utoljára felszólítva" (ui/dunning.js)
    const [meta, data] = await Promise.all([fetchJson("data/meta.json"), fetchJson("data/data.json")]);
    S.meta = meta;
    S.data = data;   // kept: a new period or setting re-indexes it
    index(data);
    S.checks = null; // recomputed for the new data
    renderChrome();
    renderPeriodSelect();
    route();
  } catch (e) {
    if (e.status === 401) return;   // on the way to the sign-in form
    $("#freshness").textContent = t("nodata");
    // 404: the importer has not written anything yet (e.g. a new server waiting for the first export)
    if (e.status === 404) { showBanner(t("banner.noImport")); return; }
    console.error(e);
    showBanner(t("banner.loadError", { msg: e.message }), true);
  }
}

/* Control › Modulok changes (order, start module, colours) reach every open page at the next
   check: the layout comes with /me. Not while the admin is on that page, editing it. */
async function refreshLayout() {
  if (!S.user || current.view === "modules") return;
  try {
    const me = await authCall("GET", "auth/api/me");
    if (JSON.stringify(me.layout || {}) === JSON.stringify(S.user.layout || {})) return;
    S.user.layout = me.layout;
    applyModuleColors();
    renderTabs();
  } catch { /* keep the layout we have */ }
}

async function poll() {
  await refreshLayout();
  try {
    const meta = await fetchJson("data/meta.json");
    if (!S.meta || meta.generated_at !== S.meta.generated_at) await load();
    else { renderFreshness(); renderTabs(); } // staleness changes with time
  } catch { /* keep showing the last good data */ }
}

/* {fields, rows} table form -> list of objects */
const expand = (t) => (!t ? null : Array.isArray(t) ? t : t.rows.map((r) => Object.fromEntries(t.fields.map((f, i) => [f, r[i]]))));

const pmKey = (c) => c.account_manager || NONE;
const pmName = (key) => (key === NONE ? t("none") : key);

/* Build lookups and statistics once per import. */
function index(data) {
  S.customers = (data.customers || []).map((c) => ({
    ...c,
    // Name from the code list, or the raw code if the list has no entry for it
    industryLabel: c.industry || c.industry_code || null,
    regionLabel: c.region || c.region_code || null,
    currencyLabel: c.currency || c.currency_code || null,
    isNew: !!c.created && c.created >= PERIOD.new,
    invoices: [],
    _s: searchKey(c.id, c.name, c.search_term, c.tax_number, c.eu_vat_number, c.group, c.supplier_id, c.account_manager, c.city),   // core/search.js
  }));
  S.byId = new Map(S.customers.map((c) => [c.id, c]));
  S.groups = new Map();
  for (const c of S.customers) if (c.group) (S.groups.get(c.group) || S.groups.set(c.group, []).get(c.group)).push(c);

  // Invoices, linked by customer number
  const invoices = expand(data.invoices);
  S.hasInvoices = !!invoices;
  S.invoiceCount = invoices?.length || 0;
  // Without a payment column every invoice would look open: open-invoice views are hidden then
  S.hasPayments = !!S.meta.sources?.invoices?.has_payments;
  S.invoices = [];
  for (const inv of invoices || []) {
    const c = S.byId.get(inv.customer_id);
    if (!c) continue; // reported by the importer
    const cur = inv.currency || inv.currency_code || c.currency || "";
    const due = inv.due || (inv.date && c.payment_terms != null ? addDays(inv.date, c.payment_terms) : null);
    const open = S.hasPayments && !inv.cleared;
    const x = { ...inv, c, cur, dueEff: due, dueEstimated: !inv.due && !!due, open,
      daysOverdue: open && due ? daysBetween(due, TODAY) : null };
    c.invoices.push(x);
    S.invoices.push(x);
  }
  for (const c of S.customers) c.invoices.sort((a, b) => (b.date || "").localeCompare(a.date || "") || b.id.localeCompare(a.id, undefined, { numeric: true }));
  // The viewed period ("all" starts at the earliest invoice), before any statistics
  S.firstDate = S.invoices.reduce((a, i) => (i.date && (!a || i.date < a) ? i.date : a), null)
    || S.customers.reduce((a, c) => (c.created && (!a || c.created < a) ? c.created : a), null);
  P = buildPeriod(periodKeySaved());
  for (const c of S.customers) c.st = customerStats(c);

  S.managers = new Map();
  for (const c of S.customers) {
    const k = pmKey(c);
    if (!S.managers.has(k)) S.managers.set(k, newManager(k));
    const m = S.managers.get(k);
    m.customers.push(c);
    m.count++;
    if (c.isNew) m.new30++;
    if (inCur(c.created)) m.newYtd++;
    if (c.country && c.country !== CONFIG.homeCountry) m.foreign++;
    // "devizás vevő": invoiced in a currency other than HUF in the viewed period
    const fxCurs = [...c.st.mixCur].filter(([cur, x]) => cur !== "HUF" && x.v).map(([cur]) => cur);
    if (fxCurs.length) { m.fxCustomers++; for (const cur of fxCurs) addTo(m.fxByCur, cur, 1); }
    if (c.created && (!m.last || c.created > m.last)) m.last = c.created;
    for (const [cur, v] of c.st.ytd) addTo(m.ytd, cur, v);
    mixMerge(m.mixCur, c.st.mixCur);
    mixMerge(m.mixPrev, c.st.mixPrev);
    m.hufCur += c.st.hufCur;
    m.hufPrev += c.st.hufPrev;
    for (const [cur, v] of c.st.prev) addTo(m.prev, cur, v);
    for (const [cur, v] of c.st.total) addTo(m.total, cur, v);
    for (const [cur, v] of c.st.open) addTo(m.open, cur, v);
    if (c.st.ytdCount + c.st.ytdCredits) m.active++;
    if (c.st.prevCount) m.activePrev++;
    for (const i of c.invoices) m.invoices.push(i);
  }
  // Offers: never sales. Each belongs to the Ügyintéző who issued it (the
  // document's Ügyintéző, paired with the manager names via kodlistak.toml
  // [ugyintezok]); without one, to the customer's Ügyintéző.
  const offers = expand(data.offers);
  S.hasOffers = !!offers && feature("ajanlatok");   // can be switched off in config/funkciok.toml
  S.offers = [];
  const byName = new Map([...S.managers.keys()].map((k) => [k.toLowerCase().replace(/\s+/g, " "), k]));
  const managerOf = (o, c) => {
    const clerk = (o.clerk || "").trim().replace(/\s+/g, " ");
    if (clerk) return byName.get(clerk.toLowerCase()) || clerk;
    return c ? pmKey(c) : NONE;
  };
  for (const o of offers || []) {
    const c = S.byId.get(o.customer_id);
    if (!c) continue; // reported by the importer
    const key = managerOf(o, c);
    if (!S.managers.has(key)) S.managers.set(key, newManager(key)); // issued offers, has no customers
    const x = { ...o, c, cur: o.currency || o.currency_code || c.currency || "", mgr: key };
    S.offers.push(x);
    const m = S.managers.get(key);
    m.offers.push(x);
    if (inCur(x.date)) { m.offersYtd++; m.offerCustomers.add(c); }
    else if (inPrev(x.date)) m.offersPrev++;
  }
  for (const m of S.managers.values()) m.offers.sort((a, b) => (b.date || "").localeCompare(a.date || "") || b.id.localeCompare(a.id, undefined, { numeric: true }));
  for (const m of S.managers.values()) m._s = searchKey(pmName(m.key));

  // Open items (Kintlévőségek): a snapshot from the open-items exports. One row per
  // open payment term; overdue = its due date is before today; dunnable = the dunning
  // date (proALPHA: due + 10 days) has passed too. Credits (negative) are never overdue.
  const recv = expand(data.receivables);
  S.hasReceivables = !!recv && feature("kintlevosegek");
  S.receivables = [];
  for (const c of S.customers) c.recv = [];
  for (const r of recv || []) {
    const c = S.byId.get(r.customer_id);
    if (!c) continue;
    // rest: what is left after a linked credit with the same number (importer: link_credits)
    // a corrective invoice linked to its open invoice (importer: classify_items): what is left of each
    const fix = r.link ? cents(r.corrected) * (r.open > 0 ? -1 : 1) : 0;
    const rest = (cents(r.open) + fix) / 100;
    const rest_huf = r.link && r.open ? Math.round(r.open_huf * rest / r.open * 100) / 100 : r.open_huf;
    // overdue: the due date has passed (negative items too); only a positive item can be dunned
    const late = r.due && r.due < TODAY && rest !== 0 ? daysBetween(r.due, TODAY) : 0;
    const x = { ...r, c, cur: r.currency || c.currency || "HUF", rest, rest_huf, late, pair: r.link || null, credited: r.corrected, credit: r.open < 0,
      dunnable: late > 0 && rest > 0 && !!r.dunning_due && r.dunning_due < TODAY };
    S.receivables.push(x);
    c.recv.push(x);
  }
  // an invoice and its credit know each other (shown side by side)
  const pairs = new Map();
  for (const x of S.receivables) if (x.pair) (pairs.get(x.pair) || pairs.set(x.pair, []).get(x.pair)).push(x);
  for (const g of pairs.values()) {
    const late = Math.max(0, ...g.map((x) => x.late));
    for (const x of g) { x.partners = g.filter((y) => y.credit !== x.credit); x.pairLate = late; }
  }
  indexArticles(data);
  indexNav(data);
  indexDrafts(data);
}

/* Unfinalized invoices: each with its customer and age (days since the document date) */
function indexDrafts(data) {
  const list = expand(data.drafts);
  S.hasDrafts = !!list && feature("nem_veglegesitett");
  S.drafts = (list || []).map((x) => {
    const c = S.byId.get(x.customer_id);
    return { ...x, c, cur: x.currency || x.currency_code || c?.currency || "",
      days: x.date ? Math.max(0, daysBetween(x.date, TODAY)) : 0,
      _s: searchKey(x.id, x.customer_id, c?.name, x.clerk, x.creator) };
  });
}

/* Articles (Cikkek fül): the article master. Cikkcsoport and Üzletág are trees: a code's
   parent is the longest listed code it starts with (PB0122 -> PB012 -> PB01 -> PB -> P). */
function codePath(code, names) {
  const path = [];
  let c = code;
  while (c) {
    if (names[c] || c === code) path.unshift(c);
    let parent = "";
    for (let n = c.length - 1; n > 0; n--) if (names[c.slice(0, n)]) { parent = c.slice(0, n); break; }
    c = parent;
  }
  return path;
}
/* NAV (OSZLA): each row with its invoice (amount, currency) and customer */
function indexNav(data) {
  const list = expand(data.nav);
  S.hasNav = !!list && feature("oszla");
  S.navCodes = S.meta?.nav_codes || {};
  S.nav = [];
  const inv = new Map();
  for (const i of S.invoices) inv.set(`${i.customer_id}|${i.id}`, i);
  for (const x of list || []) {
    const c = S.byId.get(x.customer_id);
    S.nav.push({ ...x, c, inv: inv.get(`${x.customer_id}|${x.id}`), _s: searchKey(x.id, x.customer_id, c?.name, x.transaction, x.obj) });
  }
}

function indexArticles(data) {
  const list = expand(data.articles);
  S.hasArticles = !!list && feature("cikkek");
  S.articles = [];
  S.articleById = new Map();
  const codes = S.meta?.article_codes || {};
  S.articleCodes = { group: codes.cikkcsoportok || {}, branch: codes.uzletagak || {}, kind: codes.cikkfajtak || {}, type: codes.cikkszam_fajtak || {} };
  for (const m of S.managers.values()) m.articles = [];
  for (const a of list || []) {
    const x = { ...a,
      groupPath: a.group_code ? codePath(a.group_code, S.articleCodes.group) : [],
      branchPath: a.branch_code ? codePath(a.branch_code, S.articleCodes.branch) : [],
      _s: searchKey(a.id, a.name, a.old_code, a.selection, a.search_term, a.manager),
    };
    S.articles.push(x);
    S.articleById.set(x.id, x);
    if (x.manager && S.managers.has(x.manager)) S.managers.get(x.manager).articles.push(x);   // the Ügyintéző's products
  }
}
/* sort order of linked items: the invoice first, then its credit(s) */
const rvPairSort = (a, b) => (a.credit - b.credit) || (a.due || "").localeCompare(b.due || "");
/* Open items in HUF with the split by currency (cur -> {v: open in its currency, h: HUF}), in cents */
function recvMix(rows) {
  const mix = new Map();
  for (const r of rows) {
    let x = mix.get(r.cur);
    if (!x) mix.set(r.cur, (x = { v: 0, h: 0 }));
    x.v += cents(r.rest); x.h += cents(r.rest_huf);   // after linked credits
  }
  return mix;
}

function newManager(key) {
  return { key, customers: [], count: 0, new30: 0, newYtd: 0, foreign: 0, fxCustomers: 0, fxByCur: new Map(), last: null,
    ytd: new Map(), prev: new Map(), total: new Map(), open: new Map(), mixCur: new Map(), mixPrev: new Map(), hufCur: 0, hufPrev: 0, active: 0, activePrev: 0, invoices: [],
    offers: [], offersYtd: 0, offersPrev: 0, offerCustomers: new Set() };
}

/* Per-customer invoice figures, per currency in cents. */
function customerStats(c) {
  const st = { ytd: new Map(), prev: new Map(), total: new Map(), open: new Map(), byYear: new Map(),
    mixCur: new Map(), mixPrev: new Map(), mixTotal: new Map(), openN: 0, overdueN: 0, firstYear: null, lastYear: null, ytdCount: 0, ytdCredits: 0, prevCount: 0, count: 0, firstDate: null };
  const counts = new Map();
  for (const i of c.invoices) {
    const v = val(i);
    counts.set(i.cur, (counts.get(i.cur) || 0) + 1);
    addTo(st.total, i.cur, v);
    st.count++;
    if (i.date && (!st.firstDate || i.date < st.firstDate)) st.firstDate = i.date;
    if (inCur(i.date)) { if (i.credit) st.ytdCredits++; else st.ytdCount++; }
    if (inPrev(i.date)) st.prevCount++;
    if (i.date) {
      const y = +i.date.slice(0, 4);
      if (!st.byYear.has(y)) st.byYear.set(y, new Map());
      addTo(st.byYear.get(y), i.cur, v);
      st.firstYear = Math.min(st.firstYear ?? y, y);
      st.lastYear = Math.max(st.lastYear ?? y, y);
      if (inCur(i.date)) { addTo(st.ytd, i.cur, v); mixAdd(st.mixCur, i); }
      if (inPrev(i.date)) { addTo(st.prev, i.cur, v); mixAdd(st.mixPrev, i); }
    }
    if (i.open) {
      addTo(st.open, i.cur, v);
      st.openN++;
      if (i.daysOverdue > 0) st.overdueN++;
    }
  }
  for (const i of c.invoices) mixAdd(st.mixTotal, i);
  st.hufCur = mixHuf(st.mixCur);
  st.hufPrev = mixHuf(st.mixPrev);
  st.hufTotal = mixHuf(st.mixTotal);
  // Main currency: the customer's own, else the one most invoices use
  st.cur = c.currency || [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || "HUF";
  st.main = (map) => (map.get(st.cur) || 0) / 100;
  st.others = (map) => new Map([...map].filter(([cur]) => cur !== st.cur));
  return st;
}
