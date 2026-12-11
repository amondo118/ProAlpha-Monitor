"""Development only: a stand-in for osTicket's ticket API (compose.override.yaml).

Takes POST /api/tickets.json like osTicket (X-API-Key must be "dev-key"), answers 201
with a ticket number, and lists what it got at http://localhost:8026 (newest first).
Nothing is kept after a restart. Standard library only.
"""

import base64
import html
import json
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

TICKETS, LOCK = [], threading.Lock()


class Handler(BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):
        print(f"{time.strftime('%H:%M:%S')} {self.command} {self.path} {args[1] if len(args) > 1 else ''}", flush=True)

    def answer(self, code, text, ctype="text/plain; charset=utf-8"):
        out = text.encode()
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(out)))
        self.end_headers()
        self.wfile.write(out)

    def do_POST(self):
        if self.path.rstrip("/") != "/api/tickets.json":
            return self.answer(404, "Not found")
        if self.headers.get("X-API-Key") != "dev-key":
            return self.answer(401, "API key not authorized")
        try:
            body = json.loads(self.rfile.read(int(self.headers.get("Content-Length") or 0)))
            msg = body.get("message", "")
            if ";base64," in msg:
                msg = base64.b64decode(msg.split(";base64,", 1)[1]).decode()
            missing = [k for k in ("name", "email", "subject", "message") if not body.get(k)]
            if missing:
                return self.answer(400, f"Missing: {', '.join(missing)}")
        except (ValueError, KeyError):
            return self.answer(400, "Unable to parse request body")
        with LOCK:
            number = str(100001 + len(TICKETS))
            TICKETS.append({"number": number, "at": time.strftime("%Y-%m-%d %H:%M:%S"), **body, "message": msg})
        return self.answer(201, number)

    def do_GET(self):
        with LOCK:
            rows = "".join(f"""<article><h2>#{t['number']} · {html.escape(t['subject'])}</h2>
              <p class="meta">{t['at']} · {html.escape(t['name'])} &lt;{html.escape(t['email'])}&gt; · topic {t.get('topicId', '–')}
              · autorespond {t.get('autorespond')} · ip {html.escape(str(t.get('ip')))}</p><pre>{html.escape(t['message'])}</pre></article>"""
                           for t in reversed(TICKETS)) or "<p>No tickets yet.</p>"
        self.answer(200, f"""<!doctype html><meta charset="utf-8"><title>Fake osTicket</title><meta http-equiv="refresh" content="10">
          <style>body{{font:14px system-ui;margin:24px;max-width:900px}}article{{border:1px solid #ccc;border-radius:8px;padding:12px;margin:12px 0}}
          h2{{font-size:16px;margin:0 0 4px}}.meta{{color:#666;margin:0 0 8px}}pre{{white-space:pre-wrap;margin:0}}</style>
          <h1>Fake osTicket (development)</h1>{rows}""", "text/html; charset=utf-8")


if __name__ == "__main__":
    print("fake osTicket on :8026", flush=True)
    ThreadingHTTPServer(("0.0.0.0", 8026), Handler).serve_forever()
