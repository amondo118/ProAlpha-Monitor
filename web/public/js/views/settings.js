"use strict";

/* ---------- settings (stored in this browser) ---------- */

function renderSettings(main) {
  lastLink = null;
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
        ${row(t("accent"), accentButtons())}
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
    ${safeCard("settings: account", accountCard)}
    ${can("dunning") && S.user ? `<div id="tpl-box"></div>` : ""}
    ${can("invite") && S.user ? `<div id="users-box">${usersSkeleton()}</div>` : ""}
    ${can("roles") && S.user ? `<div id="roles-box"></div>` : ""}
    ${can("tickets") && S.user ? `<div id="mail-box"></div>` : ""}`;
  wireAccount(main);
  if (can("invite") && S.user) loadUsers();
  if (can("tickets") && S.user) loadMail();
  if (can("roles") && S.user) loadRoles();
  if (can("dunning") && S.user) drawTemplates();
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
  main.addEventListener("click", (e) => {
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
      if (act === "cols") Object.keys(localStorage).filter((k) => k.startsWith("cols:")).forEach((k) => localStorage.removeItem(k));
      if (act === "welcome") localStorage.removeItem("welcomed");
      if (act === "all") {
        ["settings", "customPeriods", "period", "welcomed", "theme", "accent", "lang"].forEach((k) => localStorage.removeItem(k));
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

/* ---------- letter templates (lead and admin; ui/dunning.js) ---------- */

async function drawTemplates() {
  const box = $("#tpl-box");
  if (!box) return;
  const list = await loadTemplates(true);
  if (!$("#tpl-box")) return;   // left the page meanwhile
  const def = (lang) => userDefault(lang);
  const row = (x) => `<tr><td>${esc(x.name)}</td><td>${esc(langName(x.lang))}</td>
    <td>${esc(x.id ? t(x.shared ? "tpl.shared" : "tpl.own") : t("tpl.system"))}</td><td>${esc(x.owner || "–")}</td>
    <td><label class="dun-check"><input type="radio" name="tpl-def-${x.lang}" data-def="${x.lang}" value="${x.id || ""}"${(x.id || null) === def(x.lang) ? " checked" : ""}> ${esc(t("tpl.default"))}</label></td>
    <td class="num">${x.id ? `<button type="button" class="link-btn" data-tpl-edit="${x.id}">${esc(t("tpl.editShort"))}</button>`
      : `<button type="button" class="link-btn" data-tpl-copy="${x.lang}">${esc(t("tpl.copy"))}</button>`}</td></tr>`;
  const rows = LANGS_DUN.flatMap((l) => [{ name: t("dun.tplSystem"), lang: l }, ...list.filter((x) => x.lang === l)]);
  box.innerHTML = `<section class="card" id="templates">
    <div class="card-head"><h2>${esc(t("tpl.title"))}</h2><span class="head-right"><span class="sub">${esc(t("tpl.sub"))}</span>
      <button type="button" class="dun-btn" data-tpl-new>+ ${esc(t("tpl.new"))}</button></span></div>
    <div class="table-wrap plain"><table>
      <thead><tr><th>${esc(t("tpl.name"))}</th><th>${esc(t("dun.langLabel"))}</th><th>${esc(t("tpl.kind"))}</th><th>${esc(t("tpl.owner"))}</th><th>${esc(t("tpl.myDefault"))}</th><th></th></tr></thead>
      <tbody>${rows.map(row).join("")}</tbody></table></div>
    <div class="card-foot">${esc(t("tpl.foot"))}</div>
  </section>`;
}

document.addEventListener("click", (e) => {
  if (!$("#templates")) return;
  const edit = e.target.closest("[data-tpl-edit]"), copy = e.target.closest("[data-tpl-copy]"), add = e.target.closest("[data-tpl-new]");
  if (edit) openTemplateEditor(TEMPLATES.find((x) => String(x.id) === edit.dataset.tplEdit), drawTemplates);
  if (copy) openTemplateEditor({ name: t("tpl.copyName", { lang: langName(copy.dataset.tplCopy) }), lang: copy.dataset.tplCopy, ...fromSystem(copy.dataset.tplCopy) }, drawTemplates);
  if (add) openTemplateEditor({ name: "", lang: LANG === "en" ? "en" : "hu", ...fromSystem(LANG === "en" ? "en" : "hu") }, drawTemplates);
});
document.addEventListener("change", async (e) => {
  const r = e.target.closest("[data-def]");
  if (!r || !$("#templates")) return;
  const defs = { ...(S.user.default_templates || {}), [r.dataset.def]: r.value ? +r.value : null };
  try { await authCall("POST", "auth/api/me", { default_templates: defs }); S.user.default_templates = defs; } catch (err) { alert(authError(err)); }
});

/* ---------- users and invitations (lead and admin) ---------- */

const usersSkeleton = () => `<section class="card"><div class="card-head"><h2>${esc(t("usr.title"))}</h2></div><p class="muted">…</p></section>`;
let lastLink = null;   // the invitation / reset link just made: shown until the page is left

async function loadUsers() {
  const box = $("#users-box");
  if (!box) return;
  try {
    const [list, log] = await Promise.all([authCall("GET", "auth/api/users"), can("users") ? authCall("GET", "auth/api/log") : null]);
    if (!$("#users-box")) return;   // left the page meanwhile
    box.innerHTML = safeCard("settings: users", () => usersCard(list, log));
  } catch (e) {
    box.innerHTML = `<section class="card"><div class="card-head"><h2>${esc(t("usr.title"))}</h2></div><div class="notice bad">${esc(authError(e))}</div></section>`;
  }
}

function usersCard(list, log) {
  const me = S.user, admin = can("users");
  const status = (u) => `<span class="pill ${u.status === "active" ? "ok" : "bad"}">${esc(t("usr.st." + u.status))}</span>`;
  const roleSel = (u) => `<select data-role="${u.id}" aria-label="${esc(t("usr.role"))}">${roleList().map((r) =>
    `<option value="${r}"${r === u.role ? " selected" : ""}>${esc(roleName(r))}</option>`).join("")}</select>`;
  const users = list.users.map((u) => {
    const self = u.id === me.id;
    const actions = admin && !self ? `<button type="button" class="link-btn" data-reset="${u.id}">${esc(t("usr.resetLink"))}</button> ·
      <button type="button" class="link-btn${u.status === "active" ? " danger" : ""}" data-status="${u.id}" data-to="${u.status === "active" ? "disabled" : "active"}">${
        esc(t(u.status === "active" ? "usr.disable" : "usr.enable"))}</button>` : self ? `<span class="muted">${esc(t("usr.you"))}</span>` : "";
    return `<tr${u.status !== "active" ? ' class="dim"' : ""}><td>${esc(u.name)}</td><td>${esc(u.email)}</td>
      <td>${admin && !self ? roleSel(u) : esc(roleName(u.role))}</td>
      ${admin ? `<td><input class="usr-mgr" list="mgr-names" data-manager="${u.id}" value="${esc(u.manager || "")}" maxlength="80"
        placeholder="–" aria-label="${esc(t("usr.manager"))}" title="${esc(t("usr.managerHint"))}"></td>` : ""}<td>${status(u)}</td>
      <td class="num">${esc(fmtTs(u.last_login))}</td><td>${esc(u.invited_by || "–")}</td><td class="num">${actions}</td></tr>`;
  }).join("");
  const invites = list.invites.map((i) => `<tr${i.expired ? ' class="dim"' : ""}><td>${esc(i.email)}</td>
    <td>${esc(i.kind === "reset" ? t("usr.kindReset") : roleName(i.role))}</td><td>${esc(i.created_by || t("usr.cli"))}</td>
    <td class="num">${esc(fmtTs(i.created))}</td><td class="num">${esc(fmtTs(i.expires))}</td>
    <td><span class="pill ${i.expired ? "bad" : "warn"}">${esc(t(i.expired ? "usr.expired" : "usr.pending"))}</span></td>
    <td class="num">${!i.expired && (admin || i.created_by === me.email) ? `<button type="button" class="link-btn danger" data-revoke="${i.id}">${esc(t("usr.revoke"))}</button>` : ""}</td></tr>`).join("");
  return `<section class="card" id="users">
    <div class="card-head"><h2>${esc(t("usr.title"))}</h2><span class="sub">${esc(t("usr.sub", { n: list.users.length }))}</span></div>
    <form class="set-form" id="invite-form">
      <input name="email" type="email" required maxlength="200" placeholder="${esc(t("usr.emailPh"))}" aria-label="${esc(t("usr.email"))}">
      <select name="role" aria-label="${esc(t("usr.role"))}">${roleList().filter((r) => me.can_invite.includes(r)).reverse().map((r) => `<option value="${r}">${esc(roleName(r))}</option>`).join("")}</select>
      <button type="submit">${esc(t("usr.invite"))}</button>
      ${me.mail ? `<label class="dun-check"><input type="checkbox" name="send" checked> ${esc(t("usr.sendMail"))}</label>` : ""}
    </form>
    <div id="link-box">${lastLink ? linkBox(lastLink) : ""}</div>
    <div class="card-foot" id="usr-msg"></div>
    <div class="table-wrap plain"><table>
      <thead><tr><th>${esc(t("usr.name"))}</th><th>${esc(t("usr.email"))}</th><th>${esc(t("usr.role"))}</th>
        ${admin ? `<th title="${esc(t("usr.managerHint"))}">${esc(t("usr.manager"))}</th>` : ""}<th>${esc(t("usr.state"))}</th>
        <th class="num">${esc(t("usr.lastLogin"))}</th><th>${esc(t("usr.invitedBy"))}</th><th></th></tr></thead>
      <tbody>${users}</tbody>
    </table></div>
    ${admin ? `<datalist id="mgr-names">${[...S.managers.keys()].filter((k) => k !== NONE).sort((a, b) => a.localeCompare(b, F.loc))
      .map((k) => `<option value="${esc(k)}">`).join("")}</datalist><div class="muted set-hint">${esc(t("usr.managerHint"))}</div>` : ""}
    ${invites ? `<h3>${esc(t("usr.links"))}</h3><div class="table-wrap plain"><table>
      <thead><tr><th>${esc(t("usr.email"))}</th><th>${esc(t("usr.role"))}</th><th>${esc(t("usr.invitedBy"))}</th><th class="num">${esc(t("usr.made"))}</th>
        <th class="num">${esc(t("usr.expires"))}</th><th>${esc(t("usr.state"))}</th><th></th></tr></thead>
      <tbody>${invites}</tbody></table></div>` : ""}
    ${log ? `<details class="usr-log"><summary>${esc(t("usr.log"))}</summary><div class="table-wrap plain"><table>
      <thead><tr><th class="num">${esc(t("usr.when"))}</th><th>${esc(t("usr.who"))}</th><th>${esc(t("usr.action"))}</th><th>${esc(t("usr.target"))}</th><th>IP</th></tr></thead>
      <tbody>${log.log.map((l) => `<tr><td class="num">${esc(fmtTs(l.ts))}</td><td>${esc(l.actor || "–")}</td>
        <td>${esc(t("usr.act." + l.action) !== "usr.act." + l.action ? t("usr.act." + l.action) : l.action)}</td><td>${esc(l.target || "")}</td>
        <td class="mono">${esc(l.ip || "")}</td></tr>`).join("") || `<tr class="empty-row"><td colspan="5">–</td></tr>`}</tbody></table></div></details>` : ""}
  </section>`;
}

/* The link just made, with the buttons to send it */
function linkBox(l) {
  return `<div class="link-box">
    <div>${esc(t(l.kind === "reset" ? "usr.resetMade" : "usr.inviteMade", { email: l.email, until: fmtTs(l.expires) }))}</div>
    ${l.mailed ? `<div class="notice ok">${esc(t("usr.mailed", { email: l.email }))}</div>` : ""}
    <div class="link-row"><input id="link-url" readonly value="${esc(l.url)}" aria-label="${esc(t("usr.link"))}">
      <button type="button" data-mail>${esc(t("usr.openMail", { app: t("mail." + mailClient()) }))}</button>
      <button type="button" class="secondary" data-copy>${esc(t("usr.copy"))}</button></div>
    <div class="muted set-hint">${esc(t(l.mailed ? "usr.linkHintMailed" : "usr.linkHint"))}</div>
  </div>`;
}

function linkMail(l) {
  const vars = { email: l.email, link: l.url, until: fmtTs(l.expires), role: roleName(l.role || "").toLowerCase(), name: S.user.name };
  const kind = l.kind === "reset" ? "reset" : "invite";
  return { to: l.email, subject: t(`mail.${kind}Subject`), body: t(`mail.${kind}Body`, vars), file: t(`mail.${kind}File`) };
}

document.addEventListener("submit", async (e) => {
  if (e.target.id !== "invite-form") return;
  e.preventDefault();
  const f = e.target, msg = $("#usr-msg");
  try {
    const r = await authCall("POST", "auth/api/invites", { email: f.email.value, role: f.role.value, send: !!f.send?.checked, lang: LANG });
    lastLink = { kind: "invite", email: r.email, role: r.role, expires: r.expires, mailed: r.mailed, url: appUrl(`auth/register?t=${r.token}`) };
    await loadUsers();
  } catch (err) { if (msg) { msg.textContent = authError(err); msg.classList.add("bad-text"); } }
});

document.addEventListener("change", async (e) => {
  const mg = e.target.closest("[data-manager]");
  if (!mg || !$("#users")) return;
  try { await authCall("POST", `auth/api/users/${mg.dataset.manager}`, { manager: mg.value.trim() }); mg.classList.add("saved"); }
  catch (err) { alert(authError(err)); }
});

document.addEventListener("change", async (e) => {
  const sel = e.target.closest("[data-role]");
  if (!sel || !$("#users")) return;
  try { await authCall("POST", `auth/api/users/${sel.dataset.role}`, { role: sel.value }); }
  catch (err) { alert(authError(err)); }
  loadUsers();
});

document.addEventListener("click", async (e) => {
  if (!$("#users")) return;
  const b = e.target.closest("[data-mail], [data-copy], [data-revoke], [data-status], [data-reset]");
  if (!b) return;
  try {
    if (b.matches("[data-mail]")) return openMail(linkMail(lastLink));
    if (b.matches("[data-copy]")) { await copyText(lastLink.url, $("#link-url")); b.textContent = t("usr.copied"); return; }
    if (b.dataset.revoke) {
      if (!confirm(t("usr.revokeAsk"))) return;
      await authCall("POST", `auth/api/invites/${b.dataset.revoke}/revoke`);
    }
    if (b.dataset.status) {
      if (b.dataset.to === "disabled" && !confirm(t("usr.disableAsk"))) return;
      await authCall("POST", `auth/api/users/${b.dataset.status}`, { status: b.dataset.to });
    }
    if (b.dataset.reset) {
      const send = !!S.user.mail && confirm(t("usr.resetMailAsk"));
      const r = await authCall("POST", `auth/api/users/${b.dataset.reset}/reset`, { send, lang: LANG });
      lastLink = { kind: "reset", email: r.email, expires: r.expires, mailed: r.mailed, url: appUrl(`auth/register?t=${r.token}`) };
    }
    await loadUsers();
  } catch (err) { alert(authError(err)); }
});

/* ---------- roles (admin): which tabs, whose customers, which actions ---------- */

const ROLE_PAGES = ["overview", "sales", "customers", "managers", "receivables", "articles", "nav"];
const ROLE_FLAGS = ["dunning", "export", "status"];
let ROLES = null;

async function loadRoles() {
  const box = $("#roles-box");
  if (!box) return;
  try {
    const r = await authCall("GET", "auth/api/roles");
    ROLES = r.roles;
    S.user.roles = r.roles.map(({ key, name_hu, name_en, locked }) => ({ key, name_hu, name_en, locked }));
    if (!$("#roles-box")) return;
    box.innerHTML = safeCard("settings: roles", rolesCard);
  } catch (e) {
    box.innerHTML = `<section class="card"><div class="card-head"><h2>${esc(t("rl.title"))}</h2></div><div class="notice bad">${esc(authError(e))}</div></section>`;
  }
}

function rolesCard() {
  const cell = (r, html) => `<td class="${r.locked ? "rl-locked" : ""}">${html}</td>`;
  const box = (r, kind, val, on) => `<input type="checkbox" data-rl="${esc(r.key)}" data-kind="${kind}" value="${esc(val)}"${on ? " checked" : ""}${r.locked ? " disabled" : ""}
    aria-label="${esc(`${roleName(r.key)}: ${val}`)}">`;
  const row = (label, f, hint = "") => `<tr><th scope="row">${esc(label)}${hint ? `<span class="cell-sub">${esc(hint)}</span>` : ""}</th>${ROLES.map((r) => cell(r, f(r))).join("")}</tr>`;
  const group = (label) => `<tr class="rl-group"><th colspan="${ROLES.length + 1}">${esc(label)}</th></tr>`;
  const others = ROLES.filter((r) => !r.locked);
  return `<section class="card" id="roles">
    <div class="card-head"><h2>${esc(t("rl.title"))}</h2><span class="sub">${esc(t("rl.sub"))}</span></div>
    <div class="table-wrap plain rl-wrap"><table class="rl-table">
      <thead><tr><th></th>${ROLES.map((r) => `<th>${esc(roleName(r.key))}<span class="cell-sub">${esc(t("rl.users", { n: r.users }))}</span></th>`).join("")}</tr></thead>
      <tbody>
        ${group(t("rl.names"))}
        ${row(t("rl.nameHu"), (r) => r.locked ? esc(r.name_hu) : `<input data-rl="${esc(r.key)}" data-kind="name_hu" value="${esc(r.name_hu)}" maxlength="40">`)}
        ${row(t("rl.nameEn"), (r) => r.locked ? esc(r.name_en) : `<input data-rl="${esc(r.key)}" data-kind="name_en" value="${esc(r.name_en)}" maxlength="40">`)}
        ${group(t("rl.pages"))}
        ${ROLE_PAGES.map((pg) => row(t("nav." + pg), (r) => box(r, "page", pg, r.perms.pages.includes(pg)))).join("")}
        ${group(t("rl.data"))}
        ${row(t("rl.scope"), (r) => `<select data-rl="${esc(r.key)}" data-kind="scope"${r.locked ? " disabled" : ""}>${["all", "own"].map((s) =>
          `<option value="${s}"${r.perms.scope === s ? " selected" : ""}>${esc(t("rl.scope." + s))}</option>`).join("")}</select>`, t("rl.scopeHint"))}
        ${group(t("rl.actions"))}
        ${row(t("rl.invite"), (r) => r.locked ? "✓" : `<div class="rl-invite">${others.map((o) =>
          `<label>${box(r, "invite", o.key, r.perms.invite.includes(o.key))} ${esc(roleName(o.key))}</label>`).join("")}</div>`)}
        ${ROLE_FLAGS.map((f) => row(t("rl.flag." + f), (r) => box(r, "flag", f, r.perms[f]))).join("")}
        ${row(t("rl.adminOnly"), (r) => (r.locked ? "✓" : "–"), t("rl.adminOnlyHint"))}
        <tr><th></th>${ROLES.map((r) => cell(r, r.locked ? `<span class="muted">${esc(t("rl.locked"))}</span>`
          : `<button type="button" class="link-btn danger" data-rl-del="${esc(r.key)}">${esc(t("rl.delete"))}</button>`)).join("")}</tr>
      </tbody></table></div>
    <form class="set-form" id="role-new">
      <input name="name" required maxlength="40" placeholder="${esc(t("rl.newPh"))}" aria-label="${esc(t("rl.nameHu"))}">
      <label class="dun-check">${esc(t("rl.copy"))} <select name="copy">${others.map((r) => `<option value="${esc(r.key)}">${esc(roleName(r.key))}</option>`).join("")}
        <option value="">${esc(t("rl.empty"))}</option></select></label>
      <button type="submit">${esc(t("rl.add"))}</button>
    </form>
    <div class="card-foot" id="rl-msg">${esc(t("rl.foot"))}</div>
  </section>`;
}

/* the permissions of one role, from its column */
function rolePerms(key) {
  const q = (kind) => [...document.querySelectorAll(`#roles [data-rl="${CSS.escape(key)}"][data-kind="${kind}"]`)];
  return { pages: q("page").filter((x) => x.checked).map((x) => x.value), scope: q("scope")[0]?.value || "all",
    invite: q("invite").filter((x) => x.checked).map((x) => x.value), ...Object.fromEntries(ROLE_FLAGS.map((f) => [f, q("flag").some((x) => x.value === f && x.checked)])) };
}

document.addEventListener("change", async (e) => {
  const el = e.target.closest("#roles [data-rl]");
  if (!el) return;
  const key = el.dataset.rl, kind = el.dataset.kind, msg = $("#rl-msg");
  const body = kind === "name_hu" || kind === "name_en" ? { [kind]: el.value } : { perms: rolePerms(key) };
  try {
    await authCall("POST", `auth/api/roles/${encodeURIComponent(key)}`, body);
    if (msg) msg.textContent = t("rl.saved", { name: roleName(key) });
    if (kind.startsWith("name")) await loadRoles();
  } catch (err) { alert(authError(err)); loadRoles(); }
});

document.addEventListener("submit", async (e) => {
  if (e.target.id !== "role-new") return;
  e.preventDefault();
  const f = e.target;
  try {
    await authCall("POST", "auth/api/roles", { name_hu: f.name.value, copy: f.copy.value });
    await loadRoles();
    loadUsers();
  } catch (err) { alert(authError(err)); }
});

document.addEventListener("click", async (e) => {
  const del = e.target.closest("[data-rl-del]");
  if (!del || !$("#roles")) return;
  const r = ROLES.find((x) => x.key === del.dataset.rlDel);
  if (!r) return;
  const go = async (move_to) => {
    try { await authCall("POST", `auth/api/roles/${encodeURIComponent(r.key)}/delete`, { move_to }); await loadRoles(); loadUsers(); }
    catch (err) { alert(authError(err)); }
  };
  if (!r.users) { if (confirm(t("rl.deleteAsk", { name: roleName(r.key) }))) go(); return; }
  const d = openModal({ title: t("rl.deleteTitle", { name: roleName(r.key) }), html: `
    <p>${esc(t("rl.moveText", { n: r.users }))}</p>
    <label class="dun-check">${esc(t("rl.moveTo"))} <select id="rl-move">${ROLES.filter((x) => x.key !== r.key).map((x) =>
      `<option value="${esc(x.key)}">${esc(roleName(x.key))}</option>`).join("")}</select></label>
    <div class="modal-foot"><button type="button" class="secondary" data-close>${esc(t("dun.cancel"))}</button>
      <button type="button" id="rl-move-go">${esc(t("rl.deleteMove"))}</button></div>` });
  d.querySelector("#rl-move-go").addEventListener("click", () => { const to = d.querySelector("#rl-move").value; d.close(); go(to); });
});

/* ---------- outgoing e-mail (admin): settings from .env, the queue, a test mail ---------- */

async function loadMail() {
  const box = $("#mail-box");
  if (!box) return;
  try {
    const r = await authCall("GET", "auth/api/mail");
    if (!$("#mail-box")) return;
    box.innerHTML = safeCard("settings: mail", () => mailCard(r));
  } catch (e) {
    box.innerHTML = `<section class="card"><div class="card-head"><h2>${esc(t("ml.title"))}</h2></div><div class="notice bad">${esc(authError(e))}</div></section>`;
  }
}

function mailCard({ settings: s, outbox }) {
  const pill = { sent: "ok", queued: "warn", failed: "bad" };
  const row = (k, v) => `<div><dt>${esc(t(k))}</dt><dd>${v}</dd></div>`;
  return `<section class="card" id="mail">
    <div class="card-head"><h2>${esc(t("ml.title"))}</h2>
      <span class="head-right"><span class="pill ${s.enabled ? "ok" : "warn"}">${esc(t(s.enabled ? "ml.on" : "ml.off"))}</span>
      ${s.enabled ? `<button type="button" class="dun-btn" data-mail-test>${esc(t("ml.test"))}</button>` : ""}</span></div>
    ${s.enabled ? "" : `<div class="notice">${esc(t("ml.offHint"))}</div>`}
    <dl class="rows">
      ${row("ml.from", esc(s.from || "–"))}${row("ml.server", s.host ? `<span class="mono">${esc(`${s.host}:${s.port}`)}</span> · ${esc(s.tls)}` : "–")}
      ${row("ml.user", s.user ? `${esc(s.user)} · ${esc(t(s.password_set ? "ml.pwSet" : "ml.pwNone"))}` : esc(t("ml.noUser")))}
      ${row("ml.site", s.site_url ? `<span class="mono">${esc(s.site_url)}</span>` : "–")}
    </dl>
    <div class="card-foot" id="ml-msg"></div>
    <h3>${esc(t("ml.outbox"))}</h3>
    <div class="table-wrap plain"><table>
      <thead><tr><th class="num">${esc(t("usr.when"))}</th><th>${esc(t("ml.kind"))}</th><th>${esc(t("ml.to"))}</th><th>${esc(t("ml.subject"))}</th><th>${esc(t("usr.state"))}</th><th></th></tr></thead>
      <tbody>${outbox.map((m) => `<tr><td class="num">${esc(fmtTs(m.sent || m.created))}</td><td>${esc(t("ml.k." + m.kind))}</td><td>${esc(m.to_addr)}</td>
        <td class="cell-wrap">${esc(m.subject)}</td>
        <td><span class="pill ${pill[m.status] || ""}"${m.last_error ? ` title="${esc(m.last_error)}"` : ""}>${esc(t("ml.st." + m.status))}${m.attempts > 1 ? ` · ${m.attempts}×` : ""}</span>
          ${m.last_error && m.status !== "sent" ? `<span class="cell-sub">${esc(m.last_error)}</span>` : ""}</td>
        <td class="num">${m.status === "failed" ? `<button type="button" class="link-btn" data-mail-retry="${m.id}">${esc(t("ml.retry"))}</button>` : ""}</td></tr>`).join("")
        || `<tr class="empty-row"><td colspan="6">${esc(t("ml.empty"))}</td></tr>`}</tbody></table></div>
  </section>`;
}

document.addEventListener("click", async (e) => {
  if (!$("#mail")) return;
  const test = e.target.closest("[data-mail-test]"), retry = e.target.closest("[data-mail-retry]");
  if (!test && !retry) return;
  try {
    if (test) {
      const to = prompt(t("ml.testAsk"), S.user.email);
      if (!to) return;
      await authCall("POST", "auth/api/mail/test", { to, lang: LANG });
    }
    if (retry) await authCall("POST", `auth/api/mail/${retry.dataset.mailRetry}/retry`);
    await loadMail();
    const m = $("#ml-msg");
    if (m) m.textContent = t(test ? "ml.testQueued" : "ml.retried");
    setTimeout(loadMail, 12000);   // the sender runs every 10 seconds: show the result
  } catch (err) { alert(authError(err)); }
});

registerView("settings", renderSettings);
