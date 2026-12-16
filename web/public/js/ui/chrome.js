"use strict";

/* ---------- page chrome ---------- */

function applyStaticText() {
  document.documentElement.lang = LANG;
  document.querySelectorAll("[data-i18n]").forEach((el) => { el.textContent = t(el.dataset.i18n); });
  $("#global-q").placeholder = t("search.placeholder", { id: S.customers[0]?.id ?? "3000095" });
}

function renderChrome() {
  applyStaticText();
  renderToolsButton();
  renderUserMenu();
  renderFreshness();
  renderBanner();
}

const WARN_ICON = `<svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.5 2.5 20h19L12 3.5z" fill="none"
  stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M12 10v4.6" stroke="currentColor" stroke-width="2"
  stroke-linecap="round"/><circle cx="12" cy="17.4" r="1.2" fill="currentColor"/></svg>`;

const HELP_ICON = `<svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9.2" fill="none"
  stroke="currentColor" stroke-width="2"/><path d="M9.4 9.3a2.7 2.7 0 1 1 3.9 2.4c-.8.4-1.3 1-1.3 1.9v.6" fill="none" stroke="currentColor"
  stroke-width="2" stroke-linecap="round"/><circle cx="12" cy="17.3" r="1.2" fill="currentColor"/></svg>`;

const GEAR_ICON = `<svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3.2" fill="none" stroke="currentColor"
  stroke-width="2"/><path d="M12 2.8v2.6M12 18.6v2.6M21.2 12h-2.6M5.4 12H2.8M18.5 5.5l-1.8 1.8M7.3 16.7l-1.8 1.8M18.5 18.5l-1.8-1.8M7.3 7.3 5.5 5.5"
  stroke="currentColor" stroke-width="2" stroke-linecap="round"/><circle cx="12" cy="12" r="6.4" fill="none" stroke="currentColor" stroke-width="2"/></svg>`;

const USER_ICON = `<svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8.2" r="3.8" fill="none"
  stroke="currentColor" stroke-width="2"/><path d="M4.5 20.2c.9-3.6 3.9-5.6 7.5-5.6s6.6 2 7.5 5.6" fill="none" stroke="currentColor"
  stroke-width="2" stroke-linecap="round"/></svg>`;

/* the Feather "tool" icon (MIT) */
const WRENCH_ICON = `<svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77
  a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z" fill="none" stroke="currentColor"
  stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

/* Top bar: the wrench opens the tools (for everyone, no data needed) */
function renderToolsButton() {
  const a = $("#tools-btn");
  if (!a) return;
  a.hidden = !viewOn("tools");
  a.innerHTML = WRENCH_ICON;
  a.title = t("nav.tools");
  a.setAttribute("aria-label", t("nav.tools"));
}

/* Top bar, right end: who is signed in, account settings, sign out */
function renderUserMenu() {
  const box = $("#user-menu");
  if (!box) return;
  const u = S.user;
  box.hidden = !u;
  if (!u) return;
  const open = box.classList.contains("open");
  box.innerHTML = `<button type="button" class="user-btn" aria-haspopup="true" aria-expanded="${open}" title="${esc(`${u.name} · ${roleName(u.role)}`)}"
      aria-label="${esc(t("user.menu"))}">${USER_ICON}<span class="user-name">${esc(u.name)}</span>${CHEVRON}</button>
    <div class="user-panel" role="menu"${open ? "" : " hidden"}>
      <div class="user-who"><b>${esc(u.name)}</b><span class="muted">${esc(u.email)}</span><span class="pill">${esc(roleName(u.role))}</span></div>
      <a href="#settings?s=account" role="menuitem">${esc(t("user.account"))}</a>
      <a href="#settings" role="menuitem">${esc(t("nav.settings"))}</a>
      <button type="button" class="link-btn" data-signout role="menuitem">${esc(t("user.signOut"))}</button>
    </div>`;
}
document.addEventListener("click", (e) => {
  const box = $("#user-menu");
  if (!box || box.hidden) return;
  if (e.target.closest("[data-signout]")) { signOut(); return; }
  const toggle = e.target.closest(".user-btn");
  const open = toggle ? !box.classList.contains("open") : false;
  if (!toggle && box.contains(e.target) && !e.target.closest("a")) return;   // clicks inside the panel
  box.classList.toggle("open", open);
  box.querySelector(".user-btn").setAttribute("aria-expanded", open);
  box.querySelector(".user-panel").hidden = !open;
});
document.addEventListener("keydown", (e) => {
  const box = $("#user-menu");
  if (e.key === "Escape" && box?.classList.contains("open")) { box.classList.remove("open"); box.querySelector(".user-panel").hidden = true; }
});

const CHEVRON = `<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M2 4l4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>`;

/* Module band: the module's name (a menu of the other modules the role may open), the
   period and net/gross controls, and the module's own tabs. Top bar icons on the right. */
function renderTabs() {
  const active = DETAIL_OF[current.view] || current.view;
  const tb = $("#tools-btn");
  if (tb) { if (active === "tools") tb.setAttribute("aria-current", "page"); else tb.removeAttribute("aria-current"); }
  renderModulePick();
  $("#tabs").innerHTML = modulePages(currentModule).map((v) =>
    `<a href="#${v}"${v === active ? ' aria-current="page"' : ""}>${esc(t("nav." + v))}</a>`).join("");
  const st = importStatus();
  const label = st.failed ? t("chk.failed", { n: st.failed }) : st.stale ? t("status.stale") : st.count ? t("status.warnings", { n: st.count }) : t("status.ok");
  $("#top-icons").innerHTML = `
      ${can("status") ? `<a href="#status" class="icon-btn${st.stale ? " bad" : st.count ? " warn" : ""}"${active === "status" ? ' aria-current="page"' : ""}
        title="${esc(`${t("nav.status")}: ${label}`)}" aria-label="${esc(`${t("nav.status")}: ${label}`)}">${WARN_ICON}${
        st.count || st.stale ? `<span class="count">${st.stale && !st.count ? "!" : esc(F.num(st.count))}</span>` : ""}</a>` : ""}
      ${S.user ? `<a href="#tickets" data-report class="icon-btn${can("tickets") && S.user.tickets_new ? " bad" : ""}"${active === "tickets" ? ' aria-current="page"' : ""}
        title="${esc(t("tk.icon"))}" aria-label="${esc(t("tk.icon"))}">${FLAG_ICON}${can("tickets") && S.user.tickets_new ? `<span class="count">${esc(F.num(S.user.tickets_new))}</span>` : ""}</a>` : ""}
      <a href="#help" class="icon-btn"${active === "help" ? ' aria-current="page"' : ""} title="${esc(t("nav.help"))}" aria-label="${esc(t("nav.help"))}">${HELP_ICON}</a>`;
  renderFreshness();
}

function renderModulePick() {
  const box = $("#mod-pick"), mods = visibleModules();
  $("#modband").hidden = !mods.length;
  const open = box.classList.contains("open") && mods.length > 1;
  const name = esc(t("mod." + currentModule));
  if (mods.length < 2) { box.innerHTML = `<span class="mod-name">${name}</span>`; return; }
  box.innerHTML = `<button type="button" class="mod-btn" aria-haspopup="true" aria-expanded="${open}">${name}${CHEVRON}</button>
    <div class="mod-menu" role="menu"${open ? "" : " hidden"}>${mods.map((m) =>
      `<a href="#${moduleStart(m)}" role="menuitem" data-mod="${m}"${m === currentModule ? ' aria-current="true"' : ""}>
        <span class="mod-dot" data-dot="${m}"></span><span><b>${esc(t("mod." + m))}</b><small>${esc(modulePages(m).map((v) => t("nav." + v)).join(", "))}</small></span></a>`).join("")}</div>`;
}
function closeModuleMenu() {
  const box = $("#mod-pick");
  if (!box?.classList.contains("open")) return;
  box.classList.remove("open");
  box.querySelector(".mod-menu")?.setAttribute("hidden", "");
  box.querySelector(".mod-btn")?.setAttribute("aria-expanded", "false");
}
document.addEventListener("click", (e) => {
  const box = $("#mod-pick");
  if (!box) return;
  if (e.target.closest(".mod-btn")) {
    const open = !box.classList.contains("open");
    box.classList.toggle("open", open);
    box.querySelector(".mod-menu").hidden = !open;
    box.querySelector(".mod-btn").setAttribute("aria-expanded", open);
    if (open) box.querySelector(".mod-menu a")?.focus();
  } else closeModuleMenu();   // outside, or a module picked (its link navigates)
});
document.addEventListener("keydown", (e) => {
  const menu = $("#mod-pick .mod-menu");
  if (!menu || menu.hidden) return;
  if (e.key === "Escape") { closeModuleMenu(); $("#mod-pick .mod-btn")?.focus(); return; }
  if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
  e.preventDefault();
  const items = [...menu.querySelectorAll("a")], i = items.indexOf(document.activeElement);
  items[(i + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length].focus();
});

/* Self-check: the page recomputes the importer's control totals in several
   independent ways (from the invoices, from the customers, from the Ügyintézők,
   period by period). Any mismatch shows on the status tab and turns it red. */
function computeChecks() {
  const m = S.meta, checks = [];
  if (!m) return checks;
  const add = (label, ok, detail) => checks.push({ label, ok, detail });
  const fmtMap = (map, money) => [...map.entries()].sort().map(([c, v]) => (money ? F.money(v / 100, c) : `${c} ${F.num(v)}`)).join(" · ") || "–";
  const same = (a, b) => a.size === b.size && [...a].every(([k, v]) => b.get(k) === v);
  if (!m.checks) return checks;   // not sent to this role (the server keeps the control totals for the ⚠ page)
  const ref = m.checks;
  if (ref.customers != null) add(t("chk.customers"), ref.customers === S.customers.length, `${F.num(ref.customers)} / ${F.num(S.customers.length)}`);
  const src = m.sources?.invoices;
  if (src?.raw_rows != null) {
    const sum = src.rows + (src.offers || 0) + (src.skipped_rows || 0) + (src.skipped_types || 0) + src.skipped_blocked + src.duplicates_merged;
    add(t("chk.rows"), sum === src.raw_rows, t("chk.rowsDetail", { raw: F.num(src.raw_rows), rows: F.num(src.rows), offers: F.num(src.offers || 0),
      types: F.num(src.skipped_types || 0), skipped: F.num(src.skipped_rows || 0), blocked: F.num(src.skipped_blocked), merged: F.num(src.duplicates_merged) }));
  }
  // open items: the importer's count and HUF total, to the fillér
  if (ref.receivables != null && S.hasReceivables) {
    const huf = S.receivables.reduce((s, r) => s + cents(r.open_huf), 0);
    add(t("chk.receivables"), ref.receivables === S.receivables.length && ref.receivables_huf_cents === huf,
      `${F.num(S.receivables.length)} · ${F.money(huf / 100, "HUF")}`);
  }
  if (!S.hasInvoices) return checks;
  // 1) the page's invoices vs the importer's control totals
  const count = new Map(), net = new Map();
  for (const i of S.invoices) if (i.date) { count.set(i.cur, (count.get(i.cur) || 0) + 1); addTo(net, i.cur, cents(i.net)); }
  const refCount = new Map(Object.entries(ref.invoices_by_currency || {})), refNet = new Map(Object.entries(ref.net_cents_by_currency || {}));
  add(t("chk.count"), same(count, refCount), fmtMap(count));
  add(t("chk.net"), same(net, refNet), fmtMap(net, true));
  if (ref.net_huf_cents != null) {
    let huf = 0;
    for (const i of S.invoices) if (i.date) huf += cents(i.cur === "HUF" ? i.net : i.net_local);
    add(t("chk.huf"), huf === ref.net_huf_cents, F.money(huf / 100, "HUF"));
  }
  // 2) the same sums via the customers and via the Ügyintézők
  // per-customer / per-Ügyintéző totals follow the net/gross switch: compare them with the
  // invoices summed the same way (net or gross), not always net
  const allNet = new Map(); for (const i of S.invoices) addTo(allNet, i.cur, val(i));
  const viaCustomers = new Map(); for (const c of S.customers) for (const [k, v] of c.st.total) addTo(viaCustomers, k, v);
  const viaManagers = new Map(); for (const mg of S.managers.values()) for (const [k, v] of mg.total) addTo(viaManagers, k, v);
  add(t("chk.customersSum"), same(allNet, viaCustomers), t("chk.same"));
  add(t("chk.managersSum"), same(allNet, viaManagers) && [...S.managers.values()].reduce((s, mg) => s + mg.count, 0) === S.customers.length, t("chk.same"));
  // offers: the importer's count, and every offer assigned to exactly one Ügyintéző
  if (ref.offers != null) {
    const viaManagers = [...S.managers.values()].reduce((s, mg) => s + mg.offers.length, 0);
    add(t("chk.offers"), ref.offers === S.offers.filter((o) => o.date).length && viaManagers === S.offers.length,
      t("chk.offersDetail", { n: F.num(S.offers.length), m: F.num(viaManagers) }));
  }
  // 3) every invoice lands in exactly one period, at every breakdown
  let periodsOk = true;
  for (const g of ["week", "month", "quarter", "half", "year"]) {
    const sums = new Map();
    for (const i of S.invoices) if (i.date) addTo(sums, `${i.cur}|${periodStart(periodKey(i.date, g), g) <= i.date && i.date < nextPeriodStart(periodKey(i.date, g), g)}`, cents(i.net));
    const bad = [...sums.keys()].some((k) => k.endsWith("false"));
    const byCur = new Map(); for (const [k, v] of sums) addTo(byCur, k.split("|")[0], v);
    if (bad || !same(byCur, net)) periodsOk = false;
  }
  add(t("chk.periods"), periodsOk, t("chk.periodsDetail"));
  return checks;
}

/* Every export with its file time (shown on the ⚠ page). Each one is out of date after
   CONFIG.staleHours (not counting weekends if SAP skips them); one is enough to warn. */
function exportTimes() {
  const m = S.meta, src = m?.sources || {}, list = [];
  const add = (key, file, at) => { if (at) list.push({ key, file: file || "", at: new Date(at) }); };
  add("customers", src.customers?.file, src.customers?.exported_at);
  add("invoices", src.invoices?.file, src.invoices?.exported_at);
  add("articles", src.articles?.file, src.articles?.exported_at);
  add("nav", src.nav?.file, src.nav?.exported_at);
  if (src.receivables) {
    add("items", src.receivables.items_file || src.receivables.file, src.receivables.exported_at);
    add("terms", src.receivables.terms_file, src.receivables.terms_exported_at);
  }
  if (!list.length && m) add("customers", "", m.exported_at || m.generated_at);
  for (const x of list) {
    x.hours = (Date.now() - x.at) / 3600000;
    x.stale = !m.fake && x.hours > CONFIG.staleHours + (CONFIG.exportsOnWeekends ? 0 : 24 * weekendDaysBetween(x.at, new Date()));
  }
  return list;
}

/* Import health: warning count, failed checks, and whether an export is overdue. */
function importStatus() {
  const m = S.meta;
  if (!m) return { count: 0, stale: false, hours: 0, failed: 0 };
  const times = exportTimes();
  const oldest = times.reduce((a, x) => (!a || x.at < a.at ? x : a), null);
  const hours = oldest ? oldest.hours : 0;
  if (!S.checks) S.checks = computeChecks();
  const failed = S.checks.filter((c) => !c.ok).length;
  return { count: (m.warning_count || 0) + UI_ERRORS.length, stale: times.some((x) => x.stale) || failed > 0, hours, failed, oldest };
}

function agoText(ms) {
  const mins = Math.round(ms / 60000);
  if (mins < 1) return t("ago.now");
  if (mins < 60) return t("ago.min", { n: mins });
  if (mins < 1440) return t("ago.hour", { n: Math.round(mins / 60) });
  return t("ago.day", { n: Math.round(mins / 1440) });
}

function renderFreshness() {
  const m = S.meta;
  if (!m) return;
  const exported = new Date(m.exported_at || m.generated_at);
  $("#freshness").textContent = t("freshness", { date: F.dateTime(exported), ago: agoText(Date.now() - exported) });
  $("#freshness").title = t("freshness.source", { imported: F.dateTime(new Date(m.generated_at)) });
  $("#fake-tag").hidden = !m.fake;
  $("#fake-tag").textContent = t("fake");
}

function weekendDaysBetween(from, to) {
  let n = 0;
  const d = new Date(from); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + 1);
  for (; d < to; d.setDate(d.getDate() + 1)) if (d.getDay() === 0 || d.getDay() === 6) n++;
  return n;
}

/* Only the sample-data notice is shown on top. Warnings and stale data live in
   the status tab (the "!" icon at the right end of the tab bar). */
function renderBanner() {
  const m = S.meta;
  if (!m) return;
  if (m.fake) showBanner(t("fakeNotice"));
  else $("#banner").hidden = true;
}

function showBanner(text, bad = false) {
  const b = $("#banner");
  b.textContent = text;
  b.classList.toggle("bad", bad);
  b.hidden = false;
}

/* ---------- welcome message ---------- */

/* First visit: a short welcome in the corner, pointing to the help tab.
   Hides itself after a while (not while the mouse or keyboard focus is on it). */
function showWelcome() {
  if (showWelcome.done) return;
  showWelcome.done = true;
  try { if (localStorage.getItem("welcomed")) return; localStorage.setItem("welcomed", "1"); } catch { /* shown, not remembered */ }
  if (current.view === "help") return;
  const box = document.createElement("div");
  box.className = "toast";
  box.setAttribute("role", "status");
  box.innerHTML = `<button type="button" class="toast-close" aria-label="${esc(t("welcome.close"))}">✕</button>
    <div class="toast-title">${esc(t("welcome.title"))}</div>
    <p>${esc(t("welcome.text"))}</p>
    <a href="#help" class="toast-link">${HELP_ICON}<span>${esc(t("welcome.open"))}</span></a>
    <span class="toast-timer"></span>`;
  document.body.append(box);
  let left = 12000, last = Date.now(), timer;
  const hide = () => { clearInterval(timer); box.classList.add("toast-out"); setTimeout(() => box.remove(), 300); };
  const paused = () => box.matches(":hover") || box.contains(document.activeElement);
  timer = setInterval(() => {
    const now = Date.now();
    if (!paused()) left -= now - last;
    last = now;
    box.style.setProperty("--left", Math.max(0, left / 12000));
    if (left <= 0) hide();
  }, 100);
  box.querySelector(".toast-close").addEventListener("click", hide);
  box.querySelector(".toast-link").addEventListener("click", hide);
}
