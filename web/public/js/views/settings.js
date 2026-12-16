"use strict";

/* ---------- settings: personal only (stored in this browser, and the account) ----------
   The administration (users, letter templates, roles, mail) is in the Control module: views/control.js */

let settingsClick = null;
function renderSettings(main) {
  const row = (label, control, hint = "") => `<div class="set-row"><div><div class="set-label">${esc(label)}</div>${hint ? `<div class="muted set-hint">${esc(hint)}</div>` : ""}</div><div>${control}</div></div>`;
  main.innerHTML = `
    <section class="card help-intro"><h1>${esc(t("set.title"))}</h1><p>${esc(t("set.intro"))}</p></section>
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
        ${row(t("set.fiscal"), `<b>${esc(new Intl.DateTimeFormat(F.loc, { month: "long" }).format(new Date(2026, fiscalStart(), 1)))}</b>`, t("set.fiscalHint"))}
        ${row(t("set.period"), `<span class="muted">${esc(periodOptionLabel(P.key))}</span>`, t("set.periodHint"))}
        ${row(t("set.newDays"), `<input type="number" id="new-days" min="1" max="365" value="${esc(CONFIG.newDays)}"> <span class="muted">${esc(t("set.days"))}</span>`, t("set.newDaysHint"))}
        ${row(t("theme"), themeButtons())}
        ${row(t("lang"), `<select id="lang"><option value="hu">Magyar</option><option value="en">English</option></select>`)}
        <h3>${esc(t("set.reset"))}</h3>
        <div class="set-actions">
          <button type="button" class="secondary" data-act="cols">${esc(t("set.resetCols"))}</button>
          <button type="button" class="secondary" data-act="welcome">${esc(t("set.resetWelcome"))}</button>
          <button type="button" class="secondary" data-act="all">${esc(t("set.resetAll"))}</button>
        </div>
        <div class="card-foot" id="set-msg"></div>
      </section>
    </div>
    ${safeCard("settings: account", accountCard)}`;
  wireAccount(main);
  if (current.params.get("s") === "account") $("#account")?.scrollIntoView({ block: "start" });

  // the page may already be gone (e.g. a field's change event fires as you navigate away)
  const msg = (id, text) => { const el = $(id); if (el) el.textContent = text; };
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
  // one handler on the shared page element: the one from an earlier visit is taken off first,
  // and it only acts while this page is open
  if (settingsClick) main.removeEventListener("click", settingsClick);
  settingsClick = (e) => {
    if (current.view !== "settings") return;
    const use = e.target.closest("[data-use]"), del = e.target.closest("[data-del]");
    if (use) { applyPeriod(`c:${use.dataset.use}`); return; }
    if (del) {
      CUSTOM_PERIODS = CUSTOM_PERIODS.filter((c) => c.id !== del.dataset.del);
      saveJson("customPeriods", CUSTOM_PERIODS);
      applyPeriod(P.key === `c:${del.dataset.del}` ? "ytd" : P.key);
      return;
    }
    const act = e.target.closest("[data-act]")?.dataset.act;
    try {
      if (act === "cols") Object.keys(localStorage).filter((k) => k.startsWith("cols:") || k.startsWith("rows:")).forEach((k) => localStorage.removeItem(k));
      if (act === "welcome") localStorage.removeItem("welcomed");
      if (act === "all") {
        ["settings", "customPeriods", "period", "welcomed", "theme", "lang"].forEach((k) => localStorage.removeItem(k));
        Object.keys(localStorage).filter((k) => k.startsWith("cols:") || k.startsWith("rows:")).forEach((k) => localStorage.removeItem(k));
        location.reload();
        return;
      }
    } catch { /* storage blocked */ }
    if (act) msg("#set-msg", t("set.done"));
  };
  main.addEventListener("click", settingsClick);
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

/* ---------- account (per user, stored by the sign-in service) ---------- */

function accountCard() {
  const u = S.user;
  const row = (label, control, hint = "") => `<div class="set-row"><div><div class="set-label">${esc(label)}</div>${hint ? `<div class="muted set-hint">${esc(hint)}</div>` : ""}</div><div>${control}</div></div>`;
  const mailSel = `<select id="mail-client">${MAIL_CLIENTS.map((c) => `<option value="${c}"${c === mailClient() ? " selected" : ""}>${esc(t("mail." + c))}</option>`).join("")}</select>`;
  return `<section class="card" id="account">
    <div class="card-head"><h2>${esc(t("acc.title"))}</h2>${u ? `<span class="sub">${esc(u.email)} · ${esc(roleName(u.role))}</span>` : ""}</div>
    <div class="grid-2 flat">
      <div>
        ${u ? row(t("acc.name"), `<input id="acc-name" maxlength="80" value="${esc(u.name)}">`) : ""}
        ${row(t("acc.mail"), mailSel, t("acc.mailHint"))}
      </div>
      ${u ? `<form class="pw-form" id="pw-form" autocomplete="off">
        <div class="set-label">${esc(t("acc.pw"))}</div>
        <input type="password" name="old" autocomplete="current-password" required placeholder="${esc(t("acc.pwOld"))}">
        <input type="password" name="new" autocomplete="new-password" minlength="8" required placeholder="${esc(t("acc.pwNew"))}">
        <input type="password" name="new2" autocomplete="new-password" required placeholder="${esc(t("acc.pwNew2"))}">
        <button type="submit">${esc(t("acc.pwSave"))}</button>
      </form>` : ""}
    </div>
    <div class="card-foot" id="acc-msg"></div>
  </section>`;
}

function wireAccount(main) {
  const msg = (text, bad = false) => { const el = $("#acc-msg"); if (el) { el.textContent = text; el.classList.toggle("bad-text", bad); } };
  $("#mail-client")?.addEventListener("change", async (e) => {
    try { await setMailClient(e.target.value); msg(t("set.saved")); } catch (err) { msg(authError(err), true); }
  });
  $("#acc-name")?.addEventListener("change", async (e) => {
    const name = e.target.value.trim();
    if (!name) { e.target.value = S.user.name; return; }
    try { await authCall("POST", "auth/api/me", { name }); S.user.name = name; renderUserMenu(); msg(t("set.saved")); }
    catch (err) { msg(authError(err), true); }
  });
  $("#pw-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.target;
    if (f.new.value.length < 8) return msg(t("auth.err.password_length"), true);
    if (f.new.value !== f.new2.value) return msg(t("acc.pwMismatch"), true);
    try { await authCall("POST", "auth/api/password", { old: f.old.value, new: f.new.value }); f.reset(); msg(t("acc.pwDone")); }
    catch (err) { msg(authError(err), true); }
  });
}

registerView("settings", renderSettings);
