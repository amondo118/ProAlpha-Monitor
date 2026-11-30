"use strict";

/* ---------- settings (stored in this browser) ---------- */

function renderSettings(main) {
  const row = (label, control, hint = "") => `<div class="set-row"><div><div class="set-label">${esc(label)}</div>${hint ? `<div class="muted set-hint">${esc(hint)}</div>` : ""}</div><div>${control}</div></div>`;
  main.innerHTML = `
    <section class="card help-intro"><h1>${esc(t("set.title"))}</h1><p>${esc(t("set.intro"))}</p></section>
    <section class="card">
      <div class="card-head"><h2>${esc(t("set.shared"))}</h2><span class="sub mono">config/idoszakok.toml</span></div>
      <div class="set-row"><div><div class="set-label">${esc(t("set.fiscal"))}</div><div class="muted set-hint">${esc(t("set.fiscalHint"))}</div></div>
        <div><b>${esc(new Intl.DateTimeFormat(F.loc, { month: "long" }).format(new Date(2026, fiscalStart(), 1)))}</b></div></div>
      <div class="table-wrap plain"><table>
        <thead><tr><th>${esc(t("set.name"))}</th><th>${esc(t("set.from"))}</th><th>${esc(t("set.to"))}</th><th></th></tr></thead>
        <tbody>${sharedPeriods().map((c) => `<tr><td>${esc(c.name)}</td><td>${esc(F.date(c.from))}</td><td>${esc(F.date(c.to))}</td>
          <td class="num"><button type="button" class="link-btn" data-use-shared="${esc(c.id)}">${esc(t("set.use"))}</button></td></tr>`).join("")
          || `<tr class="empty-row"><td colspan="4">${esc(t("set.noShared"))}</td></tr>`}</tbody>
      </table></div>
      <div class="card-foot">${esc(t("set.sharedHint"))}</div>
    </section>
    <div class="grid-2">
      <section class="card">
        <div class="card-head"><h2>${esc(t("set.periods"))}</h2><span class="sub">${esc(t("set.periodsSub"))}</span></div>
        <div class="table-wrap plain"><table>
          <thead><tr><th>${esc(t("set.name"))}</th><th>${esc(t("set.from"))}</th><th>${esc(t("set.to"))}</th><th></th></tr></thead>
          <tbody>${CUSTOM_PERIODS.map((c) => `<tr><td>${esc(c.name)}</td><td>${esc(F.date(c.from))}</td><td>${esc(F.date(c.to))}</td>
            <td class="num"><button type="button" class="link-btn" data-use="${esc(c.id)}">${esc(t("set.use"))}</button> ·
              <button type="button" class="link-btn danger" data-del="${esc(c.id)}">${esc(t("set.delete"))}</button></td></tr>`).join("")
            || `<tr class="empty-row"><td colspan="4">${esc(t("set.noPeriods"))}</td></tr>`}</tbody>
        </table></div>
        <form class="set-form" id="period-form">
          <input name="name" required maxlength="40" placeholder="${esc(t("set.namePh"))}">
          <input name="from" type="date" required aria-label="${esc(t("set.from"))}">
          <input name="to" type="date" required aria-label="${esc(t("set.to"))}">
          <button type="submit">${esc(t("set.add"))}</button>
        </form>
        <div class="card-foot" id="period-msg"></div>
      </section>
      <section class="card">
        <div class="card-head"><h2>${esc(t("set.defaults"))}</h2></div>
        ${row(t("set.period"), `<span class="muted">${esc(periodOptionLabel(P.key))}</span>`, t("set.periodHint"))}
        ${row(t("set.newDays"), `<input type="number" id="new-days" min="1" max="365" value="${esc(CONFIG.newDays)}"> <span class="muted">${esc(t("set.days"))}</span>`, t("set.newDaysHint"))}
        ${row(t("theme"), `<select id="theme"><option value="auto">${esc(t("theme.auto"))}</option><option value="light">${esc(t("theme.light"))}</option>
          <option value="dark">${esc(t("theme.dark"))}</option></select>`)}
        ${row(t("lang"), `<select id="lang"><option value="hu">Magyar</option><option value="en">English</option></select>`)}
        <h3>${esc(t("set.reset"))}</h3>
        <div class="set-actions">
          <button type="button" class="secondary" data-act="cols">${esc(t("set.resetCols"))}</button>
          <button type="button" class="secondary" data-act="welcome">${esc(t("set.resetWelcome"))}</button>
          <button type="button" class="secondary" data-act="all">${esc(t("set.resetAll"))}</button>
        </div>
        <div class="card-foot" id="set-msg"></div>
      </section>
    </div>`;

  // the page may already be gone (e.g. a field's change event fires as you navigate away)
  const msg = (id, text) => { const el = $(id); if (el) el.textContent = text; };
  $("#theme").value = document.documentElement.dataset.theme || "auto";
  $("#lang").value = LANG;
  $("#period-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const f = new FormData(e.target), name = String(f.get("name")).trim(), from = f.get("from"), to = f.get("to");
    if (!name || !from || !to) return;
    if (from > to) { msg("#period-msg", t("set.badRange")); return; }
    const id = Date.now().toString(36);
    CUSTOM_PERIODS.push({ id, name, from, to });
    saveJson("customPeriods", CUSTOM_PERIODS);
    applyPeriod(`c:${id}`); // use it right away
  });
  main.addEventListener("click", (e) => {
    const use = e.target.closest("[data-use]"), del = e.target.closest("[data-del]"), useShared = e.target.closest("[data-use-shared]");
    if (use) { applyPeriod(`c:${use.dataset.use}`); return; }
    if (useShared) { applyPeriod(`s:${useShared.dataset.useShared}`); return; }
    if (del) {
      CUSTOM_PERIODS = CUSTOM_PERIODS.filter((c) => c.id !== del.dataset.del);
      saveJson("customPeriods", CUSTOM_PERIODS);
      applyPeriod(P.key === `c:${del.dataset.del}` ? "ytd" : P.key);
      return;
    }
    const act = e.target.closest("[data-act]")?.dataset.act;
    try {
      if (act === "cols") Object.keys(localStorage).filter((k) => k.startsWith("cols:")).forEach((k) => localStorage.removeItem(k));
      if (act === "welcome") localStorage.removeItem("welcomed");
      if (act === "all") {
        ["settings", "customPeriods", "period", "welcomed", "theme", "lang"].forEach((k) => localStorage.removeItem(k));
        Object.keys(localStorage).filter((k) => k.startsWith("cols:")).forEach((k) => localStorage.removeItem(k));
        location.reload();
        return;
      }
    } catch { /* storage blocked */ }
    if (act) msg("#set-msg", t("set.done"));
  });
  $("#new-days").addEventListener("change", (e) => {
    const n = Math.round(+e.target.value);
    if (!(n >= 1 && n <= 365)) { e.target.value = CONFIG.newDays; return; }
    SETTINGS.newDays = n;
    saveJson("settings", SETTINGS);
    applyNewDays();
    index(S.data);
    S.checks = null;
    msg("#set-msg", t("set.saved"));
  });
}

registerView("settings", renderSettings);
