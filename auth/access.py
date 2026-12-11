"""Roles and what they may see, for ProAlpha Monitor.

Roles live in the database (table `roles`); only an admin edits them (Settings › Szerepkörök).
The `admin` role is fixed: it may do everything and can't be changed or deleted.

A role's permissions (`perms`, JSON):
    pages        the tabs it sees: overview, sales, customers, managers, receivables, articles, nav
    scope        "all" customers, or "own": only the customers whose Ügyintéző is the one
                 linked to the user (users.manager), with their invoices, offers, open items, NAV rows
    invite       roles it may invite ([] = no inviting; never "admin")
    dunning      dunning letters and letter templates
    export       CSV export buttons
    status       the ⚠ import status page (with the import warnings and control totals)

The data is enforced on the server: the page's data.json and meta.json are served by this
service (nginx asks it), cut to the user's role: tabs it may not see get no data at all,
"own" gets only the user's customers. Hiding a tab is therefore not just cosmetic.
"""

import gzip
import hashlib
import json
import os
import re
import threading
import unicodedata
from pathlib import Path

DATA_DIR = Path(os.environ.get("DATA_DIR", "/srv/data"))
PAGES = ("overview", "sales", "customers", "managers", "receivables", "drafts", "articles", "nav")
FLAGS = ("dunning", "export", "status")
SCOPES = ("all", "own")
ALL = {"pages": list(PAGES), "scope": "all", "invite": [], "dunning": True, "export": True, "status": True}

# The roles a new database starts with (an admin can change or delete all but admin).
SEED = [
    ("admin", "Admin", "Admin", 0, ALL),
    ("vezeto", "Vezető", "Team lead", 1, {"pages": list(PAGES), "scope": "all", "invite": ["vezeto", "ugyintezo"],
                                          "dunning": True, "export": True, "status": False}),
    ("ugyintezo", "Ügyintéző", "Account manager", 2, {"pages": list(PAGES), "scope": "all", "invite": [],
                                                      "dunning": False, "export": True, "status": False}),
    ("konyveles", "Könyvelés", "Accounting", 3, {"pages": ["overview", "sales", "customers", "receivables", "drafts", "nav"], "scope": "all",
                                                 "invite": [], "dunning": False, "export": True, "status": False}),
    ("muszakvezeto", "Műszakvezető", "Shift lead", 4, {"pages": ["articles"], "scope": "all", "invite": [],
                                                       "dunning": False, "export": True, "status": False}),
    ("gyari_munkas", "Gyári munkás", "Factory worker", 5, {"pages": ["articles"], "scope": "all", "invite": [],
                                                          "dunning": False, "export": False, "status": False}),
    ("vendeg", "Vendég", "Guest", 6, {"pages": ["overview"], "scope": "all", "invite": [],
                                      "dunning": False, "export": False, "status": False}),
]

SCHEMA = """
CREATE TABLE IF NOT EXISTS roles (
  key TEXT PRIMARY KEY, name_hu TEXT NOT NULL, name_en TEXT NOT NULL, sort INTEGER NOT NULL DEFAULT 99,
  perms TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS role_migrations (name TEXT PRIMARY KEY);
"""

# Pages added later: existing roles get them once, by a rule (the admin can take them away after)
NEW_PAGES = [
    # v4.15: Nem véglegesített számlák - to every role that sees the receivables
    ("drafts_page", "drafts", lambda pages: "receivables" in pages),
]


def init(con):
    con.executescript(SCHEMA)
    if con.execute("SELECT COUNT(*) FROM roles").fetchone()[0] == 0:
        for key, hu, en, sort, perms in SEED:
            con.execute("INSERT INTO roles(key,name_hu,name_en,sort,perms) VALUES(?,?,?,?,?)", (key, hu, en, sort, json.dumps(perms)))
        con.executemany("INSERT INTO role_migrations(name) VALUES(?)", [(m[0],) for m in NEW_PAGES])   # the seed has them
    for name, page, rule in NEW_PAGES:
        if con.execute("SELECT 1 FROM role_migrations WHERE name=?", (name,)).fetchone():
            continue
        for key, raw in con.execute("SELECT key, perms FROM roles").fetchall():
            p = json.loads(raw)
            pages = p.get("pages", [])
            if page not in pages and rule(pages):
                p["pages"] = [x for x in PAGES if x in pages or x == page]
                con.execute("UPDATE roles SET perms=? WHERE key=?", (json.dumps(p), key))
        con.execute("INSERT INTO role_migrations(name) VALUES(?)", (name,))


def clean(perms, role_keys):
    """Validated permissions from what the page sent; ValueError if malformed."""
    if not isinstance(perms, dict):
        raise ValueError
    pages = perms.get("pages", [])
    invite = perms.get("invite", [])
    if (not isinstance(pages, list) or any(p not in PAGES for p in pages) or perms.get("scope", "all") not in SCOPES
            or not isinstance(invite, list) or any(r not in role_keys or r == "admin" for r in invite)):
        raise ValueError
    out = {"pages": [p for p in PAGES if p in pages], "scope": perms.get("scope", "all"), "invite": sorted(set(invite))}
    for f in FLAGS:
        out[f] = bool(perms.get(f))
    return out


def perms_of(con, role):
    """A role's permissions (admin: everything; an unknown role: nothing)."""
    if role == "admin":
        return {**ALL, "invite": [r[0] for r in con.execute("SELECT key FROM roles ORDER BY sort, key")]}
    row = con.execute("SELECT perms FROM roles WHERE key=?", (role,)).fetchone()
    if row is None:
        return {"pages": [], "scope": "own", "invite": [], "dunning": False, "export": False, "status": False}
    p = json.loads(row["perms"])
    return {**{"pages": [], "scope": "all", "invite": [], "dunning": False, "export": False, "status": False}, **p}


def roles(con, with_perms=False):
    out = []
    for r in con.execute("""SELECT r.*, (SELECT COUNT(*) FROM users u WHERE u.role = r.key) AS users
                            FROM roles r ORDER BY r.sort, r.key"""):
        x = {"key": r["key"], "name_hu": r["name_hu"], "name_en": r["name_en"], "locked": r["key"] == "admin"}
        if with_perms:
            x.update(perms=perms_of(con, r["key"]), users=r["users"], sort=r["sort"])
        out.append(x)
    return out


def new_key(con, name):
    """A role key from its name: "Gyári munkás" -> gyari_munkas (unique)."""
    base = unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode().lower()
    base = re.sub(r"[^a-z0-9]+", "_", base).strip("_")[:30] or "szerepkor"
    key, n = base, 2
    while con.execute("SELECT 1 FROM roles WHERE key=?", (key,)).fetchone() or key == "admin":
        key, n = f"{base}_{n}", n + 1
    return key


# ---------- the data, cut to a role ----------

_cache_lock = threading.Lock()
_parsed = {}    # file name -> (mtime, parsed JSON)
_served = {}    # (file name, mtime, view key) -> (etag, raw bytes, gzip bytes)


def _load(name):
    path = DATA_DIR / name
    st = path.stat()   # FileNotFoundError: no import yet (the page shows that)
    key = (st.st_mtime_ns, st.st_size)
    with _cache_lock:
        hit = _parsed.get(name)
        if hit and hit[0] == key:
            return key, hit[1]
    obj = json.loads(path.read_text(encoding="utf-8"))
    with _cache_lock:
        _parsed[name] = (key, obj)
        for k in [k for k in _served if k[0] == name and k[1] != key]:   # older versions
            del _served[k]
    return key, obj


def _rows(table, keep):
    """A {fields, rows} table (or a list of objects) with only the rows whose customer is kept."""
    if isinstance(table, dict) and "fields" in table:
        i = table["fields"].index("customer_id")
        return {**table, "rows": [r for r in table["rows"] if r[i] in keep]}
    if isinstance(table, list):
        return [r for r in table if r.get("customer_id") in keep]
    return table


def cut_data(data, p, manager):
    """data.json as the role may see it."""
    pages = set(p["pages"])
    out = dict(data)
    if not pages & {"overview", "sales", "customers", "managers"}:
        out.pop("invoices", None)
        out.pop("offers", None)
    if "receivables" not in pages:
        out.pop("receivables", None)
    if "nav" not in pages:
        out.pop("nav", None)
    if "drafts" not in pages:
        out.pop("drafts", None)
    if "articles" not in pages:
        out.pop("articles", None)
    if not pages & {"overview", "sales", "customers", "managers", "receivables", "drafts", "nav"}:
        out["customers"] = []
    if p["scope"] == "own":
        mine = [c for c in out.get("customers", []) if manager and c.get("account_manager") == manager]
        keep = {c["id"] for c in mine}
        out["customers"] = mine
        for k in ("invoices", "offers", "receivables", "nav", "drafts"):
            if k in out:
                out[k] = _rows(out[k], keep)
    return out


def cut_meta(meta, p):
    """meta.json: without the import warnings and control totals unless the role sees the ⚠ page
    (an "own" role's totals would not match its share of the data anyway)."""
    if p["status"] and p["scope"] == "all":
        return meta
    out = {k: v for k, v in meta.items() if k not in ("warnings", "checks")}
    out["warnings"], out["warning_count"] = [], 0
    return out


def serve(name, p, manager):
    """-> (etag, raw bytes, gzip bytes) of data.json / meta.json for this role and user."""
    mkey, obj = _load(name)
    view = json.dumps([p, manager if p["scope"] == "own" else None], sort_keys=True)
    ck = (name, mkey, view)
    with _cache_lock:
        hit = _served.get(ck)
    if hit:
        return hit
    cut = cut_data(obj, p, manager) if name == "data.json" else cut_meta(obj, p)
    raw = json.dumps(cut, ensure_ascii=False, separators=(",", ":")).encode()
    etag = '"' + hashlib.sha256(f"{mkey}|{view}".encode()).hexdigest()[:32] + '"'
    out = (etag, raw, gzip.compress(raw, 6))
    with _cache_lock:
        if len(_served) > 200:   # many different views: start over
            _served.clear()
        _served[ck] = out
    return out
