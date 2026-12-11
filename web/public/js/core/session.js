"use strict";

/* ---------- the signed-in user (auth service, see auth/auth.py) ----------
   nginx serves nothing without a session; this only reads who is signed in and what
   they may do. The server checks every action again: hiding a button is not the
   protection, just tidiness. */

S.user = null;   // {id, email, name, role, mail_client, can_invite}; null = no sign-in service
const ROLE_LIST = ["admin", "vezeto", "ugyintezo"];
const CAN = {
  invite: ["admin", "vezeto"],    // invitations (Beállítások › Felhasználók)
  dunning: ["admin", "vezeto"],   // dunning e-mails (later)
  users: ["admin"],               // change role, disable, reset link, sign-in log
  status: ["admin"],              // the ⚠ import status page
  tickets: ["admin"],             // all problem reports, their status; the outgoing mail settings
};
const role = () => S.user?.role || "admin";
const can = (what) => (CAN[what] || []).includes(role());
const roleName = (r) => t("role." + r);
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
