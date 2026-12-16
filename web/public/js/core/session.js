"use strict";

/* ---------- the signed-in user (auth service, see auth/auth.py) ----------
   nginx serves nothing without a session; this only reads who is signed in and what
   they may do. The server checks every action again: hiding a button is not the
   protection, just tidiness. */

S.user = null;   // {id, email, name, role, perms, roles, mail_client, can_invite, manager}; null = no sign-in service
/* What the user's role allows (perms from the auth service, roles edited by an admin):
     page:<tab>  the tabs: overview, sales, customers, managers, receivables, drafts, articles, nav
     invite, dunning, export, status    from the role
     users, roles, tickets, mail, modules   admin only (accounts, roles, all reports, mail, module layout)
   The server cuts the data to the role and checks every action again: hiding a button
   is tidiness, not the protection. Without a sign-in service everything is allowed. */
const ADMIN_ONLY = ["users", "roles", "tickets", "mail", "modules"];
const role = () => S.user?.role || "admin";
function can(what) {
  if (!S.user || role() === "admin") return true;
  const p = S.user.perms || {};
  if (ADMIN_ONLY.includes(what)) return false;
  if (what.startsWith("page:")) return (p.pages || []).includes(what.slice(5));
  if (what === "invite") return (p.invite || []).length > 0;
  return !!p[what];
}
const roleList = () => (S.user?.roles || []).map((r) => r.key);
const roleName = (r) => {
  const x = S.user?.roles?.find((y) => y.key === r);
  return x ? (LANG === "en" ? x.name_en : x.name_hu) : t("role." + r) !== "role." + r ? t("role." + r) : r || "";
};
const fmtTs = (s) => (s ? new Intl.DateTimeFormat(F.loc, { year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })
  .format(new Date(s * 1000)) : "–");

/* Paths are relative to the page, so the site also works under a sub-path behind a
   proxy (e.g. Apache: http://server/proalpha/). appUrl: a full address of this site. */
const appUrl = (path) => new URL(path, location.href.split("#")[0]).href;

/* to the sign-in form; the #part of the address comes back after signing in */
function toSignIn() { location.replace("auth/login" + location.hash); }

async function authCall(method, path, body) {
  let res;
  try {
    res = await fetch(path, {
      method, credentials: "same-origin", cache: "no-store",
      headers: method === "POST" ? { "Content-Type": "application/json", "X-Requested-With": "pam" } : {},
      body: method === "POST" ? JSON.stringify(body || {}) : undefined,
    });
  } catch { throw Object.assign(new Error("network"), { code: "network" }); }
  let j = {};
  try { j = await res.json(); } catch { /* not JSON */ }
  if (res.status === 401 && path !== "auth/api/me") toSignIn();   // signed out meanwhile
  if (!res.ok) throw Object.assign(new Error(j.error || `HTTP ${res.status}`), { status: res.status, code: j.error || "server" });
  return j;
}
const authError = (e) => t("auth.err." + e.code) !== "auth.err." + e.code ? t("auth.err." + e.code) : t("auth.err.server");

async function loadUser() {
  try { S.user = await authCall("GET", "auth/api/me"); }
  catch (e) {
    if (e.status === 401) { toSignIn(); throw e; }
    S.user = null;   // no sign-in service answering (e.g. an old setup): nothing extra to show
  }
}

async function signOut() {
  try { await authCall("POST", "auth/api/logout"); } catch { /* signed out anyway */ }
  location.replace("auth/login");
}

/* Copy text; works on plain HTTP too (the clipboard API needs HTTPS) */
function copyText(text, input) {
  if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(text);
  const el = input || Object.assign(document.createElement("textarea"), { value: text });
  if (!input) document.body.append(el);
  el.select();
  try { document.execCommand("copy"); } finally { if (!input) el.remove(); }
  return Promise.resolve();
}
