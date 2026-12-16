"use strict";

/* ---------- Control module: administration pages ----------
   Each page is a tab of the Control module (core/router.js MODULES), shown by a permission,
   not by role: Felhasználók (invite), Levélsablonok (dunning), Szerepkörök and Levelezés
   (admin). The server checks every call again. The ⚠ page (views/status.js), the reports
   (views/tickets.js) and the module layout (views/modules.js) are Control tabs too. */

function renderUsers(main) {
  lastLink = null;
  main.innerHTML = `<div id="users-box">${usersSkeleton()}</div>`;
  loadUsers();
}
function renderTemplates(main) {
  main.innerHTML = `<div id="tpl-box"></div>`;
  drawTemplates();
}
function renderRoles(main) {
  main.innerHTML = `<div id="roles-box"></div>`;
  loadRoles();
}
function renderMail(main) {
  main.innerHTML = `<div id="mail-box"></div>`;
  loadMail();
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
    box.innerHTML = safeCard("control: users", () => usersCard(list, log));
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

/* ---------- roles (admin): a short list; one role edited at a time in a window ---------- */

const ROLE_PAGES = ["overview", "sales", "customers", "managers", "receivables", "drafts", "articles", "nav"];
const ROLE_FLAGS = ["dunning", "export", "status"];
/* the role's pages grouped by module, in the order set on Control › Modulok (core/router.js) */
const rolePageGroups = () => moduleIds().filter((m) => !FIXED_MODULES.includes(m))
  .map((m) => [m, allModulePages(m).filter((pg) => ROLE_PAGES.includes(pg))]).filter(([, pages]) => pages.length);
let ROLES = null;

async function loadRoles() {
  const box = $("#roles-box");
  if (!box) return;
  try {
    const r = await authCall("GET", "auth/api/roles");
    ROLES = r.roles;
    S.user.roles = r.roles.map(({ key, name_hu, name_en, locked }) => ({ key, name_hu, name_en, locked }));
    // an admin may invite to every role: also to one created just now (else only after a reload)
    if (S.user.role === "admin") {
      S.user.can_invite = r.roles.map((x) => x.key);
      if (S.user.perms) S.user.perms.invite = S.user.can_invite;
    }
    if (!$("#roles-box")) return;
    box.innerHTML = safeCard("control: roles", rolesCard);
  } catch (e) {
    box.innerHTML = `<section class="card"><div class="card-head"><h2>${esc(t("rl.title"))}</h2></div><div class="notice bad">${esc(authError(e))}</div></section>`;
  }
}

/* "Áttekintés, Vevők · csak saját vevők · export" */
function roleSummary(r) {
  if (r.locked) return t("rl.all");
  const p = r.perms;
  const pages = p.pages.length === ROLE_PAGES.length ? t("rl.allPages") : p.pages.map((x) => t("nav." + x)).join(", ") || t("rl.noPages");
  const extra = [p.scope === "own" && t("rl.scope.own").toLowerCase(), p.invite.length && t("rl.sumInvite"),
    ...ROLE_FLAGS.filter((f) => p[f]).map((f) => t("rl.sum." + f))].filter(Boolean);
  return [pages, ...extra].join(" · ");
}

function rolesCard() {
  return `<section class="card" id="roles">
    <div class="card-head"><h2>${esc(t("rl.title"))}</h2>
      <span class="head-right"><span class="sub">${esc(t("rl.sub"))}</span><button type="button" class="dun-btn" data-rl-new>+ ${esc(t("rl.new"))}</button></span></div>
    <ul class="rl-list">${ROLES.map((r) => `<li><button type="button" class="rl-item" data-rl-edit="${esc(r.key)}"${r.locked ? " disabled" : ""}>
      <span class="rl-name">${esc(roleName(r.key))}${r.locked ? ` <span class="pill">${esc(t("rl.locked"))}</span>` : ""}</span>
      <span class="rl-sum">${esc(roleSummary(r))}</span>
      <span class="rl-count">${esc(t("rl.users", { n: r.users }))}</span></button></li>`).join("")}</ul>
    <div class="card-foot">${esc(t("rl.foot"))}</div>
  </section>`;
}

/* One role in a window: names, pages, customers, actions; Save sends it all at once */
function openRoleEditor(r) {
  const isNew = !r;
  const p = r?.perms || { pages: [], scope: "all", invite: [], dunning: false, export: false, status: false };
  const others = ROLES.filter((x) => !x.locked && x.key !== r?.key);
  const check = (name, val, on, label) => `<label class="rl-check"><input type="checkbox" name="${name}" value="${esc(val)}"${on ? " checked" : ""}> ${esc(label)}</label>`;
  const d = openModal({ title: isNew ? t("rl.new") : t("rl.editTitle", { name: roleName(r.key) }), cls: "rl-modal", html: `
    <form id="rl-form" class="tk-form" novalidate>
      <div class="tk-row rl-names">
        <label>${esc(t("rl.nameHu"))}<input name="name_hu" maxlength="40" required value="${esc(r?.name_hu || "")}"></label>
        <label>${esc(t("rl.nameEn"))}<input name="name_en" maxlength="40" value="${esc(r?.name_en || "")}" placeholder="${esc(t("rl.sameAsHu"))}"></label>
      </div>
      ${isNew ? `<label>${esc(t("rl.copy"))}<select name="copy"><option value="">${esc(t("rl.empty"))}</option>${others.map((x) =>
        `<option value="${esc(x.key)}">${esc(roleName(x.key))}</option>`).join("")}</select></label>` : ""}
      <fieldset class="rl-set" ${isNew ? "hidden" : ""}><legend>${esc(t("rl.pages"))}</legend>
        ${rolePageGroups().map(([m, pages]) => `<div class="rl-mod"><span class="rl-mod-name"><i class="mod-dot" data-dot="${m}"></i>${esc(t("mod." + m))}</span>
          <div class="rl-grid">${pages.map((pg) => check("page", pg, p.pages.includes(pg), t("nav." + pg))).join("")}</div></div>`).join("")}</fieldset>
      <fieldset class="rl-set" ${isNew ? "hidden" : ""}><legend>${esc(t("rl.scope"))}</legend>
        <div class="rl-grid">${["all", "own"].map((sc) => `<label class="rl-check"><input type="radio" name="scope" value="${sc}"${p.scope === sc ? " checked" : ""}> ${esc(t("rl.scope." + sc))}</label>`).join("")}</div>
        <div class="muted set-hint">${esc(t("rl.scopeHint"))}</div></fieldset>
      <fieldset class="rl-set" ${isNew ? "hidden" : ""}><legend>${esc(t("rl.actions"))}</legend>
        <div class="rl-grid">${check("flag", "export", p.export, t("rl.flag.export"))}</div></fieldset>
      <fieldset class="rl-set" ${isNew ? "hidden" : ""}><legend><i class="mod-dot" data-dot="control"></i>${esc(t("mod.control"))}</legend>
        <div class="rl-grid">${["dunning", "status"].map((f) => check("flag", f, p[f], t("rl.flag." + f))).join("")}</div>
        <div class="rl-mod"><span class="rl-mod-name">${esc(t("rl.invite"))}</span>
          <div class="rl-grid">${others.map((x) => check("invite", x.key, p.invite.includes(x.key), roleName(x.key))).join("") || `<span class="muted">–</span>`}</div></div></fieldset>
      ${isNew ? `<div class="muted set-hint">${esc(t("rl.newHint"))}</div>` : ""}
      <div class="notice bad" id="rl-msg" hidden></div>
      <div class="modal-foot">${!isNew ? `<button type="button" class="link-btn danger" id="rl-del">${esc(t("rl.delete"))}</button>` : ""}
        <button type="button" class="secondary" data-close>${esc(t("dun.cancel"))}</button>
        <button type="submit">${esc(t(isNew ? "rl.add" : "tk.save"))}</button></div>
    </form>` });
  const f = d.querySelector("#rl-form"), msg = d.querySelector("#rl-msg");
  const fail = (err) => { msg.textContent = authError(err); msg.hidden = false; };
  f.name_hu.focus();
  f.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!f.name_hu.value.trim()) { msg.textContent = t("auth.err.bad_role"); msg.hidden = false; return; }
    const names = { name_hu: f.name_hu.value.trim(), name_en: f.name_en.value.trim() || f.name_hu.value.trim() };
    try {
      if (isNew) await authCall("POST", "auth/api/roles", { ...names, copy: f.copy.value });
      else {
        const vals = (n) => [...f.querySelectorAll(`[name=${n}]:checked`)].map((x) => x.value);
        await authCall("POST", `auth/api/roles/${encodeURIComponent(r.key)}`, { ...names, perms: { pages: vals("page"), scope: vals("scope")[0] || "all",
          invite: vals("invite"), ...Object.fromEntries(ROLE_FLAGS.map((fl) => [fl, vals("flag").includes(fl)])) } });
      }
      d.close();
      await loadRoles();
      loadUsers();
    } catch (err) { fail(err); }
  });
  d.querySelector("#rl-del")?.addEventListener("click", async () => {
    let move_to;
    if (r.users) {
      const opts = ROLES.filter((x) => x.key !== r.key);
      d.querySelector(".modal-body").innerHTML = `<p>${esc(t("rl.moveText", { n: r.users }))}</p>
        <label class="dun-check">${esc(t("rl.moveTo"))} <select id="rl-move">${opts.map((x) => `<option value="${esc(x.key)}">${esc(roleName(x.key))}</option>`).join("")}</select></label>
        <div class="notice bad" id="rl-msg" hidden></div>
        <div class="modal-foot"><button type="button" class="secondary" data-close>${esc(t("dun.cancel"))}</button>
          <button type="button" id="rl-move-go">${esc(t("rl.deleteMove"))}</button></div>`;
      d.querySelector("#rl-move-go").addEventListener("click", () => remove(d.querySelector("#rl-move").value));
      return;
    }
    if (confirm(t("rl.deleteAsk", { name: roleName(r.key) }))) remove(move_to);
  });
  async function remove(move_to) {
    try { await authCall("POST", `auth/api/roles/${encodeURIComponent(r.key)}/delete`, { move_to }); d.close(); await loadRoles(); loadUsers(); }
    catch (err) { const m = d.querySelector("#rl-msg"); m.textContent = authError(err); m.hidden = false; }
  }
}

document.addEventListener("click", (e) => {
  if (!$("#roles")) return;
  const ed = e.target.closest("[data-rl-edit]"), add = e.target.closest("[data-rl-new]");
  if (ed) openRoleEditor(ROLES.find((x) => x.key === ed.dataset.rlEdit));
  if (add) openRoleEditor(null);
});

/* ---------- outgoing e-mail (admin): settings from .env, the queue, a test mail ---------- */

async function loadMail() {
  const box = $("#mail-box");
  if (!box) return;
  try {
    const r = await authCall("GET", "auth/api/mail");
    if (!$("#mail-box")) return;
    box.innerHTML = safeCard("control: mail", () => mailCard(r));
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

registerView("users", renderUsers);
registerView("templates", renderTemplates);
registerView("roles", renderRoles);
registerView("mail", renderMail);
