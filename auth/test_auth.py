"""Tests for the sign-in service: run with  python -m unittest  (in auth/)."""

import json
import os
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer

_tmp = tempfile.mkdtemp()
os.environ["DB_PATH"] = os.path.join(_tmp, "auth.db")
import auth  # noqa: E402  (after DB_PATH is set)


class Client:
    """A browser stand-in: keeps the session cookie."""

    def __init__(self, base):
        self.base, self.cookie = base, None

    def call(self, method, path, body=None, csrf=True):
        req = urllib.request.Request(self.base + path, method=method,
                                     data=json.dumps(body).encode() if body is not None else (b"{}" if method == "POST" else None))
        if method == "POST":
            req.add_header("Content-Type", "application/json")
            if csrf:
                req.add_header("X-Requested-With", "pam")
        if self.cookie:
            req.add_header("Cookie", f"{auth.COOKIE}={self.cookie}")
        try:
            res = urllib.request.urlopen(req)
            status, raw, headers = res.status, res.read(), res.headers
        except urllib.error.HTTPError as e:
            status, raw, headers = e.code, e.read(), e.headers
        for c in headers.get_all("Set-Cookie") or []:
            value = c.split(";")[0].split("=", 1)[1]
            self.cookie = value or None
        try:
            return status, json.loads(raw or b"{}")
        except ValueError:
            return status, raw

    def check(self):
        return self.call("GET", "/check")[0]


auth.Handler.log_message = lambda *a: None   # quiet


class AuthTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        auth.init_db()
        cls.server = ThreadingHTTPServer(("127.0.0.1", 0), auth.Handler)
        cls.base = f"http://127.0.0.1:{cls.server.server_address[1]}"
        threading.Thread(target=cls.server.serve_forever, daemon=True).start()
        # first admin, as from the command line
        con = auth.db()
        token, _ = auth.new_link(con, "invite", "boss@example.com", "admin", None)
        con.close()
        cls.admin = Client(cls.base)
        status, _ = cls.admin.call("POST", "/auth/api/register", {"t": token, "name": "Boss", "password": "admin-pass"})
        assert status == 200

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()

    def invite(self, by, email, role):
        status, body = by.call("POST", "/auth/api/invites", {"email": email, "role": role})
        self.assertEqual(status, 200, body)
        return body["token"]

    def register(self, token, name="X", password="password1"):
        c = Client(self.base)
        return c, c.call("POST", "/auth/api/register", {"t": token, "name": name, "password": password})

    def test_nothing_without_session(self):
        self.assertEqual(Client(self.base).check(), 401)
        self.assertEqual(self.admin.check(), 200)
        status, body = Client(self.base).call("GET", "/auth/api/users")
        self.assertEqual(status, 401)

    def test_invite_flow(self):
        token = self.invite(self.admin, "Anna@Example.com", "ugyintezo")
        status, link = Client(self.base).call("GET", f"/auth/api/link?t={token}")
        self.assertEqual((status, link["email"], link["role"]), (200, "anna@example.com", "ugyintezo"))
        c, (status, _) = self.register(token, "Anna")
        self.assertEqual(status, 200)
        self.assertEqual(c.check(), 200)
        status, me = c.call("GET", "/auth/api/me")
        self.assertEqual((me["email"], me["role"], me["mail_client"], me["can_invite"]), ("anna@example.com", "ugyintezo", "outlook", []))
        # the link works once
        _, (status, body) = self.register(token)
        self.assertEqual((status, body["error"]), (410, "link_used"))
        # an account can't be invited again
        status, body = self.admin.call("POST", "/auth/api/invites", {"email": "anna@example.com", "role": "vezeto"})
        self.assertEqual((status, body["error"]), (409, "account_exists"))

    def test_bad_links_and_passwords(self):
        _, (status, body) = self.register("nonsense")
        self.assertEqual((status, body["error"]), (404, "link_invalid"))
        token = self.invite(self.admin, "short@example.com", "ugyintezo")
        _, (status, body) = self.register(token, password="1234567")   # 7 characters
        self.assertEqual((status, body["error"]), (400, "password_length"))
        _, (status, _) = self.register(token, password="12345678")    # 8 is enough
        self.assertEqual(status, 200)
        # expired
        con = auth.db()
        token, _ = auth.new_link(con, "invite", "late@example.com", "ugyintezo", None)
        con.execute("UPDATE invites SET expires=0 WHERE email='late@example.com'")
        con.close()
        _, (status, body) = self.register(token)
        self.assertEqual((status, body["error"]), (410, "link_expired"))

    def test_new_invite_replaces_old(self):
        old = self.invite(self.admin, "twice@example.com", "ugyintezo")
        new = self.invite(self.admin, "twice@example.com", "vezeto")
        _, (status, _) = self.register(old)
        self.assertEqual(status, 404)
        _, (status, _) = self.register(new)
        self.assertEqual(status, 200)

    def test_roles(self):
        lead, _ = self.register(self.invite(self.admin, "lead@example.com", "vezeto"), "Lead")
        clerk, _ = self.register(self.invite(lead, "clerk@example.com", "ugyintezo"), "Clerk")
        # a lead can't invite an admin; a clerk can't invite at all or list users
        status, _ = lead.call("POST", "/auth/api/invites", {"email": "x@example.com", "role": "admin"})
        self.assertEqual(status, 403)
        status, _ = clerk.call("POST", "/auth/api/invites", {"email": "x@example.com", "role": "ugyintezo"})
        self.assertEqual(status, 403)
        self.assertEqual(clerk.call("GET", "/auth/api/users")[0], 403)
        self.assertEqual(lead.call("GET", "/auth/api/users")[0], 200)
        # only an admin manages accounts and reads the log
        status, users = self.admin.call("GET", "/auth/api/users")
        cid = next(u["id"] for u in users["users"] if u["email"] == "clerk@example.com")
        self.assertEqual(lead.call("POST", f"/auth/api/users/{cid}", {"status": "disabled"})[0], 403)
        self.assertEqual(lead.call("GET", "/auth/api/log")[0], 403)
        self.assertEqual(self.admin.call("GET", "/auth/api/log")[0], 200)
        # a lead withdraws only their own invitations
        status, _ = self.admin.call("POST", "/auth/api/invites", {"email": "y@example.com", "role": "ugyintezo"})
        iid = next(i["id"] for i in self.admin.call("GET", "/auth/api/users")[1]["invites"] if i["email"] == "y@example.com")
        self.assertEqual(lead.call("POST", f"/auth/api/invites/{iid}/revoke")[0], 403)
        self.assertEqual(self.admin.call("POST", f"/auth/api/invites/{iid}/revoke")[0], 200)
        # disabling signs the user out at once
        self.assertEqual(clerk.check(), 200)
        self.assertEqual(self.admin.call("POST", f"/auth/api/users/{cid}", {"status": "disabled"})[0], 200)
        self.assertEqual(clerk.check(), 401)
        status, body = Client(self.base).call("POST", "/auth/api/login", {"email": "clerk@example.com", "password": "password1"})
        self.assertEqual(status, 401)
        # an admin can't change their own account (no lock-out)
        me = self.admin.call("GET", "/auth/api/me")[1]
        self.assertEqual(self.admin.call("POST", f"/auth/api/users/{me['id']}", {"role": "ugyintezo"})[0], 400)

    def test_layout(self):
        lead, _ = self.register(self.invite(self.admin, "lead2@example.com", "vezeto"), "Lead")
        empty = {"modules": [], "pages": {}, "start": {}, "colors": {}}
        self.assertEqual(lead.call("GET", "/auth/api/me")[1]["layout"], empty)
        lay = {"modules": ["sales", "finance"], "pages": {"finance": ["nav", "receivables"]}, "start": {"vezeto": "finance"},
               "colors": {"sales": "#824c11"}}
        self.assertEqual(self.admin.call("POST", "/auth/api/layout", {**lay, "colors": {"sales": "red"}})[0], 400)
        self.assertEqual(self.admin.call("POST", "/auth/api/layout", {**lay, "colors": {"sales": "#FFF;}"}})[0], 400)
        self.assertEqual(lead.call("POST", "/auth/api/layout", lay)[0], 403)
        self.assertEqual(self.admin.call("POST", "/auth/api/layout", {**lay, "start": {"nobody": "x"}})[0], 400)
        self.assertEqual(self.admin.call("POST", "/auth/api/layout", {**lay, "modules": ["a", "a"]})[0], 400)
        self.assertEqual(self.admin.call("POST", "/auth/api/layout", {**lay, "modules": ["<b>"]})[0], 400)
        self.assertEqual(self.admin.call("POST", "/auth/api/layout", lay)[0], 200)
        self.assertEqual(lead.call("GET", "/auth/api/me")[1]["layout"], lay)

    def test_login_lockout_and_logout(self):
        self.register(self.invite(self.admin, "lock@example.com", "ugyintezo"), password="right-pass")
        c = Client(self.base)
        for _ in range(auth.MAX_FAILS):
            self.assertEqual(c.call("POST", "/auth/api/login", {"email": "lock@example.com", "password": "wrong"})[0], 401)
        status, body = c.call("POST", "/auth/api/login", {"email": "lock@example.com", "password": "right-pass"})
        self.assertEqual((status, body["error"]), (429, "locked"))
        con = auth.db()
        con.execute("DELETE FROM fails")
        con.close()
        self.assertEqual(c.call("POST", "/auth/api/login", {"email": "LOCK@example.com ", "password": "right-pass"})[0], 200)
        self.assertEqual(c.check(), 200)
        c.call("POST", "/auth/api/logout")
        self.assertEqual(c.check(), 401)

    def test_csrf_header_required(self):
        c = Client(self.base)
        status, body = c.call("POST", "/auth/api/login", {"email": "boss@example.com", "password": "admin-pass"}, csrf=False)
        self.assertEqual(status, 403)

    def test_reset_and_password_change(self):
        u, _ = self.register(self.invite(self.admin, "forget@example.com", "ugyintezo"), password="first-pass")
        uid = u.call("GET", "/auth/api/me")[1]["id"]
        status, body = self.admin.call("POST", f"/auth/api/users/{uid}/reset")
        self.assertEqual(status, 200)
        new, (status, _) = self.register(body["token"], password="second-pass")
        self.assertEqual(status, 200)
        self.assertEqual(u.check(), 401)   # old sessions end
        status, _ = new.call("POST", "/auth/api/password", {"old": "wrong", "new": "third-pass"})
        self.assertEqual(status, 400)
        status, _ = new.call("POST", "/auth/api/password", {"old": "second-pass", "new": "third-pass"})
        self.assertEqual(status, 200)
        self.assertEqual(new.check(), 200)   # the one changing it stays signed in
        self.assertEqual(Client(self.base).call("POST", "/auth/api/login", {"email": "forget@example.com", "password": "third-pass"})[0], 200)

    def test_preferences(self):
        c, _ = self.register(self.invite(self.admin, "prefs@example.com", "ugyintezo"))
        self.assertEqual(c.call("POST", "/auth/api/me", {"mail_client": "gmail"})[0], 200)
        self.assertEqual(c.call("GET", "/auth/api/me")[1]["mail_client"], "gmail")
        self.assertEqual(c.call("POST", "/auth/api/me", {"mail_client": "pigeon"})[0], 400)

    def test_idle_session_ends(self):
        c = Client(self.base)
        self.assertEqual(c.call("POST", "/auth/api/login", {"email": "boss@example.com", "password": "admin-pass"})[0], 200)
        con = auth.db()
        con.execute("UPDATE sessions SET last_seen=? WHERE token_hash=?", (auth.now() - auth.SESSION_IDLE - 1, auth.sha(c.cookie)))
        con.close()
        self.assertEqual(c.check(), 401)

    def test_templates_and_dunning_log(self):
        lead, _ = self.register(self.invite(self.admin, "tlead@example.com", "vezeto"), "Lead T")
        clerk, _ = self.register(self.invite(self.admin, "tclerk@example.com", "ugyintezo"), "Clerk T")
        t = {"name": "Határozott", "lang": "hu", "subject": "Tárgy {vevo}", "line": "• {szam}", "body": "Szöveg {tetelek}"}
        self.assertEqual(clerk.call("POST", "/auth/api/templates", t)[0], 403)        # a clerk may not dun
        self.assertEqual(lead.call("POST", "/auth/api/templates", {**t, "lang": "fr"})[0], 400)
        status, own = lead.call("POST", "/auth/api/templates", t)
        status, shared = lead.call("POST", "/auth/api/templates", {**t, "name": "Közös", "shared": True})
        self.assertEqual(status, 200)
        names = lambda c: sorted(x["name"] for x in c.call("GET", "/auth/api/templates")[1]["templates"])
        self.assertIn("Határozott", names(lead))
        self.assertNotIn("Határozott", names(self.admin))                              # private: only its owner
        self.assertIn("Közös", names(self.admin))
        # another lead/admin may edit a shared one, not delete it (only its owner or an admin)
        self.assertEqual(self.admin.call("POST", f"/auth/api/templates/{own['id']}", t)[0], 404)
        self.assertEqual(self.admin.call("POST", f"/auth/api/templates/{shared['id']}", {**t, "name": "Közös 2"})[0], 200)
        self.assertIn("Közös 2", names(lead))
        # the default template per language
        self.assertEqual(lead.call("POST", "/auth/api/me", {"default_templates": {"hu": own["id"], "de": None}})[0], 200)
        self.assertEqual(lead.call("GET", "/auth/api/me")[1]["default_templates"], {"hu": own["id"], "de": None})
        self.assertEqual(lead.call("POST", "/auth/api/me", {"default_templates": {"xx": 1}})[0], 400)
        self.assertEqual(lead.call("POST", f"/auth/api/templates/{own['id']}/delete")[0], 200)
        # the dunning log: leads and admins write it, everyone reads it
        self.assertEqual(clerk.call("POST", "/auth/api/dunning", {"customer": "3000077", "items": ["1"]})[0], 403)
        self.assertEqual(lead.call("POST", "/auth/api/dunning", {"customer": "3000077", "items": []})[0], 400)
        self.assertEqual(lead.call("POST", "/auth/api/dunning", {"customer": "3000077", "items": ["11500078", "11500075"],
                                                                 "lang": "hu", "template": "Alapértelmezett", "to": "a@b.hu"})[0], 200)
        status, d = clerk.call("GET", "/auth/api/dunning")
        self.assertEqual((status, d["dunning"][0]["customer"], d["dunning"][0]["items"], d["dunning"][0]["user_name"]),
                         (200, "3000077", ["11500078", "11500075"], "Lead T"))

    def test_pages(self):
        req = urllib.request.urlopen(self.base + "/auth/login")
        self.assertIn(b"ProAlpha Monitor", req.read())
        self.assertEqual(req.headers["Cache-Control"], "no-store")


if __name__ == "__main__":
    unittest.main()


class MailTest(unittest.TestCase):
    """E-mail switched on (as with SMTP set in .env): what goes into the outbox."""

    @classmethod
    def setUpClass(cls):
        auth.init_db()
        cls.server = ThreadingHTTPServer(("127.0.0.1", 0), auth.Handler)
        cls.base = f"http://127.0.0.1:{cls.server.server_address[1]}"
        threading.Thread(target=cls.server.serve_forever, daemon=True).start()
        con = auth.db()
        token, _ = auth.new_link(con, "invite", "mailboss@example.com", "admin", None)
        con.close()
        cls.admin = Client(cls.base)
        assert cls.admin.call("POST", "/auth/api/register", {"t": token, "name": "Mail Boss", "password": "admin-pass"})[0] == 200

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()

    def register(self, token, name="X", password="password1"):
        c = Client(self.base)
        return c, c.call("POST", "/auth/api/register", {"t": token, "name": name, "password": password})

    def admin_emails(self):
        con = auth.db()
        e = {r["email"] for r in auth.admins(con)}
        con.close()
        return e

    def setUp(self):
        import mailer
        self.mailer = mailer
        self._saved = (mailer.ENABLED, mailer.SITE_URL, mailer.MAIL_FROM)
        mailer.ENABLED, mailer.SITE_URL, mailer.MAIL_FROM = True, "https://pam.example.com/sub", "ProAlpha Monitor <noreply@example.com>"
        con = auth.db()
        con.execute("DELETE FROM outbox")
        con.execute("DELETE FROM forgot")
        con.close()

    def tearDown(self):
        self.mailer.ENABLED, self.mailer.SITE_URL, self.mailer.MAIL_FROM = self._saved

    def outbox(self):
        con = auth.db()
        rows = [dict(r) for r in con.execute("SELECT * FROM outbox ORDER BY id")]
        con.close()
        return rows

    def user(self, email, role):
        status, body = self.admin.call("POST", "/auth/api/invites", {"email": email, "role": role})
        c, (status, _) = self.register(body["token"], email.split("@")[0])
        self.assertEqual(status, 200)
        return c

    def test_invite_and_reset_mail(self):
        status, body = self.admin.call("POST", "/auth/api/invites", {"email": "mailme@example.com", "role": "ugyintezo", "send": True, "lang": "hu"})
        self.assertTrue(body["mailed"])
        m = self.outbox()[-1]
        self.assertEqual((m["to_addr"], m["kind"], m["status"]), ("mailme@example.com", "invite", "queued"))
        self.assertIn(f"https://pam.example.com/sub/auth/register?t={body['token']}", m["body"])
        self.assertIn("ügyintéző", m["body"])
        # without "send": only the link, as before
        _, body = self.admin.call("POST", "/auth/api/invites", {"email": "nomail@example.com", "role": "ugyintezo"})
        self.assertFalse(body["mailed"])
        self.assertEqual(len(self.outbox()), 1)

    def test_forgot_password(self):
        self.user("forgetful@example.com", "ugyintezo")
        anon = Client(self.base)
        self.assertEqual(anon.call("GET", "/auth/api/config")[1]["forgot"], True)
        status, body = anon.call("POST", "/auth/api/forgot", {"email": "nobody@example.com"})
        self.assertEqual((status, body), (200, {"ok": True}))   # the same answer for an unknown address
        self.assertEqual([m["kind"] for m in self.outbox()], [])
        status, body = anon.call("POST", "/auth/api/forgot", {"email": "Forgetful@example.com", "lang": "en"})
        self.assertEqual((status, body), (200, {"ok": True}))
        m = self.outbox()[-1]
        self.assertEqual((m["to_addr"], m["kind"]), ("forgetful@example.com", "reset"))
        self.assertIn("A new password was requested", m["body"])
        token = m["body"].split("register?t=")[1].split()[0]
        _, (status, _) = self.register(token, password="new-password-1")
        self.assertEqual(status, 200)
        # at most 3 an hour for one address
        for _ in range(4):
            anon.call("POST", "/auth/api/forgot", {"email": "forgetful@example.com"})
        self.assertEqual(len(self.outbox()), 3)
        self.mailer.ENABLED = False
        self.assertEqual(anon.call("POST", "/auth/api/forgot", {"email": "forgetful@example.com"})[0], 503)
        self.assertEqual(anon.call("GET", "/auth/api/config")[1]["forgot"], False)

    def test_tickets(self):
        rep = self.user("reporter@example.com", "ugyintezo")
        other = self.user("other@example.com", "vezeto")
        status, body = rep.call("POST", "/auth/api/tickets", {"kind": "data", "title": "Rossz összeg", "body": "A Kintlévőségeken…",
                                                              "context": {"url": "#receivables?q=1", "version": "4.12.0", "secret": "x" * 99}})
        self.assertEqual(status, 200, body)
        tid = body["id"]
        mails = self.outbox()
        self.assertEqual({m["to_addr"] for m in mails}, self.admin_emails())   # every active admin
        self.assertEqual(mails[0]["reply_to"], "reporter@example.com")
        self.assertIn(f"[PAM #{tid}] Hibás adat: Rossz összeg", mails[0]["subject"])
        self.assertIn(f"https://pam.example.com/sub/#tickets?id={tid}", mails[0]["body"])
        # only known context fields are kept
        _, mine = rep.call("GET", "/auth/api/tickets")
        t = next(x for x in mine["tickets"] if x["id"] == tid)
        self.assertEqual(t["context"], {"url": "#receivables?q=1", "version": "4.12.0"})
        # others don't see it; the admin sees everything and gets the count of new ones
        self.assertNotIn(tid, [x["id"] for x in other.call("GET", "/auth/api/tickets")[1]["tickets"]])
        self.assertIn(tid, [x["id"] for x in self.admin.call("GET", "/auth/api/tickets")[1]["tickets"]])
        self.assertGreaterEqual(self.admin.call("GET", "/auth/api/me")[1]["tickets_new"], 1)
        self.assertEqual(rep.call("GET", "/auth/api/me")[1]["tickets_new"], None)
        self.assertEqual(other.call("POST", f"/auth/api/tickets/{tid}", {"note": "én is"})[0], 404)
        # the reporter can't change the status, can add a note (-> admins get a mail)
        self.assertEqual(rep.call("POST", f"/auth/api/tickets/{tid}", {"status": "fixed"})[0], 403)
        n = len(self.outbox())
        self.assertEqual(rep.call("POST", f"/auth/api/tickets/{tid}", {"note": "Még egy részlet"})[0], 200)
        n += len(self.admin_emails())
        self.assertEqual(len(self.outbox()), n)
        # an internal admin note: no mail; a status change: the reporter gets one
        self.assertEqual(self.admin.call("POST", f"/auth/api/tickets/{tid}", {"note": "belső", "internal": True})[0], 200)
        self.assertEqual(len(self.outbox()), n)
        self.assertEqual(self.admin.call("POST", f"/auth/api/tickets/{tid}", {"status": "fixed", "note": "Javítva a 4.12.1-ben"})[0], 200)
        m = self.outbox()[-1]
        self.assertEqual(m["to_addr"], "reporter@example.com")
        self.assertIn("Javítva", m["body"])
        _, mine = rep.call("GET", "/auth/api/tickets")
        t = next(x for x in mine["tickets"] if x["id"] == tid)
        self.assertEqual((t["status"], [x["text"] for x in t["notes"]]), ("fixed", ["Még egy részlet", "Javítva a 4.12.1-ben"]))   # internal hidden
        # bad input and too many
        self.assertEqual(rep.call("POST", "/auth/api/tickets", {"kind": "other", "title": "x", "body": "y"})[0], 400)
        self.assertEqual(rep.call("POST", "/auth/api/tickets", {"kind": "bug", "title": "", "body": "y"})[0], 400)
        for _ in range(9):
            rep.call("POST", "/auth/api/tickets", {"kind": "idea", "title": "x", "body": "y"})
        self.assertEqual(rep.call("POST", "/auth/api/tickets", {"kind": "idea", "title": "x", "body": "y"})[0], 429)

    def test_one_connection_per_round_and_reconnect(self):
        import smtplib
        from unittest import mock
        conns = []

        class FakeSMTP:
            drop_on = set()   # (connection no., send no.) where the server hangs up

            def __init__(self, host, port, timeout=None):
                self.n, self.sends = len(conns) + 1, 0
                conns.append(self)

            def starttls(self, context=None): pass
            def login(self, user, password): pass
            def quit(self): pass
            def close(self): pass

            def send_message(self, m):
                self.sends += 1
                if (self.n, self.sends) in self.drop_on:
                    raise smtplib.SMTPServerDisconnected("Connection unexpectedly closed")

        con = auth.db()
        con.execute("UPDATE outbox SET status='sent' WHERE status='queued'")
        for k in range(3):
            self.mailer.queue(con, "test", f"round{k}@example.com", "s", "b")
        with mock.patch.object(smtplib, "SMTP", FakeSMTP), mock.patch.object(self.mailer, "RECONNECT_PAUSE", 0):
            self.assertEqual(self.mailer.send_due(con), (3, 0))
            self.assertEqual([c.sends for c in conns], [3])              # one connection, one login
            # the server hangs up on the 2nd mail: connected again, everything goes out
            conns.clear()
            for k in range(3):
                self.mailer.queue(con, "test", f"again{k}@example.com", "s", "b")
            FakeSMTP.drop_on = {(1, 2)}
            self.assertEqual(self.mailer.send_due(con), (3, 0))
            self.assertEqual([c.sends for c in conns], [2, 2])
            # it hangs up again after reconnecting: that mail waits for its next try, the rest go out
            conns.clear()
            for k in range(3):
                self.mailer.queue(con, "test", f"third{k}@example.com", "s", "b")
            FakeSMTP.drop_on = {(1, 1), (2, 1)}
            self.assertEqual(self.mailer.send_due(con), (2, 1))
            row = con.execute("SELECT * FROM outbox WHERE to_addr='third0@example.com'").fetchone()
            self.assertEqual((row["status"], row["last_error"]), ("queued", "SMTPServerDisconnected: Connection unexpectedly closed"))
        con.close()

    def test_admin_mail_page_and_sender(self):
        status, body = self.admin.call("GET", "/auth/api/mail")
        self.assertEqual((status, body["settings"]["enabled"]), (200, True))
        self.assertNotIn("password", body["settings"])
        self.assertEqual(self.user("plain@example.com", "vezeto").call("GET", "/auth/api/mail")[0], 403)
        self.assertEqual(self.admin.call("POST", "/auth/api/mail/test", {})[0], 200)
        sent, fail = [], {"on": False}

        def fake(msgs):
            if fail["on"]:
                raise OSError("connection refused")
            sent.extend(msgs)
        real, self.mailer.deliver = self.mailer.deliver, fake
        try:
            con = auth.db()
            self.assertEqual(self.mailer.send_due(con), (len(self.outbox()), 0))
            self.assertEqual(sent[-1]["To"], "mailboss@example.com")
            self.assertEqual(sent[-1]["Auto-Submitted"], "auto-generated")
            self.admin.call("POST", "/auth/api/mail/test", {"to": "x@example.com"})
            fail["on"] = True
            self.assertEqual(self.mailer.send_due(con), (0, 1))
            row = self.outbox()[-1]
            self.assertEqual((row["status"], row["attempts"]), ("queued", 1))
            self.assertEqual(self.mailer.send_due(con), (0, 0))   # not due yet
            for k in range(len(self.mailer.RETRY)):
                self.mailer.send_due(con, now=10**10 + k * 10**6)   # each try after the pause
            row = self.outbox()[-1]
            self.assertEqual(row["status"], "failed")
            self.assertEqual(self.admin.call("POST", f"/auth/api/mail/{row['id']}/retry")[0], 200)
            fail["on"] = False
            self.assertEqual(self.mailer.send_due(con), (1, 0))
            con.close()
        finally:
            self.mailer.deliver = real


class RolesAndDataTest(unittest.TestCase):
    """Roles edited by the admin; data.json / meta.json cut to the role on the server."""

    DATA = {
        "customers": [{"id": "1", "name": "A Kft", "account_manager": "Kiss Anna"}, {"id": "2", "name": "B Kft", "account_manager": "Nagy Béla"}],
        "invoices": {"fields": ["id", "customer_id", "net"], "rows": [["R1", "1", 100], ["R2", "2", 200], ["R3", "1", 5]]},
        "offers": {"fields": ["id", "customer_id"], "rows": [["A1", "2"]]},
        "receivables": {"fields": ["customer_id", "id"], "rows": [["1", "K1"], ["2", "K2"]]},
        "articles": {"fields": ["id", "name"], "rows": [["91000001", "Tálca"]]},
        "nav": {"fields": ["id", "customer_id"], "rows": [["R1", "1"]]},
        "drafts": {"fields": ["id", "customer_id", "perf"], "rows": [["R3", "1", "2026-11-02"], ["R2", "2", "2026-11-03"]]},
    }
    META = {"generated_at": "2026-12-11T08:00:00", "warnings": [{"text": "x"}], "warning_count": 1, "checks": {"customers": 2}}

    @classmethod
    def setUpClass(cls):
        import access
        cls.access = access
        cls.dir = tempfile.mkdtemp()
        access.DATA_DIR = __import__("pathlib").Path(cls.dir)
        for name, obj in (("data.json", cls.DATA), ("meta.json", cls.META)):
            with open(os.path.join(cls.dir, name), "w", encoding="utf-8") as f:
                json.dump(obj, f)
        auth.init_db()
        cls.server = ThreadingHTTPServer(("127.0.0.1", 0), auth.Handler)
        cls.base = f"http://127.0.0.1:{cls.server.server_address[1]}"
        threading.Thread(target=cls.server.serve_forever, daemon=True).start()
        con = auth.db()
        token, _ = auth.new_link(con, "invite", "rolesboss@example.com", "admin", None)
        con.close()
        cls.admin = Client(cls.base)
        assert cls.admin.call("POST", "/auth/api/register", {"t": token, "name": "Roles Boss", "password": "admin-pass"})[0] == 200

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()

    def user(self, email, role):
        _, body = self.admin.call("POST", "/auth/api/invites", {"email": email, "role": role})
        c = Client(self.base)
        assert c.call("POST", "/auth/api/register", {"t": body["token"], "name": email.split("@")[0], "password": "password1"})[0] == 200
        uid = next(u["id"] for u in self.admin.call("GET", "/auth/api/users")[1]["users"] if u["email"] == email)
        return c, uid

    def data(self, c):
        return c.call("GET", "/data/data.json")

    def test_unfinalized_invoices_page(self):
        # the seed: accounting and everyone with the receivables see it; the guest doesn't
        roles = {x["key"]: x["perms"]["pages"] for x in self.admin.call("GET", "/auth/api/roles")[1]["roles"]}
        self.assertTrue(all("drafts" in roles[k] for k in ("admin", "vezeto", "ugyintezo", "konyveles")))
        self.assertNotIn("drafts", roles["vendeg"])
        # a role with only this page: the drafts and the customers, nothing else
        self.admin.call("POST", "/auth/api/roles", {"name_hu": "Számlázás"})
        self.assertEqual(self.admin.call("POST", "/auth/api/roles/szamlazas", {"perms": {"pages": ["drafts"], "scope": "all", "invite": []}})[0], 200)
        c, _ = self.user("billing@example.com", "szamlazas")
        d = self.data(c)[1]
        self.assertEqual(sorted(d), ["customers", "drafts"])
        self.assertEqual(len(d["customers"]), 2)
        self.assertNotIn("drafts", self.data(self.user("guest.d@example.com", "vendeg")[0])[1])

    def test_new_pages_reach_existing_roles_once(self):
        import sqlite3
        con = sqlite3.connect(":memory:")
        con.row_factory = sqlite3.Row
        con.executescript("CREATE TABLE users (role TEXT);" + self.access.SCHEMA.split("CREATE TABLE IF NOT EXISTS role_migrations")[0])
        old = {"pages": ["overview", "receivables"], "scope": "all"}
        con.execute("INSERT INTO roles VALUES('a','A','A',1,?)", (json.dumps(old),))
        con.execute("INSERT INTO roles VALUES('b','B','B',2,?)", (json.dumps({"pages": ["articles"]}),))
        self.access.init(con)        # an older database: no migrations table yet
        pages = lambda k: json.loads(con.execute("SELECT perms FROM roles WHERE key=?", (k,)).fetchone()[0])["pages"]
        self.assertEqual((pages("a"), pages("b")), (["overview", "receivables", "drafts"], ["articles"]))
        con.execute("UPDATE roles SET perms=? WHERE key='a'", (json.dumps(old),))   # the admin took it away
        self.access.init(con)
        self.assertEqual(pages("a"), ["overview", "receivables"])

    def test_seeded_roles_and_editing(self):
        status, r = self.admin.call("GET", "/auth/api/roles")
        keys = [x["key"] for x in r["roles"]]
        self.assertEqual(keys[:3], ["admin", "vezeto", "ugyintezo"])
        self.assertTrue({"konyveles", "vendeg", "gyari_munkas", "muszakvezeto"} <= set(keys))
        # only an admin
        lead, _ = self.user("rolelead@example.com", "vezeto")
        self.assertEqual(lead.call("GET", "/auth/api/roles")[0], 403)
        self.assertEqual(lead.call("POST", "/auth/api/roles", {"name_hu": "X"})[0], 403)
        # a new role from a copy, renamed, its permissions set
        status, body = self.admin.call("POST", "/auth/api/roles", {"name_hu": "Raktáros", "copy": "gyari_munkas"})
        self.assertEqual((status, body["key"]), (200, "raktaros"))
        self.assertEqual(self.admin.call("POST", "/auth/api/roles/raktaros", {"name_en": "Storekeeper",
                         "perms": {"pages": ["articles", "nav"], "scope": "all", "invite": [], "export": True}})[0], 200)
        r = {x["key"]: x for x in self.admin.call("GET", "/auth/api/roles")[1]["roles"]}["raktaros"]
        self.assertEqual((r["name_en"], r["perms"]["pages"], r["perms"]["export"], r["perms"]["dunning"]), ("Storekeeper", ["articles", "nav"], True, False))
        # bad permissions, the locked admin role
        self.assertEqual(self.admin.call("POST", "/auth/api/roles/raktaros", {"perms": {"pages": ["secret"]}})[0], 400)
        self.assertEqual(self.admin.call("POST", "/auth/api/roles/raktaros", {"perms": {"invite": ["admin"]}})[0], 400)
        self.assertEqual(self.admin.call("POST", "/auth/api/roles/admin", {"name_hu": "Főnök"})[0], 400)
        self.assertEqual(self.admin.call("POST", "/auth/api/roles/admin/delete")[0], 400)
        # in use: delete only by moving its users
        _, uid = self.user("store@example.com", "raktaros")
        self.assertEqual(self.admin.call("POST", "/auth/api/roles/raktaros/delete")[0], 409)
        self.assertEqual(self.admin.call("POST", "/auth/api/roles/raktaros/delete", {"move_to": "vendeg"})[0], 200)
        u = next(x for x in self.admin.call("GET", "/auth/api/users")[1]["users"] if x["id"] == uid)
        self.assertEqual(u["role"], "vendeg")

    def test_invite_follows_the_role(self):
        self.admin.call("POST", "/auth/api/roles/konyveles", {"perms": {"pages": ["receivables"], "invite": ["vendeg"]}})
        acc, _ = self.user("acc@example.com", "konyveles")
        self.assertEqual(acc.call("GET", "/auth/api/me")[1]["can_invite"], ["vendeg"])
        self.assertEqual(acc.call("POST", "/auth/api/invites", {"email": "g@example.com", "role": "vendeg"})[0], 200)
        self.assertEqual(acc.call("POST", "/auth/api/invites", {"email": "h@example.com", "role": "vezeto"})[0], 403)
        self.assertEqual(acc.call("GET", "/auth/api/templates")[0], 403)   # no dunning
        self.admin.call("POST", "/auth/api/roles/konyveles", {"perms": {"pages": ["overview", "sales", "customers", "receivables", "drafts", "nav"], "export": True}})

    def test_data_is_cut_to_the_role(self):
        status, full = self.data(self.admin)
        self.assertEqual((status, set(full)), (200, set(self.DATA)))
        self.assertEqual(self.admin.call("GET", "/data/meta.json")[1]["warning_count"], 1)
        self.assertEqual(Client(self.base).call("GET", "/data/data.json")[0], 401)
        # factory worker: articles only, no customers, no warnings
        worker, _ = self.user("worker@example.com", "gyari_munkas")
        status, d = self.data(worker)
        self.assertEqual((set(d), d["customers"]), ({"customers", "articles"}, []))
        meta = worker.call("GET", "/data/meta.json")[1]
        self.assertEqual((meta["warnings"], meta["warning_count"], "checks" in meta), ([], 0, False))
        # accounting: no articles; everything about every customer
        acc, _ = self.user("books@example.com", "konyveles")
        d = self.data(acc)[1]
        self.assertEqual(set(d), {"customers", "invoices", "offers", "receivables", "drafts", "nav"})
        self.assertEqual(len(d["invoices"]["rows"]), 3)
        # "own" customers: only Kiss Anna's, once the user is linked to her
        self.admin.call("POST", "/auth/api/roles", {"name_hu": "Saját ügyintéző", "copy": "ugyintezo"})
        self.admin.call("POST", "/auth/api/roles/sajat_ugyintezo", {"perms": {"pages": ["customers", "receivables", "nav"], "scope": "own"}})
        own, uid = self.user("anna.own@example.com", "sajat_ugyintezo")
        self.assertEqual(self.data(own)[1]["customers"], [])   # not linked yet: nothing
        self.assertEqual(self.admin.call("POST", f"/auth/api/users/{uid}", {"manager": "Kiss Anna"})[0], 200)
        d = self.data(own)[1]
        self.assertEqual([c["id"] for c in d["customers"]], ["1"])
        self.assertEqual([r[0] for r in d["invoices"]["rows"]], ["R1", "R3"])
        self.assertEqual((d["offers"]["rows"], d["receivables"]["rows"], d["nav"]["rows"]), ([], [["1", "K1"]], [["R1", "1"]]))
        self.assertNotIn("articles", d)
        # the role is changed: the next load follows it
        self.admin.call("POST", "/auth/api/roles/sajat_ugyintezo", {"perms": {"pages": ["customers"], "scope": "all"}})
        d = self.data(own)[1]
        self.assertEqual((len(d["customers"]), "receivables" in d), (2, False))
        # a new export: served fresh
        with open(os.path.join(self.dir, "data.json"), "w", encoding="utf-8") as f:
            json.dump({**self.DATA, "customers": self.DATA["customers"][:1]}, f)
        os.utime(os.path.join(self.dir, "data.json"), (1, 10**9))
        self.assertEqual(len(self.data(own)[1]["customers"]), 1)
        with open(os.path.join(self.dir, "data.json"), "w", encoding="utf-8") as f:
            json.dump(self.DATA, f)

    def test_etag_and_gzip(self):
        req = urllib.request.Request(self.base + "/data/data.json", headers={"Cookie": f"{auth.COOKIE}={self.admin.cookie}", "Accept-Encoding": "gzip"})
        res = urllib.request.urlopen(req)
        etag = res.headers["ETag"]
        self.assertEqual(res.headers["Content-Encoding"], "gzip")
        import gzip as gz
        self.assertIn("customers", json.loads(gz.decompress(res.read())))
        req.add_header("If-None-Match", etag)
        with self.assertRaises(urllib.error.HTTPError) as e:
            urllib.request.urlopen(req)
        self.assertEqual(e.exception.code, 304)


class OsTicketTest(unittest.TestCase):
    """Reports also created in osTicket through its API (a stand-in osTicket here)."""

    @classmethod
    def setUpClass(cls):
        import osticket
        from http.server import BaseHTTPRequestHandler
        cls.osticket, cls.got, cls.answer = osticket, [], {"code": 201, "text": "184522"}

        class Fake(BaseHTTPRequestHandler):
            def log_message(self, *a):
                pass

            def do_POST(self):
                n = int(self.headers.get("Content-Length") or 0)
                cls.got.append({"path": self.path, "key": self.headers.get("X-API-Key"), "body": json.loads(self.rfile.read(n))})
                out = cls.answer["text"].encode()
                self.send_response(cls.answer["code"])
                self.send_header("Content-Length", str(len(out)))
                self.end_headers()
                self.wfile.write(out)
        cls.fake = ThreadingHTTPServer(("127.0.0.1", 0), Fake)
        threading.Thread(target=cls.fake.serve_forever, daemon=True).start()
        cls._saved = (osticket.ENABLED, osticket.URL, osticket.API_KEY, osticket.TOPIC_ID)
        osticket.ENABLED, osticket.URL, osticket.API_KEY, osticket.TOPIC_ID = True, f"http://127.0.0.1:{cls.fake.server_address[1]}/helpdesk", "KEY123", "7"
        auth.init_db()
        cls.server = ThreadingHTTPServer(("127.0.0.1", 0), auth.Handler)
        cls.base = f"http://127.0.0.1:{cls.server.server_address[1]}"
        threading.Thread(target=cls.server.serve_forever, daemon=True).start()
        con = auth.db()
        token, _ = auth.new_link(con, "invite", "osboss@example.com", "admin", None)
        token2, _ = auth.new_link(con, "invite", "osuser@example.com", "ugyintezo", "osboss@example.com")
        con.close()
        cls.admin, cls.rep = Client(cls.base), Client(cls.base)
        assert cls.admin.call("POST", "/auth/api/register", {"t": token, "name": "OS Boss", "password": "admin-pass"})[0] == 200
        assert cls.rep.call("POST", "/auth/api/register", {"t": token2, "name": "Kovács Éva", "password": "password1"})[0] == 200

    @classmethod
    def tearDownClass(cls):
        o = cls.osticket
        o.ENABLED, o.URL, o.API_KEY, o.TOPIC_ID = cls._saved
        cls.server.shutdown()
        cls.fake.shutdown()

    def report(self, title):
        status, body = self.rep.call("POST", "/auth/api/tickets", {"kind": "bug", "title": title, "body": "Nem tölt be.\nÁrvíztűrő tükörfúrógép + 100%",
                                                                   "context": {"url": "#sales", "version": "4.14.0"}})
        self.assertEqual((status, body["osticket"]), (200, True))
        return body["id"]

    def mine(self, tid, who=None):
        return next(x for x in (who or self.admin).call("GET", "/auth/api/tickets")[1]["tickets"] if x["id"] == tid)

    def test_created_in_osticket(self):
        tid = self.report("Üres a Értékesítés lap")
        con = auth.db()
        self.assertEqual(self.osticket.push_due(con, lambda i: f"https://pam.example.com/#tickets?id={i}"), (1, 0))
        con.close()
        req = self.got[-1]
        self.assertEqual((req["path"], req["key"]), ("/helpdesk/api/tickets.json", "KEY123"))
        b = req["body"]
        self.assertEqual((b["name"], b["email"], b["topicId"], b["source"]), ("Kovács Éva", "osuser@example.com", 7, "API"))
        self.assertEqual(b["subject"], f"[PAM #{tid}] Hiba: Üres a Értékesítés lap")
        import base64
        text = base64.b64decode(b["message"].split("base64,", 1)[1]).decode()
        self.assertIn("Árvíztűrő tükörfúrógép + 100%", text)
        self.assertIn("Oldal: #sales", text)
        self.assertIn(f"Megnyitás: https://pam.example.com/#tickets?id={tid}", text)
        x = self.mine(tid)
        self.assertEqual((x["ext_status"], x["ext_id"]), ("sent", "184522"))
        self.assertEqual(self.mine(tid, self.rep)["ext_id"], "184522")   # the reporter sees the number
        self.assertNotIn("ext_error", self.mine(tid, self.rep))

    def test_failure_retry_and_resync(self):
        tid = self.report("Rossz kulcs")
        self.answer.update(code=401, text="API key not authorized")
        con = auth.db()
        self.assertEqual(self.osticket.push_due(con), (0, 1))
        x = self.mine(tid)
        self.assertEqual((x["ext_status"], x["ext_attempts"]), ("pending", 1))
        self.assertIn("API key not authorized", x["ext_error"])
        for k in range(len(self.osticket.RETRY)):
            self.osticket.push_due(con, now=10**10 + k * 10**6)
        self.assertEqual(self.mine(tid)["ext_status"], "failed")
        # fixed in osTicket: the admin sends it again
        self.answer.update(code=201, text="184530")
        self.assertEqual(self.rep.call("POST", f"/auth/api/tickets/{tid}/resync")[0], 403)
        self.assertEqual(self.admin.call("POST", f"/auth/api/tickets/{tid}/resync")[0], 200)
        self.assertEqual(self.osticket.push_due(con), (1, 0))
        self.assertEqual(self.mine(tid)["ext_id"], "184530")
        self.assertEqual(self.admin.call("POST", f"/auth/api/tickets/{tid}/resync")[0], 404)   # already there
        con.close()
