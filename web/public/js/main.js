"use strict";

/* ---------- global search (top bar) ---------- */

function searchCustomers(q, limit = 8) {
  const words = searchWords(q);   // core/search.js: accents, punctuation, spaces, company forms, leading zeros
  if (!words.length) return [];
  const scored = [];
  for (const c of S.customers) {
    if (!searchMatch(words, c._s)) continue;
    scored.push([searchRank(q, c.id, c.name, c.search_term), c]);
  }
  scored.sort((a, b) => a[0] - b[0] || (a[1].name || "").localeCompare(b[1].name || "", F.loc));
  return scored.slice(0, limit).map(([, c]) => c);
}

/* Numbers in the top search: invoices, open items (document numbers) and articles whose number
   starts with the query (leading zeros ignored), exact ones first. Only for a query that looks
   like a number or code (no spaces, at least 3 characters, a digit in it). */
function searchNumbers(q) {
  const s = q.trim().toLowerCase();
  if (s.length < 3 || /\s/.test(s) || !/\d/.test(s)) return [];
  const z = s.replace(/^0+/, "");
  const hit = (id) => { const v = String(id ?? "").toLowerCase(); return v === s || v.replace(/^0+/, "") === z ? 0 : v.replace(/^0+/, "").startsWith(z) ? 1 : -1; };
  const take = (list, idOf, limit) => list.map((x) => [hit(idOf(x)), x]).filter(([h]) => h >= 0)
    .sort((a, b) => a[0] - b[0] || (b[1].date || "").localeCompare(a[1].date || "")).slice(0, limit).map(([h, x]) => ({ h, x }));
  const out = [];
  for (const { h, x } of take(S.invoices || [], (i) => i.id, 4)) {
    const q2 = new URLSearchParams({ cust: x.c.id, from: x.date || "", to: x.date || "", q: x.id, ...(x.cur ? { cur: x.cur } : {}) });
    out.push({ h, kind: "inv", id: x.id, name: x.c.name || x.c.id, extra: x.date ? F.date(x.date) : "", href: x.date ? `#sales?${q2}` : customerHref(x.c.id) });
  }
  for (const { h, x } of take(S.receivables || [], (r) => r.id, 3))
    out.push({ h, kind: "doc", id: x.id, name: x.c.name || x.c.id, extra: x.date ? F.date(x.date) : "", href: `#receivables?q=${encodeURIComponent(x.id)}` });
  for (const { h, x } of take(S.articles || [], (a) => a.id, 4))
    out.push({ h, kind: "art", id: x.id, name: artName(x), extra: "", href: artHref(x.id) });
  // an old article code (KT1526000, …) too
  if (/[a-z]/.test(s)) for (const { h, x } of take(S.articles || [], (a) => a.old_code, 3)) out.push({ h, kind: "art", id: x.id, name: artName(x), extra: x.old_code, href: artHref(x.id) });
  return out.sort((a, b) => a.h - b.h);
}

/* Articles by name (and search term, selection: the article's own search key), best first */
function searchArticles(q, limit = 5) {
  const words = searchWords(q);
  if (!words.length || !S.articles?.length) return [];
  const scored = [];
  for (const a of S.articles) if (searchMatch(words, a._s)) scored.push([searchRank(q, a.id, artName(a), a.search_term), a]);
  scored.sort((x, y) => x[0] - y[0] || artName(x[1]).localeCompare(artName(y[1]), F.loc));
  return scored.slice(0, limit).map(([, a]) => a);
}

(function setupSearch() {
  const input = $("#global-q"), list = $("#suggest");
  let items = [], sel = -1;
  const close = () => { list.hidden = true; sel = -1; input.setAttribute("aria-expanded", "false"); };
  // one list: customers first (as before), then the numbers, then articles by name
  const find = (q) => {
    const nums = searchNumbers(q);
    const seen = new Set(nums.filter((x) => x.kind === "art").map((x) => x.id));
    const arts = searchArticles(q, 5).filter((a) => !seen.has(a.id))
      .map((a) => ({ kind: "art", id: a.id, name: artName(a), extra: a.type || "", href: artHref(a.id) }));
    const cust = searchCustomers(q, arts.length ? 5 : 8).map((c) => ({ kind: "cust", id: c.id, name: c.name || "", extra: c.city || "", href: customerHref(c.id), c }));
    return [...cust, ...nums, ...arts].slice(0, 13);
  };
  const draw = () => {
    if (!items.length) return close();
    list.innerHTML = items.map((x, i) => `<li role="option" data-i="${i}" aria-selected="${i === sel}">
      <span class="sid">${esc(x.id)}</span><span class="sname">${esc(x.name)}</span>${x.kind !== "cust" ? `<span class="skind">${esc(t("search.kind." + x.kind))}</span>` : ""}<span class="scity">${esc(x.extra)}</span></li>`).join("");
    list.hidden = false;
    input.setAttribute("aria-expanded", "true");
  };
  const go = (x) => { close(); input.value = ""; input.blur(); location.hash = x.href; };
  input.addEventListener("input", () => { items = find(input.value); sel = -1; draw(); });
  input.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      if (!items.length) return;
      e.preventDefault();
      sel = (sel + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
      draw();
    } else if (e.key === "Escape") close();
  });
  list.addEventListener("mousedown", (e) => {
    const li = e.target.closest("li[data-i]");
    if (li) { e.preventDefault(); go(items[+li.dataset.i]); }
  });
  input.addEventListener("blur", () => setTimeout(close, 100));
  $("#search-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const q = input.value.trim();
    if (!q) return;
    // Exact customer number, selected suggestion, an exact number (invoice, document, article)
    // or a single match opens it; else the filtered customer list
    const exact = S.byId.get(q);
    const found = find(q);
    const exactNo = found.filter((x) => x.kind !== "cust" && x.h === 0);
    const pick = (exact && { href: customerHref(exact.id) }) || (sel >= 0 ? items[sel] : null)
      || exactNo[0] || (found.length === 1 ? found[0] : null);   // an invoice before its open item
    if (pick) go(pick);
    else {   // the filtered list: customers, or the articles when only articles match
      const toArticles = !searchCustomers(q, 1).length && searchArticles(q, 1).length;
      close(); location.hash = `#${toArticles ? "articles" : "customers"}?q=${encodeURIComponent(q)}`; input.value = "";
    }
  });
})();

/* ---------- global events ---------- */

window.addEventListener("hashchange", route);
document.addEventListener("click", (e) => {
  const el = e.target.closest("[data-href]");
  if (el) { tip.hidden = true; location.hash = el.dataset.href; }
});

/* Net / gross switch (top bar), remembered per browser like the period. */
function renderAmtSwitch() {
  const box = $("#amt");
  box.setAttribute("aria-label", t("amt.title"));
  box.title = t("amt.hint");
  box.innerHTML = [["net", t("sales.net")], ["gross", t("sales.gross")]].map(([v, l]) =>
    `<button type="button" data-value="${v}" aria-pressed="${(v === "gross") === isGross()}">${esc(l)}</button>`).join("");
}
$("#amt").addEventListener("click", (e) => {
  const b = e.target.closest("button[data-value]");
  if (!b || b.dataset.value === SETTINGS.amount) return;
  SETTINGS.amount = b.dataset.value;
  saveJson("settings", SETTINGS);
  renderAmtSwitch();
  if (!S.meta) return;
  index(S.data);
  S.checks = null;   // recomputed with the new setting
  route();
});
function applyPeriod(key) {
  try { localStorage.setItem("period", key); } catch { /* not remembered */ }
  index(S.data);
  S.checks = null;
  renderPeriodSelect();
  route();
}

/* Theme (auto / light / grey / dark) and colour (accent: green / purple / yellow / blue / pink):
   two attributes on <html>, the colours are CSS variables, so nothing is redrawn.
   Remembered in this browser; applied before the page draws (index.html). */
const THEMES = ["auto", "light", "grey", "dark"];
const ACCENTS = ["green", "purple", "yellow", "blue", "pink"];
const currentTheme = () => document.documentElement.dataset.theme || "auto";
const currentAccent = () => document.documentElement.dataset.accent || "green";
function themeButtons() {
  return `<div class="seg theme-pick" role="group" aria-label="${esc(t("theme"))}">${THEMES.map((v) =>
    `<button type="button" data-set-theme="${v}" aria-pressed="${v === currentTheme()}">${esc(t("theme." + v))}</button>`).join("")}</div>`;
}
function accentButtons() {
  return `<div class="accent-pick" role="group" aria-label="${esc(t("accent"))}">${ACCENTS.map((v) =>
    `<button type="button" class="swatch sw-${v}" data-set-accent="${v}" aria-pressed="${v === currentAccent()}" title="${esc(t("accent." + v))}"
      aria-label="${esc(t("accent." + v))}"></button>`).join("")}</div>`;
}
document.addEventListener("click", (e) => {
  const th = e.target.closest("[data-set-theme]"), ac = e.target.closest("[data-set-accent]");
  if (!th && !ac) return;
  const root = document.documentElement;
  if (th) {
    const v = th.dataset.setTheme;
    if (v === "auto") delete root.dataset.theme; else root.dataset.theme = v;
    try { if (v === "auto") localStorage.removeItem("theme"); else localStorage.setItem("theme", v); } catch { /* not saved */ }
  } else {
    const v = ac.dataset.setAccent;
    if (v === "green") delete root.dataset.accent; else root.dataset.accent = v;
    try { if (v === "green") localStorage.removeItem("accent"); else localStorage.setItem("accent", v); } catch { /* not saved */ }
  }
  document.querySelectorAll("[data-set-theme]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.setTheme === currentTheme()));
  document.querySelectorAll("[data-set-accent]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.setAccent === currentAccent()));
});

document.addEventListener("change", (e) => {
  if (e.target.id !== "lang") return;
  setLang(e.target.value);
  buildFormatters();
  renderChrome();
  P = buildPeriod(P.key);
  renderPeriodSelect();
  route();
});

// Tooltips for anything with data-tip
const tip = $("#tooltip");
document.addEventListener("mouseover", (e) => {
  const el = e.target.closest("[data-tip]");
  if (!el) { tip.hidden = true; return; }
  tip.textContent = el.dataset.tip;
  tip.hidden = false;
});
document.addEventListener("mousemove", (e) => {
  if (tip.hidden) return;
  const r = tip.getBoundingClientRect();
  tip.style.left = Math.min(e.clientX + 14, innerWidth - r.width - 8) + "px";
  tip.style.top = (e.clientY + 14 + r.height > innerHeight ? e.clientY - r.height - 10 : e.clientY + 14) + "px";
});

let resizeTimer;
window.addEventListener("resize", () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => { if (["overview", "customer", "manager", "sales", "managers"].includes(current.view) && S.meta) route(); }, 250);
});

buildFormatters();
applyStaticText();
load();
setInterval(poll, CONFIG.pollMinutes * 60000);
