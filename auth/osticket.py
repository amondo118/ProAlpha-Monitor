"""Problem reports to osTicket (the company helpdesk), through its ticket API.

Each new report is also created as an osTicket ticket, in the reporter's name and e-mail,
so osTicket confirms it to them and the helpdesk answers there. A background thread sends
them with retries (like mailer.py), so a slow or unreachable osTicket never holds up the
page; the osTicket number is stored and shown with the report.

Settings (environment, from .env; the key never in the repository):
    OSTICKET_URL        the helpdesk's address, e.g. https://helpdesk.ceg.hu (the API is
                        <URL>/api/tickets.json)
    OSTICKET_API_KEY    an API key made in osTicket: Admin Panel › Manage › API Keys, with
                        "Can Create Tickets", bound to this server's IP address
    OSTICKET_TOPIC_ID   optional: the help topic (number) the tickets go to
    OSTICKET_AUTORESPOND  1 (default): osTicket mails the reporter its usual confirmation
Off while OSTICKET_URL or OSTICKET_API_KEY is empty. osTicket's API can only create
tickets: their later state is followed in osTicket, not here.
"""

import base64
import json
import os
import sys
import threading
import time
import urllib.error
import urllib.request

URL = os.environ.get("OSTICKET_URL", "").strip().rstrip("/")
API_KEY = os.environ.get("OSTICKET_API_KEY", "").strip()
TOPIC_ID = os.environ.get("OSTICKET_TOPIC_ID", "").strip()
AUTORESPOND = os.environ.get("OSTICKET_AUTORESPOND", "1").strip() != "0"
ENABLED = bool(URL and API_KEY)

RETRY = (60, 300, 1800, 7200, 21600)   # seconds before the 2nd, 3rd, … try; then given up
COLUMNS = {"ext_status": "TEXT", "ext_id": "TEXT", "ext_error": "TEXT", "ext_attempts": "INTEGER NOT NULL DEFAULT 0",
           "ext_next": "INTEGER", "ext_ip": "TEXT"}
KINDS = {"bug": "Hiba", "data": "Hibás adat", "idea": "Ötlet"}


def init(con):
    have = {r[1] for r in con.execute("PRAGMA table_info(tickets)")}
    for col, decl in COLUMNS.items():
        if col not in have:
            con.execute(f"ALTER TABLE tickets ADD COLUMN {col} {decl}")


def settings():
    return {"enabled": ENABLED, "url": URL, "key_set": bool(API_KEY), "topic": TOPIC_ID or None, "autorespond": AUTORESPOND}


def payload(t, link=None):
    """The osTicket API request body for one of our tickets (a sqlite row)."""
    ctx = json.loads(t["context"] or "{}")
    lines = [t["body"], "", "—", f"ProAlpha Monitor bejelentés #{t['id']} ({KINDS.get(t['kind'], t['kind'])})"]
    for label, key in (("Oldal", "url"), ("Verzió", "version"), ("Adatok", "data_time"), ("Böngésző", "browser"), ("Ablak", "screen")):
        if ctx.get(key):
            lines.append(f"{label}: {ctx[key]}")
    if link:
        lines.append(f"Megnyitás: {link}")
    text = "\n".join(lines)
    body = {
        "name": t["user_name"], "email": t["user_email"],
        "subject": f"[PAM #{t['id']}] {KINDS.get(t['kind'], t['kind'])}: {t['title']}",
        "message": "data:text/plain;charset=utf-8;base64," + base64.b64encode(text.encode()).decode(),
        "ip": t["ext_ip"] or "", "source": "API", "alert": True, "autorespond": AUTORESPOND,
    }
    if TOPIC_ID.isdigit():
        body["topicId"] = int(TOPIC_ID)
    return body


def create(body):
    """POST one ticket; -> osTicket's ticket number. Raises on any failure."""
    req = urllib.request.Request(f"{URL}/api/tickets.json", data=json.dumps(body).encode(), method="POST",
                                 headers={"Content-Type": "application/json", "X-API-Key": API_KEY, "User-Agent": "ProAlpha-Monitor"})
    try:
        with urllib.request.urlopen(req, timeout=30) as res:
            number = res.read(200).decode("utf-8", "replace").strip()
    except urllib.error.HTTPError as e:   # osTicket answers with a short text: "API key not authorized", …
        raise RuntimeError(f"HTTP {e.code}: {e.read(300).decode('utf-8', 'replace').strip()}") from None
    if not number or len(number) > 40:
        raise RuntimeError(f"unexpected answer: {number[:80]!r}")
    return number


def push_due(con, link_of=lambda tid: None, now=None):
    """Send the reports that are due; -> (sent, failed)."""
    now = now or int(time.time())
    rows = con.execute("SELECT * FROM tickets WHERE ext_status='pending' AND ext_next<=? ORDER BY id LIMIT 20", (now,)).fetchall()
    sent = failed = 0
    for t in rows:
        try:
            number = create(payload(t, link_of(t["id"])))
            con.execute("UPDATE tickets SET ext_status='sent', ext_id=?, ext_error=NULL, ext_attempts=ext_attempts+1 WHERE id=?", (number, t["id"]))
            sent += 1
        except Exception as e:
            n = t["ext_attempts"] + 1
            err = " ".join(f"{type(e).__name__}: {e}".split())[:300]
            if n > len(RETRY):
                con.execute("UPDATE tickets SET ext_status='failed', ext_attempts=?, ext_error=? WHERE id=?", (n, err, t["id"]))
            else:
                con.execute("UPDATE tickets SET ext_attempts=?, ext_error=?, ext_next=? WHERE id=?", (n, err, now + RETRY[n - 1], t["id"]))
            sys.stderr.write(f"osTicket, report #{t['id']}: {err}\n")
            failed += 1
    return sent, failed


def start(connect, link_of, every=10):
    if not ENABLED:
        return None

    def loop():
        while True:
            try:
                con = connect()
                try:
                    push_due(con, link_of)
                finally:
                    con.close()
            except Exception as e:
                sys.stderr.write(f"osTicket sender: {type(e).__name__}: {e}\n")
            time.sleep(every)

    th = threading.Thread(target=loop, name="osticket", daemon=True)
    th.start()
    return th
