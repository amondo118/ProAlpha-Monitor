"""Login for ProAlpha Monitor: invitations, accounts, sessions, roles.

nginx asks GET /check before serving anything (the page and /data/ alike); 200 = signed
in, 401 = not. Everything else is under /auth/: the login and registration pages and a
small JSON API used by the page. Standard library only (http.server, sqlite3, scrypt).

Roles (access.py): stored in the database, edited by an admin (Control › Szerepkörök):
which tabs a role sees, all customers or only the user's own, inviting, dunning, CSV
export, the ⚠ page. admin is fixed (everything). The page's data (data.json, meta.json)
is served from here, cut to the user's role, so a hidden tab really has no data.

Accounts are created only from an invitation link: one use, bound to one e-mail address,
valid for INVITE_HOURS. The server keeps only the SHA-256 of links and session tokens.

E-mail (mailer.py): invitations, password resets (also "forgot password" on the sign-in
page) and problem reports go out from a noreply address when SMTP is set in .env;
without it the links are shown to copy, as before.

Problem reports (tickets): anyone signed in can report a bug, wrong data or an idea; every
admin gets a mail, the reporter gets one when the status changes or an admin answers.
With osTicket set in .env (osticket.py) each report is also created there, in the
reporter's name.

Command line (in the container):
    python auth.py                      run the server
    python auth.py create-admin EMAIL   print a registration link for an admin
    python auth.py reset EMAIL          print a password reset link
    python auth.py list                 list the accounts
"""

import hashlib
import hmac
import json
import os
import re
import secrets
import sqlite3
import sys
import time
from http import HTTPStatus
from http.cookies import SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

import access
import mailer
import osticket

DB_PATH = os.environ.get("DB_PATH", "/data/auth.db")
PORT = int(os.environ.get("PORT", "8000"))
SESSION_IDLE = float(os.environ.get("SESSION_IDLE_HOURS", "12")) * 3600
SESSION_MAX = float(os.environ.get("SESSION_MAX_DAYS", "7")) * 86400
INVITE_TTL = float(os.environ.get("INVITE_HOURS", "48")) * 3600
COOKIE_SECURE = os.environ.get("COOKIE_SECURE", "0") == "1"
DEV_USERS = os.environ.get("DEV_USERS", "0") == "1"
MAX_FAILS, FAIL_WINDOW = 5, 15 * 60      # 5 wrong passwords -> 15 minutes locked

COOKIE = "pam_sid"
MAIL_CLIENTS = ("outlook", "outlookweb", "gmail", "mailto")
PW_MIN, PW_MAX = 8, 200
EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
PAGE = Path(__file__).with_name("page.html")

SCHEMA = """
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY, email TEXT UNIQUE NOT NULL, name TEXT NOT NULL, role TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active', pw_hash TEXT NOT NULL, created INTEGER NOT NULL,
  invited_by TEXT, last_login INTEGER, mail_client TEXT NOT NULL DEFAULT 'outlook');
CREATE TABLE IF NOT EXISTS invites (
  id INTEGER PRIMARY KEY, token_hash TEXT UNIQUE NOT NULL, kind TEXT NOT NULL, email TEXT NOT NULL,
  role TEXT, created_by TEXT, created INTEGER NOT NULL, expires INTEGER NOT NULL,
  used INTEGER, revoked INTEGER);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL, created INTEGER NOT NULL,
  last_seen INTEGER NOT NULL, expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS fails (email TEXT NOT NULL, ts INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS log (
  id INTEGER PRIMARY KEY, ts INTEGER NOT NULL, actor TEXT, action TEXT NOT NULL, target TEXT, ip TEXT);
CREATE TABLE IF NOT EXISTS templates (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, lang TEXT NOT NULL, subject TEXT NOT NULL, line TEXT NOT NULL,
  body TEXT NOT NULL, shared INTEGER NOT NULL DEFAULT 0, owner_id INTEGER NOT NULL, owner TEXT NOT NULL,
  created INTEGER NOT NULL, updated INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS dunning (
  id INTEGER PRIMARY KEY, ts INTEGER NOT NULL, user TEXT NOT NULL, user_name TEXT, customer TEXT NOT NULL,
  items TEXT NOT NULL, lang TEXT, template TEXT, recipient TEXT);
CREATE INDEX IF NOT EXISTS dunning_customer ON dunning(customer);
CREATE TABLE IF NOT EXISTS forgot (email TEXT NOT NULL, ip TEXT, ts INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS tickets (
  id INTEGER PRIMARY KEY, created INTEGER NOT NULL, updated INTEGER NOT NULL, kind TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'new', title TEXT NOT NULL, body TEXT NOT NULL, context TEXT NOT NULL DEFAULT '{}',
  user_id INTEGER NOT NULL, user_email TEXT NOT NULL, user_name TEXT NOT NULL, lang TEXT NOT NULL DEFAULT 'hu');
CREATE TABLE IF NOT EXISTS ticket_notes (
  id INTEGER PRIMARY KEY, ticket_id INTEGER NOT NULL REFERENCES tickets(id) ON DELETE CASCADE, ts INTEGER NOT NULL,
  user_email TEXT NOT NULL, user_name TEXT NOT NULL, text TEXT NOT NULL DEFAULT '',
  status_from TEXT, status_to TEXT, internal INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS ticket_notes_ticket ON ticket_notes(ticket_id);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
"""
LANGS = ("hu", "en", "de")          # dunning letter languages (config/felszolitas.toml)
MAIL_LANGS = ("hu", "en")           # languages of the system mails (mailer.TEXTS)
TICKET_KINDS = ("bug", "data", "idea")
TICKET_STATUSES = ("new", "progress", "fixed", "rejected")
TICKET_CONTEXT = {"url": 500, "view": 40, "version": 20, "data_time": 40, "browser": 300, "warnings": 10, "lang": 5, "screen": 20}
TICKETS_PER_HOUR = 10
FORGOT_PER_EMAIL, FORGOT_PER_IP = 3, 10   # "forgot password" requests an hour


class ApiError(Exception):
    def __init__(self, status, code):
        super().__init__(code)
        self.status, self.code = status, code


# ---------- storage ----------

def db():
    con = sqlite3.connect(DB_PATH, timeout=10, isolation_level=None)   # autocommit; BEGIN where needed
    con.row_factory = sqlite3.Row
    con.execute("PRAGMA foreign_keys=ON")
    return con


def init_db():
    Path(DB_PATH).parent.mkdir(parents=True, exist_ok=True)
    con = db()
    con.execute("PRAGMA journal_mode=WAL")
    con.executescript(SCHEMA)
    con.executescript(mailer.SCHEMA)
    access.init(con)
    osticket.init(con)
    # added in v4.5: the user's default letter template per language ({"hu": 3, "en": null, ...})
    if "default_templates" not in {r[1] for r in con.execute("PRAGMA table_info(users)")}:
        con.execute("ALTER TABLE users ADD COLUMN default_templates TEXT NOT NULL DEFAULT '{}'")
    # added in v4.13: the Ügyintéző (name as in the data) whose customers an "own" role sees
    if "manager" not in {r[1] for r in con.execute("PRAGMA table_info(users)")}:
        con.execute("ALTER TABLE users ADD COLUMN manager TEXT")
    if DEV_USERS:   # development only (compose.override.yaml): one account per role
        for role, email in (("admin", "admin@minta.hu"), ("vezeto", "vezeto@minta.hu"), ("ugyintezo", "ugyintezo@minta.hu"),
                            ("konyveles", "konyveles@minta.hu"), ("muszakvezeto", "muszakvezeto@minta.hu"),
                            ("gyari_munkas", "gyari@minta.hu"), ("vendeg", "vendeg@minta.hu")):
            if not con.execute("SELECT 1 FROM users WHERE email=?", (email,)).fetchone():
                con.execute("INSERT INTO users(email,name,role,pw_hash,created) VALUES(?,?,?,?,?)",
                            (email, f"Minta {role}", role, hash_password("minta1234"), now()))
    con.close()


def now():
    return int(time.time())


def sha(token):
    return hashlib.sha256(token.encode()).hexdigest()


def log(con, actor, action, target=None, ip=None):
    con.execute("INSERT INTO log(ts,actor,action,target,ip) VALUES(?,?,?,?,?)", (now(), actor, action, target, ip))
    con.execute("DELETE FROM log WHERE ts < ?", (now() - 400 * 86400,))   # keep about a year


# ---------- passwords ----------

def hash_password(pw):
    salt = secrets.token_bytes(16)
    h = hashlib.scrypt(pw.encode(), salt=salt, n=2**15, r=8, p=1, maxmem=2**26)
    return f"scrypt$15$8$1${salt.hex()}${h.hex()}"


def check_password(pw, stored):
    try:
        _, n, r, p, salt, h = stored.split("$")
        got = hashlib.scrypt(pw.encode(), salt=bytes.fromhex(salt), n=2**int(n), r=int(r), p=int(p), maxmem=2**26)
        return hmac.compare_digest(got.hex(), h)
    except (ValueError, TypeError, AttributeError):
        return False




DUMMY_HASH = hash_password(secrets.token_hex(8))   # an unknown e-mail takes as long as a wrong password


def valid_password(pw):
    if not isinstance(pw, str) or not (PW_MIN <= len(pw) <= PW_MAX):
        raise ApiError(400, "password_length")
    return pw


def norm_email(e):
    e = (e or "").strip().lower() if isinstance(e, str) else ""
    if not EMAIL_RE.match(e) or len(e) > 200:
        raise ApiError(400, "bad_email")
    return e


# ---------- sessions and links ----------

def new_session(con, user_id):
    token = secrets.token_urlsafe(32)
    t = now()
    con.execute("INSERT INTO sessions VALUES(?,?,?,?,?)", (sha(token), user_id, t, t, int(t + SESSION_MAX)))
    con.execute("DELETE FROM sessions WHERE expires < ? OR last_seen < ?", (t, t - SESSION_IDLE))
    return token


def session_user(con, token):
    """The signed-in user for a session cookie, or None. Keeps the session alive."""
    if not token:
        return None
    t = now()
    row = con.execute("""SELECT s.token_hash, s.last_seen, s.expires, u.* FROM sessions s JOIN users u ON u.id = s.user_id
                         WHERE s.token_hash = ?""", (sha(token),)).fetchone()
    if row is None:
        return None
    if row["expires"] < t or row["last_seen"] < t - SESSION_IDLE or row["status"] != "active":
        con.execute("DELETE FROM sessions WHERE token_hash=?", (row["token_hash"],))
        return None
    if t - row["last_seen"] > 300:   # write at most every 5 minutes
        con.execute("UPDATE sessions SET last_seen=? WHERE token_hash=?", (t, row["token_hash"]))
    return row


def new_link(con, kind, email, role, created_by):
    """-> (token, expires). A new link for the same address replaces the older open one."""
    token = secrets.token_urlsafe(32)
    t = now()
    con.execute("UPDATE invites SET revoked=? WHERE email=? AND kind=? AND used IS NULL AND revoked IS NULL", (t, email, kind))
    con.execute("INSERT INTO invites(token_hash,kind,email,role,created_by,created,expires) VALUES(?,?,?,?,?,?,?)",
                (sha(token), kind, email, role, created_by, t, int(t + INVITE_TTL)))
    return token, int(t + INVITE_TTL)


def open_link(con, token):
    row = con.execute("SELECT * FROM invites WHERE token_hash=?", (sha(token or ""),)).fetchone()
    if row is None or row["revoked"]:
        raise ApiError(404, "link_invalid")
    if row["used"]:
        raise ApiError(410, "link_used")
    if row["expires"] < now():
        raise ApiError(410, "link_expired")
    return row


def public_user(u):
    return {"id": u["id"], "email": u["email"], "name": u["name"], "role": u["role"], "status": u["status"],
            "created": u["created"], "last_login": u["last_login"], "invited_by": u["invited_by"], "manager": u["manager"]}


def perms(con, user):
    return access.perms_of(con, user["role"])


def require_perm(con, user, what):
    """Signed in and the role allows `what` (dunning, export, status; invite = may invite anyone)."""
    u = require(user)
    p = perms(con, u)
    if not (p["invite"] if what == "invite" else p.get(what)):
        raise ApiError(403, "forbidden")
    return u


def role_name(con, key, lang):
    r = con.execute("SELECT name_hu, name_en FROM roles WHERE key=?", (key,)).fetchone()
    return (r["name_en"] if lang == "en" else r["name_hu"]) if r else (key or "")


# ---------- mails ----------

def mail_lang(v):
    return v if v in MAIL_LANGS else "hu"


def mail_link(con, kind, email, token, expires, lang, by=None, role=None):
    """Queue an invitation or reset mail. -> True if queued (mail switched on)."""
    tx = mailer.texts(lang)
    vars = {"link": mailer.link(f"auth/register?t={token}"), "until": mailer.when(expires), "email": email,
            "by": by or "ProAlpha Monitor", "role": role_name(con, role, lang).lower()}
    return mailer.queue(con, kind, email, tx[f"{kind}_subject"], tx[kind].format(**vars))


def admins(con):
    return con.execute("SELECT email, name FROM users WHERE role='admin' AND status='active'").fetchall()


# ---------- problem reports ----------

def ticket_out(con, t, admin):
    notes = con.execute("SELECT * FROM ticket_notes WHERE ticket_id=? ORDER BY id", (t["id"],)).fetchall()
    ext = {"ext_id": t["ext_id"]}
    if admin:
        ext.update(ext_status=t["ext_status"], ext_error=t["ext_error"], ext_attempts=t["ext_attempts"])
    return {**{k: t[k] for k in ("id", "created", "updated", "kind", "status", "title", "body", "user_email", "user_name")}, **ext,
            "context": json.loads(t["context"] or "{}"),
            "notes": [{"ts": n["ts"], "user_email": n["user_email"], "user_name": n["user_name"], "text": n["text"],
                       "status_from": n["status_from"], "status_to": n["status_to"], "internal": bool(n["internal"])}
                      for n in notes if admin or not n["internal"]]}


def ticket_text(body, key, n, required=True):
    v = body.get(key)
    v = v.strip() if isinstance(v, str) else ""
    if (required and not v) or len(v) > n:
        raise ApiError(400, "bad_ticket")
    return v


def ticket_api(con, method, path, body, user, ip):
    """Problem reports; None if the path is not one of them."""
    who = user["email"] if user else None
    if method == "GET" and path == "/auth/api/tickets":
        u = require(user)
        admin = u["role"] == "admin"
        rows = con.execute("SELECT * FROM tickets" + ("" if admin else " WHERE user_id=?") + " ORDER BY id DESC LIMIT 2000",
                           () if admin else (u["id"],)).fetchall()
        return 200, {"tickets": [ticket_out(con, t, admin) for t in rows], "admin": admin,
                     "osticket": osticket.settings() if admin else {"enabled": osticket.ENABLED}}, None

    if method == "POST" and path == "/auth/api/tickets":
        u = require(user)
        kind = body.get("kind")
        if kind not in TICKET_KINDS:
            raise ApiError(400, "bad_ticket")
        title, text = ticket_text(body, "title", 150), ticket_text(body, "body", 5000)
        ctx = body.get("context") if isinstance(body.get("context"), dict) else {}
        ctx = {k: str(ctx[k])[:n] for k, n in TICKET_CONTEXT.items() if ctx.get(k) not in (None, "")}   # only known, short fields
        t = now()
        if con.execute("SELECT COUNT(*) FROM tickets WHERE user_id=? AND created>?", (u["id"], t - 3600)).fetchone()[0] >= TICKETS_PER_HOUR:
            raise ApiError(429, "too_many")
        lang = mail_lang(body.get("lang"))
        con.execute("BEGIN IMMEDIATE")
        try:
            tid = con.execute("INSERT INTO tickets(created,updated,kind,title,body,context,user_id,user_email,user_name,lang) VALUES(?,?,?,?,?,?,?,?,?,?)",
                              (t, t, kind, title, text, json.dumps(ctx), u["id"], u["email"], u["name"], lang)).lastrowid
            if osticket.ENABLED:   # also to the helpdesk, by the background thread
                con.execute("UPDATE tickets SET ext_status='pending', ext_next=?, ext_ip=? WHERE id=?", (t, ip, tid))
            for a in admins(con):
                tx = mailer.texts(lang)
                mailer.queue(con, "ticket", a["email"],
                             tx["ticket_subject"].format(id=tid, kind=tx["kinds"][kind], title=title),
                             tx["ticket_new"].format(who=f"{u['name']} <{u['email']}>", kind=tx["kinds"][kind], title=title, body=text,
                                                     page=ctx.get("url", "–"), version=ctx.get("version", "–"), link=mailer.link(f"#tickets?id={tid}")),
                             reply_to=u["email"])
            log(con, who, "ticket", f"#{tid} {title[:60]}", ip)
            con.execute("COMMIT")
        except BaseException:
            con.execute("ROLLBACK")
            raise
        return 200, {"id": tid, "mailed": mailer.ENABLED, "osticket": osticket.ENABLED}, None

    m = re.fullmatch(r"/auth/api/tickets/(\d+)/resync", path)
    if method == "POST" and m:   # send to osTicket again (admin), e.g. after fixing the API key
        require(user, "admin")
        if not osticket.ENABLED:
            raise ApiError(503, "no_osticket")
        if not con.execute("""UPDATE tickets SET ext_status='pending', ext_next=?, ext_attempts=0, ext_error=NULL
                              WHERE id=? AND COALESCE(ext_status, '') != 'sent'""", (now(), int(m[1]))).rowcount:
            raise ApiError(404, "not_found")
        log(con, who, "ticket_resync", f"#{m[1]}", ip)
        return 200, {"ok": True}, None

    m = re.fullmatch(r"/auth/api/tickets/(\d+)", path)
    if method == "POST" and m:
        u = require(user)
        tk = con.execute("SELECT * FROM tickets WHERE id=?", (int(m[1]),)).fetchone()
        admin = u["role"] == "admin"
        if tk is None or (not admin and tk["user_id"] != u["id"]):
            raise ApiError(404, "not_found")
        status = body.get("status") or tk["status"]
        if status not in TICKET_STATUSES or (status != tk["status"] and not admin):
            raise ApiError(400 if status not in TICKET_STATUSES else 403, "bad_value" if status not in TICKET_STATUSES else "forbidden")
        note = ticket_text(body, "note", 5000, required=False)
        internal = bool(body.get("internal")) and admin
        if not note and status == tk["status"]:
            raise ApiError(400, "bad_ticket")
        t = now()
        con.execute("BEGIN IMMEDIATE")
        try:
            changed = status != tk["status"]
            con.execute("INSERT INTO ticket_notes(ticket_id,ts,user_email,user_name,text,status_from,status_to,internal) VALUES(?,?,?,?,?,?,?,?)",
                        (tk["id"], t, u["email"], u["name"], note, tk["status"] if changed else None, status if changed else None, int(internal)))
            con.execute("UPDATE tickets SET status=?, updated=? WHERE id=?", (status, t, tk["id"]))
            tx = mailer.texts(tk["lang"])
            subject = tx["ticket_subject"].format(id=tk["id"], kind=tx["kinds"][tk["kind"]], title=tk["title"])
            link = mailer.link(f"#tickets?id={tk['id']}")
            if admin and not internal and tk["user_id"] != u["id"]:   # tell the reporter
                body_txt = (tx["ticket_status"].format(id=tk["id"], title=tk["title"], status=tx["statuses"][status],
                                                       note=f"{u['name']}:\n{note}\n\n" if note else "", link=link) if changed
                            else tx["ticket_note"].format(id=tk["id"], title=tk["title"], who=u["name"], text=note, link=link))
                mailer.queue(con, "ticket", tk["user_email"], subject, body_txt)
            if not admin:   # the reporter wrote: tell the admins
                for a in admins(con):
                    mailer.queue(con, "ticket", a["email"], subject,
                                 tx["ticket_note"].format(id=tk["id"], title=tk["title"], who=f"{u['name']} <{u['email']}>", text=note, link=link),
                                 reply_to=u["email"])
            log(con, who, "ticket_status" if changed else "ticket_note", f"#{tk['id']}" + (f" → {status}" if changed else ""), ip)
            con.execute("COMMIT")
        except BaseException:
            con.execute("ROLLBACK")
            raise
        return 200, {"ok": True}, None
    return None


# ---------- module layout (Control › Modulok) ----------

ID = re.compile(r"[a-z][a-z0-9_]{0,30}")


def clean_layout(body, role_keys):
    """The module layout from what the page sent; ValueError if malformed.
    modules: module ids in menu order; pages: {module: [page, ...]} tab order;
    start: {role: module} the module a role opens first (before one is remembered);
    colors: {module: "#rrggbb"} the colour picked for a module (the page makes the theme tokens).
    The ids are the page's own (router.js MODULES); unknown ones are ignored there."""
    if not isinstance(body, dict):
        raise ValueError
    ids = lambda v: isinstance(v, list) and len(v) <= 40 and all(isinstance(x, str) and ID.fullmatch(x) for x in v) and len(set(v)) == len(v)
    mods, pages, start, colors = body.get("modules", []), body.get("pages", {}), body.get("start", {}), body.get("colors", {})
    if not isinstance(colors, dict) or len(colors) > 40 or any(
            not ID.fullmatch(k) or not isinstance(v, str) or not re.fullmatch(r"#[0-9a-f]{6}", v) for k, v in colors.items()):
        raise ValueError
    if not ids(mods) or not isinstance(pages, dict) or not isinstance(start, dict) or len(pages) > 40:
        raise ValueError
    if any(not ID.fullmatch(k) or not ids(v) for k, v in pages.items()):
        raise ValueError
    if any(k not in role_keys or not isinstance(v, str) or not ID.fullmatch(v) for k, v in start.items()):
        raise ValueError
    return {"modules": mods, "pages": pages, "start": start, "colors": colors}


def get_layout(con):
    row = con.execute("SELECT value FROM settings WHERE key='layout'").fetchone()
    return {"modules": [], "pages": {}, "start": {}, "colors": {}, **(json.loads(row["value"]) if row else {})}


# ---------- API ----------

def require(user, *roles):
    if user is None:
        raise ApiError(401, "not_signed_in")
    if roles and user["role"] not in roles:
        raise ApiError(403, "forbidden")
    return user


def api(con, method, path, body, user, ip):
    """-> (status, payload, cookie or None). cookie: ('set', token) or ('clear', None)."""
    who = user["email"] if user else None
    if method == "GET" and path == "/auth/api/me":
        u = require(user)
        new_tickets = con.execute("SELECT COUNT(*) FROM tickets WHERE status='new'").fetchone()[0] if u["role"] == "admin" else None
        p = perms(con, u)
        return 200, {**public_user(u), "mail_client": u["mail_client"], "can_invite": p["invite"], "perms": p,
                     "roles": access.roles(con), "default_templates": json.loads(u["default_templates"] or "{}"),
                     "mail": mailer.ENABLED, "tickets_new": new_tickets, "layout": get_layout(con)}, None

    if method == "GET" and path == "/auth/api/config":   # public: what the sign-in page may offer
        return 200, {"forgot": mailer.ENABLED, "invite_hours": round(INVITE_TTL / 3600)}, None

    if method == "POST" and path == "/auth/api/forgot":
        # The same answer whether the address has an account or not (nobody can probe for
        # accounts); at most a few requests an hour per address and per IP.
        if not mailer.ENABLED:
            raise ApiError(503, "no_mail")
        email = (body.get("email") or "").strip().lower() if isinstance(body.get("email"), str) else ""
        t = now()
        con.execute("DELETE FROM forgot WHERE ts < ?", (t - 3600,))
        if (con.execute("SELECT COUNT(*) FROM forgot WHERE email=?", (email,)).fetchone()[0] >= FORGOT_PER_EMAIL
                or con.execute("SELECT COUNT(*) FROM forgot WHERE ip=?", (ip,)).fetchone()[0] >= FORGOT_PER_IP):
            log(con, email or "?", "forgot_limited", ip=ip)
            return 200, {"ok": True}, None
        con.execute("INSERT INTO forgot VALUES(?,?,?)", (email, ip, t))
        u = con.execute("SELECT * FROM users WHERE email=? AND status='active'", (email,)).fetchone() if EMAIL_RE.match(email) else None
        if u:
            token, expires = new_link(con, "reset", u["email"], None, "(elfelejtett jelszó)")
            mail_link(con, "reset", u["email"], token, expires, mail_lang(body.get("lang")))
            log(con, u["email"], "forgot", ip=ip)
        else:
            log(con, email or "?", "forgot_unknown", ip=ip)
        return 200, {"ok": True}, None

    if method == "POST" and path == "/auth/api/login":
        email = (body.get("email") or "").strip().lower() if isinstance(body.get("email"), str) else ""
        pw = body.get("password") if isinstance(body.get("password"), str) else ""
        t = now()
        con.execute("DELETE FROM fails WHERE ts < ?", (t - FAIL_WINDOW,))
        if con.execute("SELECT COUNT(*) FROM fails WHERE email=?", (email,)).fetchone()[0] >= MAX_FAILS:
            log(con, email, "login_locked", ip=ip)
            raise ApiError(429, "locked")
        u = con.execute("SELECT * FROM users WHERE email=?", (email,)).fetchone()
        ok = check_password(pw, u["pw_hash"] if u else DUMMY_HASH)
        if not ok or u["status"] != "active":
            con.execute("INSERT INTO fails VALUES(?,?)", (email, t))
            log(con, email or "?", "login_failed", ip=ip)
            raise ApiError(401, "bad_login")
        con.execute("DELETE FROM fails WHERE email=?", (email,))
        con.execute("UPDATE users SET last_login=? WHERE id=?", (t, u["id"]))
        log(con, email, "login", ip=ip)
        return 200, {"ok": True}, ("set", new_session(con, u["id"]))

    if method == "POST" and path == "/auth/api/logout":
        if user:
            log(con, who, "logout", ip=ip)
        return 200, {"ok": True}, ("clear", None)

    if method == "GET" and path == "/auth/api/link":
        inv = open_link(con, body.get("t"))
        name = None
        if inv["kind"] == "reset":
            u = con.execute("SELECT name FROM users WHERE email=?", (inv["email"],)).fetchone()
            name = u["name"] if u else None
        return 200, {"kind": inv["kind"], "email": inv["email"], "role": inv["role"], "name": name, "expires": inv["expires"],
                     "role_name": {"hu": role_name(con, inv["role"], "hu"), "en": role_name(con, inv["role"], "en")}}, None

    if method == "POST" and path == "/auth/api/register":
        pw = valid_password(body.get("password"))
        con.execute("BEGIN IMMEDIATE")
        try:
            inv = open_link(con, body.get("t"))
            existing = con.execute("SELECT * FROM users WHERE email=?", (inv["email"],)).fetchone()
            if inv["kind"] == "invite":
                name = (body.get("name") or "").strip() if isinstance(body.get("name"), str) else ""
                if not (1 <= len(name) <= 80):
                    raise ApiError(400, "bad_name")
                if existing:
                    raise ApiError(409, "account_exists")
                cur = con.execute("INSERT INTO users(email,name,role,pw_hash,created,invited_by) VALUES(?,?,?,?,?,?)",
                                  (inv["email"], name, inv["role"], hash_password(pw), now(), inv["created_by"]))
                uid, action = cur.lastrowid, "register"
            else:
                if not existing:
                    raise ApiError(404, "link_invalid")
                uid, action = existing["id"], "password_reset"
                con.execute("UPDATE users SET pw_hash=? WHERE id=?", (hash_password(pw), uid))
                con.execute("DELETE FROM sessions WHERE user_id=?", (uid,))
            con.execute("UPDATE invites SET used=? WHERE id=?", (now(), inv["id"]))
            con.execute("DELETE FROM fails WHERE email=?", (inv["email"],))
            con.execute("UPDATE users SET last_login=? WHERE id=?", (now(), uid))
            log(con, inv["email"], action, ip=ip)
            token = new_session(con, uid)
            con.execute("COMMIT")
        except BaseException:
            con.execute("ROLLBACK")
            raise
        return 200, {"ok": True}, ("set", token)

    if method == "POST" and path == "/auth/api/me":
        u = require(user)
        if "mail_client" in body:
            if body["mail_client"] not in MAIL_CLIENTS:
                raise ApiError(400, "bad_value")
            con.execute("UPDATE users SET mail_client=? WHERE id=?", (body["mail_client"], u["id"]))
        if "name" in body:
            name = body["name"].strip() if isinstance(body["name"], str) else ""
            if not (1 <= len(name) <= 80):
                raise ApiError(400, "bad_name")
            con.execute("UPDATE users SET name=? WHERE id=?", (name, u["id"]))
        if "default_templates" in body:   # {lang: template id or null}
            d = body["default_templates"]
            if not isinstance(d, dict) or any(k not in LANGS or (v is not None and not isinstance(v, int)) for k, v in d.items()):
                raise ApiError(400, "bad_value")
            con.execute("UPDATE users SET default_templates=? WHERE id=?", (json.dumps(d), u["id"]))
        return 200, {"ok": True}, None

    if method == "POST" and path == "/auth/api/password":
        u = require(user)
        if not check_password(body.get("old") if isinstance(body.get("old"), str) else "", u["pw_hash"]):
            raise ApiError(400, "bad_old_password")
        con.execute("UPDATE users SET pw_hash=? WHERE id=?", (hash_password(valid_password(body.get("new"))), u["id"]))
        con.execute("DELETE FROM sessions WHERE user_id=?", (u["id"],))   # sign out everywhere else
        log(con, who, "password_changed", ip=ip)
        return 200, {"ok": True}, ("set", new_session(con, u["id"]))

    if method == "GET" and path == "/auth/api/users":
        if user is None or (user["role"] != "admin" and not perms(con, user)["invite"]):
            require(user, "admin")
        users = [public_user(u) for u in con.execute("SELECT * FROM users ORDER BY status, name COLLATE NOCASE")]
        t = now()
        invites = [{"id": i["id"], "kind": i["kind"], "email": i["email"], "role": i["role"], "created_by": i["created_by"],
                    "created": i["created"], "expires": i["expires"], "expired": i["expires"] < t}
                   for i in con.execute("""SELECT * FROM invites WHERE used IS NULL AND revoked IS NULL AND expires > ?
                                           ORDER BY created DESC""", (t - 30 * 86400,))]
        return 200, {"users": users, "invites": invites}, None

    if method == "POST" and path == "/auth/api/invites":
        u = require_perm(con, user, "invite")
        email, role = norm_email(body.get("email")), body.get("role")
        if role not in perms(con, u)["invite"]:
            raise ApiError(403, "forbidden")
        if con.execute("SELECT 1 FROM users WHERE email=?", (email,)).fetchone():
            raise ApiError(409, "account_exists")
        token, expires = new_link(con, "invite", email, role, who)
        mailed = bool(body.get("send")) and mail_link(con, "invite", email, token, expires, mail_lang(body.get("lang")), u["name"], role)
        log(con, who, "invite_mailed" if mailed else "invite", f"{email} ({role})", ip)
        return 200, {"token": token, "expires": expires, "email": email, "role": role, "mailed": mailed}, None

    m = re.fullmatch(r"/auth/api/invites/(\d+)/revoke", path)
    if method == "POST" and m:
        u = require_perm(con, user, "invite")
        inv = con.execute("SELECT * FROM invites WHERE id=? AND used IS NULL AND revoked IS NULL", (int(m[1]),)).fetchone()
        if inv is None:
            raise ApiError(404, "not_found")
        if u["role"] != "admin" and inv["created_by"] != who:
            raise ApiError(403, "forbidden")
        con.execute("UPDATE invites SET revoked=? WHERE id=?", (now(), inv["id"]))
        log(con, who, "invite_revoked", inv["email"], ip)
        return 200, {"ok": True}, None

    m = re.fullmatch(r"/auth/api/users/(\d+)(/reset)?", path)
    if method == "POST" and m:
        u = require(user, "admin")
        target = con.execute("SELECT * FROM users WHERE id=?", (int(m[1]),)).fetchone()
        if target is None:
            raise ApiError(404, "not_found")
        if m[2]:
            token, expires = new_link(con, "reset", target["email"], None, who)
            mailed = bool(body.get("send")) and mail_link(con, "reset", target["email"], token, expires, mail_lang(body.get("lang")))
            log(con, who, "reset_mailed" if mailed else "reset_link", target["email"], ip)
            return 200, {"token": token, "expires": expires, "email": target["email"], "mailed": mailed}, None
        if "manager" in body:   # the Ügyintéző whose customers an "own" role sees (self too)
            mg = body["manager"].strip() if isinstance(body["manager"], str) else ""
            if len(mg) > 80:
                raise ApiError(400, "bad_value")
            con.execute("UPDATE users SET manager=? WHERE id=?", (mg or None, target["id"]))
            log(con, who, "manager_linked", f"{target['email']}: {mg or '–'}", ip)
            if set(body) == {"manager"}:
                return 200, {"ok": True}, None
        if target["id"] == u["id"]:
            raise ApiError(400, "not_self")   # an admin can't lock themselves out
        if "role" in body:
            if not con.execute("SELECT 1 FROM roles WHERE key=?", (body["role"],)).fetchone():
                raise ApiError(400, "bad_value")
            con.execute("UPDATE users SET role=? WHERE id=?", (body["role"], target["id"]))
            log(con, who, "role_changed", f"{target['email']}: {target['role']} → {body['role']}", ip)
        if "status" in body:
            if body["status"] not in ("active", "disabled"):
                raise ApiError(400, "bad_value")
            con.execute("UPDATE users SET status=? WHERE id=?", (body["status"], target["id"]))
            if body["status"] == "disabled":
                con.execute("DELETE FROM sessions WHERE user_id=?", (target["id"],))
            log(con, who, "disabled" if body["status"] == "disabled" else "enabled", target["email"], ip)
        return 200, {"ok": True}, None

    # ---- letter templates (one language each): own ones and the shared ones ----
    if method == "GET" and path == "/auth/api/templates":
        u = require_perm(con, user, "dunning")
        rows = con.execute("SELECT * FROM templates WHERE shared=1 OR owner_id=? ORDER BY lang, name COLLATE NOCASE", (u["id"],))
        return 200, {"templates": [{**dict(r), "shared": bool(r["shared"]), "mine": r["owner_id"] == u["id"]} for r in rows]}, None

    m = re.fullmatch(r"/auth/api/templates(?:/(\d+)(/delete)?)?", path)
    if method == "POST" and m:
        u = require_perm(con, user, "dunning")
        old = None
        if m[1]:
            old = con.execute("SELECT * FROM templates WHERE id=?", (int(m[1]),)).fetchone()
            if old is None or (not old["shared"] and old["owner_id"] != u["id"]):
                raise ApiError(404, "not_found")
            if m[2]:   # delete: its owner or an admin
                if old["owner_id"] != u["id"] and u["role"] != "admin":
                    raise ApiError(403, "forbidden")
                con.execute("DELETE FROM templates WHERE id=?", (old["id"],))
                log(con, who, "template_deleted", f"{old['name']} ({old['lang']})", ip)
                return 200, {"ok": True}, None
        text = lambda k, n: body.get(k).strip() if isinstance(body.get(k), str) and 0 < len(body.get(k).strip()) <= n else None
        t = {"name": text("name", 80), "lang": body.get("lang") if body.get("lang") in LANGS else None,
             "subject": text("subject", 300), "line": text("line", 500), "body": text("body", 8000)}
        if None in t.values():
            raise ApiError(400, "bad_template")
        shared = 1 if body.get("shared") else 0
        if old and old["owner_id"] != u["id"]:
            shared = old["shared"]   # someone else's shared template stays shared
        t_now = now()
        if old:
            con.execute("UPDATE templates SET name=?, lang=?, subject=?, line=?, body=?, shared=?, updated=? WHERE id=?",
                        (*t.values(), shared, t_now, old["id"]))
            tid = old["id"]
            log(con, who, "template_changed", f"{t['name']} ({t['lang']})", ip)
        else:
            tid = con.execute("INSERT INTO templates(name,lang,subject,line,body,shared,owner_id,owner,created,updated) VALUES(?,?,?,?,?,?,?,?,?,?)",
                              (*t.values(), shared, u["id"], u["name"], t_now, t_now)).lastrowid
            log(con, who, "template_created", f"{t['name']} ({t['lang']})", ip)
        return 200, {"id": tid}, None

    # ---- dunning log: who opened a dunning letter, to whom, about which items ----
    if method == "POST" and path == "/auth/api/dunning":
        u = require_perm(con, user, "dunning")
        cust = body.get("customer") if isinstance(body.get("customer"), str) and 0 < len(body.get("customer")) <= 40 else None
        items = body.get("items")
        if not cust or not isinstance(items, list) or not items or len(items) > 500 or not all(isinstance(i, str) and len(i) <= 40 for i in items):
            raise ApiError(400, "bad_value")
        short = lambda k, n: str(body.get(k) or "")[:n]
        con.execute("INSERT INTO dunning(ts,user,user_name,customer,items,lang,template,recipient) VALUES(?,?,?,?,?,?,?,?)",
                    (now(), who, u["name"], cust, json.dumps(items), short("lang", 5), short("template", 80), short("to", 300)))
        log(con, who, "dunning", f"{cust} ({len(items)})", ip)
        return 200, {"ok": True}, None

    if method == "GET" and path == "/auth/api/dunning":
        require(user)
        rows = con.execute("SELECT ts, user, user_name, customer, items, lang, template FROM dunning ORDER BY id DESC LIMIT 5000")
        return 200, {"dunning": [{**dict(r), "items": json.loads(r["items"])} for r in rows]}, None

    if method == "GET" and path == "/auth/api/log":
        require(user, "admin")
        rows = con.execute("SELECT ts, actor, action, target, ip FROM log ORDER BY id DESC LIMIT 300").fetchall()
        return 200, {"log": [dict(r) for r in rows]}, None

    # ---- roles (admin) ----
    if method == "GET" and path == "/auth/api/roles":
        require(user, "admin")
        return 200, {"roles": access.roles(con, with_perms=True), "pages": list(access.PAGES)}, None

    m = re.fullmatch(r"/auth/api/roles(?:/([a-z0-9_]+)(/delete)?)?", path)
    if method == "POST" and m:
        require(user, "admin")
        keys = {r["key"] for r in con.execute("SELECT key FROM roles")}
        name = lambda k: (body.get(k) or "").strip() if isinstance(body.get(k), str) and 0 < len(body.get(k).strip()) <= 40 else None
        if not m[1]:   # a new role, a copy of another one's permissions
            hu = name("name_hu")
            if not hu:
                raise ApiError(400, "bad_role")
            src = body.get("copy") if body.get("copy") in keys and body.get("copy") != "admin" else None
            p = access.perms_of(con, src) if src else {"pages": [], "scope": "all", "invite": [], "dunning": False, "export": False, "status": False}
            key = access.new_key(con, hu)
            sort = con.execute("SELECT COALESCE(MAX(sort), 0) + 1 FROM roles").fetchone()[0]
            con.execute("INSERT INTO roles(key,name_hu,name_en,sort,perms) VALUES(?,?,?,?,?)", (key, hu, name("name_en") or hu, sort, json.dumps(p)))
            log(con, who, "role_created", f"{hu} ({key})", ip)
            return 200, {"key": key}, None
        key = m[1]
        if key not in keys:
            raise ApiError(404, "not_found")
        if key == "admin":
            raise ApiError(400, "role_locked")
        if m[2]:   # delete: its users move to another role first
            n = con.execute("SELECT COUNT(*) FROM users WHERE role=?", (key,)).fetchone()[0]
            to = body.get("move_to")
            if n and (to not in keys or to == key):
                raise ApiError(409, "role_in_use")
            con.execute("BEGIN IMMEDIATE")
            try:
                if n:
                    con.execute("UPDATE users SET role=? WHERE role=?", (to, key))
                con.execute("UPDATE invites SET revoked=? WHERE role=? AND used IS NULL AND revoked IS NULL", (now(), key))
                con.execute("DELETE FROM roles WHERE key=?", (key,))
                for r in con.execute("SELECT key, perms FROM roles").fetchall():   # nobody may invite to it any more
                    p = json.loads(r["perms"])
                    if key in p.get("invite", []):
                        p["invite"] = [x for x in p["invite"] if x != key]
                        con.execute("UPDATE roles SET perms=? WHERE key=?", (json.dumps(p), r["key"]))
                log(con, who, "role_deleted", f"{key}" + (f" ({n} → {to})" if n else ""), ip)
                con.execute("COMMIT")
            except BaseException:
                con.execute("ROLLBACK")
                raise
            return 200, {"ok": True}, None
        changes = []
        for k in ("name_hu", "name_en"):
            if k in body:
                v = name(k)
                if not v:
                    raise ApiError(400, "bad_role")
                con.execute(f"UPDATE roles SET {k}=? WHERE key=?", (v, key))
                changes.append(v)
        if "perms" in body:
            try:
                p = access.clean(body["perms"], keys)
            except ValueError:
                raise ApiError(400, "bad_role")
            con.execute("UPDATE roles SET perms=? WHERE key=?", (json.dumps(p), key))
            changes.append("jogok")
        log(con, who, "role_changed", f"{key}: {', '.join(changes)}", ip)
        return 200, {"ok": True}, None

    # ---- module layout (admin; everyone gets it with /me) ----
    if method == "POST" and path == "/auth/api/layout":
        require(user, "admin")
        try:
            lay = clean_layout(body, {r["key"] for r in con.execute("SELECT key FROM roles")})
        except ValueError:
            raise ApiError(400, "bad_layout")
        con.execute("INSERT INTO settings(key,value) VALUES('layout',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", (json.dumps(lay),))
        log(con, who, "layout_changed", None, ip)
        return 200, lay, None

    # ---- outgoing mail: settings, queue, test (admin) ----
    if method == "GET" and path == "/auth/api/mail":
        require(user, "admin")
        rows = con.execute("SELECT id, created, kind, to_addr, subject, status, attempts, last_error, sent FROM outbox ORDER BY id DESC LIMIT 200")
        return 200, {"settings": mailer.settings(), "outbox": [dict(r) for r in rows]}, None

    if method == "POST" and path == "/auth/api/mail/test":
        u = require(user, "admin")
        if not mailer.ENABLED:
            raise ApiError(503, "no_mail")
        to = norm_email(body.get("to") or u["email"])
        tx = mailer.texts(mail_lang(body.get("lang")))
        mailer.queue(con, "test", to, tx["test_subject"], tx["test"].format(by=u["name"], link=mailer.link("")))
        log(con, who, "mail_test", to, ip)
        return 200, {"ok": True}, None

    m = re.fullmatch(r"/auth/api/mail/(\d+)/retry", path)
    if method == "POST" and m:
        require(user, "admin")
        if not con.execute("UPDATE outbox SET status='queued', next_try=?, attempts=0 WHERE id=? AND status='failed'", (now(), int(m[1]))).rowcount:
            raise ApiError(404, "not_found")
        return 200, {"ok": True}, None

    r = ticket_api(con, method, path, body, user, ip)
    if r is not None:
        return r
    raise ApiError(404, "not_found")


# ---------- HTTP ----------

class Handler(BaseHTTPRequestHandler):
    server_version = "auth"
    sys_version = ""

    def log_message(self, fmt, *args):   # one short line per request, no query strings (links are secret)
        if self.path.startswith("/check"):
            return
        sys.stderr.write(f"{time.strftime('%Y-%m-%d %H:%M:%S')} {self.command} {urlsplit(self.path).path} {args[1] if len(args) > 1 else ''}\n")

    def client_ip(self):
        return (self.headers.get("X-Forwarded-For") or "").split(",")[0].strip() or self.headers.get("X-Real-IP") or self.client_address[0]

    def token(self):
        c = SimpleCookie()
        try:
            c.load(self.headers.get("Cookie") or "")
        except Exception:
            return None
        return c[COOKIE].value if COOKIE in c else None

    def send(self, status, body=b"", ctype="application/json; charset=utf-8", cookie=None):
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        if cookie:
            kind, value = cookie
            attrs = "; Path=/; HttpOnly; SameSite=Strict" + ("; Secure" if COOKIE_SECURE else "")
            if kind == "set":
                self.send_header("Set-Cookie", f"{COOKIE}={value}{attrs}; Max-Age={int(SESSION_MAX)}")
            else:
                self.send_header("Set-Cookie", f"{COOKIE}={attrs}; Max-Age=0")
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def handle_any(self, method):
        url = urlsplit(self.path)
        path = url.path
        con = db()
        try:
            if path == "/check":   # nginx auth_request
                return self.send(200 if session_user(con, self.token()) else 401)
            if method == "GET" and path in ("/auth/login", "/auth/register", "/auth/"):
                return self.send(200, PAGE.read_bytes(), "text/html; charset=utf-8")
            if path in ("/data/data.json", "/data/meta.json") and method == "GET":
                return self.send_data(con, path.rsplit("/", 1)[1])
            if not path.startswith("/auth/api/"):
                return self.send(404)
            if method == "POST":
                # cross-site forms can't set this header (plus SameSite=Strict on the cookie)
                if self.headers.get("X-Requested-With") != "pam":
                    raise ApiError(403, "bad_request")
                n = int(self.headers.get("Content-Length") or 0)
                if n > 50000:
                    raise ApiError(413, "too_large")
                try:
                    body = json.loads(self.rfile.read(n) or b"{}")
                except ValueError:
                    raise ApiError(400, "bad_request")
                if not isinstance(body, dict):
                    raise ApiError(400, "bad_request")
            else:
                body = {k: v[0] for k, v in parse_qs(url.query).items()}
            user = session_user(con, self.token())
            status, payload, cookie = api(con, method, path, body, user, self.client_ip())
            self.send(status, json.dumps(payload).encode(), cookie=cookie)
        except ApiError as e:
            self.send(e.status, json.dumps({"error": e.code}).encode())
        except Exception as e:   # never leak details to the page
            sys.stderr.write(f"error: {type(e).__name__}: {e}\n")
            self.send(500, json.dumps({"error": "server"}).encode())
        finally:
            con.close()

    def send_data(self, con, name):
        """The page's data, cut to the signed-in user's role (access.py)."""
        user = session_user(con, self.token())
        if user is None:
            return self.send(401, b'{"error":"not_signed_in"}')
        try:
            etag, raw, gz = access.serve(name, perms(con, user), user["manager"])
        except FileNotFoundError:
            return self.send(404, b'{"error":"no_data"}')
        if self.headers.get("If-None-Match") == etag:
            self.send_response(304)
            self.send_header("ETag", etag)
            self.send_header("Cache-Control", "no-cache, private")
            self.end_headers()
            return
        use_gz = "gzip" in (self.headers.get("Accept-Encoding") or "")
        body = gz if use_gz else raw
        self.send_response(200)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-cache, private")
        self.send_header("ETag", etag)
        self.send_header("Vary", "Cookie, Accept-Encoding")
        if use_gz:
            self.send_header("Content-Encoding", "gzip")
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def do_GET(self):
        self.handle_any("GET")

    def do_HEAD(self):
        self.handle_any("GET")

    def do_POST(self):
        self.handle_any("POST")


# ---------- command line ----------

def cli(args):
    init_db()
    con = db()
    try:
        if args[0] == "list":
            for u in con.execute("SELECT * FROM users ORDER BY email"):
                print(f"{u['email']:40} {u['role']:10} {u['status']:9} {u['name']}")
            return 0
        if args[0] in ("create-admin", "reset") and len(args) == 2:
            email = norm_email(args[1])
            exists = con.execute("SELECT 1 FROM users WHERE email=?", (email,)).fetchone()
            if args[0] == "create-admin":
                if exists:
                    print(f"{email} already has an account. For a new password: python auth.py reset {email}")
                    return 1
                token, expires = new_link(con, "invite", email, "admin", None)
                log(con, "(command line)", "invite", f"{email} (admin)")
            else:
                if not exists:
                    print(f"No account for {email}.")
                    return 1
                token, expires = new_link(con, "reset", email, None, None)
                log(con, "(command line)", "reset_link", email)
            print(f"Open this link in a browser (valid until {time.strftime('%Y-%m-%d %H:%M', time.localtime(expires))}, one use):")
            print(f"  http://<the server's address>/auth/register?t={token}")
            print("  (behind a proxy under a sub-path, e.g. /proalpha/: http://<server>/proalpha/auth/register?t=…)")
            return 0
    except ApiError as e:
        print(f"Error: {e.code}")
        return 1
    finally:
        con.close()
    print(__doc__)
    return 1


def main():
    if len(sys.argv) > 1:
        sys.exit(cli(sys.argv[1:]))
    init_db()
    mailer.start(db)
    osticket.start(db, lambda tid: mailer.link(f"#tickets?id={tid}") if mailer.SITE_URL else None)
    print(f"auth listening on :{PORT} (database {DB_PATH}); mail {'on: ' + mailer.SMTP_HOST if mailer.ENABLED else 'off (links to copy)'}; "
          f"osTicket {'on: ' + osticket.URL if osticket.ENABLED else 'off'}", flush=True)
    ThreadingHTTPServer(("0.0.0.0", PORT), Handler).serve_forever()


if __name__ == "__main__":
    main()
