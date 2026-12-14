"""Outgoing e-mail for ProAlpha Monitor: a queue in the auth database and a sender thread.

Nothing is sent while a request waits: mails go into the `outbox` table and a background
thread delivers them over SMTP, retrying with growing pauses. A slow or unreachable mail
server never holds up the page. Standard library only (smtplib, email).

Settings (environment, from .env; the password never in the repository):
    SITE_URL        address of the site as users open it, for the links in the mails
                    (e.g. https://monitor.ceg.hu or http://server/proalpha); required
    MAIL_FROM       "ProAlpha Monitor <noreply@ceg.hu>"; required
    SMTP_HOST       mail server; required
    SMTP_PORT       587 (default), 465 for SSL, 25 for a relay
    SMTP_TLS        starttls (default) | ssl | none
    SMTP_USER, SMTP_PASSWORD   empty for a relay that allows the server's address
Mail is on only when SITE_URL, MAIL_FROM and SMTP_HOST are all set; otherwise every
feature works as before (links to copy), and nothing is queued.
"""

import os
import smtplib
import ssl
import sys
import threading
import time
from email.message import EmailMessage
from email.utils import formataddr, make_msgid, parseaddr

SITE_URL = os.environ.get("SITE_URL", "").strip().rstrip("/")
MAIL_FROM = os.environ.get("MAIL_FROM", "").strip()
SMTP_HOST = os.environ.get("SMTP_HOST", "").strip()
SMTP_PORT = int(os.environ.get("SMTP_PORT") or 587)
SMTP_TLS = (os.environ.get("SMTP_TLS") or "starttls").strip().lower()
SMTP_USER = os.environ.get("SMTP_USER", "")
SMTP_PASSWORD = os.environ.get("SMTP_PASSWORD", "")
ENABLED = bool(SITE_URL and MAIL_FROM and SMTP_HOST)

RETRY = (60, 300, 1800, 7200, 21600)   # seconds before the 2nd, 3rd, … try; then given up
SCHEMA = """
CREATE TABLE IF NOT EXISTS outbox (
  id INTEGER PRIMARY KEY, created INTEGER NOT NULL, kind TEXT NOT NULL, to_addr TEXT NOT NULL,
  subject TEXT NOT NULL, body TEXT NOT NULL, reply_to TEXT, status TEXT NOT NULL DEFAULT 'queued',
  attempts INTEGER NOT NULL DEFAULT 0, next_try INTEGER NOT NULL, last_error TEXT, sent INTEGER);
CREATE INDEX IF NOT EXISTS outbox_due ON outbox(status, next_try);
"""


def settings():
    """What an admin sees on the settings page (never the password)."""
    return {"enabled": ENABLED, "site_url": SITE_URL, "from": MAIL_FROM, "host": SMTP_HOST, "port": SMTP_PORT,
            "tls": SMTP_TLS, "user": SMTP_USER, "password_set": bool(SMTP_PASSWORD)}


def link(path):
    """A full address on the site: link("auth/register?t=…"), link("#tickets?id=3")."""
    return f"{SITE_URL}/{path.lstrip('/')}"


def one_line(s, n):
    return " ".join(str(s or "").split())[:n]   # no line breaks in headers


def queue(con, kind, to, subject, body, reply_to=None):
    """Put a mail in the queue (inside the caller's transaction). -> True if queued."""
    if not ENABLED:
        return False
    to = parseaddr(to or "")[1]
    if "@" not in to:
        return False
    rt = parseaddr(reply_to or "")[1] or None
    t = int(time.time())
    con.execute("INSERT INTO outbox(created,kind,to_addr,subject,body,reply_to,next_try) VALUES(?,?,?,?,?,?,?)",
                (t, kind, to, one_line(subject, 250), body, rt, t))
    return True


def message(row):
    m = EmailMessage()
    name, addr = parseaddr(MAIL_FROM)
    m["From"] = formataddr((name or "ProAlpha Monitor", addr))
    m["To"] = row["to_addr"]
    m["Subject"] = row["subject"]
    if row["reply_to"]:
        m["Reply-To"] = row["reply_to"]
    m["Message-ID"] = make_msgid(domain=addr.split("@")[-1] or None)
    m["Auto-Submitted"] = "auto-generated"   # no out-of-office replies to a noreply address
    m.set_content(row["body"])
    return m


RECONNECT_PAUSE = 3   # seconds before connecting again when the server dropped the connection


class Session:
    """One SMTP connection (one login) for all the mails of a round, opened when the first
    is sent. Servers such as Gmail drop connections opened in quick succession
    ("Connection unexpectedly closed"); if the connection is lost, it is opened again
    once, after a short pause, and the mail is tried again."""

    def __init__(self):
        self.smtp = None

    def _open(self):
        ctx = ssl.create_default_context()
        if SMTP_TLS == "ssl":
            s = smtplib.SMTP_SSL(SMTP_HOST, SMTP_PORT, timeout=30, context=ctx)
        else:
            s = smtplib.SMTP(SMTP_HOST, SMTP_PORT, timeout=30)
        try:
            if SMTP_TLS == "starttls":
                s.starttls(context=ctx)
            if SMTP_USER:
                s.login(SMTP_USER, SMTP_PASSWORD)
        except BaseException:
            s.close()
            raise
        return s

    def send(self, m):
        for attempt in (1, 2):
            try:
                if self.smtp is None:
                    self.smtp = self._open()
                self.smtp.send_message(m)
                return
            except (smtplib.SMTPServerDisconnected, OSError):
                self.close()
                if attempt == 2:
                    raise
                time.sleep(RECONNECT_PAUSE)

    def close(self):
        if self.smtp is not None:
            try:
                self.smtp.quit()
            except Exception:
                try:
                    self.smtp.close()
                except Exception:
                    pass
            self.smtp = None


_round = threading.local()   # the open Session of the current send_due round, per thread


def deliver(msgs):
    """Send a list of EmailMessage: over the round's connection, or a connection of their own."""
    session = getattr(_round, "session", None) or Session()
    try:
        for m in msgs:
            session.send(m)
    finally:
        if session is not getattr(_round, "session", None):
            session.close()


def send_due(con, now=None):
    """Send what is due; -> (sent, failed). Each mail is tried on its own."""
    now = now or int(time.time())
    rows = con.execute("SELECT * FROM outbox WHERE status='queued' AND next_try<=? ORDER BY id LIMIT 20", (now,)).fetchall()
    sent = failed = 0
    _round.session = Session() if rows else None
    try:
        sent, failed = _send_rows(con, rows, now)
    finally:
        if _round.session:
            _round.session.close()
        _round.session = None
    con.execute("DELETE FROM outbox WHERE created < ?", (int(time.time()) - 120 * 86400,))   # keep about four months
    return sent, failed


def _send_rows(con, rows, now):
    sent = failed = 0
    for r in rows:
        try:
            deliver([message(r)])
            con.execute("UPDATE outbox SET status='sent', sent=?, attempts=attempts+1, last_error=NULL WHERE id=?", (now, r["id"]))
            sent += 1
        except Exception as e:   # anything: the mail stays queued or is given up, the thread goes on
            n = r["attempts"] + 1
            err = one_line(f"{type(e).__name__}: {e}", 300)
            if n > len(RETRY):
                con.execute("UPDATE outbox SET status='failed', attempts=?, last_error=? WHERE id=?", (n, err, r["id"]))
            else:
                con.execute("UPDATE outbox SET attempts=?, last_error=?, next_try=? WHERE id=?", (n, err, now + RETRY[n - 1], r["id"]))
            sys.stderr.write(f"mail {r['id']} to {r['to_addr']}: {err}\n")
            failed += 1
    return sent, failed


def start(connect, every=10):
    """Run send_due in a daemon thread; connect() -> a new sqlite connection."""
    if not ENABLED:
        return None

    def loop():
        while True:
            try:
                con = connect()
                try:
                    send_due(con)
                finally:
                    con.close()
            except Exception as e:
                sys.stderr.write(f"mail sender: {type(e).__name__}: {e}\n")
            time.sleep(every)

    th = threading.Thread(target=loop, name="mailer", daemon=True)
    th.start()
    return th


# ---------- the mails (plain text; hu or en) ----------

TEXTS = {
    "hu": {
        "invite_subject": "Meghívó: ProAlpha Monitor",
        "invite": "Szia!\n\n{by} meghívott a ProAlpha Monitorba ({role} szerepkör).\n\n"
                  "A fiókodat ezen a linken hozhatod létre (egyszer használható, {until}-ig érvényes):\n{link}\n\n"
                  "Ha nem számítottál erre a levélre, nyugodtan hagyd figyelmen kívül.\n",
        "reset_subject": "Új jelszó: ProAlpha Monitor",
        "reset": "Szia!\n\nÚj jelszót kértek a fiókodhoz ({email}).\n\n"
                 "Ezen a linken adhatsz meg új jelszót (egyszer használható, {until}-ig érvényes):\n{link}\n\n"
                 "Ha nem te kérted, hagyd figyelmen kívül: a jelszavad nem változik.\n",
        "test_subject": "Próbalevél: ProAlpha Monitor",
        "test": "Ez egy próbalevél a ProAlpha Monitorból ({by} küldte). Ha megkaptad, a levélküldés működik.\n\n{link}\n",
        "ticket_subject": "[PAM #{id}] {kind}: {title}",
        "ticket_new": "Új bejelentés érkezett.\n\nBejelentő: {who}\nTípus: {kind}\nTárgy: {title}\n\n{body}\n\n"
                      "Oldal: {page}\nVerzió: {version}\n\nMegnyitás: {link}\n\n"
                      "(Válaszként a bejelentőnek írsz; az állapotot az oldalon állítsd.)\n",
        "ticket_note": "Új megjegyzés a(z) #{id} bejelentéshez ({title}).\n\n{who}:\n{text}\n\nMegnyitás: {link}\n",
        "ticket_status": "A(z) #{id} bejelentésed ({title}) állapota: {status}.\n\n{note}Megnyitás: {link}\n",
        "kinds": {"bug": "Hiba", "data": "Hibás adat", "idea": "Ötlet"},
        "statuses": {"new": "Új", "progress": "Folyamatban", "fixed": "Javítva", "rejected": "Elutasítva / nem hiba"},
    },
    "en": {
        "invite_subject": "Invitation: ProAlpha Monitor",
        "invite": "Hello,\n\n{by} invited you to ProAlpha Monitor (role: {role}).\n\n"
                  "Create your account with this link (one use, valid until {until}):\n{link}\n\n"
                  "If you did not expect this mail, you can ignore it.\n",
        "reset_subject": "New password: ProAlpha Monitor",
        "reset": "Hello,\n\nA new password was requested for your account ({email}).\n\n"
                 "Set a new password with this link (one use, valid until {until}):\n{link}\n\n"
                 "If it wasn't you, ignore this mail: your password stays the same.\n",
        "test_subject": "Test mail: ProAlpha Monitor",
        "test": "This is a test mail from ProAlpha Monitor (sent by {by}). If you got it, sending mail works.\n\n{link}\n",
        "ticket_subject": "[PAM #{id}] {kind}: {title}",
        "ticket_new": "A new report came in.\n\nFrom: {who}\nType: {kind}\nSubject: {title}\n\n{body}\n\n"
                      "Page: {page}\nVersion: {version}\n\nOpen: {link}\n\n"
                      "(A reply goes to the reporter; set the status on the site.)\n",
        "ticket_note": "A new note on report #{id} ({title}).\n\n{who}:\n{text}\n\nOpen: {link}\n",
        "ticket_status": "Your report #{id} ({title}) is now: {status}.\n\n{note}Open: {link}\n",
        "kinds": {"bug": "Bug", "data": "Wrong data", "idea": "Idea"},
        "statuses": {"new": "New", "progress": "In progress", "fixed": "Fixed", "rejected": "Rejected / not a bug"},
    },
}
def texts(lang):
    return TEXTS.get(lang) or TEXTS["hu"]


def when(ts):
    return time.strftime("%Y-%m-%d %H:%M", time.localtime(ts))
