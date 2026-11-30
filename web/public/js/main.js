"use strict";

/* ---------- global search (top bar) ---------- */

function searchCustomers(q, limit = 8) {
  const s = q.trim().toLowerCase();
  if (!s) return [];
  const words = s.split(/\s+/);
  const scored = [];
  for (const c of S.customers) {
    if (!words.every((w) => c._s.includes(w))) continue;
    const name = (c.name || "").toLowerCase();
    const score = c.id === q.trim() ? 0 : c.id.startsWith(s) ? 1 : name.startsWith(s) ? 2 : (c.search_term || "").toLowerCase().startsWith(s) ? 3 : 4;
    scored.push([score, c]);
  }
  scored.sort((a, b) => a[0] - b[0] || (a[1].name || "").localeCompare(b[1].name || "", F.loc));
  return scored.slice(0, limit).map(([, c]) => c);
}

(function setupSearch() {
  const input = $("#global-q"), list = $("#suggest");
  let items = [], sel = -1;
  const close = () => { list.hidden = true; sel = -1; input.setAttribute("aria-expanded", "false"); };
  const draw = () => {
    if (!items.length) return close();
    list.innerHTML = items.map((c, i) => `<li role="option" data-id="${esc(c.id)}" aria-selected="${i === sel}">
      <span class="sid">${esc(c.id)}</span><span class="sname">${esc(c.name || "")}</span><span class="scity">${esc(c.city || "")}</span></li>`).join("");
    list.hidden = false;
    input.setAttribute("aria-expanded", "true");
  };
  const go = (c) => { close(); input.value = ""; input.blur(); location.hash = customerHref(c.id); };
  input.addEventListener("input", () => { items = searchCustomers(input.value); sel = -1; draw(); });
  input.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      if (!items.length) return;
      e.preventDefault();
      sel = (sel + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
      draw();
    } else if (e.key === "Escape") close();
  });
  list.addEventListener("mousedown", (e) => {
    const li = e.target.closest("li[data-id]");
    if (li) { e.preventDefault(); go(S.byId.get(li.dataset.id)); }
  });
  input.addEventListener("blur", () => setTimeout(close, 100));
  $("#search-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const q = input.value.trim();
    if (!q) return;
    // Exact customer number, selected suggestion, or a single match opens the customer; else the filtered list
    const exact = S.byId.get(q);
    const pick = exact || (sel >= 0 ? items[sel] : null) || (searchCustomers(q, 2).length === 1 ? searchCustomers(q, 1)[0] : null);
    if (pick) go(pick);
    else { close(); location.hash = `#customers?q=${encodeURIComponent(q)}`; input.value = ""; }
  });
})();

/* ---------- global events ---------- */

window.addEventListener("hashchange", route);
document.addEventListener("click", (e) => {
  const el = e.target.closest("[data-href]");
  if (el) { tip.hidden = true; location.hash = el.dataset.href; }
});

/* Period picker (top bar): the default period everywhere; remembered per browser. */
function renderPeriodSelect() {
  const sel = $("#period");
  const opt = (k) => `<option value="${esc(k)}"${k === P.key ? " selected" : ""}>${esc(periodOptionLabel(k))}</option>`;
  sel.innerHTML = PERIOD_KEYS.map(opt).join("") +
    (sharedPeriods().length ? `<optgroup label="${esc(t("per.shared"))}">${sharedPeriods().map((c) => opt(`s:${c.id}`)).join("")}</optgroup>` : "") +
    (CUSTOM_PERIODS.length ? `<optgroup label="${esc(t("per.custom"))}">${CUSTOM_PERIODS.map((c) => opt(`c:${c.id}`)).join("")}</optgroup>` : "") +
    `<option value="__manage">${esc(t("per.manage"))}</option>`;
  renderAmtSwitch();
  sel.closest("label").title = `${t("per.title")}: ${F.date(P.from)} – ${F.date(P.to)}` +
    (P.prevFrom ? `\n${t("per.compare")}: ${F.date(P.prevFrom)} – ${F.date(P.prevTo)}` : "");
}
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
$("#period").addEventListener("change", (e) => {
  if (e.target.value === "__manage") { e.target.value = P.key; location.hash = "#settings"; return; }
  applyPeriod(e.target.value);
});

/* Theme: "auto" follows the OS setting (the default); light/dark override it.
   The colours are CSS variables, so no re-render is needed. */
document.addEventListener("change", (e) => {
  if (e.target.id !== "theme") return;
  const v = e.target.value;
  if (v === "light" || v === "dark") document.documentElement.dataset.theme = v;
  else delete document.documentElement.dataset.theme;
  try { if (v === "auto") localStorage.removeItem("theme"); else localStorage.setItem("theme", v); } catch { /* not saved */ }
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
