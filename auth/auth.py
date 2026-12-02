"""Login for ProAlpha Monitor: invitations, accounts, sessions, roles.

nginx asks GET /check before serving anything (the page and /data/ alike); 200 = signed
in, 401 = not. Everything else is under /auth/: the login and registration pages and a
small JSON API used by the page. Standard library only (http.server, sqlite3, scrypt).

Roles: admin (everything), vezeto (lead: invites, dunning), ugyintezo (account manager:
view only). Everyone sees all the data; the roles only limit what one can do.

Accounts are created only from an invitation link: one use, bound to one e-mail address,
valid for INVITE_HOURS. The server keeps only the SHA-256 of links and session tokens.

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

DB_PATH = os.environ.get("DB_PATH", "/data/auth.db")
PORT = int(os.environ.get("PORT", "8000"))
SESSION_IDLE = float(os.environ.get("SESSION_IDLE_HOURS", "12")) * 3600
SESSION_MAX = float(os.environ.get("SESSION_MAX_DAYS", "7")) * 86400
INVITE_TTL = float(os.environ.get("INVITE_HOURS", "48")) * 3600
COOKIE_SECURE = os.environ.get("COOKIE_SECURE", "0") == "1"
DEV_USERS = os.environ.get("DEV_USERS", "0") == "1"
MAX_FAILS, FAIL_WINDOW = 5, 15 * 60      # 5 wrong passwords -> 15 minutes locked

COOKIE = "pam_sid"
ROLES = ("admin", "vezeto", "ugyintezo")
CAN_INVITE = {"admin": ROLES, "vezeto": ("vezeto", "ugyintezo"), "ugyintezo": ()}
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
"""
LANGS = ("hu", "en", "de")          # dunning letter languages (config/felszolitas.toml)
CAN_DUN = ("admin", "vezeto")       # who may dun and edit letter templates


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
    # added in v4.5: the user's default letter template per language ({"hu": 3, "en": null, ...})
    if "default_templates" not in {r[1] for r in con.execute("PRAGMA table_info(users)")}:
        con.execute("ALTER TABLE users ADD COLUMN default_templates TEXT NOT NULL DEFAULT '{}'")
    if DEV_USERS:   # development only (compose.override.yaml): one account per role
        for role, email in (("admin", "admin@minta.hu"), ("vezeto", "vezeto@minta.hu"), ("ugyintezo", "ugyintezo@minta.hu")):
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
            "created": u["created"], "last_login": u["last_login"], "invited_by": u["invited_by"]}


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
        return 200, {**public_user(u), "mail_client": u["mail_client"], "can_invite": list(CAN_INVITE[u["role"]]),
                     "default_templates": json.loads(u["default_templates"] or "{}")}, None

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
        return 200, {"kind": inv["kind"], "email": inv["email"], "role": inv["role"], "name": name, "expires": inv["expires"]}, None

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
        require(user, "admin", "vezeto")
        users = [public_user(u) for u in con.execute("SELECT * FROM users ORDER BY status, name COLLATE NOCASE")]
        t = now()
        invites = [{"id": i["id"], "kind": i["kind"], "email": i["email"], "role": i["role"], "created_by": i["created_by"],
                    "created": i["created"], "expires": i["expires"], "expired": i["expires"] < t}
                   for i in con.execute("""SELECT * FROM invites WHERE used IS NULL AND revoked IS NULL AND expires > ?
                                           ORDER BY created DESC""", (t - 30 * 86400,))]
        return 200, {"users": users, "invites": invites}, None

    if method == "POST" and path == "/auth/api/invites":
        u = require(user, "admin", "vezeto")
        email, role = norm_email(body.get("email")), body.get("role")
        if role not in CAN_INVITE[u["role"]]:
            raise ApiError(403, "forbidden")
        if con.execute("SELECT 1 FROM users WHERE email=?", (email,)).fetchone():
            raise ApiError(409, "account_exists")
        token, expires = new_link(con, "invite", email, role, who)
        log(con, who, "invite", f"{email} ({role})", ip)
        return 200, {"token": token, "expires": expires, "email": email, "role": role}, None

    m = re.fullmatch(r"/auth/api/invites/(\d+)/revoke", path)
    if method == "POST" and m:
        u = require(user, "admin", "vezeto")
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
            log(con, who, "reset_link", target["email"], ip)
            return 200, {"token": token, "expires": expires, "email": target["email"]}, None
        if target["id"] == u["id"]:
            raise ApiError(400, "not_self")   # an admin can't lock themselves out
        if "role" in body:
            if body["role"] not in ROLES:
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
        u = require(user, *CAN_DUN)
        rows = con.execute("SELECT * FROM templates WHERE shared=1 OR owner_id=? ORDER BY lang, name COLLATE NOCASE", (u["id"],))
        return 200, {"templates": [{**dict(r), "shared": bool(r["shared"]), "mine": r["owner_id"] == u["id"]} for r in rows]}, None

    m = re.fullmatch(r"/auth/api/templates(?:/(\d+)(/delete)?)?", path)
    if method == "POST" and m:
        u = require(user, *CAN_DUN)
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
        u = require(user, *CAN_DUN)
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
    print(f"auth listening on :{PORT} (database {DB_PATH})", flush=True)
    ThreadingHTTPServer(("0.0.0.0", PORT), Handler).serve_forever()


if __name__ == "__main__":
    main()
